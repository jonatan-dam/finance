// T165 loans, criterion YC1: the eight types and the signature of src/loans/SPEC.md § Year-end check. The checks
// are made by the type checker (`pnpm typecheck`). The list of all exported names is in
// monthly-balances.exports.test.ts; the runtime exports, the allowed imports and the rest of A16 are in
// amortisation.exports.test.ts, whose source checks cover every file of the module.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { Money, MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type {
  checkLoanYear,
  LoanBalance,
  LoanDays,
  LoanPaymentDivision,
  LoanYearCheck,
  LoanYearDebt,
  LoanYearFigures,
  LoanYearGap,
  LoanYearInput,
  LoanYearInputError,
  LoanYearInterest,
  LoanYearPayments,
  ResolvedRate,
  UnclearLoanRecord,
} from "./index.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("YC1 the eight types are exactly those of the SPEC (checked by the type checker)", () => {
  it("LoanYearFigures has a debt and an interest that can be null", () => {
    const figures: Equal<
      LoanYearFigures,
      { readonly debt: Money | null; readonly interest: Money | null }
    > = true;
    expect(figures).toBe(true);
  });

  it("LoanYearPayments is read, with divisions, unclear and days, or unknown with a reason", () => {
    const payments: Equal<
      LoanYearPayments,
      | {
          readonly kind: "read";
          readonly divisions: readonly LoanPaymentDivision[];
          readonly unclear: readonly UnclearLoanRecord[];
          readonly days: LoanDays | null;
        }
      | { readonly kind: "unknown"; readonly reason: "not-imported" | "not-readable" }
    > = true;
    expect(payments).toBe(true);
  });

  it("LoanYearInput has loan, balances and payments", () => {
    const input: Equal<
      LoanYearInput,
      {
        readonly loan: LoanConfig;
        readonly balances: readonly LoanBalance[];
        readonly payments: LoanYearPayments;
      }
    > = true;
    expect(input).toBe(true);
  });

  it("LoanYearInputError is invalid-input of debt or interest", () => {
    const error: Equal<
      LoanYearInputError,
      { readonly kind: "invalid-input"; readonly field: "debt" | "interest" }
    > = true;
    expect(error).toBe(true);
  });

  it("LoanYearGap is not-covered, missing, unclear, undivided or returned, each with its fields", () => {
    const gap: Equal<
      LoanYearGap,
      | {
          readonly kind: "not-covered";
          readonly days: LoanDays | null;
          readonly needed: LoanDays;
        }
      | { readonly kind: "missing"; readonly days: readonly IsoDate[] }
      | { readonly kind: "unclear"; readonly records: number }
      | { readonly kind: "undivided"; readonly amount: Money }
      | { readonly kind: "returned"; readonly amount: Money }
    > = true;
    expect(gap).toBe(true);
  });

  it("LoanYearDebt is entered, or unknown with no-balance or payment-after", () => {
    const debt: Equal<
      LoanYearDebt,
      | {
          readonly kind: "entered";
          readonly loanId: string;
          readonly balance: LoanBalance;
          readonly recordsAfter: number | null;
        }
      | { readonly kind: "unknown"; readonly loanId: string; readonly reason: "no-balance" }
      | {
          readonly kind: "unknown";
          readonly loanId: string;
          readonly reason: "payment-after";
          readonly newest: LoanBalance;
        }
    > = true;
    expect(debt).toBe(true);
  });

  it("LoanYearInterest is estimated, or unknown with one of three reasons", () => {
    const interest: Equal<
      LoanYearInterest,
      | {
          readonly kind: "estimated";
          readonly loanId: string;
          readonly interest: Money;
          readonly fee: Money;
          readonly gaps: readonly LoanYearGap[];
          readonly rates: readonly ResolvedRate[];
        }
      | {
          readonly kind: "unknown";
          readonly loanId: string;
          readonly reason: "not-imported" | "not-readable";
        }
      | {
          readonly kind: "unknown";
          readonly loanId: string;
          readonly reason: "no-estimate";
          readonly gaps: readonly LoanYearGap[];
        }
    > = true;
    expect(interest).toBe(true);
  });

  it("LoanYearCheck has the year, amountsOf, the debt and the interest", () => {
    const check: Equal<
      LoanYearCheck,
      {
        readonly year: number;
        readonly amountsOf: "whole-loans";
        readonly debt: {
          readonly loans: readonly LoanYearDebt[];
          readonly total: Money | null;
          readonly figure: Money | null;
          readonly difference: Money | null;
        };
        readonly interest: {
          readonly loans: readonly LoanYearInterest[];
          readonly estimate: Money | null;
          readonly complete: boolean;
          readonly figure: Money | null;
          readonly difference: Money | null;
        };
      }
    > = true;
    expect(check).toBe(true);
  });
});

describe("YC1 the signature is exactly that of the SPEC (checked by the type checker)", () => {
  it("checkLoanYear takes (year, loans, figures, facts) and returns the check or an input error", () => {
    const signature: Equal<
      typeof checkLoanYear,
      (
        year: number,
        loans: readonly LoanYearInput[],
        figures: LoanYearFigures,
        facts: FactIndex,
      ) => MoneyResult<LoanYearCheck, LoanYearInputError>
    > = true;
    expect(signature).toBe(true);
  });
});
