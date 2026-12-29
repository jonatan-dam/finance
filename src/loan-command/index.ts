// Public API of src/loan-command (SPEC.md § Loan command, T146).
import type { LoanCommandIo } from "./types.js";

export type { LoanCommandIo } from "./types.js";

/** Shows the balances, or enters or withdraws one; resolves with the exit code. Never rejects. */
export const runLoanCommand: (io: LoanCommandIo) => Promise<0 | 1 | 2> = () => {
  throw new Error("not implemented");
};
