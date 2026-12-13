// Public API of src/loans (SPEC.md). Only re-exports: the implementation lives in the module's own files.
// Amortisation (T012, T017). Payment detection and Year-end check are not specified yet and export nothing.

export type {
  Amortisation,
  LoanConventions,
  LoanTerms,
  LoanTermsError,
  ScheduleRow,
} from "./types.js";

export {
  amortisationSchedule,
  DEFAULT_LOAN_CONVENTIONS,
  monthlyInterest,
  scheduleFromPayment,
} from "./amortisation.js";
