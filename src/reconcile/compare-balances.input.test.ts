// T089 reconcile: wrong input and values out of range of compareBalances (src/reconcile/SPEC.md § Wrong input;
// acceptance criterion BC7, and the part of BC12 about the messages of a RangeError). All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, deepFreeze, example, inputOf, rec, TOO_FEW } from "../../tests/helpers/reconcile.js";
import type { Money } from "../core/index.js";
import type { BalanceCheckInput } from "./index.js";
import { compareBalances } from "./index.js";

const M = Number.MAX_SAFE_INTEGER;
/** Not a safe integer of at least 1. */
const WRONG_NUMBERS = [0, -1, 1.5, M + 1, Number.NaN, Number.POSITIVE_INFINITY];

/** The RangeError that compareBalances throws for `input`; fails the test when it throws nothing or another error. */
function rangeErrorOf(input: BalanceCheckInput, about?: string): RangeError {
  let caught: unknown;
  try {
    compareBalances(input);
  } catch (error) {
    caught = error;
  }
  expect(caught, about).toBeInstanceOf(RangeError);
  return caught as RangeError;
}

const zeros = (...numbers: readonly number[]) => numbers.map((number) => bal(number, 0));

/** Every order of `items`. */
function orders<T>(items: readonly T[]): T[][] {
  if (items.length === 0) return [[]];
  return items.flatMap((item, i) =>
    orders([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

describe("BC7 compareBalances throws RangeError for a wrong number or tolerance", () => {
  it("a number of a balance that is not a safe integer from 1", () => {
    for (const number of WRONG_NUMBERS)
      rangeErrorOf(
        inputOf([bal(1, 0), bal(2, 0), { ...bal(3, 0), number }]),
        `number ${String(number)}`,
      );
  });

  it("a number of a record that is not a safe integer from 1", () => {
    for (const number of WRONG_NUMBERS)
      rangeErrorOf(
        inputOf(zeros(1, 2), [rec(1, mar(1), 5), rec(number, mar(1), 5)]),
        `number ${String(number)}`,
      );
  });

  it("the numbers 1 and MAX_SAFE_INTEGER are accepted for a balance and a record", () => {
    const newest = { ...bal(2, 7), number: M };
    expect(
      compareBalances(inputOf([bal(1, 0), newest], [rec(1, mar(1), 0), rec(M, mar(2), 7)])),
    ).toMatchObject({ kind: "equal", compared: 2 });
  });

  it("two balances with the same number, also when they are otherwise equal or not next to each other", () => {
    rangeErrorOf(inputOf(zeros(1, 2, 2)));
    rangeErrorOf(inputOf([bal(2, 0), bal(1, 0), bal(3, 0), bal(2, 5, { day: mar(4) })]));
  });

  it("two records with the same number are no fault", () => {
    const records = [rec(2, mar(2), 5), rec(2, mar(2), 5)];
    expect(compareBalances(inputOf([bal(1, 0), bal(2, 10)], records))).toMatchObject({
      kind: "equal",
    });
  });

  it("a tolerance that is not a safe integer from 0, while 0 and MAX_SAFE_INTEGER are accepted", () => {
    const withTolerance = (toleranceOre: number) =>
      inputOf([bal(1, 0), bal(2, 5)], [], { rules: { toleranceOre: toleranceOre as Money } });
    for (const tolerance of [-1, 0.5, M + 1, Number.NaN, Number.POSITIVE_INFINITY])
      rangeErrorOf(withTolerance(tolerance), `tolerance ${String(tolerance)}`);
    expect(compareBalances(withTolerance(0))).toMatchObject({ kind: "unconfirmed" });
    expect(compareBalances(withTolerance(M))).toMatchObject({ kind: "equal", difference: 5 });
  });

  it("a wrong or repeated number of a balance that is not used", () => {
    const unused = { balanceType: "CLBD" };
    rangeErrorOf(inputOf([...zeros(1, 2), { ...bal(3, 0, unused), number: 0 }]));
    rangeErrorOf(inputOf([...zeros(1, 2), { ...bal(3, 0, unused), number: 2 }]));
    const late = { ...bal(4, 0), number: 1.5 };
    rangeErrorOf(inputOf([...zeros(1, 2), late], [], { importedTo: mar(2) }));
  });

  it("a wrong number, a repeated number or a wrong tolerance when the result would be unknown", () => {
    const none = { importedTo: null };
    expect(compareBalances(inputOf(zeros(1), [], none))).toEqual(TOO_FEW);
    rangeErrorOf(inputOf([{ ...bal(1, 0), number: 0 }]));
    rangeErrorOf(inputOf(zeros(1, 1), [], none));
    rangeErrorOf(inputOf([], [rec(0, mar(1), 5)], none));
    rangeErrorOf(inputOf([], [], { ...none, rules: { toleranceOre: -1 as Money } }));
  });
});

describe("BC7 compareBalances throws RangeError for a value outside the safe range", () => {
  it("the sum of the records of a used balance: MAX_SAFE_INTEGER is accepted, one øre more is not", () => {
    for (const sign of [1, -1]) {
      const sumOf = (extra: number) =>
        inputOf(zeros(1, 2), [rec(1, mar(1), sign * M), rec(1, mar(1), sign * extra)]);
      expect(compareBalances(sumOf(0))).toMatchObject({ kind: "equal", difference: 0 });
      rangeErrorOf(sumOf(1));
    }
  });

  it("the sum of the records, although the balance minus that sum is in range", () => {
    for (const sign of [1, -1]) {
      const input = (extra: number) =>
        inputOf(
          [bal(1, sign), bal(2, sign)],
          [rec(1, mar(1), sign * M), rec(1, mar(1), sign * extra)],
        );
      expect(compareBalances(input(0))).toMatchObject({ kind: "equal" });
      rangeErrorOf(input(1));
    }
  });

  it("a sum that is out of range for a later used balance only", () => {
    const withSecond = (amount: number) =>
      inputOf(zeros(1, 2), [rec(1, mar(1), M), rec(2, mar(2), amount)]);
    expect(compareBalances(withSecond(0))).toMatchObject({ kind: "equal" });
    rangeErrorOf(withSecond(1));
  });

  it("a balance minus its records", () => {
    const minus = (amount: number, record: number) =>
      inputOf([bal(1, amount), bal(2, amount)], [rec(1, mar(1), record)]);
    expect(compareBalances(minus(1, 1 - M))).toMatchObject({ kind: "equal" });
    rangeErrorOf(minus(1, -M));
    expect(compareBalances(minus(-1, M - 1))).toMatchObject({ kind: "equal" });
    rangeErrorOf(minus(-1, M));
  });

  it("the drift of a used balance", () => {
    const pair = (first: number, second: number) => inputOf([bal(1, first), bal(2, second)]);
    expect(compareBalances(pair(-1, M - 1))).toMatchObject({ difference: M });
    rangeErrorOf(pair(-1, M));
    expect(compareBalances(pair(1, 1 - M))).toMatchObject({ difference: -M });
    rangeErrorOf(pair(1, -M));
  });

  it("a step, although every drift is in range", () => {
    const triple = (third: number) => inputOf([bal(1, 0), bal(2, -M), bal(3, third)]);
    // The step of balance 3 is MAX_SAFE_INTEGER and solves the gap; with one øre more it is out of range.
    expect(compareBalances(triple(0))).toMatchObject({ kind: "equal", difference: 0 });
    rangeErrorOf(triple(1));
  });

  it("a step out of range that would solve a gap within the tolerance", () => {
    const triple = (third: number) =>
      inputOf([bal(1, 0), bal(2, -M), bal(3, third)], [], { rules: { toleranceOre: m(1) } });
    expect(compareBalances(triple(-1))).toMatchObject({ kind: "equal", difference: -1 });
    rangeErrorOf(triple(1));
  });

  it("the sum of a run of gaps outside the range is no fault", () => {
    const X = 1_000_000_000_000_000;
    // Gaps of -6X, 5X and 5X: the last two together are 10X, which is above MAX_SAFE_INTEGER.
    expect(
      compareBalances(inputOf([bal(1, 0), bal(2, -6 * X), bal(3, -X), bal(4, 4 * X)])),
    ).toMatchObject({
      kind: "mismatch",
      difference: 4 * X,
      gaps: [{ difference: -6 * X }, { difference: 5 * X }, { difference: 5 * X }],
    });
  });

  it("the amounts M, 1 and -1 throw in no order, and M and 1 throw in both", () => {
    const records = (amounts: readonly number[]) =>
      inputOf(
        zeros(1, 2),
        amounts.map((amount) => rec(1, mar(1), amount)),
      );
    const three = orders([M, 1, -1]);
    expect(three).toHaveLength(6);
    for (const amounts of three)
      expect(compareBalances(records(amounts)), String(amounts)).toMatchObject({
        kind: "equal",
        difference: 0,
      });
    for (const amounts of orders([M, 1])) rangeErrorOf(records(amounts), String(amounts));
  });

  it("values out of range that belong to no used balance are no fault", () => {
    const tooMuch = [rec(3, mar(3), M), rec(3, mar(3), 1)];
    const first = rec(1, "2026-02-20", 0);
    const third = bal(3, 0, { balanceType: "CLBD" });
    expect(compareBalances(inputOf([...zeros(1, 2), third], [first, ...tooMuch]))).toMatchObject({
      kind: "equal",
      compared: 2,
      newerNotCompared: 1,
    });
  });

  it("with fewer than two used balances no amount is out of range", () => {
    const records = [rec(1, mar(1), M), rec(1, mar(1), 1)];
    expect(compareBalances(inputOf(zeros(1), records))).toEqual(TOO_FEW);
    expect(compareBalances(inputOf(zeros(1, 2), records, { importedTo: null }))).toEqual(TOO_FEW);
  });
});

describe("BC7 compareBalances does not change its input", () => {
  it("frozen input works, and is the same afterwards", () => {
    const { input, expected } = example("B7");
    const before = structuredClone(input);
    // Not in order of the number, so that a sort in place would fail or show.
    const balances = [...input.balances].reverse();
    const frozen = deepFreeze({ ...input, balances });
    expect(compareBalances(frozen)).toStrictEqual(expected);
    expect(frozen).toStrictEqual({ ...before, balances: [...before.balances].reverse() });
  });

  it("a plain input that is not frozen is the same afterwards", () => {
    const input = structuredClone(example("B18").input);
    const reversed = { ...input, balances: [...input.balances].reverse() };
    const before = structuredClone(reversed);
    expect(compareBalances(reversed)).toStrictEqual(example("B18").expected);
    expect(reversed).toStrictEqual(before);
  });
});

describe("BC12 the message of a RangeError", () => {
  it("holds no amount, date, number or type of the input", () => {
    const type = "TYPEMARKER";
    const day = "2031-07-08";
    const marked = (number: number, amount: number) =>
      bal(number, amount, { balanceType: type, day, referenceDate: day });
    const rules = { balanceType: type, from: day };
    const cases = {
      "number of a balance": inputOf([marked(-7_654_321, 1_234_567)], [], { rules }),
      "repeated number": inputOf([marked(7_654_321, 1_234_567), marked(7_654_321, 0)], [], {
        rules,
      }),
      "number of a record": inputOf([], [rec(-7_654_321, day, 1_234_567)], { rules }),
      tolerance: inputOf([], [], { rules: { ...rules, toleranceOre: -1_234_567 as Money } }),
      records: inputOf(
        [marked(7_654_321, 0), marked(7_654_322, 0)],
        [rec(1, day, M), rec(1, day, 1_234_567)],
        { rules },
      ),
      balance: inputOf(
        [marked(7_654_321, 1_234_567), marked(7_654_322, 1_234_567)],
        [rec(1, day, -M)],
        { rules },
      ),
      drift: inputOf([marked(7_654_321, -1_234_567), marked(7_654_322, M)], [], { rules }),
    };
    for (const [name, input] of Object.entries(cases)) {
      const { message } = rangeErrorOf(input, name);
      expect(message, name).not.toBe("");
      for (const text of [type, day, "7654321", "7654322", "1234567", String(M)])
        expect(message, name).not.toContain(text);
      // Nor with separators, as in a formatted amount.
      expect(message.replace(/[\s._,]/g, ""), name).not.toMatch(/7654321|1234567|\d{16}/);
    }
  });
});
