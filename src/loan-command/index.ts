// Public API of src/loan-command (SPEC.md § Loan command, T146). Only re-exports.

export type { LoanCommandIo } from "./types.js";
export { runLoanCommand } from "./command.js";
