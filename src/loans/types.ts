// Types of the loans API (SPEC.md § Public API): Amortisation (T012, amended in T017) and Schedule
// input from config (T033).
import type { Money, Rate, RoundingMode } from "../core/index.js";

/** How the principal is repaid: equal total payments (annuity) or equal principal parts (serial). */
export type Amortisation = "annuity" | "serial";

/** Terms of a loan from now on. `annualRate` is a factor (6 % is the Rate 0.06), never negative. */
export type LoanTerms = {
  readonly principal: Money; // balance to repay, ≥ 0
  readonly annualRate: Rate; // nominal yearly rate as a factor, ≥ 0
  readonly termMonths: number; // integer ≥ 1, ≤ conventions.maxRows
  readonly amortisation: Amortisation;
  readonly feePerPayment: Money; // charged on every row, ≥ 0; does not reduce the balance
};

/** One payment; `payment` = interest + principal (fee excluded). `index` is 1-based. */
export type ScheduleRow = {
  readonly index: number;
  readonly payment: Money;
  readonly interest: Money;
  readonly principal: Money;
  readonly fee: Money;
  readonly balanceAfter: Money;
};

/** Per-loan calculation conventions; lenders may differ, so they come from config. */
export type LoanConventions = {
  readonly interestRounding: RoundingMode; // rounding of each row's interest to whole øre
  readonly maxRows: number; // integer ≥ 1: longest schedule produced
};

/** Why no schedule could be built. `field` names the first invalid input (see Rules). */
export type LoanTermsError =
  | { readonly kind: "invalid-terms"; readonly field: string }
  | { readonly kind: "payment-too-low" };

/** What to pass to the schedule functions: `term` → `amortisationSchedule`, `payment` → `scheduleFromPayment`. */
export type ScheduleInput =
  | { readonly kind: "term"; readonly terms: LoanTerms; readonly conventions: LoanConventions }
  | {
      readonly kind: "payment";
      readonly balance: Money;
      readonly annualRate: Rate;
      readonly payment: Money; // interest + principal, fee excluded
      readonly feePerPayment: Money;
      readonly conventions: LoanConventions;
    };

/** Why a loan could not be mapped. `term-ended`: every planned payment day has passed, but a balance remains. */
export type ScheduleInputError =
  | { readonly kind: "invalid-input"; readonly field: "balance" | "annualRate" | "asOf" }
  | { readonly kind: "term-ended" };
