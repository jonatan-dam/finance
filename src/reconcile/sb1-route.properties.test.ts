// T189 reconcile, SB1 route: property tests for compareBalances with `referenceDate` null, as every balance of this route
// has it (src/reconcile/SPEC.md § What the check gets from this route, § Invariants on the SB1 route; criteria BV3 and
// BV9). A property about results counts the cases it met and requires each kind. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays, m, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // the fixed fast-check seed
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, comparisonOf } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { AVAILABLE, BALANCE } from "../../tests/helpers/reconcile-sb1.js";
import type { IsoDate } from "../core/index.js";
import type {
  BalanceCheckInput,
  BalanceComparison,
  BalanceUnknown,
  BookedAmount,
  SavedBalance,
} from "./index.js";
import { compareBalances } from "./index.js";

const RUNS = { numRuns: 1_000 };
/** A property calls the function up to some ten times a run: more than the usual limit on a busy machine. */
const LIMIT_MS = 30_000;

/** Counts what a property met, and requires each kind at least once at the end. */
function tally<K extends string>(...kinds: readonly K[]) {
  const counts = new Map<string, number>(kinds.map((kind) => [kind, 0]));
  return {
    count: (kind: K) => counts.set(kind, (counts.get(kind) ?? 0) + 1),
    expectEach: () => {
      for (const [kind, n] of counts) expect(n, `no case of "${kind}"`).toBeGreaterThan(0);
    },
  };
}

const sum = (amounts: readonly number[]): number => amounts.reduce((a, b) => a + b, 0);

// ---- BV3: any balances and records, without a reference date ----

const dayArb = fc.integer({ min: 1, max: 12 }).map(mar);
/** Days among those of the balances, and far before and after them. */
const bookingDateArb: fc.Arbitrary<IsoDate> = fc.oneof(
  { weight: 4, arbitrary: dayArb },
  { weight: 1, arbitrary: fc.constantFrom<IsoDate>("2025-12-31", "2026-02-28", "2027-01-01") },
);
const smallArb = fc.constantFrom(0, 1, -1, 100, -100, 200, -200, 300, -300, 1_000).map(m);
const balanceArb: fc.Arbitrary<SavedBalance> = fc.record({
  number: fc.integer({ min: 1, max: 14 }),
  day: dayArb,
  amount: smallArb,
  balanceType: fc.constantFrom(BALANCE, BALANCE, BALANCE, BALANCE, AVAILABLE),
  referenceDate: fc.constant(null),
});
const recordArb: fc.Arbitrary<BookedAmount> = fc.record({
  number: fc.integer({ min: 1, max: 14 }),
  bookingDate: bookingDateArb,
  amount: smallArb,
});
const inputArb: fc.Arbitrary<BalanceCheckInput> = fc.record({
  balances: fc.uniqueArray(balanceArb, { selector: ({ number }) => number, maxLength: 9 }),
  records: fc.array(recordArb, { minLength: 1, maxLength: 6 }),
  importedTo: fc.oneof(
    { weight: 1, arbitrary: fc.constant(null) },
    { weight: 6, arbitrary: fc.constant(mar(12)) },
    { weight: 3, arbitrary: dayArb },
  ),
  rules: fc.record({
    balanceType: fc.constant(BALANCE),
    sign: fc.constantFrom("owed_negative" as const, "owed_positive" as const),
    from: fc.oneof({ weight: 5, arbitrary: fc.constant(null) }, { weight: 1, arbitrary: dayArb }),
    toleranceOre: fc.constantFrom(0, 0, 1, 100).map(m),
  }),
});
const lowestOf = (records: readonly BookedAmount[]): number =>
  Math.min(...records.map(({ number }) => number));

/**
 * The numbers of the balances that are used, by results only: whether a balance is used does not depend on the other
 * balances, so each is compared alone with one more balance that passes every rule. Fails when the result for all
 * balances together does not fit them.
 */
function usedNumbers(input: BalanceCheckInput): number[] {
  const { importedTo, rules } = input;
  if (importedTo === null || (rules.from !== null && importedTo < rules.from)) return [];
  const last = bal(100, 0, { day: importedTo, balanceType: rules.balanceType });
  const used = input.balances
    .filter((b) => compareBalances({ ...input, balances: [b, last] }).kind !== "unknown")
    .sort((a, b) => a.number - b.number);
  const together = compareBalances(input);
  expect(together.kind === "unknown").toBe(used.length < 2);
  if (together.kind !== "unknown")
    expect(together).toMatchObject({
      from: used[0]?.day,
      to: used.at(-1)?.day,
      compared: used.length,
    });
  return used.map(({ number }) => number);
}

describe("BV3 days", () => {
  it(
    "any other bookingDate for records whose number is above the lowest one gives a deep-equal result",
    () => {
      const met = tally("equal", "mismatch", "unconfirmed", "unknown", "another day");
      const redated = inputArb.chain((input) =>
        fc.record({
          input: fc.constant(input),
          dates: fc.array(bookingDateArb, {
            minLength: input.records.length,
            maxLength: input.records.length,
          }),
        }),
      );
      fc.assert(
        fc.property(redated, ({ input, dates }) => {
          const lowest = lowestOf(input.records);
          const records = input.records.map((record, i) =>
            record.number === lowest
              ? record
              : { ...record, bookingDate: dates[i] ?? record.bookingDate },
          );
          const result = compareBalances(input);
          expect(compareBalances({ ...input, records })).toStrictEqual(result);
          met.count(result.kind);
          if (records.some(({ bookingDate }, i) => bookingDate !== input.records[i]?.bookingDate))
            met.count("another day");
        }),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "with an earlier bookingDate for a record with the lowest number, the balances used are the same or fewer, and each one left out has a number below it",
    () => {
      const met = tally("the same", "fewer", "fewer, and still compared", "none left to compare");
      const earlier = fc.record({
        input: inputArb,
        pick: fc.nat({ max: 5 }),
        days: fc.integer({ min: 1, max: 20 }),
      });
      fc.assert(
        fc.property(earlier, ({ input, pick, days }) => {
          const lowest = lowestOf(input.records);
          const first = input.records.filter(({ number }) => number === lowest);
          const chosen = first[pick % first.length];
          const records = input.records.map((record) =>
            record === chosen
              ? { ...record, bookingDate: addDays(record.bookingDate, -days) }
              : record,
          );
          const before = usedNumbers(input);
          const after = usedNumbers({ ...input, records });
          expect(before).toEqual(expect.arrayContaining(after));
          const leftOut = before.filter((number) => !after.includes(number));
          for (const number of leftOut) expect(number).toBeLessThan(lowest);
          met.count(leftOut.length === 0 ? "the same" : "fewer");
          if (leftOut.length > 0 && after.length >= 2) met.count("fewer, and still compared");
          if (before.length >= 2 && after.length < 2) met.count("none left to compare");
        }),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );
});

// ---- BV9: items that the balance and the records have from different fetches ----

/** `inBalance` and `inRecords` are the index of the first fetch that has the item; the count of fetches means never. */
type Item = {
  readonly amount: number;
  readonly inBalance: number;
  readonly inRecords: number;
  readonly bookingDate: IsoDate;
};
type Fetch = { readonly number: number; readonly day: IsoDate; readonly balanceType: string };
type LagWorld = {
  readonly fetches: readonly Fetch[];
  readonly items: readonly Item[];
  readonly input: BalanceCheckInput;
};

/** Mostly a few round amounts, so that lags of several items can cancel; also large ones, far inside the safe range. */
const amountArb = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom(0, -100, 100, -200, 200, -300, 300, -12_000) },
  { weight: 1, arbitrary: fc.integer({ min: -1_000_000_000_000, max: 1_000_000_000_000 }) },
);
const itemArb = (count: number): fc.Arbitrary<Item> =>
  fc
    .record({
      amount: amountArb,
      inBalance: fc.integer({ min: 0, max: count }),
      lag: fc.constantFrom(-3, -2, -1, -1, 0, 0, 0, 1, 1, 2, 3),
      bookingDate: fc.oneof(dayArb, fc.constantFrom<IsoDate>("2026-02-20", "2026-02-28")),
    })
    .map(({ lag, ...item }) => ({
      ...item,
      inRecords: Math.min(count, Math.max(0, item.inBalance + lag)),
    }));
/** Numbers and days rise with each fetch, and a fetch can be missing in between. */
const fetchesArb = (count: number): fc.Arbitrary<Fetch[]> =>
  fc
    .array(
      fc.record({
        numbers: fc.integer({ min: 1, max: 2 }),
        days: fc.integer({ min: 1, max: 3 }),
        balanceType: fc.constantFrom(...Array<string>(7).fill(BALANCE), AVAILABLE),
      }),
      { minLength: count, maxLength: count },
    )
    .map((steps) =>
      steps.map(({ balanceType }, i) => ({
        number: sum(steps.slice(0, i + 1).map(({ numbers }) => numbers)),
        day: mar(sum(steps.slice(0, i + 1).map(({ days }) => days))),
        balanceType,
      })),
    );
/** An item as `r0` of the examples: the first balance and the first answer have it. */
const BASE: Item = { amount: -5_000, inBalance: 0, inRecords: 0, bookingDate: "2026-02-20" };

const lagWorldArb: fc.Arbitrary<LagWorld> = fc.integer({ min: 2, max: 7 }).chain((count) =>
  fc
    .record({
      fetches: fetchesArb(count),
      lagging: fc.array(itemArb(count), { maxLength: 7 }),
      withBase: fc.constantFrom(true, true, false),
      opening: fc.constantFrom(0, 100_000, -100_000, 1_000_000_000_000),
      // An index of a fetch, mostly the last one for `importedTo` and none for `from`.
      importedTo: fc.oneof(
        { weight: 4, arbitrary: fc.constant(count - 1) },
        { weight: 1, arbitrary: fc.nat({ max: count - 1 }) },
      ),
      from: fc.oneof(
        { weight: 5, arbitrary: fc.constant(null) },
        { weight: 1, arbitrary: fc.nat({ max: count - 1 }) },
      ),
    })
    .map(({ fetches, lagging, withBase, opening, importedTo, from }) => {
      const items = withBase ? [BASE, ...lagging] : lagging;
      const input: BalanceCheckInput = {
        balances: fetches.map(({ number, day, balanceType }, i) => ({
          number,
          day,
          balanceType,
          referenceDate: null,
          amount: m(
            opening + sum(items.filter((x) => x.inBalance <= i).map(({ amount }) => amount)),
          ),
        })),
        records: items.flatMap(({ amount, inRecords, bookingDate }) => {
          const number = fetches[inRecords]?.number;
          return number === undefined ? [] : [{ number, bookingDate, amount: m(amount) }];
        }),
        importedTo: fetches[importedTo]?.day ?? null,
        rules: {
          balanceType: BALANCE,
          sign: "owed_negative",
          from: from === null ? null : (fetches[from]?.day ?? null),
          toleranceOre: m(0),
        },
      };
      return { fetches, items, input };
    }),
);

/** The indexes of the balances that § Which balances are used lets through; rule 3 never applies on this route. */
function usedIndexes({ input }: LagWorld): number[] {
  const { balances, records, importedTo, rules } = input;
  const lowest = lowestOf(records); // Infinity without records
  return balances.flatMap(({ number, day, balanceType }, i) => {
    const isBeforeFirstImport =
      records.length > 0 &&
      number < lowest &&
      records.some((r) => r.number === lowest && r.bookingDate <= day);
    const isUsed =
      balanceType === rules.balanceType &&
      (rules.from === null || day >= rules.from) &&
      importedTo !== null &&
      day <= importedTo &&
      !isBeforeFirstImport;
    return isUsed ? [i] : [];
  });
}

/** The items that balance `i` has and the records do not, minus those that the records have and it does not. */
function differenceAt({ items }: LagWorld, i: number): number {
  const onlyInBalance = items.filter((x) => x.inBalance <= i && x.inRecords > i);
  const onlyInRecords = items.filter((x) => x.inRecords <= i && x.inBalance > i);
  const amounts = (list: readonly Item[]): number => sum(list.map(({ amount }) => amount));
  return amounts(onlyInBalance) - amounts(onlyInRecords);
}

type Case = {
  readonly input: BalanceCheckInput;
  readonly result: BalanceComparison;
  /** The difference at each used balance, oldest first; the first is 0. */
  readonly differences: readonly number[];
};
/** Runs `check` for worlds of which at least two balances are used and the first agrees with the records. */
function forEachCase(check: (c: Case) => void): void {
  fc.assert(
    fc.property(lagWorldArb, (world) => {
      const used = usedIndexes(world);
      const differences = used.map((i) => differenceAt(world, i));
      fc.pre(used.length >= 2 && differences[0] === 0);
      check({
        input: world.input,
        result: comparisonOf(compareBalances(world.input)),
        differences,
      });
    }),
    RUNS,
  );
}
/** The newest difference and the one before it. */
const lastTwo = (differences: readonly number[]): readonly [newest: number, before: number] => [
  differences.at(-1) ?? 0,
  differences.at(-2) ?? 0,
];
const negated = (amount: number): number => 0 - amount; // never -0

describe("BV9 § Invariants on the SB1 route", () => {
  it(
    "difference is the sum of the items that only the newest used balance has, minus the sum of those that only the records have",
    () => {
      const met = tally("positive", "negative", "zero");
      forEachCase(({ result, differences }) => {
        const [newest] = lastTwo(differences);
        expect(result.difference).toBe(newest);
        met.count(newest === 0 ? "zero" : newest > 0 ? "positive" : "negative");
      });
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "the result is equal, without a gap, exactly when that difference is 0, whatever the lags before it were",
    () => {
      const met = tally("equal, never a lag", "equal after a lag", "equal after two", "not equal");
      forEachCase(({ result, differences }) => {
        const [newest] = lastTwo(differences);
        expect(result.kind === "equal").toBe(newest === 0);
        expect(result.gaps.length === 0).toBe(newest === 0);
        const lags = differences.filter((d) => d !== 0).length;
        if (newest !== 0) met.count("not equal");
        else if (lags === 0) met.count("equal, never a lag");
        else met.count(lags === 1 ? "equal after a lag" : "equal after two");
      });
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "the result is mismatch exactly when the newest used balance and the one before it both have a difference, and unconfirmed when only the newest has",
    () => {
      const met = tally("both", "only the newest", "only the one before", "neither");
      forEachCase(({ result, differences }) => {
        const [newest, before] = lastTwo(differences);
        expect(result.kind === "mismatch").toBe(newest !== 0 && before !== 0);
        expect(result.kind === "unconfirmed").toBe(newest !== 0 && before === 0);
        if (newest === 0) met.count(before === 0 ? "neither" : "only the one before");
        else met.count(before === 0 ? "only the newest" : "both");
      });
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "turning the amounts of all records round and choosing the other sign gives the same kinds, days and counts, and every difference with the opposite sign",
    () => {
      const met = tally("equal", "mismatch", "unconfirmed");
      forEachCase(({ input, result }) => {
        const turned: BalanceComparison | BalanceUnknown = compareBalances({
          ...input,
          records: input.records.map((r) => ({ ...r, amount: m(negated(r.amount)) })),
          rules: { ...input.rules, sign: "owed_positive" },
        });
        expect(turned).toStrictEqual({
          ...result,
          difference: negated(result.difference),
          gaps: result.gaps.map((gap) => ({ ...gap, difference: negated(gap.difference) })),
        });
        met.count(result.kind);
      });
      met.expectEach();
    },
    LIMIT_MS,
  );
});
