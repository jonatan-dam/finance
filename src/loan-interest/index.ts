// Public API of src/loan-interest (SPEC.md § Loan interest of a year, T213).
export { readLoanInterestData } from "./read.js";
export type {
  LoanAccountData,
  LoanBalanceData,
  LoanInterestData,
  LoanInterestReadError,
} from "./types.js";
