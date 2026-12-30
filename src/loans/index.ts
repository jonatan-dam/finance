// Public API of src/loans (SPEC.md). Only re-exports: the implementation lives in the module's own files.
// Amortisation (T012, T017), Schedule input from config (T033), Schedule from config (T034), Rate
// changes within a schedule (T035), Extra payments and payment holidays (T037), Dated plan in the
// schedule from config (T040), Monthly balances (T143), Payment detection (T147) and Year-end check (T165).
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { LoanYearCheck, LoanYearFigures, LoanYearInput, LoanYearInputError } from "./types.js";

export type {
  AfterExtra,
  AfterHoliday,
  Amortisation,
  CarriedRate,
  ExtraPayment,
  HolidayKind,
  LoanBalance,
  LoanBalanceComparison,
  LoanBalanceDocument,
  LoanBalanceInputError,
  LoanConventions,
  LoanDays,
  LoanMatcher,
  LoanPayment,
  LoanPaymentDivision,
  LoanPaymentKind,
  LoanPaymentMatches,
  LoanPaymentRecord,
  LoanPaymentTotals,
  LoanRateError,
  LoanSchedule,
  LoanScheduleError,
  LoanTerms,
  LoanTermsError,
  LoanYearCheck,
  LoanYearDebt,
  LoanYearFigures,
  LoanYearGap,
  LoanYearInput,
  LoanYearInputError,
  LoanYearInterest,
  LoanYearPayments,
  PaymentHoliday,
  PlannedScheduleRow,
  RateChange,
  RateStep,
  ResolvedRate,
  ScheduleInput,
  ScheduleInputError,
  SchedulePlan,
  ScheduleRow,
  UnclearLoanRecord,
} from "./types.js";

export {
  amortisationSchedule,
  amortisationScheduleWithRateChanges,
  DEFAULT_LOAN_CONVENTIONS,
  monthlyInterest,
  scheduleFromPayment,
  scheduleFromPaymentWithRateChanges,
} from "./amortisation.js";

export { scheduleInputFromConfig } from "./schedule-input.js";

export { loanScheduleFromConfig, resolveLoanRate } from "./schedule-from-config.js";

export {
  DEFAULT_SCHEDULE_PLAN,
  plannedAmortisationSchedule,
  plannedScheduleFromPayment,
} from "./planned.js";

export {
  compareLoanBalances,
  createLoanBalance,
  latestLoanBalance,
  readLoanBalances,
  yearEndLoanBalance,
} from "./monthly-balances.js";

export {
  findLoanPayments,
  missingLoanPayments,
  totalLoanPayments,
} from "./payment-detection.js";

export { divideLoanPayments } from "./payment-division.js";

/** Compare the debt at the end of `year` and the interest of `year` on `loans` together with one pair of figures. */
export const checkLoanYear: (
  year: number,
  loans: readonly LoanYearInput[],
  figures: LoanYearFigures,
  facts: FactIndex,
) => MoneyResult<LoanYearCheck, LoanYearInputError> = () => {
  throw new Error("not implemented");
};
