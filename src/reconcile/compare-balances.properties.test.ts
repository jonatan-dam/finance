// T089 reconcile: property tests for compareBalances (src/reconcile/SPEC.md § Invariants, the list for
// `compareBalances`; also BC4 and BC7). Few different days, amounts and numbers, so that gaps are solved, days are
// equal and records arrive late. A property about results counts the kinds it met. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney } from "../../tests/helpers/money.js"; // also the fixed fast-check seed
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { comparisonOf, gapsOf, TYPE } from "../../tests/helpers/reconcile.js";
import type { BalanceCheckInput, BalanceGap, BookedAmount, SavedBalance } from "./index.js";
import { compareBalances } from "./index.js";

const RUNS = { numRuns: 1_000 };

// ---- Generators ----

const dayArb = fc.integer({ min: 1, max: 12 }).map(mar);
/** Mostly a few round amounts, so that sums meet; also any small amount. */
const amountArb = fc
  .oneof(
    { weight: 4, arbitrary: fc.constantFrom(0, 1, -1, 100, -100, 200, -200, 300, -300, 1_000) },
    { weight: 1, arbitrary: fc.integer({ min: -100_000, max: 100_000 }) },
  )
  .map(m);
const toleranceArb = fc.constantFrom(0, 0, 1, 100, 250).map(m);
const typeArb = fc.constantFrom(TYPE, TYPE, TYPE, TYPE, "CLBD");
const referenceArb = fc.oneof(
  { weight: 4, arbitrary: fc.constant(null) },
  { weight: 1, arbitrary: dayArb },
);
const recordArb = (numbers: fc.Arbitrary<number>): fc.Arbitrary<BookedAmount> =>
  fc.record({ number: numbers, bookingDate: dayArb, amount: amountArb });
const balanceArb = (numbers: fc.Arbitrary<number>): fc.Arbitrary<SavedBalance> =>
  fc.record({
    number: numbers,
    day: dayArb,
    amount: amountArb,
    balanceType: typeArb,
    referenceDate: referenceArb,
  });

const rulesArb = fc.record({
  balanceType: fc.constant(TYPE),
  sign: fc.constantFrom("owed_negative" as const, "owed_positive" as const),
  from: fc.oneof({ weight: 5, arbitrary: fc.constant(null) }, { weight: 1, arbitrary: dayArb }),
  toleranceOre: toleranceArb,
});

/** Days that mostly rise with the number, as when the clock is never put back. */
const sortedDays = (balances: readonly SavedBalance[]): SavedBalance[] => {
  const days = balances.map(({ day }) => day).sort();
  return [...balances]
    .sort((a, b) => a.number - b.number)
    .map((balance, i) => ({ ...balance, day: days[i] ?? balance.day }));
};

const balancesArb = fc
  .tuple(
    fc.uniqueArray(balanceArb(fc.integer({ min: 1, max: 14 })), {
      selector: ({ number }) => number,
      maxLength: 9,
    }),
    fc.constantFrom(true, true, true, false),
  )
  .map(([balances, inOrder]) => (inOrder ? sortedDays(balances) : balances));

const inputArb: fc.Arbitrary<BalanceCheckInput> = fc.record({
  balances: balancesArb,
  records: fc.array(recordArb(fc.integer({ min: 1, max: 14 })), { maxLength: 6 }),
  importedTo: fc.oneof(
    { weight: 1, arbitrary: fc.constant(null) },
    { weight: 6, arbitrary: fc.constant(mar(12)) },
    { weight: 3, arbitrary: dayArb },
  ),
  rules: rulesArb,
});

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
const ofKinds = () => tally("equal", "mismatch", "unconfirmed", "unknown");

describe("§ Invariants, properties of compareBalances", () => {
  it("same input, same result, in any order of balances and records", () => {
    const met = ofKinds();
    const anyOrder = inputArb.chain((input) =>
      fc.record({
        input: fc.constant(input),
        balances: fc.shuffledSubarray([...input.balances], { minLength: input.balances.length }),
        records: fc.shuffledSubarray([...input.records], { minLength: input.records.length }),
      }),
    );
    fc.assert(
      fc.property(anyOrder, ({ input, balances, records }) => {
        const result = compareBalances(input);
        expect(compareBalances(input)).toStrictEqual(result);
        expect(compareBalances({ ...input, balances, records })).toStrictEqual(result);
        met.count(result.kind);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("the gaps explain the difference up to the tolerance, and exactly with tolerance 0", () => {
    const met = tally("exact", "within");
    fc.assert(
      fc.property(inputArb, (input) => {
        const result = compareBalances(input);
        if (result.kind === "unknown") return;
        const explained = result.gaps.reduce((sum, gap) => sum + gap.difference, 0);
        const rest = result.difference - explained;
        expect(Math.abs(rest)).toBeLessThanOrEqual(input.rules.toleranceOre);
        met.count(rest === 0 ? "exact" : "within");
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("every gap is above the tolerance, and only the last one can be unconfirmed; the kind follows from that", () => {
    const met = ofKinds();
    fc.assert(
      fc.property(inputArb, (input) => {
        const result = compareBalances(input);
        met.count(result.kind);
        if (result.kind === "unknown") return;
        expectValidMoney(result.difference);
        for (const [i, gap] of result.gaps.entries()) {
          expectValidMoney(gap.difference);
          expect(Math.abs(gap.difference)).toBeGreaterThan(input.rules.toleranceOre);
          if (i < result.gaps.length - 1) expect(gap.confirmed).toBe(true);
        }
        const confirmed = result.gaps.some((gap) => gap.confirmed);
        expect(result.kind).toBe(
          result.gaps.length === 0 ? "equal" : confirmed ? "mismatch" : "unconfirmed",
        );
        expect(result.compared).toBeGreaterThanOrEqual(2);
        expect(result.compared + result.newerNotCompared).toBeLessThanOrEqual(
          input.balances.length,
        );
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("balances that change by exactly the records in between give equal with difference 0, or unknown", () => {
    const met = tally("equal", "unknown");
    const explained = fc
      .record({ input: inputArb, start: amountArb })
      .map(({ input, start }): BalanceCheckInput => {
        const sumUpTo = (number: number) =>
          input.records.reduce((sum, r) => (r.number <= number ? sum + r.amount : sum), 0);
        return {
          ...input,
          balances: input.balances.map((balance) => ({
            ...balance,
            balanceType: TYPE,
            amount: m(start + sumUpTo(balance.number)),
          })),
          rules: { ...input.rules, sign: "owed_negative" },
        };
      });
    fc.assert(
      fc.property(explained, (input) => {
        const result = compareBalances(input);
        if (result.kind === "unknown") met.count("unknown");
        else {
          expect(result).toMatchObject({ kind: "equal", difference: 0, gaps: [] });
          met.count("equal");
        }
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("adding the same amount to all balances changes nothing", () => {
    const met = ofKinds();
    fc.assert(
      fc.property(inputArb, amountArb, (input, limit) => {
        const balances = input.balances.map((b) => ({ ...b, amount: m(b.amount + limit) }));
        const result = compareBalances(input);
        expect(compareBalances({ ...input, balances })).toStrictEqual(result);
        met.count(result.kind);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("turning the sign of all balances round and choosing the other sign gives the same result", () => {
    const met = ofKinds();
    fc.assert(
      fc.property(inputArb, (input) => {
        const balances = input.balances.map((b) => ({ ...b, amount: m(0 - b.amount) }));
        const sign = input.rules.sign === "owed_negative" ? "owed_positive" : "owed_negative";
        const result = compareBalances(input);
        expect(
          compareBalances({ ...input, balances, rules: { ...input.rules, sign } }),
        ).toStrictEqual(result);
        met.count(result.kind);
      }),
      RUNS,
    );
    met.expectEach();
  });

  it("one new response keeps the gaps, solves one run of them, or adds one at the end", () => {
    const met = tally("same", "solved one", "solved a run", "added");
    /** An input as the SPEC asks for, and the balance and records that the next response brings. */
    const nextArb = fc
      .record({
        input: inputArb,
        last: fc.integer({ min: 0, max: 2 }),
        first: recordArb(fc.integer({ min: 1, max: 14 })),
        added: balanceArb(fc.integer({ min: 15, max: 18 })),
        solves: fc.option(fc.nat()),
        records: fc.array(recordArb(fc.integer({ min: 15, max: 18 })), { maxLength: 3 }),
      })
      .map(({ input, last, first, added, solves, records }) => {
        const importedTo = mar(12 + last);
        const before: BalanceCheckInput = {
          ...input,
          importedTo,
          records: [first, ...input.records],
        };
        // The new day is on or after `importedTo`.
        let balance: SavedBalance = { ...added, day: mar(12 + last + (added.number % 2)) };
        // Often a balance that takes back a run of open gaps, which chance alone seldom gives.
        const newest = [...input.balances].sort((a, b) => b.number - a.number)[0];
        const gaps = gapsOf(compareBalances(before));
        if (solves !== null && newest !== undefined && gaps.length > 0) {
          const start = solves % gaps.length;
          const run = gaps.slice(start, start + 1 + (solves % 3));
          const back = run.reduce((sum, gap) => sum + gap.difference, 0);
          const turned = input.rules.sign === "owed_positive" ? 0 - back : back;
          balance = {
            ...balance,
            balanceType: TYPE,
            referenceDate: null,
            amount: m(newest.amount - turned),
          };
        }
        return { before, balance, records };
      });
    fc.assert(
      fc.property(nextArb, ({ before, balance, records }) => {
        const after: BalanceCheckInput = {
          ...before,
          balances: [...before.balances, balance],
          records: [...before.records, ...records],
          importedTo: balance.day,
        };
        const old = gapsOf(compareBalances(before));
        const now = gapsOf(compareBalances(after));
        const plain = ({ from, to, difference }: BalanceGap) => ({ from, to, difference });
        let kept: readonly BalanceGap[];
        if (now.length > old.length) {
          expect(now).toHaveLength(old.length + 1);
          kept = old;
          met.count("added");
        } else {
          const gone = old.length - now.length;
          // The run that is gone can start at any place; the others are the same.
          const start = Array.from({ length: now.length + 1 }, (_, i) => i).find(
            (i) =>
              JSON.stringify([...old.slice(0, i), ...old.slice(i + gone)].map(plain)) ===
              JSON.stringify(now.map(plain)),
          );
          expect(start, "the gaps are not the old ones without one run").toBeDefined();
          kept = [...old.slice(0, start), ...old.slice((start ?? 0) + gone)];
          met.count(gone === 0 ? "same" : gone === 1 ? "solved one" : "solved a run");
        }
        for (const [i, gap] of kept.entries()) {
          expect(plain(now[i] ?? gap)).toEqual(plain(gap));
          if (gap.confirmed) expect(now[i]?.confirmed).toBe(true);
        }
      }),
      RUNS,
    );
    met.expectEach();
  });
});

describe("BC4 a balance that fails one of the four rules changes only newerNotCompared", () => {
  /** A free number: the numbers of the input are doubled, so every odd one is free. */
  const odd = fc.integer({ min: 0, max: 15 }).map((n) => 2 * n + 1);
  const doubled = <T extends { readonly number: number }>(items: readonly T[]): T[] =>
    items.map((item) => ({ ...item, number: 2 * item.number }));

  /** Makes `balance` fail one rule for certain; null when the input does not allow it. */
  const FAILS: Readonly<
    Record<string, (balance: SavedBalance, input: BalanceCheckInput) => SavedBalance | null>
  > = {
    "rule 1, type": (balance) => ({ ...balance, balanceType: "CLBD" }),
    "rule 1, first day": (balance, { rules }) =>
      rules.from === null ? null : { ...balance, day: "2026-02-28" },
    "rule 2": (balance, { importedTo }) =>
      importedTo === null ? null : { ...balance, day: mar(13) },
    "rule 3": (balance, { records }) =>
      records.some(({ number }) => number < balance.number)
        ? { ...balance, referenceDate: "2026-02-28" }
        : null,
    "rule 4": (balance, { records }) =>
      // Every number of a record is at least 2.
      records.length === 0 ? null : { ...balance, number: 1, day: mar(12) },
  };

  it.each(Object.keys(FAILS))("%s", (rule) => {
    const met = tally("compared", "unknown");
    fc.assert(
      fc.property(inputArb, balanceArb(odd), (drawn, balance) => {
        const input: BalanceCheckInput = {
          ...drawn,
          balances: doubled(drawn.balances),
          records: doubled(drawn.records),
        };
        const failing = FAILS[rule]?.(balance, input) ?? null;
        if (failing === null) return;
        const without = compareBalances(input);
        const result = compareBalances({ ...input, balances: [...input.balances, failing] });
        if (without.kind === "unknown") {
          expect(result).toStrictEqual(without);
          met.count("unknown");
          return;
        }
        const { newerNotCompared } = comparisonOf(result);
        expect(result).toStrictEqual({ ...without, newerNotCompared });
        expect([0, 1]).toContain(newerNotCompared - without.newerNotCompared);
        met.count("compared");
      }),
      RUNS,
    );
    met.expectEach();
  });
});
