// Public API of src/loans (SPEC.md). Only re-exports: the implementation lives in the module's own files.
// Amortisation (T012, T017), Schedule input from config (T033) and Schedule from config (T034).
// Payment detection and Year-end check are not specified yet and export nothing.
// T034 tests phase: resolveLoanRate and loanScheduleFromConfig are interface stubs below; the
// implement phase moves them into the module's own file and re-exports them here.
import type { LoanConfig, LoanRate } from "../config/index.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { LoanRateError, LoanSchedule, LoanScheduleError, ResolvedRate } from "./types.js";

export type {
  Amortisation,
  LoanConventions,
  LoanRateError,
  LoanSchedule,
  LoanScheduleError,
  LoanTerms,
  LoanTermsError,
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

/** The loan's yearly rate on `asOf`: `rate.value`, or the fact of series `rate.fact_prefix` that covers `asOf`. */
export function resolveLoanRate(
  rate: LoanRate,
  asOf: IsoDate,
  facts: FactIndex,
): MoneyResult<ResolvedRate, LoanRateError> {
  throw new Error("not implemented", { cause: [rate, asOf, facts] });
}

/** Resolve the rate, map the loan and build its schedule from `balance` on `asOf`. */
export function loanScheduleFromConfig(
  loan: LoanConfig,
  balance: Money,
  asOf: IsoDate,
  facts: FactIndex,
): MoneyResult<LoanSchedule, LoanScheduleError> {
  throw new Error("not implemented", { cause: [loan, balance, asOf, facts] });
}
