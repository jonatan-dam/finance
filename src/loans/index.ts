// Public API of src/loans (SPEC.md). Only re-exports: the implementation lives in the module's own files.
// Amortisation (T012, T017) and Schedule input from config (T033). Payment detection and Year-end check
// are not specified yet and export nothing.

import type { LoanConfig } from "../config/index.js";
import type { IsoDate, Money, MoneyResult, Rate } from "../core/index.js";
import type { ScheduleInput, ScheduleInputError } from "./types.js";

export type {
  Amortisation,
  LoanConventions,
  LoanTerms,
  LoanTermsError,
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

/**
 * Map a validated loan, its balance on `asOf` and its resolved yearly rate (a factor) to a ScheduleInput.
 * T033 interface stub: the implementation replaces it with a re-export from the module's own file.
 */
export const scheduleInputFromConfig: (
  loan: LoanConfig,
  balance: Money,
  annualRate: Rate,
  asOf: IsoDate,
) => MoneyResult<ScheduleInput, ScheduleInputError> = () => {
  throw new Error("not implemented");
};
