// T001 Money: arithmetic and comparison (SPEC.md § Money; acceptance criteria 7–9).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  abs,
  add,
  compare,
  equals,
  greaterThan,
  isNegative,
  isPositive,
  isZero,
  lessThan,
  max,
  min,
  negate,
  ore,
  reverse,
  sign,
  subtract,
  sum,
  withinTolerance,
  ZERO,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectedMoney,
  expectValidMoney,
  MAX,
  orRangeError,
  safeIntArb,
  thirdRangeIntArb,
} from "../../tests/helpers/money.js";

describe("add, subtract, sum, negate, reverse, abs are exact and throw RangeError outside the safe range", () => {
  it("add and subtract equal the exact integer result or throw RangeError (property)", () => {
    fc.assert(
      fc.property(safeIntArb, safeIntArb, (a, b) => {
        expect(orRangeError(() => add(ore(a), ore(b)))).toBe(expectedMoney(BigInt(a) + BigInt(b)));
        expect(orRangeError(() => subtract(ore(a), ore(b)))).toBe(
          expectedMoney(BigInt(a) - BigInt(b)),
        );
      }),
    );
  });

  it.each([
    ["add(MAX, 1)", () => add(ore(MAX), ore(1))],
    ["add(-MAX, -1)", () => add(ore(-MAX), ore(-1))],
    ["subtract(MAX, -1)", () => subtract(ore(MAX), ore(-1))],
    ["subtract(-MAX, 1)", () => subtract(ore(-MAX), ore(1))],
    ["sum([MAX, 1])", () => sum([ore(MAX), ore(1)])],
    ["sum([-MAX, -MAX])", () => sum([ore(-MAX), ore(-MAX)])],
  ])("%s throws RangeError", (_label, f) => {
    expect(f).toThrow(RangeError);
  });

  it("add and subtract reach the limits exactly", () => {
    expect(add(ore(MAX - 1), ore(1))).toBe(MAX);
    expect(subtract(ore(-MAX + 1), ore(1))).toBe(-MAX);
  });

  it("sum([]) is ZERO", () => {
    expect(sum([])).toBe(ZERO);
    expect(Object.is(sum([]), 0)).toBe(true);
  });

  it("sum equals the left fold of add over the list (property)", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -1e12, max: 1e12 }), { maxLength: 30 }), (ns) => {
        const ms = ns.map(ore);
        expect(sum(ms)).toBe(ms.reduce((acc, m) => add(acc, m), ZERO));
        expect(sum(ms)).toBe(ns.reduce((acc, n) => acc + n, 0) || 0);
      }),
    );
  });

  it("add is commutative and associative within range (property)", () => {
    fc.assert(
      fc.property(thirdRangeIntArb, thirdRangeIntArb, thirdRangeIntArb, (x, y, z) => {
        const [a, b, c] = [ore(x), ore(y), ore(z)];
        expect(add(a, b)).toBe(add(b, a));
        expect(add(add(a, b), c)).toBe(add(a, add(b, c)));
      }),
    );
  });

  it("add(m, negate(m)) = 0, subtract(a, b) = add(a, negate(b)), negate(negate(m)) = m, reverse = negate (property)", () => {
    fc.assert(
      fc.property(safeIntArb, safeIntArb, (x, y) => {
        const [a, b] = [ore(x), ore(y)];
        expect(Object.is(add(a, negate(a)), 0)).toBe(true);
        expect(orRangeError(() => subtract(a, b))).toBe(orRangeError(() => add(a, negate(b))));
        expect(negate(negate(a))).toBe(a);
        expect(reverse(a)).toBe(negate(a));
      }),
    );
  });

  it("negate, reverse and abs of every Money are exact and valid (property)", () => {
    fc.assert(
      fc.property(safeIntArb, (n) => {
        const m = ore(n);
        expect(negate(m)).toBe(n === 0 ? 0 : -n);
        expect(abs(m)).toBe(Math.abs(n));
        expectValidMoney(negate(m));
        expectValidMoney(reverse(m));
        expectValidMoney(abs(m));
      }),
    );
  });

  it("reverse(ore(50000)) is -50000 (synthetic example)", () => {
    expect(reverse(ore(50000))).toBe(-50000);
  });

  it("negate(ZERO), reverse(ZERO) and abs(ZERO) are 0, not -0", () => {
    expect(Object.is(negate(ZERO), 0)).toBe(true);
    expect(Object.is(reverse(ZERO), 0)).toBe(true);
    expect(Object.is(abs(ZERO), 0)).toBe(true);
  });

  it("subtract(m, m) is 0, not -0", () => {
    expect(Object.is(subtract(ore(-5), ore(-5)), 0)).toBe(true);
    expect(Object.is(subtract(ZERO, ZERO), 0)).toBe(true);
  });

  it("negate and abs reach the limits without overflow", () => {
    expect(negate(ore(MAX))).toBe(-MAX);
    expect(negate(ore(-MAX))).toBe(MAX);
    expect(abs(ore(-MAX))).toBe(MAX);
  });
});

describe("compare, equals, lessThan, greaterThan, min, max, isZero, isNegative, isPositive, sign agree with integer ordering", () => {
  it("all comparisons agree with < and === on the underlying integers (property)", () => {
    fc.assert(
      fc.property(safeIntArb, safeIntArb, (x, y) => {
        const [a, b] = [ore(x), ore(y)];
        const expected = x < y ? -1 : x > y ? 1 : 0;
        expect(compare(a, b)).toBe(expected);
        expect(compare(b, a)).toBe(-expected || 0);
        expect(equals(a, b)).toBe(x === y);
        expect(lessThan(a, b)).toBe(x < y);
        expect(greaterThan(a, b)).toBe(x > y);
        expect(min(a, b)).toBe(Math.min(x, y));
        expect(max(a, b)).toBe(Math.max(x, y));
      }),
    );
  });

  it("compare is a total order: reflexive, antisymmetric, transitive (property)", () => {
    fc.assert(
      fc.property(safeIntArb, safeIntArb, safeIntArb, (x, y, z) => {
        const [a, b, c] = [ore(x), ore(y), ore(z)];
        expect(compare(a, a)).toBe(0);
        if (compare(a, b) <= 0 && compare(b, a) <= 0) expect(equals(a, b)).toBe(true);
        if (compare(a, b) <= 0 && compare(b, c) <= 0) expect(compare(a, c)).toBeLessThanOrEqual(0);
      }),
    );
  });

  it("min and max over many arguments return the extreme value (property)", () => {
    fc.assert(
      fc.property(safeIntArb, fc.array(safeIntArb, { maxLength: 20 }), (first, rest) => {
        const ms = rest.map(ore);
        expect(min(ore(first), ...ms)).toBe(Math.min(first, ...rest) || 0);
        expect(max(ore(first), ...ms)).toBe(Math.max(first, ...rest) || 0);
      }),
    );
  });

  it("min() and max() with no arguments throw RangeError", () => {
    // @ts-expect-error min needs at least one argument; the runtime check is what is tested here.
    expect(() => min()).toThrow(RangeError);
    // @ts-expect-error max needs at least one argument; the runtime check is what is tested here.
    expect(() => max()).toThrow(RangeError);
  });

  it("isZero, isNegative, isPositive and sign follow the sign of the integer (property)", () => {
    fc.assert(
      fc.property(safeIntArb, (n) => {
        const m = ore(n);
        expect(isZero(m)).toBe(n === 0);
        expect(isNegative(m)).toBe(n < 0);
        expect(isPositive(m)).toBe(n > 0);
        expect(sign(m)).toBe(n < 0 ? -1 : n > 0 ? 1 : 0);
      }),
    );
  });

  it("sign(ZERO) and compare of equal amounts are 0, not -0", () => {
    expect(Object.is(sign(ZERO), 0)).toBe(true);
    expect(Object.is(compare(ore(-3), ore(-3)), 0)).toBe(true);
  });
});

describe("withinTolerance(a, b, t) is true exactly when |a − b| ≤ t; a negative tolerance throws RangeError", () => {
  it("withinTolerance(1000, 1002, 2) is true and (1000, 1002, 1) is false (synthetic examples)", () => {
    expect(withinTolerance(ore(1000), ore(1002), ore(2))).toBe(true);
    expect(withinTolerance(ore(1000), ore(1002), ore(1))).toBe(false);
  });

  it("is true exactly when |a − b| ≤ t, for all amounts including the range limits (property)", () => {
    fc.assert(
      fc.property(
        safeIntArb,
        safeIntArb,
        safeIntArb.map((n) => Math.abs(n)),
        (a, b, t) => {
          const diff = BigInt(a) - BigInt(b);
          const expected = (diff < 0n ? -diff : diff) <= BigInt(t);
          expect(withinTolerance(ore(a), ore(b), ore(t))).toBe(expected);
        },
      ),
    );
  });

  it("does not overflow when a − b is outside the safe range", () => {
    expect(withinTolerance(ore(MAX), ore(-MAX), ore(MAX))).toBe(false);
    expect(withinTolerance(ore(-MAX), ore(MAX), ore(MAX))).toBe(false);
  });

  it("a negative tolerance throws RangeError", () => {
    expect(() => withinTolerance(ore(1000), ore(1000), ore(-1))).toThrow(RangeError);
  });

  it("a zero tolerance accepts only equal amounts", () => {
    expect(withinTolerance(ore(1000), ore(1000), ZERO)).toBe(true);
    expect(withinTolerance(ore(1000), ore(1001), ZERO)).toBe(false);
  });
});
