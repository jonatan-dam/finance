// T017 loans Amortisation: monthlyInterest (src/loans/SPEC.md § Amortisation › Rules › Interest;
// acceptance criterion A1, example X5; the out-of-range RangeError of "Thrown errors").
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { RoundingMode } from "../core/index.js";
import { monthlyInterest } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bpArb, bpRate, m, modeArb, pct, referenceInterest } from "../../tests/helpers/loans.js";

describe("A1 monthlyInterest is the exact balance × annualRate ÷ 12 rounded once (X5)", () => {
  // X5: 250 øre at 12 % is exactly 2.5 øre (a tie).
  const tie: [RoundingMode, number][] = [
    ["half-away-from-zero", 3],
    ["half-even", 2],
    ["floor", 2],
    ["ceil", 3],
    ["toward-zero", 2],
  ];
  it.each(tie)("X5 tie: 250 at 12 percent with %s gives %i", (mode, expected) => {
    expect(monthlyInterest(m(250), pct("12"), mode)).toBe(expected);
  });

  // X5: 100 000 øre at 5 % is exactly 416.666… øre (does not terminate).
  const repeating: [RoundingMode, number][] = [
    ["half-away-from-zero", 417],
    ["half-even", 417],
    ["floor", 416],
    ["ceil", 417],
    ["toward-zero", 416],
  ];
  it.each(repeating)(
    "X5 non-terminating: 100 000 at 5 percent with %s gives %i",
    (mode, expected) => {
      expect(monthlyInterest(m(100_000), pct("5"), mode)).toBe(expected);
    },
  );

  it("a zero balance or a zero rate gives 0 interest", () => {
    expect(monthlyInterest(m(0), pct("12"), "ceil")).toBe(0);
    expect(monthlyInterest(m(123_456), pct("0"), "ceil")).toBe(0);
  });

  it("property: equals the exact value rounded once, for balances 0–10¹⁰, rates 0–30 %, every mode", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000_000_000 }), bpArb, modeArb, (b, bp, mode) => {
        const got = monthlyInterest(m(b), bpRate(bp), mode);
        expect(Number.isSafeInteger(got)).toBe(true);
        expect(Object.is(got, -0)).toBe(false);
        expect(got).toBe(referenceInterest(b, bp, mode));
      }),
    );
  });
});

describe("Thrown errors: monthlyInterest validates nothing; core throws RangeError outside the safe range", () => {
  it("MAX_SAFE_INTEGER øre at 1 300 % (a month's interest above the safe range) throws RangeError", () => {
    expect(() =>
      monthlyInterest(m(Number.MAX_SAFE_INTEGER), pct("1300"), "half-away-from-zero"),
    ).toThrow(RangeError);
  });
});
