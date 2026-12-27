// T001 Money: construction and conversion (SPEC.md § Money; acceptance criteria 1–3).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isMoney, kroner, ore, toOre, ZERO } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney, MAX, safeIntArb } from "../../tests/helpers/money.js";

describe("ore(n) returns n for every safe integer and throws RangeError otherwise; ore(-0) is 0", () => {
  it("returns n for every safe integer n (property)", () => {
    fc.assert(
      fc.property(safeIntArb, (n) => {
        expect(ore(n)).toBe(n === 0 ? 0 : n);
      }),
    );
  });

  it("accepts the limits ±Number.MAX_SAFE_INTEGER", () => {
    expect(ore(MAX)).toBe(MAX);
    expect(ore(-MAX)).toBe(-MAX);
  });

  it.each([
    ["1.5", 1.5],
    ["-0.01", -0.01],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
    ["MAX_SAFE_INTEGER + 1", MAX + 1],
    ["-(MAX_SAFE_INTEGER + 1)", -(MAX + 1)],
    ["1e300", 1e300],
  ])("throws RangeError for %s", (_label, n) => {
    expect(() => ore(n)).toThrow(RangeError);
  });

  it("ore(-0) is 0 and not -0", () => {
    const x = ore(-0);
    expect(Object.is(x, -0)).toBe(false);
    expect(x).toBe(0);
  });
});

describe("kroner(n) returns n × 100 øre and throws RangeError for non-integers and unsafe results", () => {
  it("kroner(100) is 10000 øre (synthetic example)", () => {
    expect(kroner(100)).toBe(10000);
  });

  it("returns n × 100 for every integer n whose product is safe (property)", () => {
    const limit = Math.floor(MAX / 100);
    fc.assert(
      fc.property(fc.integer({ min: -limit, max: limit }), (n) => {
        const m = kroner(n);
        expect(m).toBe(n * 100);
        expectValidMoney(m);
      }),
    );
  });

  it("accepts the largest kroner amounts whose øre value is safe", () => {
    const limit = Math.floor(MAX / 100); // 90071992547409
    expect(kroner(limit)).toBe(limit * 100);
    expect(kroner(-limit)).toBe(-limit * 100);
  });

  it.each([
    ["one past the safe limit", Math.floor(MAX / 100) + 1],
    ["one past the negative safe limit", -(Math.floor(MAX / 100) + 1)],
    ["MAX_SAFE_INTEGER", MAX],
    ["a non-integer", 1.5],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
  ])("throws RangeError for %s", (_label, n) => {
    expect(() => kroner(n)).toThrow(RangeError);
  });

  it("kroner(-0) is 0 and not -0", () => {
    expect(Object.is(kroner(-0), -0)).toBe(false);
    expect(kroner(-0)).toBe(0);
  });
});

describe("isMoney is true for safe integers other than -0 and false for everything else", () => {
  it("is true for every safe integer (property)", () => {
    fc.assert(
      fc.property(safeIntArb, (n) => {
        expect(isMoney(n === 0 ? 0 : n)).toBe(true);
      }),
    );
  });

  it.each([
    ["a float", 1.5],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
    ["-0", -0],
    ["MAX_SAFE_INTEGER + 1", MAX + 1],
    ["a bigint", 1n],
    ["a numeric string", "1"],
    ["null", null],
    ["undefined", undefined],
    ["an object", { value: 1 }],
    ["a boxed number", Object(1) as unknown],
  ])("is false for %s", (_label, x) => {
    expect(isMoney(x)).toBe(false);
  });
});

describe("ZERO and toOre", () => {
  it("ZERO is 0 øre and not -0", () => {
    expect(Object.is(ZERO, 0)).toBe(true);
  });

  it("toOre returns the plain integer number of øre (property)", () => {
    fc.assert(
      fc.property(safeIntArb, (n) => {
        const plain = toOre(ore(n));
        expect(plain).toBe(n === 0 ? 0 : n);
        expect(Object.is(plain, -0)).toBe(false);
      }),
    );
  });
});
