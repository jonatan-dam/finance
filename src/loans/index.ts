// Public API of src/loans (SPEC.md). Amortisation (T012, T017): interface stubs until the implement phase.
// Payment detection and Year-end check are not specified yet and export nothing.
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs; removed with the stubs */
import type { Money, MoneyResult, Rate, RoundingMode } from "../core/index.js";
import type { LoanConventions, LoanTerms, LoanTermsError, ScheduleRow } from "./types.js";

export type {
  Amortisation,
  LoanConventions,
  LoanTerms,
  LoanTermsError,
  ScheduleRow,
} from "./types.js";

/**
 * Conventions used when a caller passes none: `{ interestRounding: "half-away-from-zero", maxRows: 1200 }`.
 * Stub: every field throws "not implemented" until the implement phase.
 */
export const DEFAULT_LOAN_CONVENTIONS: LoanConventions = {
  get interestRounding(): RoundingMode {
    throw new Error("not implemented");
  },
  get maxRows(): number {
    throw new Error("not implemented");
  },
};

/** One month's interest on an opening balance: balance × annualRate ÷ 12, rounded once with `rounding`. */
export function monthlyInterest(
  _balance: Money,
  _annualRate: Rate,
  _rounding: RoundingMode,
): Money {
  throw new Error("not implemented");
}

/** Payment schedule until the balance is 0 (at most `termMonths` rows). */
export function amortisationSchedule(
  _terms: LoanTerms,
  _conventions?: LoanConventions,
): MoneyResult<readonly ScheduleRow[], LoanTermsError> {
  throw new Error("not implemented");
}

/** Annuity schedule for a fixed payment (interest + principal) until the balance is 0; the last payment may be smaller. */
export function scheduleFromPayment(
  _balance: Money,
  _annualRate: Rate,
  _payment: Money,
  _feePerPayment: Money,
  _conventions?: LoanConventions,
): MoneyResult<readonly ScheduleRow[], LoanTermsError> {
  throw new Error("not implemented");
}
