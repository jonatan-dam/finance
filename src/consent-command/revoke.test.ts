// T077 consent command: `revoke <bank>` (src/consent-command/SPEC.md § Revoke, "Details of `revoke`"; acceptance
// criterion CC17, and CC21 for R1, R2 and R4). The consent is out of use before the first request, and a session
// that could not be ended stays in the store for the next command.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc, type StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  allowSaves,
  BANK,
  currentOf,
  damage,
  END,
  END_SHOWN,
  failSaves,
  give,
  good,
  mayBeOpenLine,
  NETWORK,
  type Ran,
  reply,
  run,
  saveAsOther,
  SESSION_1,
  stored,
  withStore,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentRows } from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
import { readBankConsent } from "./index.js";

afterEach(removeTempDirs);

const REVOKE = ["revoke", BANK];
const NOT_LINKED = [`${BANK}: acc-003 not linked`, `${BANK}: acc-004 not linked`];
const NONE = [`${BANK}: no consent`, ...NOT_LINKED];
const USABLE = [
  `${BANK}: usable until ${END_SHOWN}`,
  `${BANK}: acc-003 linked`,
  `${BANK}: acc-004 linked`,
];
const STILL_OPEN = `${BANK}: sessions still to be ended: 1`;
const NOT_REACHED = `${BANK}: ending a session failed: network`;
const S1 = { sessionId: "S-1", validUntil: END };
const USED: StoredDoc = { ...emptyDoc(), current: currentOf() };
const APRIL = "2026-04-01T00:00:00.000Z";
const OLD = "2020-01-01T00:00:00.000Z";

async function afterG1(): Promise<World> {
  const w = await world({ sessions: [SESSION_1] });
  expect((await give(w, [good, "1", "1", "y"])).code).toBe(0);
  return w;
}
const inUse = (doc: StoredDoc = USED): Promise<World> => world({ doc, open: { "S-1": END } });

/** Whether imports find a consent now. */
const importsFind = async (w: World): Promise<boolean> => {
  const read = await withStore(w.setup, (store) =>
    readBankConsent(store.consents, BANK, ["acc-003", "acc-004"]),
  );
  if (!read.ok) throw new Error(`readBankConsent gave ${read.error.kind}`);
  expect(read.value.links).toHaveLength(read.value.consent === null ? 0 : 2);
  return read.value.consent !== null;
};

/** Everything is ended, and nothing is stored but the row. */
function expectDone(w: World, ran: Ran): void {
  expect(ran.code).toBe(0);
  expect(ran.out).toEqual(NONE);
  expect(ran.said).toEqual([]);
  expect(ran.doc).toEqual(emptyDoc());
  expect(w.agg.open.size).toBe(0);
}

describe("CC21 revoke", () => {
  it("R1: the session is ended, and there is no consent", async () => {
    const w = await afterG1();
    const ran = await run(w, REVOKE);
    expect(ran.calls).toEqual(["DELETE S-1"]);
    expectDone(w, ran);
  });

  it("R2: the aggregator is not reached: exit code 2, no consent, and the session is still to be ended", async () => {
    const w = await afterG1();
    w.agg.on.end = () => NETWORK;
    const ran = await run(w, REVOKE);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["DELETE S-1"]);
    expect(ran.said).toEqual([NOT_REACHED]);
    expect(ran.out).toEqual([...NONE, STILL_OPEN]);
    expect(ran.doc).toEqual({ ...emptyDoc(), toEnd: [S1] });
  });

  it("R4: nothing is stored: one line, exit code 0 and no row", async () => {
    const w = await world();
    const ran = await run(w, REVOKE);
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([`${BANK}: nothing is stored`]);
    expect(ran.err).toEqual([]);
    expect(consentRows(w.setup.storePath)).toEqual([]);
  });
});

describe("CC17 revoke", () => {
  it("imports find no consent from the first request on, and a second revoke ends the session", async () => {
    const w = await inUse();
    expect(await importsFind(w)).toBe(true);
    const during: boolean[] = [];
    w.agg.on.end = async () => {
      during.push(await importsFind(w));
      return NETWORK;
    };
    expect((await run(w, REVOKE)).code).toBe(2);
    expect(during).toEqual([false]);
    expect(await importsFind(w)).toBe(false);
    w.agg.on = {};
    const second = await run(w, REVOKE);
    expect(second.calls).toEqual(["DELETE S-1"]);
    expectDone(w, second);
  });

  it("a document that a revoke has emptied: nothing is stored, and the row does not change", async () => {
    const w = await inUse();
    await run(w, REVOKE);
    const before = consentRows(w.setup.storePath);
    const ran = await run(w, REVOKE);
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([`${BANK}: nothing is stored`]);
    expect(consentRows(w.setup.storePath)).toEqual(before);
  });

  it("the change of step 2 fails: no request, the consent is still in use and shown, and exit code 2", async () => {
    const w = await inUse({ ...USED, toEnd: [{ sessionId: "S-7", validUntil: APRIL }] });
    failSaves(w.setup);
    const before = stored(w.setup);
    const ran = await run(w, REVOKE);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual([]);
    expect(ran.said).toEqual([`${BANK}: not saved: storage`]);
    expect(ran.out).toEqual([...USABLE, STILL_OPEN]);
    expect(stored(w.setup)).toEqual(before);
    allowSaves(w.setup);
    expect(await importsFind(w)).toBe(true);
  });

  it("three revision conflicts in step 2 give conflict and no request; after two it succeeds", async () => {
    for (const [conflicts, code] of [
      [2, 0],
      [3, 2],
    ] as const) {
      const w = await inUse();
      let left: number = conflicts;
      // Each try reads now() between its load and its save.
      w.beforeNow = () => {
        if (left === 0 || w.agg.calls.length > 0) return;
        left -= 1;
        saveAsOther(w.setup, (doc) => doc);
      };
      const ran = await run(w, REVOKE);
      expect(ran.code).toBe(code);
      expect(ran.calls).toEqual(code === 0 ? ["DELETE S-1"] : []);
      expect(ran.said).toEqual(code === 0 ? [] : [`${BANK}: not saved: conflict`]);
      expect(ran.out).toEqual(code === 0 ? NONE : USABLE);
    }
  });

  it("a consent that another process saves between the start and step 2 is revoked too, also when there was none", async () => {
    const other = { ...currentOf(), id: "f".repeat(32), sessionId: "S-5" };
    for (const doc of [USED, { ...emptyDoc(), mayBeOpen: [APRIL] }]) {
      const w = await world({ doc, open: doc.current === null ? {} : { "S-1": END } });
      let saved = false;
      w.beforeNow = () => {
        if (saved) return;
        saved = true;
        const old = doc.current === null ? [] : [S1];
        saveAsOther(w.setup, (d) => ({ ...d, current: other, toEnd: [...d.toEnd, ...old] }));
        w.agg.open.set("S-5", END);
      };
      const ran = await run(w, REVOKE);
      expect(ran.code).toBe(0);
      expect(ran.calls).toEqual(
        doc.current === null ? ["DELETE S-5"] : ["DELETE S-1", "DELETE S-5"],
      );
      expect(ran.doc).toEqual({ ...emptyDoc(), mayBeOpen: doc.mayBeOpen });
      expect(w.agg.open.size).toBe(0);
    }
  });

  it("an expired consent, also one that ends now, is revoked without a request", async () => {
    for (const validUntil of [OLD, "2026-03-01T10:00:00.000Z"]) {
      const w = await world({ doc: { ...emptyDoc(), current: { ...currentOf(), validUntil } } });
      const ran = await run(w, REVOKE);
      expect(ran.calls).toEqual([]);
      expectDone(w, ran);
    }
  });

  it("a stop signal after the start changes nothing: what has begun is finished", async () => {
    const w = await inUse({ ...USED, toEnd: [{ sessionId: "S-7", validUntil: APRIL }] });
    let asked = 0;
    // False in step 8 of the start, true from then on.
    const ran = await run(w, REVOKE, { stopped: () => (asked += 1) > 1 });
    expect(asked).toBeGreaterThan(0);
    expect(ran.calls).toEqual(["DELETE S-7", "DELETE S-1"]);
    expectDone(w, ran);
  });

  it("the session goes to the end of toEnd, and one that fails does not keep the next from being tried", async () => {
    const left = { sessionId: "S-7", validUntil: APRIL };
    const w = await inUse({
      ...USED,
      toEnd: [{ sessionId: "S-8", validUntil: OLD }, left],
      mayBeOpen: [OLD, APRIL],
    });
    const docs: StoredDoc[] = [];
    w.agg.on.end = (id) => {
      docs.push(stored(w.setup).doc);
      return id === "S-7" ? reply(404) : undefined;
    };
    const ran = await run(w, REVOKE);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["DELETE S-7", "DELETE S-1"]);
    // One change: out of use, at the end of the list, and without the expired entries.
    expect(docs[0]).toEqual({ current: null, toEnd: [left, S1], mayBeOpen: [APRIL] });
    expect(ran.said).toEqual([`${BANK}: ending a session failed: client-error 404`]);
    expect(ran.out).toEqual([...NONE, STILL_OPEN, mayBeOpenLine("2026-04-01 02:00")]);
    expect(ran.doc).toEqual({ current: null, toEnd: [left], mayBeOpen: [APRIL] });
  });

  it("a session that another process adds during the ending is still to be ended: exit code 2 without an error line", async () => {
    const added = { sessionId: "S-9", validUntil: APRIL };
    const w = await inUse();
    w.agg.on.end = () => {
      saveAsOther(w.setup, (doc) => ({ ...doc, toEnd: [...doc.toEnd, added] }));
      return undefined;
    };
    const ran = await run(w, REVOKE);
    expect(ran.code).toBe(2);
    expect(ran.said).toEqual([]);
    expect(ran.out).toEqual([...NONE, STILL_OPEN]);
    expect(ran.doc).toEqual({ ...emptyDoc(), toEnd: [added] });
  });

  it("a session error code counts as ended", async () => {
    const w = await world({ doc: USED });
    const ran = await run(w, REVOKE);
    expect(ran.calls).toEqual(["DELETE S-1"]);
    expectDone(w, ran);
  });

  it("only an entry of mayBeOpen is left: its line is shown, no request, and exit code 0", async () => {
    const ran = await run(await world({ doc: { ...emptyDoc(), mayBeOpen: [APRIL] } }), REVOKE);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual([]);
    expect(ran.out).toEqual([...NONE, mayBeOpenLine("2026-04-01 02:00")]);
  });

  it("the change after the DELETE fails: not saved, the session is still shown, and exit code 2", async () => {
    const w = await inUse();
    w.agg.on.end = () => {
      failSaves(w.setup);
      return undefined;
    };
    const ran = await run(w, REVOKE);
    expect(ran.code).toBe(2);
    expect(ran.said).toEqual([`${BANK}: not saved: storage`]);
    expect(ran.out).toEqual([...NONE, STILL_OPEN]);
    expect(ran.doc).toEqual({ ...emptyDoc(), toEnd: [S1] });
  });

  it("a document that cannot be read after step 2 is reported once, with exit code 2 and no lines of the bank", async () => {
    const w = await inUse();
    w.agg.on.end = () => {
      w.agg.open.clear();
      damage(w.setup);
      return NETWORK;
    };
    const ran = await run(w, REVOKE);
    expect(ran.code).toBe(2);
    expect(ran.said).toEqual([NOT_REACHED, `${BANK}: the stored consent cannot be read: storage`]);
    expect(ran.out).toEqual([]);
  });

  it("changes no other bank, and the next give has no suggestion", async () => {
    const w = await world({
      sessions: [SESSION_1],
      doc: USED,
      others: { "bank-x": USED },
      open: { "S-1": END },
    });
    const other = () => consentRows(w.setup.storePath).filter(({ bankId }) => bankId === "bank-x");
    const before = other();
    await run(w, REVOKE);
    expect(other()).toEqual(before);
    w.agg.planInstead({ ...SESSION_1, id: "S-2" });
    const ran = await give(w, [good, "", "1", "1", "y"]);
    expect(ran.code).toBe(0);
    expect(ran.prompts.some((prompt) => prompt.includes("empty links"))).toBe(false);
  });
});
