// Types of src/loan-interest (SPEC.md § Loan interest of a year). Exported through src/loan-interest/index.ts.
import type { IsoDate } from "../core/index.js";
import type { LoanBalance, LoanPaymentRecord } from "../loans/index.js";

/** Why something could not be read. */
export type LoanInterestReadError = "storage" | "stored-invalid";

/** What the store holds for one account that a loan names. `records` is empty when `importedTo` is null. Financial data: never logged. */
export type LoanAccountData =
  | {
      readonly kind: "read";
      readonly accountId: string;
      readonly importedTo: IsoDate | null;
      readonly records: readonly LoanPaymentRecord[];
    }
  | {
      readonly kind: "not-read";
      readonly accountId: string;
      readonly error: LoanInterestReadError;
    };

/** The entered balances of one loan, as `readLoanBalances` gave them. */
export type LoanBalanceData =
  | {
      readonly kind: "read";
      readonly loanId: string;
      readonly balances: readonly LoanBalance[];
    }
  | {
      readonly kind: "not-read";
      readonly loanId: string;
      readonly error: LoanInterestReadError;
    };

/** Everything that is read for the interest of any year. */
export type LoanInterestData = {
  /** One per account that is the `detection.from_account` of a loan, in the order in which the loans name them first. */
  readonly accounts: readonly LoanAccountData[];
  /** One per loan, in the order of the loans. */
  readonly loans: readonly LoanBalanceData[];
};
