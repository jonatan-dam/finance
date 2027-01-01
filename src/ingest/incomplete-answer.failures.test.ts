// T182 ingest: an incomplete answer that cannot be imported, and what an outcome never holds (src/ingest/SPEC.md
// § Incomplete answer; acceptance criteria PA6 and PA11). Each failure is imported twice, in two stores with the same
// data: the route gives reasons in one and none in the other. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  answer,
  bankOf,
  crashAfterCommit,
  FETCHED,
  outcomeOf,
  RESPONSE,
  routeOf,
  runAt,
  skipped,
  storeError,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bothFailed,
  contents,
  docOf,
  failed,
  fakeBatch,
  fakePages,
  fakeRoute,
  importStored,
  partly,
  type RawResponse,
  SAVED,
  stateWith,
  storeWith,
  watch,
} from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC,
  batch,
  booked,
  bookedRecord,
  mar,
  pending,
  pendingRecord,
} from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { winter } from "../../tests/helpers/schedule.js";
import type { FetchBatch } from "../core/index.js";
import type { ImportRepository } from "../store/index.js";
import type { AccountOutcome, BankRoute, IngestError, IngestRecord } from "./index.js";

installGuards();

const DAY = "2026-03-10";
const REASONS = ["skipped", "errors"];
const STATE = stateWith({ importedTo: "2026-03-05", expiredConsent: "c0" });
const HELD = [
  pendingRecord(pending(mar(8), -12000, "GROCERY 1")),
  pendingRecord(pending(mar(7), -7000, "SHOP 2")),
  bookedRecord(booked(mar(2), -4500, "COFFEE 1")),
];
/** Imported over `HELD` as an incomplete answer: one insert, and one update with an event. */
const RAW: RawResponse = {
  day: DAY,
  transactions: fakePages(
    [
      booked(mar(2), -4500, "COFFEE 1"),
      booked(mar(9), -12500, "GROCERY 1"),
      booked(DAY, -800, "X"),
    ],
    { from: "2026-03-01", to: DAY },
  ),
  balances: "-4200",
};

/** `over` on the fake route; with `reasons`, every result of its transactions parser has them. */
function routeWith(over: Partial<BankRoute>, reasons: readonly string[] | null): BankRoute {
  const { route } = fakeRoute(over);
  if (reasons === null) return route;
  return {
    ...route,
    parseTransactions: (...args) => {
      const parsed = route.parseTransactions(...args);
      return parsed.ok ? { ok: true, value: { ...parsed.value, incomplete: reasons } } : parsed;
    },
  };
}

type Commit = ImportRepository["commit"];
type Setup = {
  readonly records?: readonly IngestRecord[];
  readonly over?: Partial<BankRoute>;
  /** Replaces the import's own commits; `real` is that of the store. */
  readonly commit?: (imports: ImportRepository, ...args: Parameters<Commit>) => ReturnType<Commit>;
};

async function importWith(reasons: readonly string[] | null, o: Setup) {
  const { imports } = await storeWith({
    state: STATE,
    raws: { 1: RAW },
    records: (o.records ?? HELD).map(docOf),
  });
  const before = await contents(imports);
  const { commit } = o;
  const over: Partial<ImportRepository> =
    commit === undefined ? {} : { commit: (...args) => commit(imports, ...args) };
  const watched = watch(imports, over);
  const outcome = await importStored(watched.imports, routeWith(o.over ?? {}, reasons), ACC, DAY);
  const after = { ...(await contents(imports)), raw: okOf(await imports.raw(ACC, 1)) };
  return { outcome, before, after, commits: watched.commits() };
}

/** Imports with and without reasons: the outcome is `outcome`, and both leave the same data. */
async function expectSame(outcome: unknown, o: Setup) {
  const withReasons = await importWith(REASONS, o);
  const without = await importWith(null, o);
  expect(withReasons.outcome).toStrictEqual(outcome);
  expect(without.outcome).toStrictEqual(outcome);
  expect(withReasons.after).toStrictEqual(without.after);
  expect(withReasons.commits).toBe(without.commits);
  return withReasons;
}

const parsing = (b: FetchBatch): Partial<BankRoute> => ({
  parseTransactions: () => ({ ok: true, value: { batch: b, leftOut: 0 } }),
});
const ONE = booked(mar(9), -100, "SHOP 1");

/** One batch for each `IngestError` that a batch can cause. */
const REFUSED: readonly { readonly code: IngestError["kind"]; readonly batch: FetchBatch }[] = [
  { code: "account-mismatch", batch: batch([{ ...ONE, accountId: "acc-002" }]) },
  { code: "missing-booking-date", batch: batch([{ ...ONE, bookingDate: null }]) },
  { code: "missing-field", batch: batch([{ ...ONE, fields: {} }]) },
  { code: "invalid-window", batch: batch([ONE], { window: { from: mar(10), to: mar(9) } }) },
  { code: "invalid-date", batch: batch([booked("2026-02-30", -100, "SHOP 1")]) },
  {
    code: "amount-out-of-range",
    batch: batch([booked(mar(9), Number.MAX_SAFE_INTEGER, "BIG 1")]),
  },
];

describe("PA6 an incomplete answer that cannot be imported fails like a complete one", () => {
  for (const { code, batch: refused } of REFUSED) {
    it(`the plan gives ${code}: failed, the pointer stays, and only the balance is saved`, async () => {
      const { before, after } = await expectSame(
        { transactions: failed(code), balance: SAVED },
        { over: parsing(refused) },
      );
      expect(after.state).toStrictEqual({ ...STATE, pendingBalance: null });
      expect(after.records).toStrictEqual(before.records);
      expect(after.events).toEqual([]);
    });
  }

  it("a batch for another account: failed, with and without stored records", async () => {
    const over: Partial<BankRoute> = {
      parseTransactions: (_accountId, raw, rawRef) => ({
        ok: true,
        value: { batch: fakeBatch("acc-002", raw, rawRef), leftOut: 0 },
      }),
    };
    for (const records of [HELD, []]) {
      const { before, after } = await expectSame(
        { transactions: failed("account-mismatch"), balance: SAVED },
        { over, records },
      );
      expect(after.state).toStrictEqual({ ...STATE, pendingBalance: null });
      expect(after.records).toStrictEqual(before.records);
    }
  });

  it("the commit fails with storage: both parts failed, and nothing is changed", async () => {
    const { before, after, commits } = await expectSame(bothFailed("storage"), {
      commit: () => storeError("storage"),
    });
    expect(commits).toBe(1);
    expect(after).toMatchObject(before);
    expect(after.state).toStrictEqual(STATE);
  });

  /** Another run commits just before each of the first `conflicts` commits of the import. */
  function conflicting(conflicts: number): Setup {
    // Counted per store: the two imports of `expectSame` do not share it.
    const seen = new Map<ImportRepository, number>();
    return {
      commit: async (imports, ...args) => {
        const n = (seen.get(imports) ?? 0) + 1;
        seen.set(imports, n);
        if (n <= conflicts) {
          const { revision, state } = okOf(await imports.state(ACC));
          const pausedUntil = `2026-03-10T15:0${String(n)}:00.000Z`;
          okOf(
            await imports.commit(ACC, revision, { state: { ...(state as object), pausedUntil } }),
          );
        }
        return imports.commit(...args);
      },
    };
  }

  it("three conflicts: both parts failed with conflict, and only the other run's changes are stored", async () => {
    const { before, after, commits } = await expectSame(bothFailed("conflict"), conflicting(3));
    expect(commits).toBe(3);
    expect(after.state).toStrictEqual({ ...STATE, pausedUntil: "2026-03-10T15:03:00.000Z" });
    expect(after.records).toStrictEqual(before.records);
    expect(after.balances).toEqual([]);
  });

  it("one conflict: it is imported on the newest state, and importedTo stays", async () => {
    const { outcome, before, after, commits } = await importWith(REASONS, conflicting(1));
    expect(outcome).toStrictEqual({ transactions: partly(REASONS, 1, 1, 1), balance: SAVED });
    expect(commits).toBe(2);
    expect(after.records).toHaveLength(before.records.length + 1);
    expect(after.events).toMatchObject([{ day: DAY, event: { kind: "booked", amountDiff: -500 } }]);
    expect(after.balances).toHaveLength(1);
    expect(after.state).toStrictEqual({
      ...STATE,
      pausedUntil: "2026-03-10T15:01:00.000Z",
      pendingTransactions: null,
      pendingBalance: null,
    });
  });
});

describe("PA11 no outcome of an incomplete answer holds more than counts, codes and reasons", () => {
  const MARKER = "marker-Vq7";
  const AMOUNT = 987654321;
  const ITEMS = [
    booked(mar(9), AMOUNT, `SHOP ${MARKER}`, { entryReference: `id-${MARKER}` }),
    pending(DAY, -AMOUNT, `HOLD ${MARKER}`),
  ];
  const expectClean = (value: unknown): void => {
    const text = JSON.stringify(value);
    expect(text).not.toContain(MARKER);
    expect(text).not.toContain(String(AMOUNT));
  };
  /** A bank whose answers are incomplete; its parser gives one more key, which nobody asked for. */
  function markedBank() {
    const parser = fakeRoute().route;
    const { route } = routeOf(
      (_, window) => answer(window, { items: ITEMS, balance: AMOUNT, incomplete: REASONS }),
      {
        parseTransactions: (...args) => {
          const parsed = parser.parseTransactions(...args);
          if (!parsed.ok) return parsed;
          const value = { ...parsed.value, leftOut: 3, note: MARKER };
          return { ok: true, value };
        },
      },
    );
    return [bankOf(route)];
  }

  it("in a run: the result and the report have the counts, leftOut and the reasons", async () => {
    const { imports } = (await freshStore()).store;
    const reported: AccountOutcome[] = [];
    const outcomes = await runAt(imports, winter(DAY, "06:05"), markedBank(), {
      deps: { report: (o) => void reported.push(o) },
    });
    const transactions = partly(REASONS, 2, 0, 0, 3);
    const expected = [outcomeOf(FETCHED, { imported: { transactions, balance: SAVED } })];
    expect(outcomes).toStrictEqual(expected);
    expect(reported).toStrictEqual(expected);
    expectClean([outcomes, reported]);
    // The setup is real: the marker is in the stored records.
    expect(JSON.stringify((await contents(imports)).records)).toContain(MARKER);
  });

  it("for a response that an earlier run left: the same in retried", async () => {
    const { imports } = (await freshStore()).store;
    await crashAfterCommit(imports, RESPONSE, winter(DAY, "06:05"), markedBank());
    const outcomes = await runAt(imports, winter(DAY, "06:15"), markedBank());
    const transactions = partly(REASONS, 2, 0, 0, 3);
    expect(outcomes).toStrictEqual([
      skipped("not-due", { retried: { transactions, balance: SAVED } }),
    ]);
    expectClean(outcomes);
  });
});
