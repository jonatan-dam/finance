// T077 consent command: `revoke --forget <bank>` (src/consent-command/SPEC.md § Revoke, "Details of `revoke
// --forget`"; acceptance criterion CC18, and CC21 for R3 and R5). It empties the bank's document, keeps the row,
// sends no request, and says how many sessions may still be open. `forget` checks the request rule in every test.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, emptyDoc, type StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BANK,
  CREDENTIALS,
  currentOf,
  END,
  END_SHOWN,
  failSaves,
  give,
  good,
  NETWORK,
  NOT_CHANGED,
  type Ran,
  renewalWorld,
  run,
  saveAsOther,
  SESSION_1,
  stored,
  withBankA,
  withoutBankB,
  withoutRoute,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentRows } from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

const REMOVED = `${BANK}: removed from the store`;
const NOTHING = `${BANK}: nothing is stored`;
const mayBeOpen = (shown: string, count: number): string =>
  `${BANK}: sessions that may be open until ${shown}: ${String(count)}`;
const USED: StoredDoc = { ...emptyDoc(), current: currentOf() };
const APRIL = "2026-04-01T00:00:00.000Z";
const OLD = "2020-01-01T00:00:00.000Z";

/** `revoke --forget`, without the facts and the credentials. */
async function forget(w: World, bankId: string = BANK): Promise<Ran> {
  rmSync(w.setup.factsPath, { force: true });
  rmSync(join(w.setup.secretsDir, CREDENTIALS), { force: true });
  const ran = await run(w, ["revoke", "--forget", bankId]);
  expect(ran.calls).toEqual([]);
  return ran;
}

describe("CC21 revoke --forget", () => {
  it("R3: after a revoke that did not reach the aggregator, one session may be open", async () => {
    const w = await world({ sessions: [SESSION_1] });
    await give(w, [good, "1", "1", "y"]);
    w.agg.on.end = () => NETWORK;
    expect((await run(w, ["revoke", BANK])).code).toBe(2);
    const ran = await forget(w);
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([REMOVED, mayBeOpen(END_SHOWN, 1)]);
    expect(ran.err).toEqual([]);
    expect(ran.doc).toEqual(emptyDoc());
  });

  it("R5: a document that is not valid: its line on stderr, no count, and the empty document with revision 2", async () => {
    const doc = { ...docD(), toEnd: [{ sessionId: "S-1", validUntil: END }] };
    const w = await world({ doc });
    const ran = await forget(w);
    expect(ran.code).toBe(0);
    expect(ran.timeline).toEqual([
      `err ${BANK}: the stored consent cannot be read: stored-invalid`,
      `out ${REMOVED}`,
    ]);
    expect(stored(w.setup)).toEqual({ revision: 2, doc: emptyDoc() });
  });
});

describe("CC18 revoke --forget", () => {
  it("the count and the latest end cover current, toEnd and mayBeOpen, without what ends now or has ended", async () => {
    const now = "2026-03-01T10:00:00.000Z";
    const later = "2026-03-01T10:00:00.001Z";
    const [s7, s8, s9] = ["S-7", "S-8", "S-9"] as const;
    const cases: readonly (readonly [StoredDoc, string | null, number])[] = [
      [USED, END_SHOWN, 1],
      [{ ...USED, current: { ...currentOf(), validUntil: now } }, null, 0],
      [{ ...USED, current: { ...currentOf(), validUntil: later } }, "2026-03-01 11:00", 1],
      [
        {
          current: currentOf(),
          toEnd: [
            { sessionId: s7, validUntil: APRIL },
            { sessionId: s8, validUntil: now },
            { sessionId: s9, validUntil: "2026-07-01T00:00:00.000Z" },
          ],
          mayBeOpen: [APRIL, APRIL, OLD],
        },
        "2026-07-01 02:00",
        5,
      ],
      [{ ...emptyDoc(), mayBeOpen: ["2026-04-02T00:00:00.000Z", APRIL] }, "2026-04-02 02:00", 2],
      [{ ...emptyDoc(), toEnd: [{ sessionId: s8, validUntil: OLD }], mayBeOpen: [now] }, null, 0],
    ];
    for (const [doc, shown, count] of cases) {
      const w = await world({ doc });
      const ran = await forget(w);
      expect(ran.code).toBe(0);
      expect(ran.err).toEqual([]);
      expect(ran.out).toEqual([REMOVED, ...(shown === null ? [] : [mayBeOpen(shown, count)])]);
      expect(stored(w.setup)).toEqual({ revision: 2, doc: emptyDoc() });
    }
  });

  it("a stored value that is no document at all is replaced too", async () => {
    for (const doc of [null, [], "synthetic", { ...USED, extra: 1 }]) {
      const w = await world({ doc });
      const ran = await forget(w);
      expect(ran.code).toBe(0);
      expect(ran.out).toEqual([REMOVED]);
      expect(stored(w.setup)).toEqual({ revision: 2, doc: emptyDoc() });
    }
  });

  it("a bank that is no longer in the config, or on another route now, and no other row changes", async () => {
    for (const without of [withoutBankB, withoutRoute]) {
      const w = await world({
        config: (doc) => {
          without(doc);
          withBankA("acc-001")(doc);
        },
        doc: USED,
        others: { "bank-a": USED, "bank-x": USED },
      });
      const rows = () =>
        consentRows(w.setup.storePath).map(
          ({ bankId, revision }) => `${bankId} ${String(revision)}`,
        );
      const ran = await forget(w);
      expect(ran.code).toBe(0);
      expect(ran.out).toEqual([REMOVED, mayBeOpen(END_SHOWN, 1)]);
      expect(rows()).toEqual(["bank-a 1", `${BANK} 2`, "bank-x 1"]);
      // bank-a is in the config, on another route.
      expect((await forget(w, "bank-a")).code).toBe(0);
      expect(rows()).toEqual(["bank-a 2", `${BANK} 2`, "bank-x 1"]);
    }
  });

  it("an id that is neither configured nor stored, or that has not the form of an id, gives 1 and no row", async () => {
    for (const bankId of ["bank-x", "bank-a", "Bank-B", "bank_b", " bank-b", "bank-b\n"]) {
      const w = await world({ doc: USED });
      const before = consentRows(w.setup.storePath);
      const ran = await forget(w, bankId);
      expect(ran.code).toBe(1);
      expect(ran.err).toEqual(["the bank is not in the config, or does not use the aggregator"]);
      expect(ran.out).toEqual([]);
      expect(consentRows(w.setup.storePath)).toEqual(before);
    }
  });

  it("an empty document: nothing is stored, no change and exit code 0, also for an id that is not configured", async () => {
    const empty = await world();
    const none = await forget(empty);
    expect(none.code).toBe(0);
    expect(none.out).toEqual([NOTHING]);
    expect(consentRows(empty.setup.storePath)).toEqual([]);
    for (const config of [undefined, withoutBankB]) {
      const w = await world({ doc: USED, ...(config === undefined ? {} : { config }) });
      await forget(w);
      const before = consentRows(w.setup.storePath);
      const ran = await forget(w);
      expect(ran.code).toBe(0);
      expect(ran.out).toEqual([NOTHING]);
      expect(ran.err).toEqual([]);
      expect(consentRows(w.setup.storePath)).toEqual(before);
    }
  });

  it("the save fails: not saved with its kind, exit code 2, nothing on stdout, and the row is unchanged", async () => {
    const w = await world({ doc: USED });
    failSaves(w.setup);
    const before = consentRows(w.setup.storePath);
    const ran = await forget(w);
    expect(ran.code).toBe(2);
    expect(ran.err).toEqual([`${BANK}: not saved: storage`]);
    expect(ran.out).toEqual([]);
    expect(consentRows(w.setup.storePath)).toEqual(before);
  });

  it("after two revision conflicts the newest document is replaced and counted; after three it gives conflict", async () => {
    for (const conflicts of [2, 3]) {
      const w = await world({ doc: USED });
      let left = conflicts;
      w.beforeNow = () => {
        if (left === 0) return;
        left -= 1;
        saveAsOther(w.setup, (doc) => ({ ...doc, mayBeOpen: [...doc.mayBeOpen, APRIL] }));
      };
      const ran = await forget(w);
      if (conflicts === 2) {
        expect(ran.code).toBe(0);
        expect(ran.out).toEqual([REMOVED, mayBeOpen(END_SHOWN, 3)]);
        expect(stored(w.setup)).toEqual({ revision: 4, doc: emptyDoc() });
      } else {
        expect(ran.code).toBe(2);
        expect(ran.err).toEqual([`${BANK}: not saved: conflict`]);
        expect(ran.out).toEqual([]);
        expect(stored(w.setup)).toEqual({
          revision: 4,
          doc: { ...USED, mayBeOpen: [APRIL, APRIL, APRIL] },
        });
      }
    }
  });

  it("a give that was started before the forget cannot save its consent, at any question, when there was one before", async () => {
    // The forget comes at the paste, at a question and at the overview.
    for (const at of [0, 1, 3]) {
      const w = await renewalWorld();
      const forgotten: Ran[] = [];
      const answers = [good, "", "", "y"].map((answer, i) =>
        i === at
          ? async (asked: Parameters<Exclude<typeof good, string | null>>[0]) => {
              forgotten.push(await run(w, ["revoke", "--forget", BANK]));
              return typeof answer === "function" ? answer(asked) : answer;
            }
          : answer,
      );
      const ran = await give(w, answers);
      expect(forgotten.map(({ code }) => code)).toEqual([0]);
      // At the paste only the earlier session was stored; later the new one was there too.
      expect(forgotten[0]?.out[1]?.endsWith(at === 0 ? ": 1" : ": 2")).toBe(true);
      expect(ran.code).toBe(2);
      expect(ran.said).toEqual([`${BANK}: not saved: conflict`, NOT_CHANGED]);
      expect(ran.doc.current).toBeNull();
      // Step 9 ends the new session only when the forget did not remove it.
      expect(ran.calls).toEqual([
        "POST /auth",
        "POST /sessions",
        ...(at === 0 ? ["DELETE S-2"] : []),
      ]);
    }
  });
});
