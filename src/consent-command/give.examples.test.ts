// T074 consent command: a first `give` (src/consent-command/SPEC.md § Give and renew, § Synthetic examples ›
// The command; acceptance criteria CC4 and CC21 for G1, G5, G6 and G8 to G12). The real adapter runs on a fake
// aggregator (tests/helpers/consent-give.ts). `give` of that helper also checks after every run that no
// session was open that the store did not cover, and that every line has a form of the SPEC and no secret.
import { verify } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  ADDRESS,
  allowSaves,
  APP_ID,
  BANK,
  CODE,
  doing,
  END,
  END_SHOWN,
  failSaves,
  give,
  good,
  mayBeOpenLine,
  NOT_CHANGED,
  OPEN_THIS,
  profileIn,
  PUBLIC_KEY,
  REDIRECT,
  refused,
  SESSION_1,
  TIMEOUT,
  U1,
  U2,
  withStore,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
import { readBankConsent } from "./index.js";

afterEach(removeTempDirs);

const NO_CONSENT = [
  `${BANK}: no consent`,
  `${BANK}: acc-003 not linked`,
  `${BANK}: acc-004 not linked`,
];
const bodyOf = (w: World, i: number): unknown => JSON.parse(w.agg.requests[i]?.body ?? "null");

describe("CC21 G1 first consent", () => {
  it("asks, links both accounts and stores the consent, also when there is no store file yet", async () => {
    const w = await world({ doc: false });
    const ran = await give(w, [good, "1", "1", "y"]);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions"]);
    expect(ran.out).toEqual([
      OPEN_THIS,
      ADDRESS,
      `${BANK}: usable until ${END_SHOWN}`,
      `${BANK}: acc-003 linked`,
      `${BANK}: acc-004 linked`,
    ]);
    expect(ran.err).toEqual([
      "call start-authorization, status 200, attempt 1",
      "call complete-authorization, status 200, attempt 1",
    ]);
    expect(ran.doc).toEqual({
      current: {
        id: expect.stringMatching(/^[0-9a-f]{32}$/) as string,
        sessionId: "S-1",
        validUntil: END,
        links: [
          { accountId: "acc-003", uid: "u1", matchKey: "m1" },
          { accountId: "acc-004", uid: "u2", matchKey: "m2" },
        ],
      },
      toEnd: [],
      mayBeOpen: [],
    });
    expect([...w.agg.open.keys()]).toEqual(["S-1"]);
  });

  it("readBankConsent then gives the new consent and its links", async () => {
    const w = await world();
    const ran = await give(w, [good, "1", "1", "y"]);
    const read = await withStore(w.setup, (store) =>
      readBankConsent(store.consents, BANK, ["acc-003", "acc-004"]),
    );
    expect(read).toEqual({
      ok: true,
      value: {
        consent: { id: ran.doc.current?.id, validUntil: new Date(END) },
        links: [
          { accountId: "acc-003", uid: "u1" },
          { accountId: "acc-004", uid: "u2" },
        ],
      },
    });
  });
});

describe("CC21 G5 to G12", () => {
  it("G5 the save of step 6 gives storage: the session is ended at once, and nothing is left in the store", async () => {
    const w = await world();
    w.agg.on.exchange = () => {
      failSaves(w.setup);
      return undefined;
    };
    w.agg.on.end = () => {
      allowSaves(w.setup);
      return undefined;
    };
    const ran = await give(w, [good]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
    expect(ran.said).toEqual([`${BANK}: not saved: storage`, NOT_CHANGED]);
    expect(ran.doc).toEqual(emptyDoc());
    expect(w.agg.open.size).toBe(0);
  });

  it("G6 the exchange gives a time-out: a session may be open until the end that was asked for", async () => {
    const w = await world();
    w.agg.on.exchange = () => {
      w.agg.openNext();
      return TIMEOUT;
    };
    const ran = await give(w, [good]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions"]);
    expect(ran.said).toEqual([
      `${BANK}: exchange failed: network`,
      mayBeOpenLine(END_SHOWN),
      NOT_CHANGED,
    ]);
    expect(ran.out.slice(2)).toEqual([...NO_CONSENT, mayBeOpenLine(END_SHOWN)]);
    expect(ran.doc).toEqual({ ...emptyDoc(), mayBeOpen: [END] });
  });

  it("G8 not approved: exit 2 after POST /auth, and nothing is stored", async () => {
    const w = await world();
    const ran = await give(w, [refused]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth"]);
    expect(ran.said).toEqual(["the pasted text is not usable: not-approved", NOT_CHANGED]);
    expect(ran.out.slice(2)).toEqual(NO_CONSENT);
    expect(ran.doc).toEqual(emptyDoc());
  });

  it("G9 left over: the session of an earlier try is ended, and the expired entry is dropped", async () => {
    const until = "2026-04-01T00:00:00.000Z";
    const w = await world({
      doc: {
        current: null,
        toEnd: [{ sessionId: "S-0", validUntil: until }],
        mayBeOpen: ["2026-02-01T00:00:00.000Z"],
      },
      open: { "S-0": until },
    });
    const ran = await give(w, [refused]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth", "DELETE S-0"]);
    expect(ran.out.slice(2)).toEqual(NO_CONSENT);
    expect(ran.doc).toEqual(emptyDoc());
    expect(w.agg.open.size).toBe(0);
  });

  it("G10 three unusable texts: one line for each rule, then the end, and nothing is stored", async () => {
    const w = await world();
    const ran = await give(w, [
      "x",
      `${REDIRECT}?state=other&code=c`,
      ({ state }) => `${REDIRECT}?state=${state}`,
    ]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth"]);
    expect(ran.said).toEqual([
      "the pasted text is not usable: wrong-address",
      "the pasted text is not usable: other-attempt",
      "the pasted text is not usable: no-code",
      NOT_CHANGED,
    ]);
    expect(ran.doc).toEqual(emptyDoc());
  });

  it("G11 every account is skipped: not linked, and the new session is ended", async () => {
    const w = await world();
    const ran = await give(w, [good, "s", "s"]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
    expect(ran.said).toEqual([`${BANK}: not linked: not-linked`, NOT_CHANGED]);
    expect(ran.doc).toEqual(emptyDoc());
    expect(w.agg.open.size).toBe(0);
  });

  it("G12 accounts left out: another currency and a repeated uid are counted, and leave gaps in the numbers", async () => {
    const accounts = [U1, account("u5", "EURO", "5555", "m5", "EUR"), U1, U2];
    const w = await world({ sessions: [{ id: "S-1", accounts }] });
    const ran = await give(w, [good, "1", "1", "y"]);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions"]);
    expect(ran.said).toEqual([
      `${BANK}: 1 accounts in another currency`,
      `${BANK}: 1 accounts without an id`,
    ]);
    expect(ran.prompts.slice(1, 3).map((p) => p.split("\n")[0])).toEqual([
      "account 1: CARD …1111",
      "account 4: SAVINGS …2222",
    ]);
    expect(ran.doc.current?.links).toEqual([
      { accountId: "acc-003", uid: "u1", matchKey: "m1" },
      { accountId: "acc-004", uid: "u2", matchKey: "m2" },
    ]);
  });
});

describe("CC4 the requests of a first give", () => {
  it("POST /auth and POST /sessions have the bodies of the adapter SPEC, signed with the bank's credentials", async () => {
    const w = await world();
    await give(w, [good, "1", "1", "y"]);
    const state = Buffer.from(w.random[0] ?? []).toString("base64url");
    expect(bodyOf(w, 0)).toEqual({
      access: { valid_until: END },
      aspsp: { name: "Example Bank B", country: "NO" },
      state,
      redirect_url: REDIRECT,
      psu_type: "personal",
    });
    expect(bodyOf(w, 1)).toEqual({ code: CODE });
    expect(w.agg.requests.map((r) => r.url)).toEqual([
      "https://aggregator.example/auth",
      "https://aggregator.example/sessions",
    ]);
    for (const { headers } of w.agg.requests) {
      const [head = "", claims = "", signature = ""] = (headers.authorization ?? "")
        .replace("Bearer ", "")
        .split(".");
      expect(JSON.parse(Buffer.from(head, "base64url").toString())).toMatchObject({ kid: APP_ID });
      const signed = Buffer.from(`${head}.${claims}`);
      expect(verify("sha256", signed, PUBLIC_KEY, Buffer.from(signature, "base64url"))).toBe(true);
    }
  });

  it("the end comes from consent_days of the profile: 10 days, and 100 days at the maximum of the facts", async () => {
    for (const [days, end] of [
      [10, "2026-03-11T10:00:00.000Z"],
      [100, "2026-06-09T10:00:00.000Z"],
    ] as const) {
      const w = await world({ config: (doc) => (profileIn(doc).consent_days = days) });
      const ran = await give(w, [good, "1", "1", "y"]);
      expect(ran.code).toBe(0);
      expect(bodyOf(w, 0)).toMatchObject({ access: { valid_until: end } });
      expect(ran.doc.current?.validUntil).toBe(end);
    }
  });

  it("the end is counted from the start of the command, and the same end is noted before the exchange", async () => {
    const w = await world();
    const later = doing(() => {
      w.clock.at = "2026-03-01T11:30:00.000Z";
    }, good);
    w.agg.on.exchange = () => TIMEOUT;
    const ran = await give(w, [later]);
    expect(bodyOf(w, 0)).toMatchObject({ access: { valid_until: END } });
    expect(ran.doc.mayBeOpen).toEqual([END]);
  });

  it("the stored end is that of the aggregator's answer, as an instant, also when it is earlier and written differently", async () => {
    const w = await world({
      sessions: [{ ...SESSION_1, end: "2026-05-01T12:00:00.000000+02:00" }],
    });
    const ran = await give(w, [good, "1", "1", "y"]);
    expect(ran.code).toBe(0);
    expect(ran.doc.current?.validUntil).toBe("2026-05-01T10:00:00.000Z");
    expect(ran.out).toContain(`${BANK}: usable until 2026-05-01 12:00`);
  });

  it("state is the base64url text of 32 random bytes, 43 characters, and the id is the hex text of 16", async () => {
    const w = await world();
    const ran = await give(w, [good, "1", "1", "y"]);
    expect(w.random.map((bytes) => bytes.length)).toEqual([32, 16]);
    const state = w.agg.attempts[0]?.state ?? "";
    expect(state).toHaveLength(43);
    expect(state).toBe(Buffer.from(w.random[0] ?? []).toString("base64url"));
    expect(ran.doc.current?.id).toBe(Buffer.from(w.random[1] ?? []).toString("hex"));
  });

  it("two runs on two empty stores use different states and ids", async () => {
    const states: (string | undefined)[] = [];
    const ids: (string | undefined)[] = [];
    for (let i = 0; i < 2; i += 1) {
      const w = await world();
      const ran = await give(w, [good, "1", "1", "y"]);
      states.push(w.agg.attempts[0]?.state);
      ids.push(ran.doc.current?.id);
    }
    expect(new Set(states).size).toBe(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("times are shown in sync.timezone, cut to the minute, with 00 for midnight", async () => {
    for (const [timezone, end, shown] of [
      ["Europe/Oslo", "2026-05-20T22:00:59.999Z", "2026-05-21 00:00"],
      ["Europe/Oslo", "2026-03-20T11:59:59.999Z", "2026-03-20 12:59"],
      ["America/New_York", "2026-05-20T02:05:00.000Z", "2026-05-19 22:05"],
      ["UTC", "2026-05-20T09:08:07.000Z", "2026-05-20 09:08"],
    ] as const) {
      const w = await world({
        sessions: [{ ...SESSION_1, end }],
        config: (doc) => {
          (doc.sync as Record<string, unknown>).timezone = timezone;
        },
      });
      const ran = await give(w, [good, "1", "1", "y"]);
      expect(ran.out).toContain(`${BANK}: usable until ${shown}`);
    }
  });
});
