// T075 consent command: ending the old session, the check of the new one (step 10), and failures of step 6 and
// `POST /auth` (src/consent-command/SPEC.md § Give and renew steps 6 and 8 to 10, § Ending sessions, § Exit
// codes; acceptance criteria CC11 and CC28). `give` of the helper checks around every question and request, and
// at the end, that the store covers every session that is open at the fake aggregator.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc, type StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  type Answer,
  BANK,
  currentOf,
  doing,
  END,
  END_2,
  END_2_SHOWN,
  END_SHOWN,
  failSaves,
  give,
  good,
  mayBeOpenLine,
  NETWORK,
  NOT_ACTIVE,
  NOT_CHANGED,
  refused,
  renewalWorld,
  type Reply,
  reply,
  SESSION_1,
  SESSION_2,
  SESSION_3,
  statusReply,
  stored,
  TIMEOUT,
  U1,
  U2,
  UNEXPECTED,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

/** The answers of G2. */
const RENEW: readonly Answer[] = [good, "", "", "y"];
const FIRST: readonly Answer[] = [good, "1", "1", "y"];
const S1 = { sessionId: "S-1", validUntil: END };
const S0 = { sessionId: "S-0", validUntil: "2026-06-15T00:00:00.000Z" };
const NOT_SAVED = `${BANK}: not saved: storage`;
const endingFailed = (kind: string): string => `${BANK}: ending a session failed: ${kind}`;
const checkFailed = (kind: string): string => `${BANK}: check failed: ${kind}`;
const boom = (): never => {
  throw new Error("synthetic exception");
};
/** A renewal with one more session, left over from an earlier try. */
const withLeftOver = (): Promise<World> =>
  renewalWorld({ doc: { toEnd: [S0] }, open: { "S-1": END, "S-0": S0.validUntil } });

describe("CC11 the old session", () => {
  const failures: readonly (readonly [string, Reply])[] = [
    ["server-error 500", reply(500, { error: "GONE_A" })],
    ["client-error 404", reply(404, { error: "OTHER" })],
    ["rate-limited", reply(429)],
    ["network", NETWORK],
    ["network", TIMEOUT],
  ];
  for (const [i, [kind, answer]] of failures.entries())
    it(`${String(i + 1)}: ending it fails with ${kind}: the new consent is in use, the old one is in toEnd, no check, exit 2`, async () => {
      const w = await renewalWorld();
      w.agg.on.end = () => answer;
      const ran = await give(w, RENEW);
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
      expect(ran.said).toEqual([endingFailed(kind)]);
      expect(ran.out).toContain(`${BANK}: sessions still to be ended: 1`);
      expect(ran.doc.current?.sessionId).toBe("S-2");
      expect(ran.doc.toEnd).toEqual([S1]);
    });

  it("a session error code counts as ended, with a request: the new one is checked, exit 0", async () => {
    for (const answer of [
      reply(400, { error: "GONE_A" }),
      reply(401, { error: "GONE_B" }),
      undefined,
    ]) {
      const w = await renewalWorld();
      w.agg.open.delete("S-1");
      w.agg.on.end = () => answer;
      const ran = await give(w, RENEW);
      expect(ran.code).toBe(0);
      expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1", "GET S-2"]);
      expect(ran.said).toEqual([]);
      expect(ran.doc.toEnd).toEqual([]);
    }
  });

  it("it is added at the end of toEnd, after one that is left over, and they are ended in that order", async () => {
    const w = await withLeftOver();
    let atFirstEnd: StoredDoc | null = null;
    w.agg.on.end = () => {
      atFirstEnd ??= stored(w.setup).doc;
      return undefined;
    };
    const ran = await give(w, RENEW);
    expect(ran.code).toBe(0);
    expect(atFirstEnd).toMatchObject({ current: { sessionId: "S-2" }, toEnd: [S0, S1] });
    expect(ran.calls.slice(2)).toEqual(["DELETE S-0", "DELETE S-1", "GET S-2"]);
    expect(ran.doc.toEnd).toEqual([]);
  });

  it("one whose end has passed since the last give is dropped without a request, and the next one is ended", async () => {
    const w = await renewalWorld({ sessions: [SESSION_2, SESSION_3] });
    w.agg.on.end = () => reply(500);
    expect((await give(w, RENEW)).doc.toEnd).toEqual([S1]);
    w.agg.on = {};
    w.clock.at = END;
    const ran = await give(w, RENEW);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-2", "GET S-3"]);
    expect(ran.doc).toMatchObject({ current: { sessionId: "S-3" }, toEnd: [] });
  });
});

describe("CC11 when the new session is checked", () => {
  it("not without an old session, and not when every old one had expired", async () => {
    expect((await give(await world(), FIRST)).calls).toEqual(["POST /auth", "POST /sessions"]);
    const past = "2026-05-20T10:00:00.000Z";
    const w = await renewalWorld({
      doc: {
        current: { ...currentOf(), validUntil: past },
        toEnd: [{ sessionId: "S-0", validUntil: past }],
      },
      open: {},
    });
    const ran = await give(w, RENEW);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions"]);
    expect(ran.doc.toEnd).toEqual([]);
  });

  it("not when step 8 did not succeed, also when a session left over was ended", async () => {
    for (const answers of [[refused], [good, null]]) {
      const w = await withLeftOver();
      const ran = await give(w, answers);
      expect(ran.code).toBe(2);
      expect(ran.calls).toContain("DELETE S-0");
      expect(ran.calls.filter((call) => call.startsWith("GET"))).toEqual([]);
      expect(ran.doc).toEqual({ ...emptyDoc(), current: currentOf() });
    }
  });

  it("after a first consent that ended a session left over, and after an expired consent with one", async () => {
    const until = "2026-04-01T00:00:00.000Z";
    const first = await world({
      doc: { ...emptyDoc(), toEnd: [{ sessionId: "S-0", validUntil: until }] },
      open: { "S-0": until },
    });
    const ran = await give(first, FIRST);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-0", "GET S-1"]);

    const expired = await renewalWorld({
      doc: { current: { ...currentOf(), validUntil: until }, toEnd: [S0] },
      open: { "S-0": S0.validUntil },
    });
    const later = await give(expired, RENEW);
    expect(later.code).toBe(0);
    expect(later.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-0", "GET S-2"]);
  });

  it("once, when one old session was ended and another one was not, in either order", async () => {
    for (const failing of ["S-0", "S-1"]) {
      const w = await withLeftOver();
      w.agg.on.end = (id) => (id === failing ? reply(500) : undefined);
      const ran = await give(w, RENEW);
      expect(ran.code).toBe(2);
      expect(ran.calls.slice(2)).toEqual(["DELETE S-0", "DELETE S-1", "GET S-2"]);
      expect(ran.said).toEqual([endingFailed("server-error 500")]);
      expect(ran.doc.toEnd.map(({ sessionId }) => sessionId)).toEqual([failing]);
    }
  });

  it("also when the change after the ending fails: the aggregator did end the session", async () => {
    const w = await renewalWorld();
    w.agg.on.end = () => {
      failSaves(w.setup);
      return undefined;
    };
    const ran = await give(w, RENEW);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1", "GET S-2"]);
    expect(ran.said).toEqual([NOT_SAVED]);
    expect(ran.doc).toMatchObject({ current: { sessionId: "S-2" }, toEnd: [S1] });
  });

  it("also after a stop signal that came after the last answer", async () => {
    const w = await renewalWorld();
    w.agg.on.end = () => {
      w.signal.stopped = true;
      return undefined;
    };
    const ran = await give(w, RENEW);
    expect(ran.code).toBe(0);
    expect(ran.calls.at(-1)).toBe("GET S-2");
  });

  it("before the summary, with one line of the log", async () => {
    const { timeline, err } = await give(await renewalWorld(), RENEW);
    const check = timeline.indexOf("call GET");
    expect(check).toBeGreaterThan(timeline.indexOf("call DELETE"));
    expect(check).toBeLessThan(timeline.indexOf(`out ${BANK}: usable until ${END_2_SHOWN}`));
    expect(err.at(-1)).toBe("call session-status, status 200, attempt 1");
  });
});

describe("CC11 what the check finds", () => {
  const found: readonly (readonly [string, Reply, string])[] = [
    ["a status that is not active", statusReply("EXPIRED", END_2), NOT_ACTIVE],
    ["a session error code", reply(400, { error: "GONE_A" }), NOT_ACTIVE],
    ["another session error code", reply(404, { error: "GONE_B" }), NOT_ACTIVE],
    ["another 4xx", reply(404, { error: "OTHER" }), checkFailed("client-error 404")],
    ["429", reply(429), checkFailed("rate-limited")],
    ["a body that is not JSON", reply(200, "no JSON"), checkFailed("invalid-response")],
    ["an answer without a status", reply(200, {}), checkFailed("invalid-response")],
  ];
  /** The document when the check was sent, and the run. */
  async function checking(answer: Reply) {
    const w = await renewalWorld();
    let before: StoredDoc | null = null;
    w.agg.on.check = () => {
      before = stored(w.setup).doc;
      return answer;
    };
    return { ran: await give(w, RENEW), before: () => before };
  }

  for (const [name, answer, line] of found)
    it(`${name}: ${line}, exit 2, and the stored document stays as it was`, async () => {
      const { ran, before } = await checking(answer);
      expect(ran.code).toBe(2);
      expect(ran.calls.slice(2)).toEqual(["DELETE S-1", "GET S-2"]);
      expect(ran.said).toEqual([line]);
      expect(ran.out).toContain(`${BANK}: usable until ${END_2_SHOWN}`);
      expect(ran.doc).toEqual(before());
      expect(ran.doc).toMatchObject({ current: { sessionId: "S-2" }, toEnd: [], mayBeOpen: [] });
    });

  it("a 5xx or a network failure is sent again by the adapter, then reported with its kind", async () => {
    for (const [answer, kind, status] of [
      [reply(503), "server-error 503", "503"],
      [NETWORK, "network", "-"],
    ] as const) {
      const { ran, before } = await checking(answer);
      expect(ran.code).toBe(2);
      expect(ran.calls.slice(2)).toEqual(["DELETE S-1", "GET S-2", "GET S-2", "GET S-2"]);
      expect(ran.said).toEqual([checkFailed(kind)]);
      expect(ran.err.slice(-4, -1)).toEqual(
        [1, 2, 3].map((n) => `call session-status, status ${status}, attempt ${String(n)}`),
      );
      expect(ran.doc).toEqual(before());
    }
  });

  it("a check that works at the second attempt gives exit 0", async () => {
    const w = await renewalWorld();
    let sent = 0;
    w.agg.on.check = () => (++sent === 1 ? reply(500) : undefined);
    const ran = await give(w, RENEW);
    expect(ran.code).toBe(0);
    expect(ran.calls.slice(3)).toEqual(["GET S-2", "GET S-2"]);
    expect(ran.said).toEqual([]);
  });

  it("an exception during the check: unexpected error, exit 2, no summary, and the new consent stays", async () => {
    const w = await renewalWorld();
    w.agg.on.check = boom;
    const ran = await give(w, RENEW);
    expect(ran.code).toBe(2);
    expect(ran.said).toEqual([UNEXPECTED]);
    expect(ran.out).toHaveLength(3);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1", "GET S-2"]);
    expect(ran.doc).toMatchObject({ current: { sessionId: "S-2" }, toEnd: [], mayBeOpen: [] });
  });
});

describe("CC28 failures", () => {
  it("the save and the DELETE of step 6 both fail: both are reported, the entry of step 4 stays, exit 2", async () => {
    for (const [answer, kind] of [
      [reply(500), "server-error 500"],
      [NETWORK, "network"],
      [reply(404), "client-error 404"],
    ] as const)
      for (const [w, id, end, shown, current] of [
        [await world(), "S-1", END, END_SHOWN, null],
        [await renewalWorld(), "S-2", END_2, END_2_SHOWN, currentOf()],
      ] as const) {
        w.agg.on.exchange = () => {
          failSaves(w.setup);
          return undefined;
        };
        w.agg.on.end = () => answer;
        const ran = await give(w, [good]);
        expect(ran.code).toBe(2);
        expect(ran.calls).toEqual(["POST /auth", "POST /sessions", `DELETE ${id}`]);
        expect(ran.said).toEqual([
          NOT_SAVED,
          endingFailed(kind),
          mayBeOpenLine(shown),
          NOT_CHANGED,
        ]);
        expect(ran.doc).toEqual({ current, toEnd: [], mayBeOpen: [end] });
      }
  });

  it("an exception from http during POST /auth: unexpected error, exit 2, and no row is changed", async () => {
    for (const w of [await world(), await renewalWorld(), await withLeftOver()]) {
      const before = stored(w.setup);
      w.agg.on.auth = boom;
      const ran = await give(w, []);
      expect(ran.code).toBe(2);
      expect(ran.said).toEqual([UNEXPECTED]);
      expect(ran.out).toEqual([]);
      expect(ran.calls).toEqual(["POST /auth"]);
      expect(stored(w.setup)).toEqual(before);
    }
  });

  it("an account in another currency with the uid of an earlier one counts once, as one without an id", async () => {
    const again = account("u1", "EURO", "5555", "m5", "EUR");
    const w = await world({ sessions: [{ ...SESSION_1, accounts: [U1, again, U2] }] });
    const ran = await give(w, FIRST);
    expect(ran.code).toBe(0);
    expect(ran.said).toEqual([`${BANK}: 1 accounts without an id`]);
  });
});

describe("CC10 a stop signal during a renewal", () => {
  it("during the exchange and during a question: the new session is ended, and the earlier consent stays", async () => {
    const stop = (w: World) => (): undefined => {
      w.signal.stopped = true;
    };
    for (const prepare of [
      (w: World): Answer[] => {
        w.agg.on.exchange = stop(w);
        return [good];
      },
      (w: World): Answer[] => [good, doing(stop(w), "")],
      (w: World): Answer[] => [good, "", "", doing(stop(w), "y")],
    ]) {
      const w = await renewalWorld();
      const ran = await give(w, prepare(w));
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-2"]);
      expect(ran.said).toEqual([`${BANK}: not linked: stopped`, NOT_CHANGED]);
      expect(ran.doc).toEqual({ ...emptyDoc(), current: currentOf() });
    }
  });
});
