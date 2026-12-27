// T113 reconcile: wrong input and values out of range of compareWithActual (src/push-command/SPEC.md § Balance in
// Actual, "Wrong input"; acceptance criterion BA5). `bank(k)` and `difference(k)` are the names of the SPEC, `n` is the
// newest usable balance and `p` the one before it. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  actualExample,
  actualInput,
  compared,
  NO_USABLE,
} from "../../tests/helpers/actual-comparison.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, deepFreeze, rec } from "../../tests/helpers/reconcile.js";
import type { Money } from "../core/index.js";
import type { ActualComparisonInput } from "./index.js";
import { compareWithActual } from "./index.js";

const M = Number.MAX_SAFE_INTEGER;
/** Not a safe integer of at least 1. */
const WRONG_NUMBERS = [0, -1, 1.5, M + 1, Number.NaN, Number.POSITIVE_INFINITY];

/** The RangeError that compareWithActual throws; fails the test when it throws nothing or another error. */
function rangeErrorOf(input: ActualComparisonInput, about?: string): RangeError {
  let caught: unknown;
  try {
    compareWithActual(input);
  } catch (error) {
    caught = error;
  }
  expect(caught, about).toBeInstanceOf(RangeError);
  return caught as RangeError;
}

const compare = (...args: Parameters<typeof actualInput>) =>
  compareWithActual(actualInput(...args));
const throws = (...args: Parameters<typeof actualInput>) => rangeErrorOf(actualInput(...args));

/** Every order of `items`. */
function orders<T>(items: readonly T[]): T[][] {
  if (items.length === 0) return [[]];
  return items.flatMap((item, i) =>
    orders([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

describe("BA5 compareWithActual throws RangeError for a wrong number, tolerance or cleared", () => {
  /** With `importedTo` null the result is unknown, and the fault must still be found. */
  const EACH = [{}, { importedTo: null }];

  it("the inputs that the faults below start from are accepted", () => {
    expect(compare([bal(1, 0), bal(2, 0)], [rec(1, mar(1), 0)], 0)).toStrictEqual(
      compared("equal", 2, 0),
    );
    expect(
      compare([bal(1, 0), bal(2, 0)], [rec(1, mar(1), 0)], 0, { importedTo: null }),
    ).toStrictEqual(NO_USABLE);
  });

  it("a number of a balance that is not a safe integer from 1, also of a balance that is not used", () => {
    for (const over of EACH)
      for (const number of WRONG_NUMBERS)
        for (const balanceType of ["ITBD", "CLBD"])
          rangeErrorOf(
            actualInput([bal(1, 0), { ...bal(2, 0, { balanceType }), number }], [], 0, over),
            `number ${String(number)} ${balanceType}`,
          );
  });

  it("a number of a record that is not a safe integer from 1", () => {
    for (const over of EACH)
      for (const number of WRONG_NUMBERS)
        rangeErrorOf(
          actualInput([bal(1, 0)], [rec(1, mar(1), 0), rec(number, mar(1), 0)], 0, over),
          `number ${String(number)}`,
        );
  });

  it("the numbers 1 and MAX_SAFE_INTEGER are accepted for a balance and a record", () => {
    const last = bal(M, 7, { day: mar(2) });
    expect(compare([bal(1, 0), last], [rec(1, mar(1), 5), rec(M, mar(2), 7)], 7)).toStrictEqual(
      compared("equal", 2, 0),
    );
  });

  it("two balances with one number, also equal ones, ones apart and one that is not used", () => {
    for (const over of EACH) {
      throws([bal(1, 0), bal(2, 0), bal(2, 0)], [], 0, over);
      throws([bal(2, 0), bal(1, 0), bal(3, 0), bal(2, 5, { day: mar(4) })], [], 0, over);
      throws([bal(1, 0), bal(1, 0, { balanceType: "CLBD" })], [], 0, over);
    }
  });

  it("two records with one number are no fault", () => {
    const records = [rec(2, mar(2), 5), rec(2, mar(2), 5)];
    expect(compare([bal(1, 0)], records, 10)).toStrictEqual(compared("equal", 1, 0));
  });

  it("a tolerance that is not a safe integer from 0, while 0 and MAX_SAFE_INTEGER are accepted", () => {
    const rules = (toleranceOre: number) => ({ rules: { toleranceOre: toleranceOre as Money } });
    for (const over of EACH)
      for (const tolerance of [-1, 0.5, M + 1, Number.NaN, Number.POSITIVE_INFINITY])
        rangeErrorOf(
          actualInput([bal(1, 5)], [], 0, { ...over, ...rules(tolerance) }),
          `tolerance ${String(tolerance)}`,
        );
    expect(compare([bal(1, 5)], [], 0, rules(0))).toStrictEqual(compared("unconfirmed", 1, 5));
    expect(compare([bal(1, 5)], [], 0, rules(M))).toStrictEqual(compared("equal", 1, 5));
  });

  it("a cleared that is not a safe integer, while both ends of the safe range are accepted", () => {
    const wrong = [
      1.5,
      M + 1,
      -M - 1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      -Number.POSITIVE_INFINITY,
    ];
    for (const over of EACH)
      for (const cleared of wrong)
        rangeErrorOf(
          { ...actualInput([bal(1, 0)], [], 0, over), cleared: cleared as Money },
          `cleared ${String(cleared)}`,
        );
    for (const end of [M, -M])
      expect(compare([bal(1, end)], [], end)).toStrictEqual(compared("equal", 1, 0));
  });

  it("each of these faults without any balance", () => {
    throws([], [rec(0, mar(1), 0)], 0);
    throws([], [], 0, { rules: { toleranceOre: -1 as Money } });
    rangeErrorOf({ ...actualInput([], [], 0), cleared: 0.5 as Money });
    expect(compare([], [], 0)).toStrictEqual(NO_USABLE);
  });
});

/** Both signs of a case: at MAX_SAFE_INTEGER and at its opposite. */
const SIGNS = [1, -1];

describe("BA5 compareWithActual throws RangeError for a value outside the safe range", () => {
  it("bank(n): MAX_SAFE_INTEGER is accepted, one øre more is not, although the difference is in range", () => {
    for (const s of SIGNS) {
      const records = (extra: number) => [rec(2, mar(2), s * extra)];
      expect(compare([bal(1, s * (M - 1))], records(1), s)).toStrictEqual(
        compared("unconfirmed", 1, s * (M - 1)),
      );
      throws([bal(1, s * (M - 1))], records(2), s);
    }
  });

  it("difference(n): MAX_SAFE_INTEGER is accepted, one øre more is not", () => {
    for (const s of SIGNS) {
      const balances = [bal(1, s * (M - 1))];
      expect(compare(balances, [], -s)).toStrictEqual(compared("unconfirmed", 1, s * M));
      throws(balances, [], -2 * s);
    }
  });

  it("the largest tolerance does not hide a difference(n) that is out of range", () => {
    const rules = { toleranceOre: m(M) };
    expect(compare([bal(1, M)], [], 0, { rules })).toStrictEqual(compared("equal", 1, M));
    throws([bal(1, M)], [], -1, { rules });
  });

  it("bank(p), when difference(n) is above the tolerance", () => {
    for (const s of SIGNS) {
      const balances = [bal(1, s * M), bal(2, s * 5)];
      const records = (extra: number) => [rec(1, mar(1), 0), rec(2, mar(2), s * extra)];
      expect(compare(balances, records(0), s)).toStrictEqual(compared("mismatch", 2, s * 4));
      throws(balances, records(1), s);
    }
  });

  it("difference(p), when difference(n) is above the tolerance", () => {
    for (const s of SIGNS) {
      const balances = [bal(1, s * (M - 1)), bal(2, s * 5)];
      expect(compare(balances, [], -s)).toStrictEqual(compared("mismatch", 2, s * 6));
      throws(balances, [], -2 * s);
    }
  });

  it("bank(p) and difference(p) out of range are no fault when difference(n) is within the tolerance", () => {
    for (const s of SIGNS) {
      const records = [rec(1, mar(1), 0), rec(2, mar(2), s)];
      expect(compare([bal(1, s * M), bal(2, s * 5)], records, s * 5)).toStrictEqual(
        compared("equal", 2, 0),
      );
      expect(compare([bal(1, s * M), bal(2, -s)], [], -s)).toStrictEqual(compared("equal", 2, 0));
    }
  });

  it("a value out of range of a balance older than p, or of one that is not used, is no fault", () => {
    const old = compare([bal(1, M), bal(2, 5), bal(3, 5)], [], -1);
    expect(old).toStrictEqual(compared("mismatch", 3, 6));
    const other = { balanceType: "CLBD" };
    expect(compare([bal(1, 5), bal(2, M, other), bal(3, 5), bal(4, M, other)], [], -1)).toEqual(
      compared("mismatch", 3, 6),
    );
  });

  it("records that the balances have already may add up to any amount", () => {
    const records = [rec(1, mar(1), M), rec(1, mar(1), M), rec(1, mar(1), 1)];
    expect(compare([bal(1, 5), bal(2, 6)], records, 0)).toStrictEqual(compared("mismatch", 2, 6));
  });

  it("without a usable balance no amount is out of range", () => {
    const records = [rec(2, mar(2), M), rec(2, mar(2), M)];
    expect(compare([bal(1, M)], records, -M, { importedTo: null })).toStrictEqual(NO_USABLE);
  });

  it("a partial sum outside the range is no fault: M, 1 and -1 give M in any order, and M and 1 throw in both", () => {
    const withAmounts = (amounts: readonly number[]) =>
      actualInput(
        [bal(1, 0)],
        amounts.map((amount) => rec(2, mar(2), amount)),
        0,
      );
    for (const s of SIGNS) {
      const three = orders([s * M, s, -s]);
      expect(three).toHaveLength(6);
      for (const amounts of three)
        expect(compareWithActual(withAmounts(amounts)), String(amounts)).toStrictEqual(
          compared("unconfirmed", 1, s * M),
        );
      const two = orders([s * M, s]);
      expect(two).toHaveLength(2);
      for (const amounts of two) rangeErrorOf(withAmounts(amounts), String(amounts));
    }
  });

  it("a partial sum of the balance and the records outside the range is no fault, for n and for p", () => {
    for (const s of SIGNS)
      for (const amounts of orders([s, s, -s, -s])) {
        const records = amounts.map((amount) => rec(3, mar(3), amount));
        expect(compare([bal(1, s * M), bal(2, s * M)], records, 0)).toStrictEqual(
          compared("mismatch", 2, s * M),
        );
      }
  });

  it("the order of the balances does not decide whether it throws", () => {
    for (const balances of orders([bal(1, 0), bal(2, M), bal(3, 5)])) {
      expect(compare(balances, [], 0)).toStrictEqual(compared("mismatch", 3, 5));
      throws(balances, [], -1);
    }
  });
});

describe("BA5 compareWithActual does not change its input", () => {
  /** J6 with the balances and records in the opposite order, so that a sort in place would fail or show. */
  const reversed = () => {
    const { input, expected } = actualExample("J6");
    const copy = structuredClone(input);
    return {
      expected,
      input: {
        ...copy,
        balances: [...copy.balances].reverse(),
        records: [...copy.records].reverse(),
      },
    };
  };

  it("frozen input works", () => {
    const { input, expected } = reversed();
    expect(compareWithActual(deepFreeze(input))).toStrictEqual(expected);
  });

  it("a plain input that is not frozen is the same afterwards", () => {
    const { input, expected } = reversed();
    const before = structuredClone(input);
    expect(compareWithActual(input)).toStrictEqual(expected);
    expect(input).toStrictEqual(before);
  });
});

describe("BA5 the message of a RangeError", () => {
  it("holds no amount, date, number or type of the input", () => {
    const type = "TYPEMARKER";
    const day = "2031-07-08";
    const marked = (number: number, amount: number) =>
      bal(number, amount, { balanceType: type, day, referenceDate: day });
    const over = { startDate: day, rules: { balanceType: type, from: day } };
    const N = 7_654_321;
    const X = 1_234_567;
    const wrongTolerance = { ...over.rules, toleranceOre: -X as Money };
    // A record of the first response, so that every balance is usable.
    const first = rec(1, day, 0);
    const cases = {
      "number of a balance": actualInput([marked(-N, X)], [], X, over),
      "repeated number": actualInput([marked(N, X), marked(N, 0)], [], X, over),
      "number of a record": actualInput([], [rec(-N, day, X)], X, over),
      tolerance: actualInput([], [], X, { ...over, rules: wrongTolerance }),
      cleared: { ...actualInput([], [], 0, over), cleared: (X + 0.5) as Money },
      "bank(n)": actualInput([marked(N, M)], [first, rec(N + 1, day, X)], X, over),
      "difference(n)": actualInput([marked(N, M)], [], -X, over),
      "bank(p)": actualInput(
        [marked(N, M), marked(N + 1, X)],
        [first, rec(N + 1, day, X)],
        5,
        over,
      ),
      "difference(p)": actualInput([marked(N, M), marked(N + 1, X)], [], -X, over),
    };
    for (const [name, input] of Object.entries(cases)) {
      const { message } = rangeErrorOf(input, name);
      expect(message, name).not.toBe("");
      expect(message, name).not.toContain(type);
      expect(message, name).not.toContain(day);
      // Without separators, so that a formatted amount or number is found too.
      expect(message.replace(/[\s._,-]/g, ""), name).not.toMatch(
        /765432|1234567|1234572|20310708|\d{16}/,
      );
    }
  });
});
