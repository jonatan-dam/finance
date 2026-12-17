// Public API of src/loans (SPEC.md). Only re-exports: the implementation lives in the module's own files.
// Amortisation (T012, T017) and Schedule input from config (T033). Payment detection and Year-end check
// are not specified yet and export nothing.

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

export { scheduleInputFromConfig } from "./schedule-input.js";
