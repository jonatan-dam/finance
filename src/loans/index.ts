// Public API of src/loans (SPEC.md). Only re-exports: the implementation lives in the module's own files.
// Amortisation (T012, T017), Schedule input from config (T033), Schedule from config (T034), Rate
// changes within a schedule (T035), Extra payments and payment holidays (T037), Dated plan in the
// schedule from config (T040) and Monthly balances (T143; its functions are an interface here until they
// are built). Payment detection and Year-end check are not built yet and export nothing.
import type { LoanConfig } from "../config/index.js";
import type { FactIndex } from "../facts/index.js";
import type { LoanBalance, LoanBalanceComparison } from "./types.js";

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
  createLoanBalance,
  latestLoanBalance,
  readLoanBalances,
  yearEndLoanBalance,
} from "./monthly-balances.js";

/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs: nothing uses the arguments yet */

/** Compare every balance with the forecast from the one before it; one result per balance, in the same order. */
export function compareLoanBalances(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  facts: FactIndex,
): readonly LoanBalanceComparison[] {
  throw new Error("not implemented");
}
