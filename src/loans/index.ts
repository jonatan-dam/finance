// Public API of src/loans (SPEC.md). Only re-exports: the implementation lives in the module's own files.
// Amortisation (T012, T017), Schedule input from config (T033), Schedule from config (T034), Rate
// changes within a schedule (T035), Extra payments and payment holidays (T037), Dated plan in the
// schedule from config (T040), Monthly balances (T143) and Payment detection (T147; its functions are an
// interface here until they are built). Year-end check is not built yet and exports nothing.
import type { LoanConfig } from "../config/index.js";
import type { IsoDate } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type {
  LoanBalance,
  LoanDays,
  LoanPayment,
  LoanPaymentDivision,
  LoanPaymentMatches,
  LoanPaymentRecord,
  LoanPaymentTotals,
  UnclearLoanRecord,
} from "./types.js";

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

/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs: nothing uses the arguments yet */

/** Find the payments on `loans` among stored records. */
export function findLoanPayments(
  loans: readonly LoanConfig[],
  records: readonly LoanPaymentRecord[],
): LoanPaymentMatches {
  throw new Error("not implemented");
}

/** Estimate the parts of every payment on `loan`; one result per payment or return, in the order of `payments`. */
export function divideLoanPayments(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  payments: readonly LoanPayment[],
  facts: FactIndex,
): readonly LoanPaymentDivision[] {
  throw new Error("not implemented");
}

/** The planned payment days of `loan` without a payment, as far as `days` can tell; ascending. */
export function missingLoanPayments(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  payments: readonly LoanPayment[],
  days: LoanDays,
): readonly IsoDate[] {
  throw new Error("not implemented");
}

/** Add up the payments, returns and unclear records of `loan` that are dated in `days`. */
export function totalLoanPayments(
  loan: LoanConfig,
  divisions: readonly LoanPaymentDivision[],
  unclear: readonly UnclearLoanRecord[],
  days: LoanDays,
): LoanPaymentTotals {
  throw new Error("not implemented");
}
