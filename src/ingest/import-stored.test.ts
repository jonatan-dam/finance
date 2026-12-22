// T068 ingest: import of a stored response, the successful cases (src/ingest/SPEC.md § Import of a stored
// response; acceptance criteria F29, F30, F11 and the import's part of F25: examples I1 to I9). Every test
// uses a real store in a temporary directory. The examples use the aggregator's route and parsers; the
// other tests use a fake route whose pages hold ready-made transactions. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  aggregatorRoute,
  afterResponse,
  bothFailed,
  contents,
  docOf,
  ebBalances,
  ebPage,
  failed,
  fakeBalance,
  fakeBatch,
  fakePages,
  fakeRoute,
  imported,
  importStored,
  ITEMS,
  NONE,
  type RawResponse,
  SAVED,
  SHARED_STATE,
  stateWith,
  storeResponse,
  storeWith,
  watch,
} from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC,
  apply,
  booked,
  bookedRecord,
  mar,
  pending,
  pendingRecord,
  plan,
} from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { EMPTY_STATE } from "../../tests/helpers/schedule.js";
import type { ImportRepository } from "../store/index.js";
import { type FetchState, type IngestRecord, storedRecords } from "./index.js";

installGuards();

const DAY = "2026-03-10";
const NOTHING = { transactions: NONE, balance: NONE };

// ---- The raw responses of I1 to I9 ----

const RESPONSE_1: RawResponse = {
  day: DAY,
  transactions: {
    window: { from: "2025-12-10", to: "2026-03-10" },
    pages: [ebPage(ITEMS.coffee)],
  },
  balances: ebBalances("1200.00"),
};
/** Response 2 of I3: the same day and the same item. */
const SAME_DAY: RawResponse = {
  day: DAY,
  transactions: {
    window: { from: "2026-02-28", to: "2026-03-10" },
    pages: [ebPage(ITEMS.coffee)],
  },
  balances: ebBalances("900.00"),
};
/** Response 2 of I4: the next day, with a pending item. */
const NEXT_DAY: RawResponse = {
  day: "2026-03-11",
  transactions: {
    window: { from: "2026-02-28", to: "2026-03-11" },
    pages: [ebPage(ITEMS.coffee, ITEMS.shopPending)],
  },
  balances: ebBalances("870.00"),
};
/** Response 3 of I9: the pending item is booked. */
const BOOKED: RawResponse = {
  day: "2026-03-12",
  transactions: {
    window: { from: "2026-03-01", to: "2026-03-12" },
    pages: [ebPage(ITEMS.coffee, ITEMS.shopBooked)],
  },
  balances: ebBalances("870.00"),
};

/** A saved balance of the examples. */
const balanceOf = (day: string, amount: number, number: number) => ({
  day,
  document: {
    accountId: ACC,
    amount,
    balanceType: "ITAV",
    referenceDate: null,
    rawRef: `raw:acc-001:${String(number)}`,
  },
});

/** Imports `acc-001` with the aggregator's route. */
const importFor = (imports: ImportRepository, today: string) =>
  importStored(imports, aggregatorRoute(), ACC, today);

/** The store after I1. */
async function afterI1() {
  const held = await storeWith({ state: SHARED_STATE, raws: { 1: RESPONSE_1 } });
  expect(await importFor(held.imports, DAY)).toStrictEqual({
    transactions: imported(1, 0, 0),
    balance: SAVED,
  });
  return held;
}

/** The store after I4. */
async function afterI4() {
  const held = await afterI1();
  await storeResponse(held.imports, 2, NEXT_DAY);
  expect(await importFor(held.imports, "2026-03-11")).toStrictEqual({
    transactions: imported(1, 0, 0),
    balance: SAVED,
  });
  return held;
}

describe("F25 importStored gives the results of examples I1 to I9", () => {
  it("I1 the first response: one record, the balance of its day, and importedTo", async () => {
    const { imports } = await afterI1();
    const after = await contents(imports);
    expect(after.records).toMatchObject([
      {
        accountId: ACC,
        status: "booked",
        amount: -4500,
        bookingDate: "2026-03-09",
        description: "COFFEE 1",
        rawRef: "raw:acc-001:1",
      },
    ]);
    expect(after.events).toEqual([]);
    expect(after.balances).toStrictEqual([balanceOf(DAY, 120000, 1)]);
    expect(after.state).toStrictEqual(
      stateWith({ importedTo: DAY, pendingTransactions: null, pendingBalance: null }),
    );
  });

  it("I2 again without a new response: none, none, and the revision is unchanged", async () => {
    const { imports, path } = await afterI1();
    const before = dumpStore(path);
    const { revision } = await contents(imports);
    expect(await importFor(imports, DAY)).toStrictEqual(NOTHING);
    expect((await contents(imports)).revision).toBe(revision);
    expect(dumpStore(path)).toEqual(before);
  });

  it("I3 a second response of the same day with the same item: nothing new, and its balance replaces the first", async () => {
    const { imports } = await afterI1();
    const { records } = await contents(imports);
    await storeResponse(imports, 2, SAME_DAY);
    expect(await importFor(imports, DAY)).toStrictEqual({
      transactions: imported(0, 0, 0),
      balance: SAVED,
    });
    const after = await contents(imports);
    expect(after.records).toStrictEqual(records);
    expect(after.events).toEqual([]);
    expect(after.balances).toStrictEqual([balanceOf(DAY, 90000, 2)]);
  });

  it("I4 a response of the next day with a pending item: one more record and one more balance", async () => {
    const { imports } = await afterI4();
    const after = await contents(imports);
    expect(after.records.map((r) => [r.status, r.amount, r.description, r.rawRef])).toEqual([
      ["booked", -4500, "COFFEE 1", "raw:acc-001:1"],
      ["pending", -3000, "SHOP 1", "raw:acc-001:2"],
    ]);
    expect(after.events).toEqual([]);
    expect(after.balances).toStrictEqual([
      balanceOf(DAY, 120000, 1),
      balanceOf("2026-03-11", 87000, 2),
    ]);
    expect(after.state.importedTo).toBe("2026-03-11");
  });

  it("I5 a page in another currency: the transactions fail, and the balance is saved", async () => {
    const transactions = {
      window: { from: "2025-12-10", to: "2026-03-10" },
      pages: [ebPage(ITEMS.coffeeInEuro)],
    };
    const { imports } = await storeWith({
      state: SHARED_STATE,
      raws: { 1: { ...RESPONSE_1, transactions } },
    });
    expect(await importFor(imports, DAY)).toStrictEqual({
      transactions: failed("unsupported-currency"),
      balance: SAVED,
    });
    const after = await contents(imports);
    expect(after.records).toEqual([]);
    expect(after.balances).toStrictEqual([balanceOf(DAY, 120000, 1)]);
    expect(after.state).toStrictEqual(stateWith({ pendingBalance: null }));
  });

  it("I6 pointers to two responses: each part uses its own response, rawRef and day", async () => {
    const second: RawResponse = {
      day: "2026-03-11",
      transactions: null,
      balances: ebBalances("900.00"),
    };
    const { imports } = await storeWith({
      state: afterResponse(SHARED_STATE, 2, second),
      raws: { 1: RESPONSE_1, 2: second },
    });
    expect(await importFor(imports, "2026-03-11")).toStrictEqual({
      transactions: imported(1, 0, 0),
      balance: SAVED,
    });
    const after = await contents(imports);
    expect(after.records.map((r) => r.rawRef)).toEqual(["raw:acc-001:1"]);
    expect(after.balances).toStrictEqual([balanceOf("2026-03-11", 90000, 2)]);
    expect(after.state.importedTo).toBe(DAY);
  });

  it("I7 the store has no raw response 1: raw-missing twice, and the revision is unchanged", async () => {
    const { imports, path, revision } = await storeWith({ state: SHARED_STATE });
    const before = dumpStore(path);
    expect(await importFor(imports, DAY)).toStrictEqual(bothFailed("raw-missing"));
    expect((await contents(imports)).revision).toBe(revision);
    expect(dumpStore(path)).toEqual(before);
  });

  it("I8 pausedUntil without milliseconds: stored-invalid twice; with them: as I1", async () => {
    const without = await storeWith({
      state: stateWith({ pausedUntil: "2026-03-10T15:30:00Z" }),
      raws: { 1: RESPONSE_1 },
    });
    expect(await importFor(without.imports, DAY)).toStrictEqual(bothFailed("stored-invalid"));

    const pausedUntil = "2026-03-10T15:30:00.000Z";
    const { imports } = await storeWith({
      state: stateWith({ pausedUntil }),
      raws: { 1: RESPONSE_1 },
    });
    expect(await importFor(imports, DAY)).toStrictEqual({
      transactions: imported(1, 0, 0),
      balance: SAVED,
    });
    expect((await contents(imports)).state.pausedUntil).toBe(pausedUntil);
  });

  it("I9 the pending item is booked: one update and one event of today", async () => {
    const { imports } = await afterI4();
    const pendingId = (await contents(imports)).records.find((r) => r.status === "pending")?.id;
    await storeResponse(imports, 3, BOOKED);
    expect(await importFor(imports, "2026-03-12")).toStrictEqual({
      transactions: imported(0, 1, 1),
      balance: SAVED,
    });
    const after = await contents(imports);
    expect(after.records).toHaveLength(2);
    expect(after.records.find((r) => r.id === pendingId)?.status).toBe("booked");
    expect(after.events).toStrictEqual([
      {
        day: "2026-03-12",
        event: { kind: "booked", id: pendingId, from: "pending", amountDiff: 0 },
      },
    ]);
  });
});

// ---- F29: one import with inserts, updates and events, into an account with a history ----

const EARLIER: readonly IngestRecord[] = [
  bookedRecord(booked(mar(2), -4500, "COFFEE 1")),
  bookedRecord(booked(mar(5), -3000, "SHOP 4")),
  pendingRecord(pending(mar(8), -12000, "GROCERY 1")),
  pendingRecord(pending(mar(7), -7000, "SHOP 2")),
  pendingRecord(pending("2026-02-20", -9900, "HOLD 1")),
];
const WINDOW = { from: "2026-03-01", to: "2026-03-10" };
const PAGES = fakePages(
  [
    booked(mar(2), -4500, "COFFEE 1"),
    booked(mar(5), -3000, "SHOP 4 REF 9"),
    booked(mar(9), -12500, "GROCERY 1"),
    booked(mar(9), 25000, "REFUND 1"),
    pending("2026-02-20", -9900, "HOLD 1"),
    pending(mar(10), -800, "SHOP 3"),
  ],
  WINDOW,
  { leftOut: 2 },
);
const RAW_3: RawResponse = { day: DAY, transactions: PAGES, balances: "-4200" };
const HISTORY: FetchState = {
  attempts: 4,
  lastAttempt: { at: { day: DAY, time: "16:00" }, countThatDay: 2 },
  pausedUntil: "2026-03-10T17:30:00.000Z",
  expiredConsent: "c0",
  importedTo: "2026-03-08",
  raws: [
    { number: 1, day: "2026-03-08" },
    { number: 3, day: DAY },
  ],
  pendingTransactions: 3,
  pendingBalance: 3,
};
const TODAY = "2026-03-11";

/** The store of the F29 tests: a history, and raw response 3 of 03-10 to import on 03-11. */
const history = (over: Partial<FetchState> = {}) =>
  storeWith({
    state: { ...HISTORY, ...over },
    raws: { 1: { ...RAW_3, day: "2026-03-08" }, 3: RAW_3 },
    records: EARLIER.map(docOf),
  });
const EXPECTED = plan(EARLIER, fakeBatch(ACC, PAGES, "raw:acc-001:3"), undefined, TODAY);

describe("F29 importStored saves the plan, the events, the balance and the state in one commit", () => {
  it("the expected plan has inserts, updates and events of several kinds (the test's own setup)", async () => {
    const { imports } = await history();
    const { transactions } = await importStored(imports, fakeRoute().route, ACC, TODAY);
    expect(transactions).toStrictEqual(imported(2, 4, 4, 2));
    expect(EXPECTED.events.map((e) => e.kind).sort()).toEqual([
      "booked",
      "booked-changed",
      "pending-stale",
      "pending-vanished",
    ]);
  });

  it("the records are those of applyPlan, and the events those of the plan, in order, each with today", async () => {
    const { imports } = await history();
    await importStored(imports, fakeRoute().route, ACC, TODAY);
    expect(await storedRecords(imports, ACC)).toStrictEqual({
      ok: true,
      value: apply(EARLIER, EXPECTED),
    });
    expect((await contents(imports)).events).toStrictEqual(
      EXPECTED.events.map((event) => ({ day: TODAY, event })),
    );
  });

  it("new events come after the stored ones", async () => {
    const { imports, revision } = await history();
    const earlier = { day: "2026-03-08", event: { kind: "pending-vanished", id: "x" } };
    okOf(await imports.commit(ACC, revision, { state: HISTORY, appendEvents: [earlier] }));
    await importStored(imports, fakeRoute().route, ACC, TODAY);
    expect((await contents(imports)).events).toStrictEqual([
      earlier,
      ...EXPECTED.events.map((event) => ({ day: TODAY, event })),
    ]);
  });

  it("the balance is saved for the day of the raw response, not for today", async () => {
    const { imports } = await history();
    await importStored(imports, fakeRoute().route, ACC, TODAY);
    expect((await contents(imports)).balances).toStrictEqual([
      { day: DAY, document: fakeBalance(ACC, "-4200", "raw:acc-001:3") },
    ]);
  });

  it("both pointers are null, importedTo is window.to, and the rest of the state is unchanged", async () => {
    const { imports } = await history();
    await importStored(imports, fakeRoute().route, ACC, TODAY);
    expect((await contents(imports)).state).toStrictEqual({
      ...HISTORY,
      importedTo: DAY,
      pendingTransactions: null,
      pendingBalance: null,
    });
  });

  it("importedTo stays when it is later than window.to, and may be equal to it", async () => {
    for (const importedTo of ["2026-03-25", DAY]) {
      const { imports } = await history({ importedTo });
      await importStored(imports, fakeRoute().route, ACC, TODAY);
      expect((await contents(imports)).state.importedTo).toBe(importedTo);
    }
  });

  it("the raw responses are still stored", async () => {
    const { imports } = await history();
    await importStored(imports, fakeRoute().route, ACC, TODAY);
    expect(okOf(await imports.raw(ACC, 3))).toStrictEqual(RAW_3);
    expect(okOf(await imports.raw(ACC, 1))).toStrictEqual({ ...RAW_3, day: "2026-03-08" });
  });

  it("all of it is one commit, and no request is sent", async () => {
    const { imports, revision } = await history();
    const watched = watch(imports);
    const { route, calls } = fakeRoute();
    await importStored(watched.imports, route, ACC, TODAY);
    expect(watched.commits()).toBe(1);
    expect((await contents(imports)).revision).toBe(revision + 1);
    expect(calls).toHaveLength(2);
    expect(calls).toContainEqual(["parseTransactions", ACC, PAGES, "raw:acc-001:3"]);
    expect(calls).toContainEqual(["parseBalance", ACC, "-4200", "raw:acc-001:3"]);
  });

  it("the data of another account do not change", async () => {
    const { imports } = await history();
    okOf(
      await imports.commit("acc-002", 0, { state: HISTORY, putRaw: { number: 3, document: 1 } }),
    );
    await importStored(imports, fakeRoute().route, ACC, TODAY);
    const other = okOf(await imports.state("acc-002"));
    expect(other).toStrictEqual({ revision: 1, state: HISTORY });
    expect(okOf(await imports.records("acc-002")).records).toEqual([]);
  });
});

describe("F30 a part whose pointer is null is none", () => {
  it("both null: none, none and no commit, for a saved state and for an account without data", async () => {
    const pointers = { pendingTransactions: null, pendingBalance: null };
    const saved = await history(pointers);
    const { store } = await freshStore();
    for (const imports of [saved.imports, store.imports]) {
      const { revision } = await contents(imports);
      const watched = watch(imports);
      const outcome = await importStored(watched.imports, fakeRoute().route, ACC, TODAY);
      expect(outcome).toStrictEqual(NOTHING);
      expect(watched.commits()).toBe(0);
      expect((await contents(imports)).revision).toBe(revision);
    }
  });

  it("a second call right after a successful one changes nothing", async () => {
    const { imports, path } = await history();
    await importStored(imports, fakeRoute().route, ACC, TODAY);
    const before = dumpStore(path);
    const watched = watch(imports);
    expect(await importStored(watched.imports, fakeRoute().route, ACC, TODAY)).toStrictEqual(
      NOTHING,
    );
    expect(watched.commits()).toBe(0);
    expect(dumpStore(path)).toEqual(before);
  });

  it("only the transactions: no balance is saved", async () => {
    const { imports } = await history({ pendingBalance: null });
    expect(await importStored(imports, fakeRoute().route, ACC, TODAY)).toStrictEqual({
      transactions: imported(2, 4, 4, 2),
      balance: NONE,
    });
    const after = await contents(imports);
    expect(after.balances).toEqual([]);
    expect(after.state).toStrictEqual({
      ...HISTORY,
      importedTo: DAY,
      pendingTransactions: null,
      pendingBalance: null,
    });
  });

  it("only the balance: the records, the events and importedTo are unchanged", async () => {
    const { imports } = await history({ pendingTransactions: null });
    const before = await contents(imports);
    expect(await importStored(imports, fakeRoute().route, ACC, TODAY)).toStrictEqual({
      transactions: NONE,
      balance: SAVED,
    });
    const after = await contents(imports);
    expect(after.records).toStrictEqual(before.records);
    expect(after.events).toEqual([]);
    expect(after.balances).toHaveLength(1);
    expect(after.state).toStrictEqual({ ...before.state, pendingBalance: null });
  });

  it("the transactions of a newer response than the balance: each part uses its own", async () => {
    const newer: RawResponse = { day: DAY, transactions: PAGES, balances: null };
    const { imports } = await storeWith({
      state: { ...HISTORY, pendingBalance: 1 },
      raws: { 1: { day: "2026-03-08", transactions: null, balances: "77" }, 3: newer },
    });
    const { route, calls } = fakeRoute();
    await importStored(imports, route, ACC, TODAY);
    expect(calls).toContainEqual(["parseTransactions", ACC, PAGES, "raw:acc-001:3"]);
    expect(calls).toContainEqual(["parseBalance", ACC, "77", "raw:acc-001:1"]);
    expect(calls).toHaveLength(2);
    const after = await contents(imports);
    expect(new Set(after.records.map((r) => r.rawRef))).toEqual(new Set(["raw:acc-001:3"]));
    expect(after.balances).toStrictEqual([
      { day: "2026-03-08", document: fakeBalance(ACC, "77", "raw:acc-001:1") },
    ]);
  });
});

describe("F11 importing newer responses with the same data", () => {
  it("adds no record, update or event, and importedTo moves to the new window.to", async () => {
    const { imports } = await history();
    await importStored(imports, fakeRoute().route, ACC, TODAY);
    const before = await contents(imports);
    const window = { from: "2026-03-01", to: TODAY };
    await storeResponse(imports, 5, {
      day: TODAY,
      transactions: { ...PAGES, window },
      balances: "-4200",
    });
    expect(await importStored(imports, fakeRoute().route, ACC, TODAY)).toStrictEqual({
      transactions: imported(0, 0, 0, 2),
      balance: SAVED,
    });
    const after = await contents(imports);
    expect(after.records).toStrictEqual(before.records);
    expect(after.events).toStrictEqual(before.events);
    expect(after.state.importedTo).toBe(TODAY);
  });

  it("a second balance of one day replaces the first, and a balance of another day adds one", async () => {
    const { imports } = await history();
    await importStored(imports, fakeRoute().route, ACC, TODAY);
    const days = async () =>
      (await contents(imports)).balances.map(({ day, document }) => [
        day,
        (document as { readonly amount: number }).amount,
      ]);
    await storeResponse(imports, 5, { day: DAY, transactions: null, balances: "100" });
    await importStored(imports, fakeRoute().route, ACC, DAY);
    expect(await days()).toEqual([[DAY, 100]]);
    await storeResponse(imports, 6, { day: TODAY, transactions: null, balances: "200" });
    await importStored(imports, fakeRoute().route, ACC, TODAY);
    expect(await days()).toEqual([
      [DAY, 100],
      [TODAY, 200],
    ]);
  });

  it("a first import after the empty state works as after any other", async () => {
    const { imports } = await storeWith({ state: EMPTY_STATE });
    await storeResponse(imports, 1, RAW_3);
    expect(await importStored(imports, fakeRoute().route, ACC, DAY)).toStrictEqual({
      transactions: imported(6, 0, 1, 2),
      balance: SAVED,
    });
  });
});
