// T182 ingest: the import of an answer that is not complete (src/ingest/SPEC.md § Incomplete answer; acceptance
// criteria PA2 to PA5 and PA9, examples PX1 to PX5). "Incomplete" means that the route gives at least one reason.
// The route is a fake whose pages hold ready-made transactions and the reasons, and every test uses a real store in
// a temporary directory. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  contents,
  docOf,
  fakeBalance,
  fakeBatch,
  fakePages,
  fakeRoute,
  imported,
  importStored,
  NONE,
  partly,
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
  bookedKey,
  bookedRecord,
  mar,
  pending,
  pendingRecord,
  plan,
  RULES,
} from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, okOf } from "../../tests/helpers/scenarios.js";
import type { ImportRepository } from "../store/index.js";
import {
  type FetchState,
  type IngestRecord,
  storedImportedTo,
  storedImportProgress,
  storedRecords,
} from "./index.js";

installGuards();

const DAY = "2026-03-10";
const NEXT = "2026-03-11";
const THIRD = "2026-03-12";
const DONE = { pendingTransactions: null, pendingBalance: null };

const importFor = (imports: ImportRepository, today: string) =>
  importStored(imports, fakeRoute().route, ACC, today);

// ---- The examples PX1 to PX5 ----

const COFFEE = booked("2026-03-09", -4500, "COFFEE 1");
const BOOKS = booked(NEXT, -9900, "BOOKS 1");
const SHOP = booked(NEXT, -3000, "SHOP 1");

type Items = Parameters<typeof fakePages>[0];
type PageOptions = Parameters<typeof fakePages>[2];

/** Raw response 1 of I1, with any reasons. */
const response1 = (o: PageOptions = {}): RawResponse => ({
  day: DAY,
  transactions: fakePages([COFFEE], { from: "2025-12-10", to: DAY }, o),
  balances: "120000",
});
/** A later response of `day`: its window starts 10 days before the imported day of I1. */
const laterResponse = (day: string, items: Items, balance: number, o: PageOptions = {}) => ({
  day,
  transactions: fakePages(items, { from: "2026-02-28", to: day }, o),
  balances: String(balance),
});

/** The store after I1: "COFFEE 1" of 03-09, balance 120000 for 03-10, `importedTo` 03-10. */
async function afterI1(): Promise<ImportRepository> {
  const { imports } = await storeWith({ state: SHARED_STATE, raws: { 1: response1() } });
  expect(await importFor(imports, DAY)).toStrictEqual({
    transactions: imported(1, 0, 0),
    balance: SAVED,
  });
  return imports;
}

const PX1 = laterResponse(NEXT, [COFFEE, BOOKS], 87000, { leftOut: 1, incomplete: ["skipped"] });

/** The store after PX1. */
async function afterPX1(): Promise<ImportRepository> {
  const imports = await afterI1();
  await storeResponse(imports, 2, PX1);
  expect(await importFor(imports, NEXT)).toStrictEqual({
    transactions: partly(["skipped"], 1, 0, 0, 1),
    balance: SAVED,
  });
  return imports;
}

const balanceOf = (day: string, amount: number, number: number) => ({
  day,
  document: fakeBalance(ACC, String(amount), `raw:acc-001:${String(number)}`),
});
const summary = (records: readonly IngestRecord[]) =>
  records.map((r) => [r.bookingDate, r.amount, r.description]);

describe("PA12 importStored gives the results of examples PX1 to PX5", () => {
  it("PX1 incomplete: the new item and the balance are stored, and importedTo stays 03-10", async () => {
    const imports = await afterPX1();
    const after = await contents(imports);
    expect(summary(after.records)).toEqual([
      ["2026-03-09", -4500, "COFFEE 1"],
      [NEXT, -9900, "BOOKS 1"],
    ]);
    expect(after.events).toEqual([]);
    expect(after.balances).toStrictEqual([balanceOf(DAY, 120000, 1), balanceOf(NEXT, 87000, 2)]);
    expect(after.state).toMatchObject({ importedTo: DAY, ...DONE });
  });

  it("PX2 nothing is left to import after it: none, none, and the revision is unchanged", async () => {
    const imports = await afterPX1();
    const before = await contents(imports);
    expect(await importFor(imports, NEXT)).toStrictEqual({ transactions: NONE, balance: NONE });
    expect(await contents(imports)).toStrictEqual(before);
    expect(before.state.importedTo).toBe(DAY);
  });

  it("PX3 complete again: only the missing item is added, and importedTo moves to 03-12", async () => {
    const imports = await afterPX1();
    await storeResponse(imports, 3, laterResponse(THIRD, [COFFEE, BOOKS, SHOP], 84000));
    expect(await importFor(imports, THIRD)).toStrictEqual({
      transactions: imported(1, 0, 0),
      balance: SAVED,
    });
    const after = await contents(imports);
    expect(summary(after.records).sort()).toEqual(
      [
        ["2026-03-09", -4500, "COFFEE 1"],
        [NEXT, -9900, "BOOKS 1"],
        [NEXT, -3000, "SHOP 1"],
      ].sort(),
    );
    expect(after.state).toMatchObject({ importedTo: THIRD, ...DONE });
  });

  it("PX4 look-alikes: one in the incomplete answer and two in the complete one give two records", async () => {
    const twin = booked(NEXT, -4500, "COFFEE 1");
    const imports = await afterI1();
    await storeResponse(
      imports,
      2,
      laterResponse(NEXT, [COFFEE, twin], 87000, { incomplete: ["row-limit"] }),
    );
    expect((await importFor(imports, NEXT)).transactions).toStrictEqual(partly(["row-limit"], 1));
    await storeResponse(imports, 3, laterResponse(THIRD, [COFFEE, twin, twin], 82500));
    expect((await importFor(imports, THIRD)).transactions).toStrictEqual(imported(1, 0, 0));
    const { records } = await contents(imports);
    expect(records.filter((r) => r.bookingDate === NEXT).map((r) => r.bookedKey)).toEqual([
      bookedKey(twin, RULES, 0),
      bookedKey(twin, RULES, 1),
    ]);
    expect(records).toHaveLength(3);
  });

  it("PX5 first import: the item is stored, importedTo stays null, and the progress is never-imported", async () => {
    const raws = { 1: response1({ incomplete: ["errors"] }) };
    const { imports } = await storeWith({ state: SHARED_STATE, raws });
    expect(await importFor(imports, DAY)).toStrictEqual({
      transactions: partly(["errors"], 1),
      balance: SAVED,
    });
    expect((await contents(imports)).state).toStrictEqual(stateWith(DONE));
    expect(await storedImportProgress(imports, ACC)).toStrictEqual({
      ok: true,
      value: { kind: "never-imported", lastTried: DAY, triedOnOtherDay: false },
    });
  });
});

// ---- PA2: one import with inserts, updates and events, into an account with a history ----

const EARLIER: readonly IngestRecord[] = [
  bookedRecord(booked(mar(2), -4500, "COFFEE 1")),
  bookedRecord(booked(mar(5), -3000, "SHOP 4")),
  pendingRecord(pending(mar(8), -12000, "GROCERY 1")),
  pendingRecord(pending(mar(7), -7000, "SHOP 2")),
  pendingRecord(pending("2026-02-20", -9900, "HOLD 1")),
];
const ITEMS = [
  booked(mar(2), -4500, "COFFEE 1"),
  booked(mar(5), -3000, "SHOP 4 REF 9"),
  booked(mar(9), -12500, "GROCERY 1"),
  booked(mar(9), 25000, "REFUND 1"),
  pending("2026-02-20", -9900, "HOLD 1"),
  pending(mar(10), -800, "SHOP 3"),
];
/** Not in alphabetical order, and not in the reverse of it. */
const REASONS = ["errors", "skipped", "row-limit"];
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
/** The import is a day later than the response. */
const TODAY = NEXT;

const pagesOf = (pendingComplete: boolean) =>
  fakePages(
    ITEMS,
    { from: "2026-03-01", to: DAY },
    { leftOut: 2, incomplete: REASONS, pendingComplete },
  );
/** The plan of the batch with `pendingComplete` false. */
const EXPECTED = plan(EARLIER, fakeBatch(ACC, pagesOf(false), "raw:acc-001:3"), undefined, TODAY);

/** Imports response 3, an incomplete answer, into an account with a history. */
async function importInto(over: Partial<FetchState> = {}, pendingComplete = true) {
  const raw: RawResponse = {
    day: DAY,
    transactions: pagesOf(pendingComplete),
    balances: "-4200",
  };
  const { imports, revision } = await storeWith({
    state: { ...HISTORY, ...over },
    raws: { 1: { ...raw, day: "2026-03-08" }, 3: raw },
    records: EARLIER.map(docOf),
  });
  const watched = watch(imports);
  const outcome = await importFor(watched.imports, TODAY);
  return { imports, revision, outcome, commits: watched.commits(), raw };
}

describe("PA2 the import of an incomplete answer", () => {
  it("the outcome has the four counts of the plan and the reasons in the order of the route", async () => {
    const { outcome } = await importInto();
    expect(outcome).toStrictEqual({ transactions: partly(REASONS, 2, 3, 3, 2), balance: SAVED });
    expect([EXPECTED.inserts, EXPECTED.updates, EXPECTED.events].map((l) => l.length)).toEqual([
      2, 3, 3,
    ]);
  });

  it("the records are those of applyPlan and the events those of the plan with pendingComplete false, each with today", async () => {
    for (const pendingComplete of [true, false]) {
      const { imports } = await importInto({}, pendingComplete);
      expect(await storedRecords(imports, ACC)).toStrictEqual({
        ok: true,
        value: apply(EARLIER, EXPECTED),
      });
      const { events, state } = await contents(imports);
      expect(events).toStrictEqual(EXPECTED.events.map((event) => ({ day: TODAY, event })));
      expect(state.importedTo).toBe("2026-03-08");
    }
  });

  it("the balance is saved for the day of the response, both pointers are null, and the raw response stays", async () => {
    const { imports, outcome, raw } = await importInto();
    expect(outcome.transactions).toHaveProperty("incomplete", REASONS);
    const after = await contents(imports);
    expect(after.balances).toStrictEqual([balanceOf(DAY, -4200, 3)]);
    expect(after.state).toMatchObject(DONE);
    expect(okOf(await imports.raw(ACC, 3))).toStrictEqual(raw);
  });

  it("importedTo and every other field of the state are unchanged: null, before, at and after window.to", async () => {
    for (const importedTo of [null, "2026-02-01", "2026-03-09", DAY, NEXT]) {
      const { imports } = await importInto({ importedTo });
      expect((await contents(imports)).state).toStrictEqual({ ...HISTORY, importedTo, ...DONE });
    }
  });

  it("all of it is one commit", async () => {
    const { imports, revision, outcome, commits } = await importInto();
    expect(outcome.transactions).toHaveProperty("incomplete", REASONS);
    expect(commits).toBe(1);
    expect((await contents(imports)).revision).toBe(revision + 1);
  });

  it("without a balance to save, the transactions alone are imported in the same way", async () => {
    const { imports, outcome } = await importInto({ pendingBalance: null });
    expect(outcome).toStrictEqual({ transactions: partly(REASONS, 2, 3, 3, 2), balance: NONE });
    const after = await contents(imports);
    expect(after.balances).toEqual([]);
    expect(after.state).toStrictEqual({ ...HISTORY, ...DONE });
  });
});

// ---- PA3 and PA4 ----

/**
 * A stored pending record inside the window. "COFFEE 1" does not match it: the amounts differ by more than the
 * tolerance of 5000 øre. It is not stale on 03-10.
 */
const HOLD = pendingRecord(pending(mar(8), -12000, "SHOP 2"));

/** Imports response 1 with "COFFEE 1" alone into a store that holds `HOLD`; `importedTo` is 03-08 before. */
async function importOverHold(o: PageOptions) {
  const { imports } = await storeWith({
    state: stateWith({ importedTo: "2026-03-08" }),
    raws: { 1: response1(o) },
    records: [docOf(HOLD)],
  });
  const outcome = await importFor(imports, DAY);
  const after = await contents(imports);
  return { outcome, after, hold: after.records.find((r) => r.id === HOLD.id) };
}
const VANISHED = [{ day: DAY, event: { kind: "pending-vanished", id: HOLD.id } }];

describe("PA3 no item vanishes because of an incomplete answer", () => {
  it("a pending record that matches no item stays as it is, without an event, whatever pendingComplete is", async () => {
    for (const pendingComplete of [true, false]) {
      const { outcome, after, hold } = await importOverHold({
        pendingComplete,
        incomplete: ["errors"],
      });
      expect(outcome.transactions).toStrictEqual(partly(["errors"], 1));
      expect(hold).toStrictEqual(HOLD);
      expect(after.events).toEqual([]);
    }
  });

  it("with the same batch, pendingComplete true and no reason, it becomes vanished", async () => {
    const { outcome, after, hold } = await importOverHold({ pendingComplete: true });
    expect(outcome.transactions).toStrictEqual(imported(1, 1, 1));
    expect(hold).toStrictEqual({ ...HOLD, status: "vanished" });
    expect(after.events).toStrictEqual(VANISHED);
  });
});

describe("PA4 an empty list of reasons is a complete answer", () => {
  it("everything is as without the key: importedTo moves, pendingComplete counts, and the outcome has no key incomplete", async () => {
    for (const { pendingComplete, transactions, events } of [
      { pendingComplete: true, transactions: imported(1, 1, 1), events: VANISHED },
      { pendingComplete: false, transactions: imported(1, 0, 0), events: [] },
    ]) {
      const empty = await importOverHold({ pendingComplete, incomplete: [] });
      expect(empty.outcome).toStrictEqual({ transactions, balance: SAVED });
      expect(empty.after.state.importedTo).toBe(DAY);
      expect(empty.after.events).toStrictEqual(events);
      const without = await importOverHold({ pendingComplete });
      expect(empty.outcome).toStrictEqual(without.outcome);
      expect(empty.after).toStrictEqual(without.after);
    }
  });
});

// ---- PA5 and PA9 ----

describe("PA5 the first import", () => {
  it("after an incomplete answer there is no imported day; a complete answer after it gives its window.to", async () => {
    const raws = { 1: response1({ incomplete: ["errors"] }) };
    const { imports } = await storeWith({ state: SHARED_STATE, raws });
    await importFor(imports, DAY);
    expect(await storedImportedTo(imports, ACC)).toStrictEqual({ ok: true, value: null });

    // A second incomplete answer, on another day.
    await storeResponse(imports, 2, laterResponse(NEXT, [COFFEE], 0, { incomplete: ["errors"] }));
    await importFor(imports, NEXT);
    expect(await storedImportedTo(imports, ACC)).toStrictEqual({ ok: true, value: null });
    expect(await storedImportProgress(imports, ACC)).toStrictEqual({
      ok: true,
      value: { kind: "never-imported", lastTried: NEXT, triedOnOtherDay: true },
    });

    await storeResponse(imports, 3, laterResponse(THIRD, [COFFEE], 0));
    await importFor(imports, THIRD);
    expect(await storedImportedTo(imports, ACC)).toStrictEqual({ ok: true, value: THIRD });
    expect(await storedImportProgress(imports, ACC)).toStrictEqual({
      ok: true,
      value: { kind: "imported", to: THIRD },
    });
  });
});

describe("PA9 a complete answer after incomplete ones", () => {
  it("adds only the missing items, moves importedTo, and each balance is saved for its own day", async () => {
    const imports = await afterI1();
    const incomplete = ["row-limit"];
    await storeResponse(imports, 2, laterResponse(NEXT, [BOOKS], 87000, { incomplete }));
    expect((await importFor(imports, NEXT)).transactions).toStrictEqual(partly(incomplete, 1));
    await storeResponse(imports, 3, laterResponse(THIRD, [COFFEE, SHOP], 86000, { incomplete }));
    expect((await importFor(imports, THIRD)).transactions).toStrictEqual(partly(incomplete, 1));
    expect((await contents(imports)).state.importedTo).toBe(DAY);

    const last = booked("2026-03-13", -100, "KIOSK 1");
    await storeResponse(
      imports,
      4,
      laterResponse("2026-03-13", [COFFEE, BOOKS, SHOP, last], 85900),
    );
    expect((await importFor(imports, "2026-03-13")).transactions).toStrictEqual(imported(1, 0, 0));
    const after = await contents(imports);
    expect(after.records.map((r) => r.bookedKey).sort()).toEqual(
      [COFFEE, BOOKS, SHOP, last].map((t) => bookedKey(t)).sort(),
    );
    expect(after.state.importedTo).toBe("2026-03-13");
    expect(after.balances).toStrictEqual([
      balanceOf(DAY, 120000, 1),
      balanceOf(NEXT, 87000, 2),
      balanceOf(THIRD, 86000, 3),
      balanceOf("2026-03-13", 85900, 4),
    ]);
  });

  it("look-alikes with different texts: the stored record keeps its text with an event booked-changed, and number 1 is added", async () => {
    // Same day and amount; "KIOSK A" comes before "KIOSK B" in the order of the fingerprints.
    const a = booked(NEXT, -2500, "KIOSK A");
    const b = booked(NEXT, -2500, "KIOSK B");
    const imports = await afterI1();
    await storeResponse(
      imports,
      2,
      laterResponse(NEXT, [COFFEE, b], 87000, { incomplete: ["skipped"] }),
    );
    expect((await importFor(imports, NEXT)).transactions).toStrictEqual(partly(["skipped"], 1));
    await storeResponse(imports, 3, laterResponse(THIRD, [COFFEE, a, b], 84500));
    expect((await importFor(imports, THIRD)).transactions).toStrictEqual(imported(1, 1, 1));

    const { records, events } = await contents(imports);
    const kiosk = records.filter((r) => r.bookingDate === NEXT);
    expect(kiosk.map((r) => [r.bookedKey, r.amount, r.description])).toEqual([
      [bookedKey(b, RULES, 0), -2500, "KIOSK B"],
      [bookedKey(b, RULES, 1), -2500, "KIOSK B"],
    ]);
    expect(events).toMatchObject([
      {
        day: THIRD,
        event: {
          kind: "booked-changed",
          id: bookedKey(b, RULES, 0),
          stored: { description: "KIOSK B" },
          delivered: { description: "KIOSK A" },
        },
      },
    ]);
  });
});
