// Public API of src/loans (SPEC.md). Only re-exports: the implementation lives in the module's own files.
// Amortisation (T012, T017), Schedule input from config (T033), Schedule from config (T034), Rate
// changes within a schedule (T035), Extra payments and payment holidays (T037), Dated plan in the
// schedule from config (T040), Monthly balances (T143), Payment detection (T147), Year-end check (T165)
// and Planned payment days (T212).
import type { LoanConfig } from "../config/index.js";
import type { IsoDate } from "../core/index.js";
import type { LoanDays } from "./types.js";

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

export { checkLoanYear } from "./year-end-check.js";

/** The planned payment days of `loan` that lie in `days`, both ends included; ascending. */
export const loanPaymentDays: (loan: LoanConfig, days: LoanDays) => readonly IsoDate[] = () => {
  throw new Error("not implemented");
};
