// T077 consent command: `status --check` (src/consent-command/SPEC.md § Status, "status --check"; acceptance
// criterion CC16, and CC21 for S4 to S6). For each bank on this route: end what is left over, ask about the consent
// in use, then show the bank. The order is read from `timeline`, which has requests and lines as they came.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, emptyDoc, type StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCOUNT_C,
  allowSaves,
  APP_ID,
  BANK,
  BANK_C,
  CREDENTIALS,
  CREDENTIALS_C,
  credentialsText,
  currentOf,
  damage,
  END,
  END_2_SHOWN,
  END_SHOWN,
  failSaves,
  give,
  good,
  mayBeOpenLine,
  NETWORK,
  putSecret,
  type Ran,
  RENEWAL_DAY,
  reply,
  type Reply,
  run,
  saveAsOther,
  SESSION_1,
  SESSION_2,
  statusReply,
  stored,
  withBankC,
  withoutRoute,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentRows } from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

const CHECK = ["status", "--check"];
const LINKED = [`${BANK}: acc-003 linked`, `${BANK}: acc-004 linked`];
const USED: StoredDoc = { ...emptyDoc(), current: currentOf() };
const USABLE = [`${BANK}: usable until ${END_SHOWN}`, ...LINKED];
const APRIL = "2026-04-01T00:00:00.000Z";
const OLD = "2020-01-01T00:00:00.000Z";
const ACTIVE = `${BANK}: checked, active until ${END_SHOWN}`;
const NOT_ACTIVE = `${BANK}: checked, not active`;

/** The consent of `bank-c`, with its own session. */
const usedC = (sessionId = "C-1", validUntil = APRIL): StoredDoc => ({
  ...emptyDoc(),
  current: {
    id: "c".repeat(32),
    sessionId,
    validUntil,
    links: [{ accountId: ACCOUNT_C, uid: "c1", matchKey: null }],
  },
});
const SHOWN_C = [`${BANK_C}: usable until 2026-04-01 02:00`, `${BANK_C}: ${ACCOUNT_C} linked`];

/** `bank-c` before `bank-b`, both with a usable consent, open sessions and credentials of their own. */
async function twoBanks(c: StoredDoc = usedC(), b: StoredDoc = USED): Promise<World> {
  const w = await world({
    config: withBankC("before"),
    doc: b,
    others: { [BANK_C]: c },
    open: { "C-1": APRIL, ...(b.current === null ? {} : { "S-1": END }) },
  });
  putSecret(w.setup, CREDENTIALS_C, credentialsText("synthetic-app-2"));
  return w;
}

/** The application id that signed each request. */
const appIds = (w: World): string[] =>
  w.agg.requests.map((req) => {
    const token = Object.entries(req.headers).find(
      ([k]) => k.toLowerCase() === "authorization",
    )?.[1];
    const head = (token ?? "").replace(/^Bearer /, "").split(".")[0] ?? "";
    return (JSON.parse(Buffer.from(head, "base64url").toString("utf8")) as { kid: string }).kid;
  });

/** The requests and the lines on stdout, in the order they came. */
const inOrder = (ran: Ran): string[] =>
  ran.timeline.filter((entry) => entry.startsWith("call ") || entry.startsWith("out "));

describe("CC21 status --check", () => {
  it("S4: a consent that the bank has ended is not active, with exit code 0, and stays as it is stored", async () => {
    const w = await world({ sessions: [SESSION_1] });
    expect((await give(w, [good, "1", "1", "y"])).code).toBe(0);
    const before = stored(w.setup);
    w.agg.on.check = () => statusReply("REVOKED", END);
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["GET S-1"]);
    expect(ran.out).toEqual([...USABLE, NOT_ACTIVE]);
    expect(ran.said).toEqual([]);
    expect(stored(w.setup)).toEqual(before);
  });

  it("S5: a session left over is ended before the check, and no line about it is left", async () => {
    const w = await world({ sessions: [SESSION_1, SESSION_2] });
    await give(w, [good, "1", "1", "y"]);
    w.clock.at = RENEWAL_DAY;
    w.agg.on.end = () => reply(500);
    expect((await give(w, [good, "", "", "y"])).code).toBe(2);
    w.agg.on = {};
    w.clock.at = "2026-05-21T10:00:00.000Z";
    const { current } = stored(w.setup).doc;
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["DELETE S-1", "GET S-2"]);
    expect(ran.out).toEqual([
      `${BANK}: usable until ${END_2_SHOWN}`,
      ...LINKED,
      `${BANK}: checked, active until ${END_2_SHOWN}`,
    ]);
    expect(ran.said).toEqual([]);
    expect(ran.doc).toEqual({ ...emptyDoc(), current });
  });

  it("S6: a bank without its credentials gets check failed and its lines, and the next one is checked", async () => {
    const w = await twoBanks();
    rmSync(join(w.setup.secretsDir, CREDENTIALS_C));
    w.clock.at = "2026-03-02T10:00:00.000Z";
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["GET S-1"]);
    expect(ran.said).toEqual([`${BANK_C}: check failed: missing`]);
    expect(ran.out).toEqual([...SHOWN_C, ...USABLE, ACTIVE]);
    expect(ran.timeline[0]).toBe(`err ${BANK_C}: check failed: missing`);
  });
});

describe("CC16 the check of a usable consent", () => {
  it("one GET per bank, in config order, signed with that bank's credentials, and the line after its bank's lines", async () => {
    const w = await twoBanks();
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(inOrder(ran)).toEqual([
      "call GET",
      ...SHOWN_C.map((line) => `out ${line}`),
      `out ${BANK_C}: checked, active until 2026-04-01 02:00`,
      "call GET",
      ...[...USABLE, ACTIVE].map((line) => `out ${line}`),
    ]);
    expect(ran.calls).toEqual(["GET C-1", "GET S-1"]);
    expect(appIds(w)).toEqual(["synthetic-app-2", APP_ID]);
  });

  it("the end in the answer is shown, also when it differs, and the stored end does not change", async () => {
    const w = await world({ doc: USED, open: { "S-1": END } });
    w.agg.on.check = () => statusReply("AUTHORIZED", "2026-04-15T10:00:00.000Z");
    const before = consentRows(w.setup.storePath);
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([...USABLE, `${BANK}: checked, active until 2026-04-15 12:00`]);
    expect(consentRows(w.setup.storePath)).toEqual(before);
  });

  it("a session error code counts as not active, with exit code 0", async () => {
    const w = await world({ doc: USED });
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([...USABLE, NOT_ACTIVE]);
    expect(ran.said).toEqual([]);
    expect(ran.doc).toEqual(USED);
  });

  const errors: readonly (readonly [string, Reply])[] = [
    ["network", NETWORK],
    ["client-error 404", reply(404)],
    ["server-error 500", reply(500)],
    ["invalid-response", reply(200, "no JSON")],
  ];
  for (const [kind, answer] of errors)
    it(`${kind}: check failed with its kind, exit code 2, no checked line, and the next bank is checked`, async () => {
      const w = await twoBanks();
      w.agg.on.check = (id) => (id === "C-1" ? answer : undefined);
      const ran = await run(w, CHECK);
      expect(ran.code).toBe(2);
      expect(ran.said).toHaveLength(1);
      expect(ran.said[0]).toBe(`${BANK_C}: check failed: ${kind}`);
      expect(ran.out).toEqual([...SHOWN_C, ...USABLE, ACTIVE]);
      expect(ran.calls.at(-1)).toBe("GET S-1");
      expect(stored(w.setup, BANK_C).doc).toEqual(usedC());
    });

  it("a consent that ends now is not asked about; one that ends a millisecond later is", async () => {
    const w = await world({ doc: USED, open: { "S-1": END } });
    w.clock.at = "2026-05-30T09:59:59.999Z";
    expect((await run(w, CHECK)).calls).toEqual(["GET S-1"]);
    w.clock.at = END;
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual([]);
    expect(ran.out).toEqual([`${BANK}: expired on ${END_SHOWN}`, ...LINKED]);
  });
});

describe("CC16 ending what is left over", () => {
  const leftOver = [
    { sessionId: "S-7", validUntil: APRIL },
    { sessionId: "S-8", validUntil: OLD },
    { sessionId: "S-9", validUntil: APRIL },
  ];

  it("without a usable consent too: null or expired, in the order of toEnd, and an expired entry without a request", async () => {
    for (const current of [null, { ...currentOf(), validUntil: OLD }]) {
      const w = await world({
        doc: { current, toEnd: leftOver, mayBeOpen: [OLD, APRIL] },
        open: { "S-7": APRIL, "S-9": APRIL },
      });
      const ran = await run(w, CHECK);
      expect(ran.code).toBe(0);
      expect(ran.calls).toEqual(["DELETE S-7", "DELETE S-9"]);
      expect(ran.doc).toEqual({ current, toEnd: [], mayBeOpen: [APRIL] });
      expect(ran.out.at(-1)).toBe(mayBeOpenLine("2026-04-01 02:00"));
      expect(ran.out.some((line) => line.includes("still to be ended"))).toBe(false);
      expect(w.agg.open.size).toBe(0);
    }
  });

  it("for every bank on this route, and never for a bank that is not configured", async () => {
    const left = (sessionId: string): StoredDoc => ({
      ...emptyDoc(),
      toEnd: [{ sessionId, validUntil: APRIL }],
    });
    const w = await world({
      config: withBankC("before"),
      doc: left("S-7"),
      others: { [BANK_C]: left("C-7"), "bank-x": left("X-7") },
    });
    putSecret(w.setup, CREDENTIALS_C, credentialsText());
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["DELETE C-7", "DELETE S-7"]);
    expect(ran.out.at(-1)).toBe("bank-x: stored, but not in the config");
    expect(stored(w.setup, "bank-x").doc).toEqual(left("X-7"));
  });

  it("only expired entries: they are dropped without a request and without reading the credentials", async () => {
    const w = await world({ doc: { ...emptyDoc(), toEnd: leftOver.slice(1, 2) } });
    rmSync(join(w.setup.secretsDir, CREDENTIALS));
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual([]);
    expect(ran.said).toEqual([]);
    expect(ran.doc).toEqual(emptyDoc());
  });

  it("one that cannot be ended: reported, still shown, the next one is tried, the consent is checked, and exit code 2", async () => {
    const w = await world({
      doc: { ...USED, toEnd: leftOver },
      open: { "S-1": END, "S-7": APRIL, "S-9": APRIL },
    });
    w.agg.on.end = (id) => (id === "S-7" ? reply(500) : undefined);
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["DELETE S-7", "DELETE S-9", "GET S-1"]);
    expect(ran.said).toEqual([`${BANK}: ending a session failed: server-error 500`]);
    expect(ran.out).toEqual([...USABLE, `${BANK}: sessions still to be ended: 1`, ACTIVE]);
    expect(ran.doc).toEqual({ ...USED, toEnd: leftOver.slice(0, 1) });
  });

  it("a session that another process adds during the ending is still to be ended: exit code 2 without an error line", async () => {
    const added = { sessionId: "S-9", validUntil: APRIL };
    const w = await world({
      doc: { ...USED, toEnd: leftOver.slice(0, 1) },
      open: { "S-1": END, "S-7": APRIL },
    });
    w.agg.on.end = () => {
      saveAsOther(w.setup, (doc) => ({ ...doc, toEnd: [...doc.toEnd, added] }));
      return undefined;
    };
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(2);
    expect(ran.said).toEqual([]);
    expect(ran.out).toEqual([...USABLE, `${BANK}: sessions still to be ended: 1`, ACTIVE]);
    expect(ran.doc).toEqual({ ...USED, toEnd: [added] });
  });

  it("a session error code counts as ended", async () => {
    const w = await world({ doc: { ...USED, toEnd: leftOver.slice(0, 1) }, open: { "S-1": END } });
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.doc).toEqual(USED);
  });

  it("the change after the DELETE fails: not saved, exit code 2, and the entry stays", async () => {
    const doc = { ...USED, toEnd: leftOver.slice(0, 1) };
    const w = await world({ doc, open: { "S-1": END, "S-7": APRIL } });
    failSaves(w.setup);
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["DELETE S-7", "GET S-1"]);
    expect(ran.said).toEqual([`${BANK}: not saved: storage`]);
    expect(ran.out).toEqual([...USABLE, `${BANK}: sessions still to be ended: 1`, ACTIVE]);
    expect(ran.doc).toEqual(doc);
  });

  it("the check sees a consent that the ending has ended too", async () => {
    const w = await world({
      doc: { ...USED, toEnd: leftOver.slice(0, 1) },
      open: { "S-1": END, "S-7": APRIL },
    });
    w.agg.on.end = () => {
      w.agg.open.delete("S-1");
      return undefined;
    };
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([...USABLE, NOT_ACTIVE]);
  });
});

describe("CC16 the credentials of a bank", () => {
  it("are not read for a bank that needs no request: no consent, an expired one, or only mayBeOpen", async () => {
    for (const doc of [
      emptyDoc(),
      { ...emptyDoc(), mayBeOpen: [APRIL] },
      { ...emptyDoc(), current: { ...currentOf(), validUntil: OLD } },
    ]) {
      const w = await world({ doc });
      rmSync(join(w.setup.secretsDir, CREDENTIALS));
      const ran = await run(w, CHECK);
      expect(ran.code).toBe(0);
      expect(ran.calls).toEqual([]);
      expect(ran.said).toEqual([]);
    }
  });

  it("that cannot be used give one check failed line, no request and no change, also with a session left over", async () => {
    const doc: StoredDoc = {
      ...USED,
      toEnd: [
        { sessionId: "S-7", validUntil: APRIL },
        { sessionId: "S-8", validUntil: OLD },
      ],
    };
    for (const [text, kind] of [
      [null, "missing"],
      ["", "empty"],
      ["synthetic", "invalid-credentials"],
      [credentialsText("two words"), "invalid-credentials"],
    ] as const) {
      const w = await world({ doc, open: { "S-1": END, "S-7": APRIL } });
      if (text === null) rmSync(join(w.setup.secretsDir, CREDENTIALS));
      else putSecret(w.setup, CREDENTIALS, text);
      const before = consentRows(w.setup.storePath);
      const ran = await run(w, CHECK);
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual([]);
      expect(ran.said).toEqual([`${BANK}: check failed: ${kind}`]);
      expect(ran.out).toEqual([...USABLE, `${BANK}: sessions still to be ended: 1`]);
      expect(consentRows(w.setup.storePath)).toEqual(before);
    }
  });
});

describe("CC16 a stop signal after the start", () => {
  const STOPPED = "stopped by a signal";

  it("during the check of a bank: the check is finished, no further bank is, and all are shown", async () => {
    const w = await twoBanks();
    w.agg.on.check = () => {
      w.signal.stopped = true;
      return undefined;
    };
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["GET C-1"]);
    expect(ran.said).toEqual([STOPPED]);
    expect(ran.out).toEqual([
      ...SHOWN_C,
      `${BANK_C}: checked, active until 2026-04-01 02:00`,
      ...USABLE,
    ]);
  });

  it("a signal while a session is ended does not stop the check of the same bank", async () => {
    const w = await world({
      doc: { ...USED, toEnd: [{ sessionId: "S-7", validUntil: APRIL }] },
      open: { "S-1": END, "S-7": APRIL },
    });
    w.agg.on.end = () => {
      w.signal.stopped = true;
      return undefined;
    };
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["DELETE S-7", "GET S-1"]);
    expect(ran.said).toEqual([]);
  });

  it("is reported once when two banks are left out, before the first of them, and changes neither", async () => {
    const expired = { sessionId: "S-8", validUntil: OLD };
    const w = await twoBanks(
      { ...usedC(), toEnd: [{ ...expired, sessionId: "C-8" }] },
      {
        ...USED,
        toEnd: [expired],
      },
    );
    const before = consentRows(w.setup.storePath);
    let asked = 0;
    // False in step 8 of the start, true at the first bank.
    const ran = await run(w, CHECK, { stopped: () => (asked += 1) > 1 });
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual([]);
    expect(ran.said).toEqual([STOPPED]);
    expect(ran.timeline[0]).toBe(`err ${STOPPED}`);
    expect(ran.out).toEqual([...SHOWN_C, ...USABLE]);
    expect(consentRows(w.setup.storePath)).toEqual(before);
  });

  it("no line and exit code 0 when no bank that is left needs a request, and its expired entries stay", async () => {
    const left: StoredDoc = { ...emptyDoc(), toEnd: [{ sessionId: "S-8", validUntil: OLD }] };
    const w = await twoBanks(usedC(), left);
    w.agg.on.check = () => {
      w.signal.stopped = true;
      return undefined;
    };
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.said).toEqual([]);
    expect(ran.calls).toEqual(["GET C-1"]);
    expect(ran.out.at(-1)).toBe(`${BANK}: acc-004 not linked`);
    expect(ran.doc).toEqual(left);
  });
});

describe("CC16 other cases", () => {
  it("without a bank on this route it does the same as status, also when the facts file is missing", async () => {
    for (const doc of [undefined, USED]) {
      const w = await world({ config: withoutRoute, doc });
      rmSync(w.setup.factsPath);
      const plain = await run(w, ["status"]);
      const ran = await run(w, CHECK);
      expect(ran.code).toBe(0);
      expect(ran.out[0]).toBe("no bank uses the aggregator");
      expect(ran.timeline).toEqual(plain.timeline);
      expect(ran.out).toHaveLength(doc === undefined ? 1 : 2);
    }
  });

  it("a document that cannot be read: its line, no request for that bank, and the next bank is checked", async () => {
    const w = await twoBanks();
    w.agg.open.delete("C-1");
    damage(w.setup, BANK_C);
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["GET S-1"]);
    expect(ran.said).toEqual([`${BANK_C}: the stored consent cannot be read: storage`]);
    expect(ran.out).toEqual([...USABLE, ACTIVE]);
  });

  it("a document that cannot be read after the ending: its line once, no check and no lines of the bank", async () => {
    const w = await world({
      doc: { ...USED, toEnd: [{ sessionId: "S-7", validUntil: APRIL }] },
      open: { "S-7": APRIL },
    });
    w.agg.on.end = () => {
      failSaves(w.setup);
      return undefined;
    };
    // The next load after the DELETE and its change gives storage.
    let damaged = false;
    const ran = await run(w, CHECK, {
      err: (line) => {
        if (!line.includes("not saved") || damaged) return;
        damaged = true;
        w.agg.open.clear();
        allowSaves(w.setup);
        damage(w.setup);
      },
    });
    expect(damaged).toBe(true);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["DELETE S-7"]);
    expect(ran.said).toEqual([
      `${BANK}: not saved: storage`,
      `${BANK}: the stored consent cannot be read: storage`,
    ]);
    expect(ran.out).toEqual([]);
  });

  it("the consent that is stored after the ending is the one that is checked and shown", async () => {
    const other = { ...docD().current, id: "f".repeat(32), sessionId: "S-5" };
    const w = await world({
      doc: { ...USED, toEnd: [{ sessionId: "S-7", validUntil: APRIL }] },
      open: { "S-7": APRIL },
    });
    w.agg.on.end = () => {
      w.agg.open.set("S-5", END);
      saveAsOther(w.setup, (doc) => ({ ...doc, current: other }));
      return undefined;
    };
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["DELETE S-7", "GET S-5"]);
    expect(ran.doc).toEqual({ ...emptyDoc(), current: other });
  });
});
