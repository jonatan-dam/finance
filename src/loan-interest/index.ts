// Public API of src/loan-interest (SPEC.md § Loan interest of a year, T213).
import type { LoanConfig } from "../config/index.js";
import type { Store } from "../store/index.js";
import type { LoanInterestData } from "./types.js";

export type {
  LoanAccountData,
  LoanBalanceData,
  LoanInterestData,
  LoanInterestReadError,
} from "./types.js";

/** Reads the accounts and the entered balances of `loans`. Only reads the store. Never rejects. */
export const readLoanInterestData: (
  store: Pick<Store, "imports" | "loanBalances">,
  loans: readonly LoanConfig[],
) => Promise<LoanInterestData> = () => {
  throw new Error("not implemented");
};
