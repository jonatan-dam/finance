// T105 ingest: how far the import of an account has come (src/ingest/SPEC.md § Import progress; acceptance
// criteria F44, F46, F47 and F48; examples N1 to N12 of F49). A real store in a temporary directory, or a fake
// repository where a store error or the calls matter. The states that F45 refuses are in
// import-progress.state.test.ts. Console is spied in every test (F47). All data is synthetic.
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { storeWith } from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectRejects, freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { EMPTY_STATE } from "../../tests/helpers/schedule.js";
import type { IsoDate, MoneyResult } from "../core/index.js";
import type { ImportRepository, RepositoryError } from "../store/index.js";
import { type FetchState, type StoredImportProgress, storedImportProgress } from "./index.js";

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
/** U of the SPEC examples: V without an imported day. */
const U: FetchState = { ...V, importedTo: null };

const NEVER_TRIED = { ok: true, value: { kind: "never-tried" } };
const INVALID = { ok: false, error: { kind: "stored-invalid" } };
const imported = (to: string) => ({ ok: true, value: { kind: "imported", to } });
const neverImported = (lastTried: string, triedOnOtherDay: boolean) => ({
  ok: true,
  value: { kind: "never-imported", lastTried, triedOnOtherDay },
});

/** What storedImportProgress gives for `acc-001` in a real store where `state` is saved for it. */
async function readBack(state: unknown) {
  const { imports } = await storeWith({ state });
  return storedImportProgress(imports, ACC);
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

describe("F49 storedImportProgress gives the results of examples N1 to N12", () => {
  it("N1 nothing saved, or V for acc-002 only: never-tried", async () => {
    const { store } = await freshStore();
    expect(await storedImportProgress(store.imports, ACC)).toStrictEqual(NEVER_TRIED);
    okOf(await store.imports.commit(OTHER, 0, { state: V }));
    expect(await storedImportProgress(store.imports, ACC)).toStrictEqual(NEVER_TRIED);
  });

  it("N2 V: imported to 2026-03-10", async () => {
    expect(await readBack(V)).toStrictEqual(imported("2026-03-10"));
  });

  it("N3 V with later attempts that fetched nothing: still imported to 2026-03-10", async () => {
    const lastAttempt = { at: { day: "2026-03-14", time: "06:05" }, countThatDay: 1 };
    expect(await readBack({ ...V, attempts: 6, lastAttempt })).toStrictEqual(
      imported("2026-03-10"),
    );
  });

  it("N4 U, 2 attempts of which 1 on the last day: never-imported, tried on another day", async () => {
    expect(await readBack(U)).toStrictEqual(neverImported("2026-03-10", true));
  });

  it("N5 U with both attempts on the last day: never-imported, not tried on another day", async () => {
    const lastAttempt = { at: { day: DAY, time: "16:00" }, countThatDay: 2 };
    expect(await readBack({ ...U, lastAttempt })).toStrictEqual(neverImported("2026-03-10", false));
  });

  it("N6 U with 1 attempt and no raws: never-imported, not tried on another day", async () => {
    expect(await readBack({ ...U, attempts: 1, raws: [] })).toStrictEqual(
      neverImported("2026-03-10", false),
    );
  });

  it("N7 U with a pointer, a pause and an expired consent: as N4", async () => {
    const state = {
      ...U,
      pendingTransactions: 2,
      pausedUntil: "2026-03-10T15:30:00.000Z",
      expiredConsent: "c1",
    };
    expect(await readBack(state)).toStrictEqual(neverImported("2026-03-10", true));
  });

  it("N8 a saved state without attempts and all else empty: never-tried", async () => {
    const { imports, revision } = await storeWith({ state: EMPTY_STATE });
    expect(revision).toBe(1);
    expect(await storedImportProgress(imports, ACC)).toStrictEqual(NEVER_TRIED);
  });

  it("N9 the state of N8 with importedTo 2026-03-10: imported to that day", async () => {
    expect(await readBack({ ...EMPTY_STATE, importedTo: DAY })).toStrictEqual(
      imported("2026-03-10"),
    );
  });

  it("N10 U with countThatDay 3, lastAttempt null, pausedUntil without milliseconds, or an extra key: stored-invalid", async () => {
    for (const over of [
      { lastAttempt: { at: { day: DAY, time: "06:05" }, countThatDay: 3 } },
      { lastAttempt: null },
      { pausedUntil: "2026-03-10T15:30:00Z" },
      { note: "extra" },
    ])
      expect(await readBack({ ...U, ...over }), JSON.stringify(over)).toStrictEqual(INVALID);
  });

  it("N11 null at revision 1: stored-invalid", async () => {
    const { imports, revision } = await storeWith({ state: null });
    expect(revision).toBe(1);
    expect(await storedImportProgress(imports, ACC)).toStrictEqual(INVALID);
  });

  it('N12 V, asked for "ACC 001": rejects with RangeError', async () => {
    const { imports } = await storeWith({ state: V });
    await expectRejects(storedImportProgress(imports, "ACC 001"), RangeError);
  });
});

describe("F44 storedImportProgress gives the value of the first row that applies", () => {
  it("imported: `to` is importedTo unchanged, whether before, on or after the day of the last attempt", async () => {
    for (const day of ["0001-01-01", "2026-03-09", DAY, "2026-03-11", "2028-02-29", "9999-12-31"])
      expect(await readBack({ ...V, importedTo: day }), day).toStrictEqual(imported(day));
  });

  it("never-imported: lastTried is the day of the last attempt, not a day in raws", async () => {
    for (const day of ["0001-01-01", "2026-03-09", "2026-03-11", "2028-02-29", "9999-12-31"]) {
      const lastAttempt = { at: { day, time: "06:05" }, countThatDay: 1 };
      expect(await readBack({ ...U, lastAttempt }), day).toStrictEqual(neverImported(day, true));
    }
  });

  it("triedOnOtherDay is false when attempts equals countThatDay, and true when it is one more", async () => {
    for (const countThatDay of [1, 2, 4, Number.MAX_SAFE_INTEGER - 1]) {
      const lastAttempt = { at: { day: DAY, time: "06:05" }, countThatDay };
      const state = { ...U, raws: [], lastAttempt };
      expect(await readBack({ ...state, attempts: countThatDay })).toStrictEqual(
        neverImported(DAY, false),
      );
      expect(await readBack({ ...state, attempts: countThatDay + 1 })).toStrictEqual(
        neverImported(DAY, true),
      );
    }
  });

  it("the state of another account, valid or not, does not change the answer", async () => {
    for (const { state, answer } of [
      { state: { ...V, importedTo: "2026-01-31" }, answer: imported("2026-01-31") },
      { state: { ...U, attempts: 1, raws: [] }, answer: neverImported(DAY, false) },
      { state: { ...U, note: "extra" }, answer: INVALID },
      { state: null, answer: INVALID },
    ]) {
      const { store } = await freshStore();
      const { imports } = store;
      okOf(await imports.commit(OTHER, 0, { state }));
      expect(await storedImportProgress(imports, ACC)).toStrictEqual(NEVER_TRIED);
      okOf(await imports.commit(ACC, 0, { state: U }));
      expect(await storedImportProgress(imports, ACC)).toStrictEqual(neverImported(DAY, true));
      okOf(await imports.commit(ACC, 1, { state: V }));
      expect(await storedImportProgress(imports, ACC)).toStrictEqual(imported(DAY));
      expect(await storedImportProgress(imports, OTHER)).toStrictEqual(answer);
    }
  });
});

describe("F46 storedImportProgress passes the store's error or rejection on", () => {
  it("storage and not-found are returned as they are", async () => {
    for (const kind of ["storage", "not-found"] as const) {
      const { imports } = fakeImports(() => Promise.resolve({ ok: false, error: { kind } }));
      expect(await storedImportProgress(imports, ACC)).toStrictEqual({
        ok: false,
        error: { kind },
      });
    }
  });

  it("a closed store gives storage", async () => {
    const { store, imports } = await storeWith({ state: V });
    store.close();
    expect(await storedImportProgress(imports, ACC)).toStrictEqual({
      ok: false,
      error: { kind: "storage" },
    });
  });

  it("an account id that the store refuses rejects with RangeError", async () => {
    const { imports } = await storeWith({ state: V });
    for (const accountId of ["", "ACC-001", "acc 001"])
      await expectRejects(storedImportProgress(imports, accountId), RangeError);
  });

  it("another rejection of the store rejects with the same error", async () => {
    for (const error of [new Error("synthetic failure"), new TypeError("synthetic failure")]) {
      const { imports } = fakeImports(() => Promise.reject(error));
      await expect(storedImportProgress(imports, ACC)).rejects.toBe(error);
    }
  });
});

describe("F47 storedImportProgress only reads, and gives nothing else of the state", () => {
  /** A saved state of each kind and two invalid ones, with the answer. */
  const SAVED = [
    { state: V, answer: imported(DAY) },
    { state: U, answer: neverImported(DAY, true) },
    { state: EMPTY_STATE, answer: NEVER_TRIED },
    { state: { ...U, note: "extra" }, answer: INVALID },
    { state: null, answer: INVALID },
  ];

  it("its one call to the repository is state with the account id, once", async () => {
    for (const { value, answer } of [
      ...SAVED.map(({ state, answer }) => ({ value: { revision: 3, state }, answer })),
      { value: { revision: 0, state: null }, answer: NEVER_TRIED },
    ]) {
      const { imports, calls } = fakeImports(() => Promise.resolve({ ok: true, value }));
      expect(await storedImportProgress(imports, ACC)).toStrictEqual(answer);
      expect(calls).toEqual([["state", ACC]]);
    }
  });

  it("the stored bytes and the revision are unchanged, for each kind, an invalid state and none", async () => {
    for (const { state, answer } of SAVED) {
      const { imports, path, revision } = await storeWith({ state });
      const before = dumpStore(path);
      expect(await storedImportProgress(imports, ACC)).toStrictEqual(answer);
      expect(dumpStore(path)).toEqual(before);
      expect(okOf(await imports.state(ACC))).toStrictEqual({ revision, state });
    }
    const { path, store } = await freshStore();
    const before = dumpStore(path);
    expect(await storedImportProgress(store.imports, ACC)).toStrictEqual(NEVER_TRIED);
    expect(dumpStore(path)).toEqual(before);
    expect(okOf(await store.imports.state(ACC)).revision).toBe(0);
  });

  it("no result holds a marker placed in expiredConsent, pausedUntil, the time of lastAttempt or an extra key", async () => {
    const MARKER = "SYNTHETIC-MARKER";
    const INSTANT = "2031-07-08T09:10:11.123Z";
    const TIME = "23:47";
    const at = (time: string) => ({ lastAttempt: { at: { day: DAY, time }, countThatDay: 1 } });
    for (const { over, ok } of [
      { over: { expiredConsent: MARKER, pausedUntil: INSTANT, ...at(TIME) }, ok: true },
      { over: { expiredConsent: MARKER, pausedUntil: INSTANT, ...at(TIME), note: 1 }, ok: false },
      { over: { expiredConsent: [MARKER] }, ok: false },
      { over: { pausedUntil: MARKER }, ok: false },
      { over: at(MARKER), ok: false },
      { over: { note: MARKER }, ok: false },
      { over: { [MARKER]: null }, ok: false },
    ])
      for (const base of [V, U]) {
        const result = await readBack({ ...base, ...over });
        expect(result.ok).toBe(ok);
        const text = JSON.stringify(result);
        for (const marker of [MARKER, INSTANT, INSTANT.slice(0, 10), TIME])
          expect(text).not.toContain(marker);
      }
  });
});

describe("F48 index.ts exports storedImportProgress and StoredImportProgress (checked by the type checker)", () => {
  // The lists of exported names are checked by D23 (dedup.boundaries.test.ts) and D28 (dedup.amounts.test.ts)
  // for the functions, and by F42 (imported-day.test.ts) for the types.
  it("storedImportProgress has the signature in § Public API", () => {
    expectTypeOf(storedImportProgress).toEqualTypeOf<
      (
        imports: ImportRepository,
        accountId: string,
      ) => Promise<
        MoneyResult<StoredImportProgress, RepositoryError | { readonly kind: "stored-invalid" }>
      >
    >();
  });

  it("StoredImportProgress has exactly the three kinds and their fields in § Public API", () => {
    expectTypeOf<StoredImportProgress>().toEqualTypeOf<
      | { readonly kind: "imported"; readonly to: IsoDate }
      | {
          readonly kind: "never-imported";
          readonly lastTried: IsoDate;
          readonly triedOnOtherDay: boolean;
        }
      | { readonly kind: "never-tried" }
    >();
  });
});
