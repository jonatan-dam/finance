// Public API of src/loans (SPEC.md). Only re-exports: the implementation lives in the module's own files.
// Amortisation (T012, T017), Schedule input from config (T033), Schedule from config (T034), Rate
// changes within a schedule (T035) and Extra payments and payment holidays (T037). Payment detection and
// Year-end check are not specified yet and export nothing.
import type { Money, MoneyResult, Rate } from "../core/index.js";
import type {
  LoanConventions,
  LoanTerms,
  LoanTermsError,
  PlannedScheduleRow,
  SchedulePlan,
} from "./types.js";

export type {
  AfterExtra,
  AfterHoliday,
  Amortisation,
  CarriedRate,
  ExtraPayment,
  HolidayKind,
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

// ---- T037 interface stubs (tests phase). The implement phase replaces them with re-exports. ----
/* eslint-disable @typescript-eslint/no-unused-vars -- stubs: the parameters are the SPEC signature */

/**
 * The empty plan, frozen: `{ changes: [], extras: [], holidays: [], afterExtra: "keep-term",
 * afterHoliday: "extend" }`. Stub: an empty object until the implement phase sets the SPEC value.
 */
export const DEFAULT_SCHEDULE_PLAN: SchedulePlan = {} as SchedulePlan;

/** As `amortisationScheduleWithRateChanges`, with the plan's extras and holidays applied. */
export function plannedAmortisationSchedule(
  terms: LoanTerms,
  plan: SchedulePlan,
  conventions?: LoanConventions,
): MoneyResult<readonly PlannedScheduleRow[], LoanTermsError> {
  throw new Error("not implemented");
}

/** As `scheduleFromPaymentWithRateChanges`, with the plan's extras and holidays; the payment never changes. */
export function plannedScheduleFromPayment(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  feePerPayment: Money,
  plan: SchedulePlan,
  conventions?: LoanConventions,
): MoneyResult<readonly PlannedScheduleRow[], LoanTermsError> {
  throw new Error("not implemented");
}
/* eslint-enable @typescript-eslint/no-unused-vars */
