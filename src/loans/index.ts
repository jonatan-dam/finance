// Public API of src/loans (SPEC.md). Only re-exports: the implementation lives in the module's own files.
// Amortisation (T012, T017), Schedule input from config (T033), Schedule from config (T034) and Rate
// changes within a schedule (T035). Payment detection and Year-end check are not specified yet and
// export nothing.
import type { Money, MoneyResult, Rate } from "../core/index.js";
import type {
  LoanConventions,
  LoanTerms,
  LoanTermsError,
  RateChange,
  ScheduleRow,
} from "./types.js";

export type {
  Amortisation,
  CarriedRate,
  LoanConventions,
  LoanRateError,
  LoanSchedule,
  LoanScheduleError,
  LoanTerms,
  LoanTermsError,
  RateChange,
  RateStep,
  ResolvedRate,
  ScheduleInput,
  ScheduleInputError,
  ScheduleRow,
} from "./types.js";

export {
  amortisationSchedule,
  DEFAULT_LOAN_CONVENTIONS,
  monthlyInterest,
  scheduleFromPayment,
} from "./amortisation.js";

export { scheduleInputFromConfig } from "./schedule-input.js";

export { loanScheduleFromConfig, resolveLoanRate } from "./schedule-from-config.js";

// ---- T035 interface stubs (tests phase). The implement phase replaces them with re-exports. ----
/* eslint-disable @typescript-eslint/no-unused-vars -- stubs: the parameters are the SPEC signature */

/** As `amortisationSchedule`, with the rate changing at the given rows: an annuity gets a new payment at each change, a serial loan keeps its principal parts. */
export function amortisationScheduleWithRateChanges(
  terms: LoanTerms,
  changes: readonly RateChange[],
  conventions?: LoanConventions,
): MoneyResult<readonly ScheduleRow[], LoanTermsError> {
  throw new Error("not implemented");
}

/** As `scheduleFromPayment`, with the rate changing at the given rows; every row but the last still pays `payment`. */
export function scheduleFromPaymentWithRateChanges(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  feePerPayment: Money,
  changes: readonly RateChange[],
  conventions?: LoanConventions,
): MoneyResult<readonly ScheduleRow[], LoanTermsError> {
  throw new Error("not implemented");
}
/* eslint-enable @typescript-eslint/no-unused-vars */
