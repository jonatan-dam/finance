// T165 loans: the comparison of checkLoanYear with the two figures (src/loans/SPEC.md § The figures, § One figure
// for several loans and § The differences; acceptance criteria YC2 to YC4, examples YE1 to YE7). Loan Y and
// Loan C are in tests/helpers/year-end-check.ts. Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { LoanYearCheck, LoanYearFigures } from "./index.js";
import { checkLoanYear } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, pct } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  check,
  figures,
  FY,
  inputC,
  inputY,
  NO_FIGURES,
  withUnknownPayments,
} from "../../tests/helpers/year-end-check.js";

/** The amounts of a check, without the lists of loans. */
function amounts({ debt, interest }: LoanYearCheck) {
  return {
    debt: [debt.total, debt.figure, debt.difference],
    interest: [interest.estimate, interest.figure, interest.difference],
    complete: interest.complete,
  };
}

describe("YC2 comparison: every difference is app − tax return", () => {
  it("YE1 both figures are the app's amounts: the whole result", () => {
    const result = checkLoanYear(2030, [inputY()], figures(1_200_000, 222_000), FY);
    expect(result).toStrictEqual({
      ok: true,
      value: {
        year: 2030,
        amountsOf: "whole-loans",
        debt: {
          loans: [
            {
              kind: "entered",
              loanId: "loan-y",
              balance: { loanId: "loan-y", day: "2030-12-31", balance: 1_200_000 },
              recordsAfter: 0,
            },
          ],
          total: 1_200_000,
          figure: 1_200_000,
          difference: 0,
        },
        interest: {
          loans: [
            {
              kind: "estimated",
              loanId: "loan-y",
              interest: 222_000,
              fee: 0,
              gaps: [],
              rates: [{ source: "config", annualRate: pct("12") }],
            },
          ],
          estimate: 222_000,
          complete: true,
          figure: 222_000,
          difference: 0,
        },
      },
    });
  });

  it("YE2 the app has more debt and less interest than the tax return", () => {
    expect(amounts(check([inputY()], figures(1_195_000, 225_000)))).toStrictEqual({
      debt: [1_200_000, 1_195_000, 5_000],
      interest: [222_000, 225_000, -3_000],
      complete: true,
    });
  });

  it("YE3 one figure only: the other sum is there, its figure and difference are null", () => {
    expect(amounts(check([inputY()], figures(1_200_000, null)))).toStrictEqual({
      debt: [1_200_000, 1_200_000, 0],
      interest: [222_000, null, null],
      complete: true,
    });
    expect(amounts(check([inputY()], figures(null, 222_000)))).toStrictEqual({
      debt: [1_200_000, null, null],
      interest: [222_000, 222_000, 0],
      complete: true,
    });
  });

  it("YE4 no figures give null, and figures of 0 are compared", () => {
    expect(amounts(check([inputY()], NO_FIGURES))).toStrictEqual({
      debt: [1_200_000, null, null],
      interest: [222_000, null, null],
      complete: true,
    });
    expect(amounts(check([inputY()], figures(0, 0)))).toStrictEqual({
      debt: [1_200_000, 0, 1_200_000],
      interest: [222_000, 0, 222_000],
      complete: true,
    });
  });
});

describe("YC3 figures that are refused", () => {
  const run = (debt: unknown, interest: unknown) =>
    checkLoanYear(2030, [inputY()], { debt, interest } as LoanYearFigures, FY);
  const refused = (field: "debt" | "interest") => ({
    ok: false,
    error: { kind: "invalid-input", field },
  });

  it("YE5 a negative figure or one that is not whole øre, debt before interest", () => {
    expect(run(-1, 0)).toStrictEqual(refused("debt"));
    expect(run(0, -1)).toStrictEqual(refused("interest"));
    expect(run(-1, -1)).toStrictEqual(refused("debt"));
    expect(run(0.5, 0)).toStrictEqual(refused("debt"));
    expect(run(0, Number.NaN)).toStrictEqual(refused("interest"));
  });

  it("a figure that is not a Money is refused, next to one that is null too", () => {
    const max = Number.MAX_SAFE_INTEGER;
    for (const wrong of [max + 1, Number.POSITIVE_INFINITY, -0, "1200000", undefined, {}, 1n]) {
      expect(run(wrong, null), typeof wrong).toStrictEqual(refused("debt"));
      expect(run(null, wrong), typeof wrong).toStrictEqual(refused("interest"));
    }
  });

  it("the largest Money is accepted", () => {
    const max = Number.MAX_SAFE_INTEGER;
    expect(amounts(check([inputY()], figures(max, max)))).toStrictEqual({
      debt: [1_200_000, max, 1_200_000 - max],
      interest: [222_000, max, 222_000 - max],
      complete: true,
    });
  });
});

describe("YC4 several loans are added up and compared once", () => {
  const PAIR = figures(1_203_000, 300_000);
  const both = () => check([inputY(), inputC()], PAIR);

  it("YE6 two loans: the sums, and the lists in the order of loans", () => {
    const result = both();
    expect(amounts(result)).toStrictEqual({
      debt: [1_203_000, 1_203_000, 0],
      interest: [300_000, 300_000, 0],
      complete: true,
    });
    const [debtY, debtC] = result.debt.loans;
    const [interestY, interestC] = result.interest.loans;
    expect(debtY).toStrictEqual(check([inputY()]).debt.loans[0]);
    expect(interestY).toStrictEqual(check([inputY()]).interest.loans[0]);
    expect(debtC).toStrictEqual({
      kind: "entered",
      loanId: "loan-c",
      balance: { loanId: "loan-c", day: "2030-12-31", balance: 3_000 },
      recordsAfter: 0,
    });
    expect(interestC).toStrictEqual({
      kind: "estimated",
      loanId: "loan-c",
      interest: 78_000,
      fee: 0,
      gaps: [],
      rates: [{ source: "config", annualRate: pct("12") }],
    });

    const swapped = check([inputC(), inputY()], PAIR);
    expect(amounts(swapped)).toStrictEqual(amounts(result));
    expect(swapped.debt.loans).toStrictEqual([debtC, debtY]);
    expect(swapped.interest.loans).toStrictEqual([interestC, interestY]);
  });

  it("YE7 one loan with unknown payments: no estimate and no difference, the debt stays", () => {
    const result = check([inputY(), withUnknownPayments(inputC(), "not-readable")], PAIR);
    const known = both();
    expect(amounts(result)).toStrictEqual({
      debt: [1_203_000, 1_203_000, 0],
      interest: [null, 300_000, null],
      complete: false,
    });
    expect(result.debt.loans).toStrictEqual([
      known.debt.loans[0],
      { ...known.debt.loans[1], recordsAfter: null },
    ]);
    expect(result.interest.loans).toStrictEqual([
      known.interest.loans[0],
      { kind: "unknown", loanId: "loan-c", reason: "not-readable" },
    ]);
  });

  it("YE7 one loan with an unknown debt: no total and no difference, the interest stays", () => {
    const result = check([inputY(), inputC({ balances: [["2030-01-10", 1_200_000]] })], PAIR);
    const known = both();
    expect(amounts(result)).toStrictEqual({
      debt: [null, 1_203_000, null],
      interest: [300_000, 300_000, 0],
      complete: true,
    });
    expect(result.debt.loans).toStrictEqual([
      known.debt.loans[0],
      {
        kind: "unknown",
        loanId: "loan-c",
        reason: "payment-after",
        newest: { loanId: "loan-c", day: "2030-01-10", balance: 1_200_000 },
      },
    ]);
    expect(result.interest).toStrictEqual(known.interest);
  });

  it("one loan with a gap: the difference is given, and complete is false", () => {
    const result = check([inputY(), inputC({ returns: [["2030-12-28", 1]] })], PAIR);
    expect(amounts(result)).toStrictEqual({
      debt: [1_203_000, 1_203_000, 0],
      interest: [300_000, 300_000, 0],
      complete: false,
    });
  });

  it("a sum outside the safe range is a RangeError, and the largest safe one is not", () => {
    const run = (balance: number) => () =>
      check([
        inputY({ balances: [["2030-12-31", balance]] }),
        inputC({ balances: [["2030-12-31", 1]] }),
      ]);
    const max = Number.MAX_SAFE_INTEGER;
    expect(run(max - 1)().debt.total).toBe(m(max));
    expect(run(max)).toThrow(RangeError);
  });
});
