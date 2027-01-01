// T088 ingest: the day up to which an account is imported (src/ingest/SPEC.md § Imported day; acceptance
// criteria F38, F40, F41 and F42; examples L1 to L9 of F43). A real store in a temporary directory, or a fake
// repository where a store error or the calls matter. The states that F39 refuses are in
// imported-day.state.test.ts. Console is spied in every test (F41). All data is synthetic.
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { storeWith } from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectRejects, freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { EMPTY_STATE } from "../../tests/helpers/schedule.js";
import type { IsoDate, MoneyResult } from "../core/index.js";
import type { ImportRepository, RepositoryError } from "../store/index.js";
import { type FetchState, storedImportedTo } from "./index.js";

installGuards();

const DAY = "2026-03-10";
const OTHER = "acc-002";
/** V of the SPEC examples. */
const V: FetchState = {
  attempts: 2,
  lastAttempt: { at: { day: DAY, time: "06:05" }, countThatDay: 1 },
  pausedUntil: null,
  expiredConsent: null,
  importedTo: DAY,
  raws: [{ number: 2, day: DAY }],
  pendingTransactions: null,
  pendingBalance: null,
};

const NOTHING = { ok: true, value: null };
const INVALID = { ok: false, error: { kind: "stored-invalid" } };
const imported = (day: IsoDate) => ({ ok: true, value: day });

/** What storedImportedTo gives for `acc-001` in a real store where `state` is saved for it. */
async function readBack(state: unknown) {
  const { imports } = await storeWith({ state });
  return storedImportedTo(imports, ACC);
}

type StateResult = Awaited<ReturnType<ImportRepository["state"]>>;

/** A repository whose `state` gives `answer`; every call is noted, and any other method fails. */
function fakeImports(answer: () => Promise<StateResult>) {
  const calls: unknown[][] = [];
  const refuse =
    (name: string) =>
    (...args: readonly unknown[]) => {
      calls.push([name, ...args]);
      return Promise.reject(new Error(`unexpected call of ${name}`));
    };
  const imports: ImportRepository = {
    records: refuse("records"),
    raw: refuse("raw"),
    events: refuse("events"),
    balances: refuse("balances"),
    commit: refuse("commit"),
    state: (...args) => {
      calls.push(["state", ...args]);
      return answer();
    },
  };
  return { imports, calls };
}

describe("F43 storedImportedTo gives the results of examples L1 to L9", () => {
  it("L1 nothing saved, or V for acc-002 only: null", async () => {
    const { store } = await freshStore();
    expect(await storedImportedTo(store.imports, ACC)).toStrictEqual(NOTHING);
    okOf(await store.imports.commit(OTHER, 0, { state: V }));
    expect(await storedImportedTo(store.imports, ACC)).toStrictEqual(NOTHING);
  });

  it("L2 V: 2026-03-10", async () => {
    expect(await readBack(V)).toStrictEqual(imported("2026-03-10"));
  });

  it("L3 V with importedTo null and pendingTransactions 2: null", async () => {
    expect(await readBack({ ...V, importedTo: null, pendingTransactions: 2 })).toStrictEqual(
      NOTHING,
    );
  });

  it("L4 V with pendingTransactions 2, and no raw response 2 in the store: 2026-03-10", async () => {
    const { imports } = await storeWith({ state: { ...V, pendingTransactions: 2 } });
    expect(await imports.raw(ACC, 2)).toStrictEqual({ ok: false, error: { kind: "not-found" } });
    expect(await storedImportedTo(imports, ACC)).toStrictEqual(imported("2026-03-10"));
  });

  it("L5 V with importedTo 2026-02-30: stored-invalid", async () => {
    expect(await readBack({ ...V, importedTo: "2026-02-30" })).toStrictEqual(INVALID);
  });

  it("L6 V with pausedUntil without milliseconds, or with an extra key note: stored-invalid", async () => {
    expect(await readBack({ ...V, pausedUntil: "2026-03-10T15:30:00Z" })).toStrictEqual(INVALID);
    expect(await readBack({ ...V, note: "extra" })).toStrictEqual(INVALID);
  });

  it("L7 V with pendingBalance 1, which is not in raws: stored-invalid", async () => {
    expect(await readBack({ ...V, pendingBalance: 1 })).toStrictEqual(INVALID);
  });

  it("L8 null at revision 1: stored-invalid", async () => {
    const { imports, revision } = await storeWith({ state: null });
    expect(revision).toBe(1);
    expect(await storedImportedTo(imports, ACC)).toStrictEqual(INVALID);
  });

  it('L9 V, asked for "ACC 001": rejects with RangeError', async () => {
    const { imports } = await storeWith({ state: V });
    await expectRejects(storedImportedTo(imports, "ACC 001"), RangeError);
  });
});

describe("F38 storedImportedTo returns the importedTo of a valid state unchanged, or null", () => {
  it("any valid date: the first and last year, a leap day, and days before and after the last attempt", async () => {
    for (const day of ["0001-01-01", "2026-03-09", "2026-03-11", "2028-02-29", "9999-12-31"])
      expect(await readBack({ ...V, importedTo: day }), day).toStrictEqual(imported(day));
  });

  it("null for a valid state whose importedTo is null, with and without attempts", async () => {
    expect(await readBack({ ...V, importedTo: null })).toStrictEqual(NOTHING);
    expect(await readBack(EMPTY_STATE)).toStrictEqual(NOTHING);
  });

  it("the state of another account, valid or not, does not change the answer", async () => {
    for (const { state, answer } of [
      { state: { ...V, importedTo: "2026-01-31" }, answer: imported("2026-01-31") },
      { state: { ...V, note: "extra" }, answer: INVALID },
      { state: null, answer: INVALID },
    ]) {
      const { store } = await freshStore();
      okOf(await store.imports.commit(OTHER, 0, { state }));
      expect(await storedImportedTo(store.imports, ACC)).toStrictEqual(NOTHING);
      okOf(await store.imports.commit(ACC, 0, { state: V }));
      expect(await storedImportedTo(store.imports, ACC)).toStrictEqual(imported(DAY));
      expect(await storedImportedTo(store.imports, OTHER)).toStrictEqual(answer);
    }
  });

  it("a raw response or a record that is not valid does not matter", async () => {
    const { imports } = await storeWith({
      state: { ...V, pendingTransactions: 2, pendingBalance: 2 },
      raws: { 2: { note: "not a raw response" } },
      records: [{ id: "x", document: { note: "not a record" } }],
    });
    expect(await storedImportedTo(imports, ACC)).toStrictEqual(imported(DAY));
  });
});

describe("F40 storedImportedTo passes the store's error or rejection on", () => {
  it("storage and not-found are returned as they are", async () => {
    for (const kind of ["storage", "not-found"] as const) {
      const { imports } = fakeImports(() => Promise.resolve({ ok: false, error: { kind } }));
      expect(await storedImportedTo(imports, ACC)).toStrictEqual({ ok: false, error: { kind } });
    }
  });

  it("a closed store gives storage", async () => {
    const { store, imports } = await storeWith({ state: V });
    store.close();
    expect(await storedImportedTo(imports, ACC)).toStrictEqual({
      ok: false,
      error: { kind: "storage" },
    });
  });

  it("an account id that the store refuses rejects with RangeError", async () => {
    const { imports } = await storeWith({ state: V });
    for (const accountId of ["", "ACC-001", "acc 001"])
      await expectRejects(storedImportedTo(imports, accountId), RangeError);
  });

  it("another rejection of the store rejects with the same error", async () => {
    for (const error of [new Error("synthetic failure"), new TypeError("synthetic failure")]) {
      const { imports } = fakeImports(() => Promise.reject(error));
      await expect(storedImportedTo(imports, ACC)).rejects.toBe(error);
    }
  });
});

describe("F41 storedImportedTo only reads, and gives nothing else of the state", () => {
  it("its one call to the repository is state with the account id, once", async () => {
    for (const { value, answer } of [
      { value: { revision: 3, state: V }, answer: imported(DAY) },
      { value: { revision: 3, state: { ...V, note: "extra" } }, answer: INVALID },
      { value: { revision: 0, state: null }, answer: NOTHING },
    ]) {
      const { imports, calls } = fakeImports(() => Promise.resolve({ ok: true, value }));
      expect(await storedImportedTo(imports, ACC)).toStrictEqual(answer);
      expect(calls).toEqual([["state", ACC]]);
    }
  });

  it("the stored bytes and the revision are unchanged, for a valid state, an invalid one and none", async () => {
    for (const { state, answer } of [
      { state: V, answer: imported(DAY) },
      { state: { ...V, note: "extra" }, answer: INVALID },
      { state: null, answer: INVALID },
    ]) {
      const { imports, path, revision } = await storeWith({ state });
      const before = dumpStore(path);
      expect(await storedImportedTo(imports, ACC)).toStrictEqual(answer);
      expect(dumpStore(path)).toEqual(before);
      expect(okOf(await imports.state(ACC))).toStrictEqual({ revision, state });
    }
    const { path, store } = await freshStore();
    const before = dumpStore(path);
    expect(await storedImportedTo(store.imports, ACC)).toStrictEqual(NOTHING);
    expect(dumpStore(path)).toEqual(before);
    expect(okOf(await store.imports.state(ACC)).revision).toBe(0);
  });

  it("no result holds a marker placed in expiredConsent, in pausedUntil or in an extra key", async () => {
    const MARKER = "SYNTHETIC-MARKER";
    const INSTANT = "2031-07-08T09:10:11.123Z";
    for (const { state, ok } of [
      { state: { ...V, expiredConsent: MARKER, pausedUntil: INSTANT }, ok: true },
      { state: { ...V, expiredConsent: MARKER, pendingBalance: 1 }, ok: false },
      { state: { ...V, expiredConsent: [MARKER] }, ok: false },
      { state: { ...V, pausedUntil: MARKER }, ok: false },
      { state: { ...V, note: MARKER }, ok: false },
      { state: { ...V, [MARKER]: null }, ok: false },
    ]) {
      const result = await readBack(state);
      expect(result.ok).toBe(ok);
      const text = JSON.stringify(result);
      expect(text).not.toContain(MARKER);
      expect(text).not.toContain(INSTANT);
    }
  });
});

describe("F42 index.ts exports storedImportedTo and no new type", () => {
  // The list of exported functions is checked by D23 (dedup.boundaries.test.ts) and D28 (dedup.amounts.test.ts).
  it("storedImportedTo has the signature in § Public API (checked by the type checker)", () => {
    expectTypeOf(storedImportedTo).toEqualTypeOf<
      (
        imports: ImportRepository,
        accountId: string,
      ) => Promise<
        MoneyResult<IsoDate | null, RepositoryError | { readonly kind: "stored-invalid" }>
      >
    >();
  });

  // T088 adds no type; T105 (F48) adds StoredImportProgress; T184 (SX1) adds the three of the SB1 route.
  it("the exported types are those from before T088, StoredImportProgress and the three of the SB1 route", () => {
    const file = "src/ingest/index.ts";
    const text = readFileSync(repoPath(file), "utf8");
    const types: string[] = [];
    for (const s of ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true).statements) {
      if (ts.isExportDeclaration(s)) {
        if (s.exportClause === undefined || !ts.isNamedExports(s.exportClause)) types.push("*");
        else
          for (const e of s.exportClause.elements)
            if (s.isTypeOnly || e.isTypeOnly) types.push(e.name.text);
      }
      const declaresType = ts.isTypeAliasDeclaration(s) || ts.isInterfaceDeclaration(s);
      if (declaresType && s.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword))
        types.push(s.name.text);
    }
    expect(types.sort()).toEqual([
      "AccountOutcome",
      "BankRoute",
      "Consent",
      "FetchBatch",
      "FetchDecision",
      "FetchOutcome",
      "FetchState",
      "FetchedTransaction",
      "ImportBank",
      "ImportDeps",
      "ImportOutcome",
      "ImportPlan",
      "ImportRunError",
      "ImportRunInput",
      "IngestError",
      "IngestEvent",
      "IngestRecord",
      "IngestResult",
      "IngestRules",
      "IngestStatus",
      "LocalMinute",
      "RawTransactionPages",
      "RouteError",
      "Sb1RouteAccess",
      "Sb1RouteAccessError",
      "Sb1RouteError",
      "ScheduleRules",
      "SkipReason",
      "StoredImportProgress",
      "TransactionSnapshot",
      "WindowRules",
    ]);
  });
});
