// T013 Rate helpers: multiplyDivide, the exact m × rate ÷ divisor rounded once
// (SPEC.md § Money › Rate helpers, "multiplyDivide"; acceptance criteria R8–R11, and the R13
// property tests with 18- and 20-decimal rates and amounts near the safe limit).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Money, Rate, RoundingMode } from "./index.js";
import { multiply, multiplyDivide, negate, ore, parsePercent, parseRate, toOre } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectedMoney,
  expectValidMoney,
  MAX,
  MODES,
  modeArb,
  orRangeError,
  roundDiv,
  safeIntArb,
  unwrap,
} from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  buildRate,
  exactOf,
  type RateRecipe,
  rateRecipeArb,
  showRecipe,
} from "../../tests/helpers/rate.js";

/** parsePercent(s), ok value. */
const P = (s: string): Rate => unwrap(parsePercent(s));
/** parseRate(s), ok value. */
const R = (s: string): Rate => unwrap(parseRate(s));

/**
 * The reference: the exact rational m × rate ÷ d from the recipe's decimal strings, rounded once
 * with the mode in bigint; "RangeError" when the rounded result is outside the safe range.
 */
function reference(
  m: number,
  recipe: RateRecipe,
  d: number,
  mode: RoundingMode,
): number | "RangeError" {
  const { num, scale } = exactOf(recipe);
  return expectedMoney(roundDiv(BigInt(m) * num, 10n ** BigInt(scale) * BigInt(d), mode));
}

/** Valid divisors: small, the monthly 12, and up to Number.MAX_SAFE_INTEGER. */
const divisorArb: fc.Arbitrary<number> = fc.oneof(
  fc.integer({ min: 1, max: 1000 }),
  fc.constantFrom(1, 2, 3, 12, 100, 365, MAX - 1, MAX),
  fc.integer({ min: 1, max: MAX }),
);

/** Amounts near the safe limit, both signs. */
const nearLimitArb: fc.Arbitrary<number> = fc
  .tuple(fc.integer({ min: 0, max: 1000 }), fc.boolean())
  .map(([below, neg]) => (neg ? -(MAX - below) : MAX - below));

/** Rates with exactly 18 decimals (parseRate) and 20 decimals (parsePercent of 18 decimals). */
const longRateRecipeArb: fc.Arbitrary<RateRecipe> = fc
  .tuple(
    fc.boolean(),
    fc.stringMatching(/^[0-9]{1,2}$/),
    fc.stringMatching(/^[0-9]{17}[1-9]$/),
    fc.boolean(),
  )
  .map(([neg, int, frac, percent]): RateRecipe => {
    const s = `${neg ? "-" : ""}${int}.${frac}`;
    return percent ? { kind: "parsePercent", s } : { kind: "parseRate", s };
  });

type TableRow = {
  call: string;
  m: number;
  rate: () => Rate;
  d: number;
  expected: Record<RoundingMode, number>;
};

/** The SPEC's multiplyDivide table (Synthetic examples › Rate helpers). */
const TABLE: TableRow[] = [
  {
    call: 'multiplyDivide(ore(1000000), P("5"), 12) — exact 4166⅔',
    m: 1_000_000,
    rate: () => P("5"),
    d: 12,
    expected: {
      "half-away-from-zero": 4167,
      "half-even": 4167,
      floor: 4166,
      ceil: 4167,
      "toward-zero": 4166,
    },
  },
  {
    call: 'multiplyDivide(ore(6), R("1"), 12) — exact 0.5, a tie at ÷ 12',
    m: 6,
    rate: () => R("1"),
    d: 12,
    expected: { "half-away-from-zero": 1, "half-even": 0, floor: 0, ceil: 1, "toward-zero": 0 },
  },
  {
    call: 'multiplyDivide(ore(3), R("0.5"), 3) — exact 0.5',
    m: 3,
    rate: () => R("0.5"),
    d: 3,
    expected: { "half-away-from-zero": 1, "half-even": 0, floor: 0, ceil: 1, "toward-zero": 0 },
  },
  {
    call: 'multiplyDivide(ore(-3), R("0.5"), 3) — exact -0.5',
    m: -3,
    rate: () => R("0.5"),
    d: 3,
    expected: { "half-away-from-zero": -1, "half-even": 0, floor: -1, ceil: 0, "toward-zero": 0 },
  },
  {
    call: 'multiplyDivide(ore(1200000), P("6"), 12) — exact 6000',
    m: 1_200_000,
    rate: () => P("6"),
    d: 12,
    expected: {
      "half-away-from-zero": 6000,
      "half-even": 6000,
      floor: 6000,
      ceil: 6000,
      "toward-zero": 6000,
    },
  },
];

const TABLE_CASES = TABLE.flatMap((row) =>
  MODES.map((mode) => ({ ...row, mode, want: row.expected[mode] })),
);

describe("R8 multiplyDivide equals the exact m × r ÷ d rounded once with each of the five modes", () => {
  it.each(TABLE_CASES)("$call, $mode → $want", ({ m, rate, d, mode, want }) => {
    const result = multiplyDivide(ore(m), rate(), d, mode);
    expectValidMoney(result);
    expect(result).toBe(want);
  });

  it('rounding twice would differ: multiply(3, 0.5, half-even) is 2 and 2 ÷ 3 rounds to 1, but multiplyDivide(3, R("0.5"), 3, half-even) is 0', () => {
    const twice = multiply(ore(3), R("0.5"), "half-even");
    expect(twice).toBe(2);
    expect(roundDiv(BigInt(twice), 3n, "half-even")).toBe(1n); // what a second rounding would give
    expect(multiplyDivide(ore(3), R("0.5"), 3, "half-even")).toBe(0);
  });

  it("equals a bigint reference computed from the rate's decimal strings, for every mode (property)", () => {
    fc.assert(
      fc.property(safeIntArb, rateRecipeArb, divisorArb, modeArb, (m, recipe, d, mode) => {
        const actual = orRangeError(() => multiplyDivide(ore(m), buildRate(recipe), d, mode));
        const label = `multiplyDivide(${String(m)}, ${showRecipe(recipe)}, ${String(d)}, ${mode})`;
        expect(actual, label).toBe(reference(m, recipe, d, mode));
        if (actual !== "RangeError") expectValidMoney(actual);
      }),
    );
  });

  it("multiplyDivide(m, 0, d, mode) is 0 (never -0) and half-away-from-zero is symmetric under negation (property)", () => {
    fc.assert(
      fc.property(safeIntArb, rateRecipeArb, divisorArb, modeArb, (m, recipe, d, mode) => {
        expect(Object.is(multiplyDivide(ore(m), R("0"), d, mode), 0)).toBe(true);
        expect(Object.is(multiplyDivide(ore(m), R("-0"), d, mode), 0)).toBe(true);
        const r = buildRate(recipe);
        const pos = orRangeError(() => multiplyDivide(ore(m), r, d, "half-away-from-zero"));
        const neg = orRangeError(() => multiplyDivide(negate(ore(m)), r, d, "half-away-from-zero"));
        expect(neg).toBe(pos === "RangeError" ? "RangeError" : pos === 0 ? 0 : -toOre(pos));
      }),
    );
  });
});

describe("R9 multiplyDivide with d = 1 equals multiply; only the rounded result must be in the safe range", () => {
  it("multiplyDivide(m, r, 1, mode) equals multiply(m, r, mode) for every mode (property)", () => {
    fc.assert(
      fc.property(safeIntArb, rateRecipeArb, modeArb, (m, recipe, mode) => {
        const r = buildRate(recipe);
        expect(orRangeError(() => multiplyDivide(ore(m), r, 1, mode))).toBe(
          orRangeError(() => multiply(ore(m), r, mode)),
        );
      }),
    );
  });

  it('multiplyDivide(ore(MAX), R("2"), 2, "floor") is MAX: the product 2 × MAX is above the safe range, the result is not', () => {
    expect(multiplyDivide(ore(MAX), R("2"), 2, "floor")).toBe(MAX);
    expect(multiplyDivide(ore(-MAX), R("2"), 2, "ceil")).toBe(-MAX);
  });

  it('multiplyDivide(ore(MAX), R("2"), 1, "floor") throws RangeError: the rounded result is outside the safe range', () => {
    expect(() => multiplyDivide(ore(MAX), R("2"), 1, "floor")).toThrow(RangeError);
    expect(() => multiplyDivide(ore(-MAX), R("2"), 1, "floor")).toThrow(RangeError);
  });

  it("a result one øre above MAX after rounding up throws RangeError, rounding down returns MAX", () => {
    const justAboveOne = R("1.000000000000000001");
    expect(multiplyDivide(ore(MAX), justAboveOne, 1, "floor")).toBe(MAX);
    expect(() => multiplyDivide(ore(MAX), justAboveOne, 1, "ceil")).toThrow(RangeError);
  });
});

describe("R10 multiplyDivide throws RangeError for a divisor that is not a safe integer ≥ 1", () => {
  const badDivisors: [string, number][] = [
    ["0", 0],
    ["-0", -0],
    ["-12", -12],
    ["-1", -1],
    ["1.5", 1.5],
    ["0.5", 0.5],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
    ["2 ** 53", 2 ** 53],
  ];

  it.each(badDivisors)("divisor %s", (_name, d) => {
    for (const mode of MODES) {
      expect(() => multiplyDivide(ore(1000), P("5"), d, mode)).toThrow(RangeError);
    }
  });

  it("the divisor is checked even when the amount or the rate is zero", () => {
    expect(() => multiplyDivide(ore(0), P("5"), 0, "floor")).toThrow(RangeError);
    expect(() => multiplyDivide(ore(1000), R("0"), 1.5, "floor")).toThrow(RangeError);
  });

  it("divisor 1 and Number.MAX_SAFE_INTEGER are accepted", () => {
    expect(multiplyDivide(ore(1000), P("5"), 1, "floor")).toBe(50);
    expect(multiplyDivide(ore(MAX), R("1"), MAX, "floor")).toBe(1);
    expect(multiplyDivide(ore(1), R("1"), MAX, "ceil")).toBe(1);
    expect(Object.is(multiplyDivide(ore(1), R("1"), MAX, "floor"), 0)).toBe(true);
  });
});

describe("R11 omitting the mode of multiplyDivide is a type error", () => {
  it("checked by tsc; the named mode is the one used", () => {
    // Compiled by `pnpm typecheck` but never called: the line must be a type error.
    const omittedMode = (m: Money, r: Rate): void => {
      // @ts-expect-error multiplyDivide needs a rounding mode
      multiplyDivide(m, r, 12);
    };
    expect(typeof omittedMode).toBe("function");
    expect(multiplyDivide(ore(6), R("1"), 12, "floor")).toBe(0);
    expect(multiplyDivide(ore(6), R("1"), 12, "ceil")).toBe(1);
  });
});

describe("R13 no floating point: 18- and 20-decimal rates and amounts near the safe limit are exact", () => {
  it("multiplyDivide(MAX, 0.999999999999999999, 1) keeps the 18th decimal of the rate", () => {
    const r = R("0.999999999999999999");
    expect(multiplyDivide(ore(MAX), r, 1, "floor")).toBe(MAX - 1);
    expect(multiplyDivide(ore(MAX), r, 1, "ceil")).toBe(MAX);
  });

  it("a 20-decimal rate: MAX × 10^-20 ÷ 1 rounds to 1 øre up and 0 down", () => {
    const tiny = P("0.000000000000000001");
    expect(multiplyDivide(ore(MAX), tiny, 1, "ceil")).toBe(1);
    expect(Object.is(multiplyDivide(ore(MAX), tiny, 1, "floor"), 0)).toBe(true);
    expect(multiplyDivide(ore(-MAX), tiny, 1, "floor")).toBe(-1);
    expect(Object.is(multiplyDivide(ore(-MAX), tiny, 1, "ceil"), 0)).toBe(true);
  });

  it("MAX × 5 % ÷ 12 equals the bigint reference in every mode (a float would lose the low digits)", () => {
    for (const mode of MODES) {
      expect(multiplyDivide(ore(MAX), P("5"), 12, mode)).toBe(
        reference(MAX, { kind: "parsePercent", s: "5" }, 12, mode),
      );
    }
  });

  it("amounts near the safe limit with 18- and 20-decimal rates equal the bigint reference (property)", () => {
    fc.assert(
      fc.property(nearLimitArb, longRateRecipeArb, divisorArb, modeArb, (m, recipe, d, mode) => {
        const actual = orRangeError(() => multiplyDivide(ore(m), buildRate(recipe), d, mode));
        expect(
          actual,
          `multiplyDivide(${String(m)}, ${showRecipe(recipe)}, ${String(d)}, ${mode})`,
        ).toBe(reference(m, recipe, d, mode));
      }),
    );
  });
});
