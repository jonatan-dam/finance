// T074 consent command: what is stored at each step, errors of the exchange, and the ending of sessions
// (src/consent-command/SPEC.md § Give and renew steps 4 to 9, § Ending sessions; acceptance criteria CC9 and
// CC10). `give` of the helper checks around every question and request, and at the end, that the store covers
// every session that is open at the fake aggregator.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc, type StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  allowSaves,
  type Answer,
  BANK,
  doing,
  END,
  END_SHOWN,
  failSaves,
  give,
  good,
  mayBeOpenLine,
  NETWORK,
  NOT_CHANGED,
  type Ran,
  refused,
  type Reply,
  reply,
  SESSION_1,
  STOPPED_BEFORE,
  stored,
  TIMEOUT,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

const S1 = { sessionId: "S-1", validUntil: END };
const UNTIL = "2026-04-01T00:00:00.000Z";
const NOT_SAVED = `${BANK}: not saved: storage`;

/** The new session was ended with a request, nothing is stored, and the exit code is 2. */
function expectEnded(ran: Ran, w: World): void {
  expect(ran.code).toBe(2);
  expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
  expect(ran.said.at(-1)).toBe(NOT_CHANGED);
  expect(ran.doc).toEqual(emptyDoc());
  expect(w.agg.open.size).toBe(0);
}

describe("CC9 and CC10 the store before and after each step", () => {
  it("mayBeOpen before the exchange, toEnd before the first question, current after the last one", async () => {
    const w = await world();
    const seen: Record<string, StoredDoc> = {};
    const note = (name: string) => () => {
      seen[name] = stored(w.setup).doc;
    };
    w.agg.on.exchange = () => {
      note("exchange")();
      return undefined;
    };
    const ran = await give(w, [
      doing(note("paste"), good),
      doing(note("question"), "1"),
      "1",
      doing(note("overview"), "y"),
    ]);
    expect(ran.code).toBe(0);
    expect(seen).toEqual({
      paste: emptyDoc(),
      exchange: { ...emptyDoc(), mayBeOpen: [END] },
      question: { ...emptyDoc(), toEnd: [S1] },
      overview: { ...emptyDoc(), toEnd: [S1] },
    });
    expect(ran.doc.current?.sessionId).toBe("S-1");
  });
});

describe("CC9 errors of the exchange", () => {
  const errors: readonly (readonly [string, Reply, "none" | "may be open"])[] = [
    ["client-error 400", reply(400, { error: "OTHER" }), "none"],
    ["client-error 499", reply(499), "none"],
    ["rate-limited", reply(429), "none"],
    ["rate-limited", reply(403, { error: "LIMIT_A" }), "none"],
    ["consent-expired", reply(400, { error: "GONE_A" }), "none"],
    ["consent-expired", reply(401, { error: "GONE_B" }), "none"],
    ["client-error 302", reply(302), "may be open"],
    ["server-error 500", reply(500, { error: "GONE_A" }), "may be open"],
    ["server-error 503", reply(503), "may be open"],
    ["network", TIMEOUT, "may be open"],
    ["network", NETWORK, "may be open"],
    ["invalid-response", reply(200, "not json"), "may be open"],
    ["invalid-response", reply(200, { access: { valid_until: END }, accounts: [] }), "may be open"],
    ["invalid-response", reply(200, { session_id: "S-1", accounts: [] }), "may be open"],
  ];
  for (const [i, [kind, answer, session]] of errors.entries())
    it(`${String(i + 1)}: ${kind}, a session: ${session}`, async () => {
      const w = await world();
      w.agg.on.exchange = () => {
        if (session === "may be open") w.agg.openNext();
        return answer;
      };
      const ran = await give(w, [good]);
      const open = session === "may be open";
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth", "POST /sessions"]);
      expect(ran.said).toEqual([
        `${BANK}: exchange failed: ${kind}`,
        ...(open ? [mayBeOpenLine(END_SHOWN)] : []),
        NOT_CHANGED,
      ]);
      expect(ran.doc).toEqual({ ...emptyDoc(), mayBeOpen: open ? [END] : [] });
      expect(ran.out.includes(mayBeOpenLine(END_SHOWN))).toBe(open);
    });

  it("when the change that removes the entry fails, the command reports not saved, and the entry stays", async () => {
    const w = await world();
    w.agg.on.exchange = () => {
      failSaves(w.setup);
      return reply(400);
    };
    const ran = await give(w, [good]);
    expect(ran.code).toBe(2);
    expect(ran.said).toContain(NOT_SAVED);
    expect(ran.doc.mayBeOpen).toEqual([END]);
  });

  it("a kept entry is shown until its time, not from that time on, and the next change drops it", async () => {
    const w = await world({ doc: { ...emptyDoc(), mayBeOpen: [UNTIL] } });
    const line = mayBeOpenLine("2026-04-01 02:00");
    w.clock.at = "2026-03-31T23:59:59.999Z";
    expect((await give(w, [refused])).out).toContain(line);
    w.clock.at = UNTIL;
    const ran = await give(w, [refused]);
    expect(ran.out.filter((l) => l.includes("may be open"))).toEqual([]);
    const last = await give(w, [good, "1", "1", "y"]);
    expect(last.code).toBe(0);
    expect(last.doc.mayBeOpen).toEqual([]);
  });

  it("of several entries the latest one is shown, whatever their order", async () => {
    const mayBeOpen = [UNTIL, "2026-04-03T00:00:00.000Z", "2026-04-02T00:00:00.000Z"];
    const w = await world({ doc: { ...emptyDoc(), mayBeOpen } });
    const ran = await give(w, [refused]);
    expect(ran.out.filter((l) => l.includes("may be open"))).toEqual([
      mayBeOpenLine("2026-04-03 02:00"),
    ]);
  });

  it("an entry that was there already with the same instant is kept when the new one is removed", async () => {
    const w = await world({ doc: { ...emptyDoc(), mayBeOpen: [END] } });
    const ran = await give(w, [good, "1", "1", "y"]);
    expect(ran.code).toBe(0);
    expect(ran.doc.mayBeOpen).toEqual([END]);
  });
});

describe("CC10 a save that fails", () => {
  it("in step 4: nothing is exchanged", async () => {
    const w = await world();
    const ran = await give(w, [
      doing(() => {
        failSaves(w.setup);
      }, good),
    ]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth"]);
    expect(ran.said).toEqual([NOT_SAVED, NOT_CHANGED]);
    expect(ran.doc).toEqual(emptyDoc());
  });

  /** The save of step 6 fails, and saves work again from the request that ends the session. */
  const failingStep6 = (w: World, answer: Reply | undefined, again = true): void => {
    w.agg.on.exchange = () => {
      failSaves(w.setup);
      return undefined;
    };
    w.agg.on.end = () => {
      if (again) allowSaves(w.setup);
      return answer;
    };
  };

  it("in step 6: a session that the aggregator says has ended counts as ended, and the entry is removed", async () => {
    const w = await world();
    w.agg.on.exchange = () => {
      failSaves(w.setup);
      return undefined;
    };
    w.agg.on.end = (id) => {
      allowSaves(w.setup);
      w.agg.open.delete(id);
      return undefined;
    };
    const ran = await give(w, [good]);
    expectEnded(ran, w);
    expect(ran.said).toEqual([NOT_SAVED, NOT_CHANGED]);
  });

  it("in step 6, and the session cannot be ended: the entry stays, with the end that was asked for", async () => {
    for (const answer of [reply(500), NETWORK, reply(404)]) {
      const w = await world({ sessions: [{ ...SESSION_1, end: UNTIL }] });
      failingStep6(w, answer);
      const ran = await give(w, [good]);
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
      expect(ran.said[0]).toBe(NOT_SAVED);
      expect(ran.said).toContain(mayBeOpenLine(END_SHOWN));
      expect(ran.said.at(-1)).toBe(NOT_CHANGED);
      expect(ran.doc).toEqual({ ...emptyDoc(), mayBeOpen: [END] });
    }
  });

  it("in step 6 and every later save: the session is ended, the entry stays, exit 2", async () => {
    const w = await world();
    failingStep6(w, undefined, false);
    const ran = await give(w, [good]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
    expect(ran.doc).toEqual({ ...emptyDoc(), mayBeOpen: [END] });
    expect(w.agg.open.size).toBe(0);
  });

  it("in step 8: the new session is ended", async () => {
    const w = await world();
    w.agg.on.end = () => {
      allowSaves(w.setup);
      return undefined;
    };
    const last = doing(() => {
      failSaves(w.setup);
    }, "y");
    const ran = await give(w, [good, "1", "1", last]);
    expectEnded(ran, w);
    expect(ran.said).toEqual([NOT_SAVED, NOT_CHANGED]);
  });

  it("in step 8 and after it: the session is ended, but it is still to be ended in the store", async () => {
    const w = await world();
    const last = doing(() => {
      failSaves(w.setup);
    }, "y");
    const ran = await give(w, [good, "1", "1", last]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
    expect(ran.out).toContain(`${BANK}: sessions still to be ended: 1`);
    expect(ran.doc).toEqual({ ...emptyDoc(), toEnd: [S1] });
  });
});

describe("CC10 null from ask and a stop signal", () => {
  const before: readonly (readonly [string, readonly Answer[]])[] = [
    ["the first question", [good]],
    ["the second question", [good, "1"]],
    ["the overview", [good, "1", "1"]],
    ["the first question after n", [good, "1", "1", "n"]],
  ];
  for (const [name, answers] of before) {
    it(`null at ${name}: not linked: stopped, and the session is ended`, async () => {
      const w = await world();
      const ran = await give(w, [...answers, null]);
      expectEnded(ran, w);
      expect(ran.said).toEqual([`${BANK}: not linked: stopped`, NOT_CHANGED]);
    });

    it(`a stop signal during ${name} counts as null, whatever the answer is`, async () => {
      for (const answer of ["1", "y", "s"]) {
        const w = await world();
        const stop = doing(() => {
          w.signal.stopped = true;
        }, answer);
        const ran = await give(w, [...answers, stop]);
        expectEnded(ran, w);
        expect(ran.said).toEqual([`${BANK}: not linked: stopped`, NOT_CHANGED]);
      }
    });
  }

  it("a stop signal during the exchange: it is finished, no question is asked, and the session is ended", async () => {
    const w = await world();
    w.agg.on.exchange = () => {
      w.signal.stopped = true;
      return undefined;
    };
    const ran = await give(w, [good]);
    expectEnded(ran, w);
    expect(ran.said).toEqual([`${BANK}: not linked: stopped`, NOT_CHANGED]);
  });

  it("a stop signal during the paste: no POST /sessions, exit 2 and nothing stored", async () => {
    const w = await world();
    const stop = doing(() => {
      w.signal.stopped = true;
    }, good);
    const ran = await give(w, [stop]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth"]);
    expect(ran.said).toEqual([STOPPED_BEFORE, NOT_CHANGED]);
    expect(ran.doc).toEqual(emptyDoc());
  });

  it("a stop signal during POST /auth: the paste is not asked for", async () => {
    const w = await world();
    w.agg.on.auth = () => {
      w.signal.stopped = true;
      return undefined;
    };
    const ran = await give(w, []);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth"]);
    expect(ran.said).toEqual([STOPPED_BEFORE, NOT_CHANGED]);
  });

  it("a stop signal during the change of step 4: the entry is removed again, and nothing is exchanged", async () => {
    const w = await world();
    const paste = doing(() => {
      // The next now() is read by the change, between its load and its save.
      w.beforeNow = () => {
        w.signal.stopped = true;
      };
    }, good);
    const ran = await give(w, [paste]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth"]);
    expect(ran.said).toEqual([STOPPED_BEFORE, NOT_CHANGED]);
    expect(ran.doc).toEqual(emptyDoc());
    // The note was saved and removed: two changes.
    expect(stored(w.setup).revision).toBe(2);
  });

  it("a stop signal after the last answer changes nothing: the consent is saved, exit 0", async () => {
    const w = await world();
    const last = doing(() => {
      w.beforeNow = () => {
        w.signal.stopped = true;
      };
    }, "y");
    const ran = await give(w, [good, "1", "1", last]);
    expect(w.signal.stopped).toBe(true);
    expect(ran.code).toBe(0);
    expect(ran.said).toEqual([]);
    expect(ran.doc.current?.sessionId).toBe("S-1");
  });
});

describe("CC10 the sessions of earlier tries are ended at the end of every give", () => {
  const left = (...ids: string[]) => ids.map((sessionId) => ({ sessionId, validUntil: UNTIL }));
  const openOnes = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, UNTIL]));

  it("in order, each once; an error is reported with its kind, and the next one is still ended", async () => {
    const w = await world({
      doc: { ...emptyDoc(), toEnd: left("S-7", "S-8", "S-9") },
      open: openOnes("S-7", "S-8", "S-9"),
    });
    w.agg.on.end = (id) => (id === "S-7" ? reply(500) : id === "S-8" ? TIMEOUT : undefined);
    const ran = await give(w, [good, "1", "1", "y"]);
    expect(ran.calls).toEqual([
      "POST /auth",
      "POST /sessions",
      "DELETE S-7",
      "DELETE S-8",
      "DELETE S-9",
      // Step 10: a session was ended with a request.
      "GET S-1",
    ]);
    // The new consent is in use, but something is left to do.
    expect(ran.code).toBe(2);
    expect(ran.doc.current?.sessionId).toBe("S-1");
    expect(ran.doc.toEnd).toEqual(left("S-7", "S-8"));
    expect(ran.said).toEqual([
      `${BANK}: ending a session failed: server-error 500`,
      `${BANK}: ending a session failed: network`,
    ]);
    expect(ran.out).toContain(`${BANK}: sessions still to be ended: 2`);
  });

  it("a session error code counts as ended; another 4xx does not", async () => {
    const w = await world({
      doc: { ...emptyDoc(), toEnd: left("S-7", "S-8") },
      open: openOnes("S-8"),
    });
    w.agg.on.end = (id) => (id === "S-8" ? reply(404, { error: "OTHER" }) : undefined);
    const ran = await give(w, [refused]);
    expect(ran.code).toBe(2);
    expect(ran.doc.toEnd).toEqual(left("S-8"));
    expect(ran.said).toContain(`${BANK}: ending a session failed: client-error 404`);
  });

  it("a session whose end is not after now is dropped without a request, one millisecond later is not", async () => {
    const w = await world({
      doc: { ...emptyDoc(), toEnd: left("S-7") },
      open: openOnes("S-7"),
    });
    w.clock.at = "2026-03-31T23:59:59.999Z";
    w.agg.on.end = () => reply(500);
    expect((await give(w, [refused])).calls).toEqual(["POST /auth", "DELETE S-7"]);
    w.clock.at = UNTIL;
    const ran = await give(w, [refused]);
    expect(ran.calls).toEqual(["POST /auth"]);
    expect(ran.out.filter((l) => l.includes("still to be ended"))).toEqual([]);
    expect(ran.doc).toEqual(emptyDoc());
  });

  it("they are also ended after a start that failed and after a stop", async () => {
    for (const prepare of [
      (w: World) => (w.agg.on.auth = () => reply(500)),
      (w: World) =>
        (w.agg.on.auth = () => {
          w.signal.stopped = true;
          return undefined;
        }),
    ]) {
      const w = await world({ doc: { ...emptyDoc(), toEnd: left("S-7") }, open: openOnes("S-7") });
      prepare(w);
      const ran = await give(w, []);
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth", "DELETE S-7"]);
      expect(ran.doc).toEqual(emptyDoc());
    }
  });
});
