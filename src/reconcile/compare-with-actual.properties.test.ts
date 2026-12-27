// T113 reconcile: property tests for compareWithActual (src/push-command/SPEC.md § Invariants, the list for
// `compareWithActual`; also BA3 and BA4). Few different days, amounts and numbers, so that differences meet the
// tolerance, days are equal and records arrive late. All amounts are small, so no value leaves the safe range. A
// property counts the kinds it met and requires each. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { NO_USABLE } from "../../tests/helpers/actual-comparison.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tally } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney } from "../../tests/helpers/money.js"; // also the fixed fast-check seed
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { TYPE } from "../../tests/helpers/reconcile.js";
import type { ActualComparisonInput, BookedAmount, SavedBalance } from "./index.js";
import { compareBalances, compareWithActual } from "./index.js";

const RUNS = { numRuns: 1_000 };

// ---- Generators ----

const dayArb = fc.integer({ min: 2, max: 12 }).map(mar);
/** Mostly a few round amounts, so that sums meet; also any small amount. */
const amountArb = fc
  .oneof(
    { weight: 4, arbitrary: fc.constantFrom(0, 1, -1, 100, -100, 200, -200, 300, -300, 1_000) },
    { weight: 1, arbitrary: fc.integer({ min: -100_000, max: 100_000 }) },
  )
  .map(m);
const numberArb = fc.integer({ min: 1, max: 12 });
const toleranceArb = fc.constantFrom(0, 0, 1, 100, 250).map(m);
/** Mostly `most`, sometimes a value of `other`. */
const mostly = <T>(most: T, other: fc.Arbitrary<T>, weight = 5): fc.Arbitrary<T> =>
  fc.oneof({ weight, arbitrary: fc.constant(most) }, { weight: 1, arbitrary: other });

const recordArb: fc.Arbitrary<BookedAmount> = fc.record({
  number: numberArb,
  bookingDate: dayArb,
  amount: amountArb,
});
const balanceArb: fc.Arbitrary<SavedBalance> = fc.record({
  number: numberArb,
  day: dayArb,
  amount: amountArb,
  balanceType: mostly(TYPE, fc.constant("CLBD")),
  referenceDate: mostly<string | null>(null, dayArb),
});
const inputArb: fc.Arbitrary<ActualComparisonInput> = fc.record({
  balances: fc.uniqueArray(balanceArb, { selector: ({ number }) => number, maxLength: 6 }),
  records: fc.array(recordArb, { maxLength: 6 }),
  importedTo: fc.oneof(
    { weight: 1, arbitrary: fc.constant(null) },
    { weight: 6, arbitrary: fc.constant(mar(12)) },
    { weight: 3, arbitrary: dayArb },
  ),
  rules: fc.record({
    balanceType: fc.constant(TYPE),
    sign: fc.constantFrom("owed_negative" as const, "owed_positive" as const),
    from: mostly<string | null>(null, dayArb),
    toleranceOre: toleranceArb,
  }),
  startDate: mostly(mar(1), dayArb, 3),
  cleared: amountArb,
});

// ---- What the SPEC says, for generated input ----

/** `bank(k)` of the SPEC: the balance with its sign, plus the records with a higher number. */
const bankOf = (input: ActualComparisonInput, { number, amount }: SavedBalance): number =>
  input.records.reduce(
    (sum, r) => (r.number > number ? sum + r.amount : sum),
    input.rules.sign === "owed_positive" ? 0 - amount : amount,
  );

/**
 * The usable balances, by number: those that give a comparison when they are the only balance. Whether a balance is
 * usable depends on no other balance. The tests of BA3 and the property about the balance check test the rules.
 */
const usableOf = (input: ActualComparisonInput): SavedBalance[] =>
  input.balances
    .filter((k) => compareWithActual({ ...input, balances: [k] }).kind !== "unknown")
    .sort((a, b) => a.number - b.number);

const ofKinds = () => tally("equal", "mismatch", "unconfirmed", "unknown");
const LIMIT_MS = 20_000;

describe("§ Invariants, properties of compareWithActual", () => {
  it(
    "same input, same result, in any order of balances and records",
    () => {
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
          const result = compareWithActual(input);
          expect(compareWithActual(input)).toStrictEqual(result);
          expect(compareWithActual({ ...input, balances, records })).toStrictEqual(result);
          met.count(result.kind);
        }),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "whether the result is unknown does not depend on cleared, on any amount or on the tolerance",
    () => {
      const met = tally("unknown", "compared");
      const amounts = fc.array(amountArb, { minLength: 12, maxLength: 12 });
      fc.assert(
        fc.property(
          inputArb,
          amounts,
          amountArb,
          toleranceArb,
          (input, others, cleared, toleranceOre) => {
            const other = (i: number) => others[i] ?? m(0);
            const changed: ActualComparisonInput = {
              ...input,
              balances: input.balances.map((b, i) => ({ ...b, amount: other(i) })),
              records: input.records.map((r, i) => ({ ...r, amount: other(6 + i) })),
              rules: { ...input.rules, toleranceOre },
              cleared,
            };
            const unknown = compareWithActual(input).kind === "unknown";
            expect(compareWithActual(changed).kind === "unknown").toBe(unknown);
            met.count(unknown ? "unknown" : "compared");
          },
        ),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "with cleared equal to bank(n) the result is equal with difference 0, or unknown",
    () => {
      const met = tally("equal", "unknown");
      fc.assert(
        fc.property(inputArb, (input) => {
          const newest = usableOf(input).at(-1);
          const cleared = newest === undefined ? input.cleared : m(bankOf(input, newest));
          const result = compareWithActual({ ...input, cleared });
          expect(result).toStrictEqual(
            newest === undefined ? NO_USABLE : { kind: "equal", day: newest.day, difference: 0 },
          );
          met.count(newest === undefined ? "unknown" : "equal");
        }),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "adding an amount to cleared lowers the difference by exactly that amount",
    () => {
      const met = tally("unknown", "higher", "lower");
      fc.assert(
        fc.property(inputArb, amountArb, (input, d) => {
          const before = compareWithActual(input);
          const after = compareWithActual({ ...input, cleared: m(input.cleared + d) });
          if (before.kind === "unknown" || after.kind === "unknown") {
            expect(after).toStrictEqual(before);
            met.count("unknown");
            return;
          }
          expect(after.day).toBe(before.day);
          expect(after.difference).toBe(before.difference - d);
          if (d !== 0) met.count(d > 0 ? "lower" : "higher");
        }),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "adding the same amount to cleared and to amount(k) of every balance changes nothing",
    () => {
      const met = ofKinds();
      fc.assert(
        fc.property(inputArb, amountArb, (input, d) => {
          const added = input.rules.sign === "owed_positive" ? 0 - d : d;
          const balances = input.balances.map((b) => ({ ...b, amount: m(b.amount + added) }));
          const result = compareWithActual(input);
          expect(
            compareWithActual({ ...input, balances, cleared: m(input.cleared + d) }),
          ).toStrictEqual(result);
          met.count(result.kind);
        }),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "turning the sign of all balances round and choosing the other sign gives the same result",
    () => {
      const met = ofKinds();
      fc.assert(
        fc.property(inputArb, (input) => {
          const balances = input.balances.map((b) => ({ ...b, amount: m(0 - b.amount) }));
          const sign = input.rules.sign === "owed_negative" ? "owed_positive" : "owed_negative";
          const result = compareWithActual(input);
          expect(
            compareWithActual({ ...input, balances, rules: { ...input.rules, sign } }),
          ).toStrictEqual(result);
          met.count(result.kind);
        }),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "it agrees with compareBalances: the same usable balances, the same newest day and the same difference",
    () => {
      const met = tally("fewer than two", "difference 0", "another difference");
      fc.assert(
        fc.property(inputArb, (drawn) => {
          // On or before the day of every balance.
          const input = { ...drawn, startDate: mar(2) };
          const usable = usableOf(input);
          const [first] = usable;
          const check = compareBalances(input);
          if (check.kind === "unknown" || first === undefined) {
            expect(check.kind).toBe("unknown");
            expect(usable.length).toBeLessThan(2);
            met.count("fewer than two");
            return;
          }
          expect(check.compared).toBe(usable.length);
          const result = compareWithActual({ ...input, cleared: m(bankOf(input, first)) });
          expect(result).toMatchObject({ day: check.to, difference: check.difference });
          met.count(check.difference === 0 ? "difference 0" : "another difference");
        }),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );
});

describe("BA3 and BA4 for generated input", () => {
  it(
    "BA3 a balance that is not usable has no effect on the result",
    () => {
      const met = tally("all removed", "some removed");
      fc.assert(
        fc.property(inputArb, (input) => {
          const balances = usableOf(input);
          if (balances.length === input.balances.length) return;
          expect(compareWithActual({ ...input, balances })).toStrictEqual(compareWithActual(input));
          met.count(balances.length === 0 ? "all removed" : "some removed");
        }),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "BA3 a balance of a day before startDate, rules.from or after importedTo is never the one used",
    () => {
      const met = tally("unknown", "compared");
      fc.assert(
        fc.property(inputArb, (input) => {
          const result = compareWithActual(input);
          met.count(result.kind === "unknown" ? "unknown" : "compared");
          if (result.kind === "unknown") return;
          expect(result.day >= input.startDate).toBe(true);
          expect(input.rules.from === null || result.day >= input.rules.from).toBe(true);
          expect(input.importedTo !== null && result.day <= input.importedTo).toBe(true);
        }),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "BA4 the kind follows from the differences of the two newest usable balances",
    () => {
      const met = tally(
        "unknown",
        "equal",
        "mismatch",
        "unconfirmed, one balance",
        "unconfirmed, two balances",
      );
      fc.assert(
        fc.property(inputArb, (input) => {
          const result = compareWithActual(input);
          const [n, p] = usableOf(input).reverse();
          if (n === undefined) {
            expect(result).toStrictEqual(NO_USABLE);
            met.count("unknown");
            return;
          }
          const difference = bankOf(input, n) - input.cleared;
          const above = (d: number) => Math.abs(d) > input.rules.toleranceOre;
          const confirmed = p !== undefined && above(bankOf(input, p) - input.cleared);
          const kind = !above(difference) ? "equal" : confirmed ? "mismatch" : "unconfirmed";
          expect(result).toStrictEqual({ kind, day: n.day, difference });
          expectValidMoney(difference);
          met.count(
            kind !== "unconfirmed"
              ? kind
              : p === undefined
                ? "unconfirmed, one balance"
                : "unconfirmed, two balances",
          );
        }),
        RUNS,
      );
      met.expectEach();
    },
    LIMIT_MS,
  );
});
