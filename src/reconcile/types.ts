// Types of src/reconcile (SPEC.md § Public API › Balance check, T089; › Transfer matching, T092;
// › Balance in Actual, T113, with its text in src/push-command/SPEC.md § Balance in Actual).
import type { IsoDate, Money } from "../core/index.js";
import type { IngestRecord } from "../ingest/index.js";

// ---- Compare ----

/** One saved balance. `number` is that of the raw response it came from; `amount` is as the bank delivered it. */
export type SavedBalance = {
  readonly number: number;
  /** The day under which it is stored: the day of the fetch. */
  readonly day: IsoDate;
  readonly amount: Money;
  readonly balanceType: string;
  readonly referenceDate: IsoDate | null;
};

/** One booked record. `number` is that of the raw response that first delivered it as booked. */
export type BookedAmount = {
  readonly number: number;
  readonly bookingDate: IsoDate;
  readonly amount: Money;
};

/** How the balances of one account are read. */
export type BalanceCheckRules = {
  /** Only balances of this type are compared. */
  readonly balanceType: string;
  /** "owed_positive": the bank gives a debt as a positive balance, so the check turns the sign round. */
  readonly sign: "owed_negative" | "owed_positive";
  /** Balances of earlier days are not used; null uses all. */
  readonly from: IsoDate | null;
  /** A difference up to and including this amount is not a gap; at least 0. */
  readonly toleranceOre: Money;
};

/** Everything the comparison of one account needs. */
export type BalanceCheckInput = {
  readonly balances: readonly SavedBalance[];
  readonly records: readonly BookedAmount[];
  /** The latest day up to which transactions were imported; null when none were. */
  readonly importedTo: IsoDate | null;
  readonly rules: BalanceCheckRules;
};

/** A difference that arose between two used balances that follow each other, and that no later balance has solved. */
export type BalanceGap = {
  readonly from: IsoDate;
  readonly to: IsoDate;
  /** Positive when the bank's balance is higher than the records explain; negative when, for example, an expense is missing. */
  readonly difference: Money;
  /** False while `to` is the newest balance used: the record can still arrive with the next fetch. */
  readonly confirmed: boolean;
};

/** The result when at least two balances could be compared. */
export type BalanceComparison = {
  /** "equal": no gap. "mismatch": at least one confirmed gap. "unconfirmed": the only gap is not confirmed. */
  readonly kind: "equal" | "mismatch" | "unconfirmed";
  /** The days of the first and the newest balance used. */
  readonly from: IsoDate;
  readonly to: IsoDate;
  /** How many balances were used, at least 2. */
  readonly compared: number;
  /** How many saved balances are newer than the newest one used. */
  readonly newerNotCompared: number;
  /** The difference over the whole time from `from` to `to`, also when it is within the tolerance. */
  readonly difference: Money;
  /** The open gaps, oldest first. */
  readonly gaps: readonly BalanceGap[];
};

/** Nothing could be compared. It never means that the balance is right. */
export type BalanceUnknown = {
  readonly kind: "unknown";
  readonly reason: "not-configured" | "balance-includes-pending" | "too-few-balances";
};

// ---- Read and check ----

/** The result of one configured account. */
export type AccountBalanceCheck = {
  readonly accountId: string;
  readonly result:
    | BalanceComparison
    | BalanceUnknown
    | {
        readonly kind: "error";
        readonly code: "storage" | "stored-invalid" | "amount-out-of-range";
      };
};

// ---- Match transfers ----

/** One booked record, with only what matching uses. `id` is the id of the stored record. */
export type TransferRecord = {
  readonly accountId: string;
  readonly id: string;
  readonly bookingDate: IsoDate;
  /** Signed øre; negative is money out. */
  readonly amount: Money;
};

/** The two sides of one transfer: `from.amount` is negative, and `to.amount` is its opposite. */
export type TransferPair = { readonly from: TransferRecord; readonly to: TransferRecord };

/** The result of matching. A record that is in neither list has no partner. */
export type TransferMatches = {
  readonly pairs: readonly TransferPair[];
  /** Groups of at least three records that could be paired in more than one way; none of them is in a pair. */
  readonly ambiguous: readonly (readonly TransferRecord[])[];
};

// ---- Read and match transfers ----

/** The transfers between the configured accounts, or why they were not looked for. */
export type TransferCheck =
  | { readonly kind: "matched"; readonly matches: TransferMatches }
  | { readonly kind: "not-configured" }
  | {
      readonly kind: "error";
      readonly accountId: string;
      readonly code: "storage" | "stored-invalid";
    };

// ---- Compare with Actual ----

/** What the store and the config say about the balances of one account. */
export type StoredBalances = {
  readonly balances: readonly SavedBalance[];
  /** The latest day up to which transactions were imported; null when none were. */
  readonly importedTo: IsoDate | null;
  readonly rules: BalanceCheckRules;
};

/** Everything the comparison of one account needs. */
export type ActualComparisonInput = StoredBalances & {
  /** The booked records that were pushed, those from before `startDate` included. */
  readonly records: readonly BookedAmount[];
  /** `actual.start_date` of the account. */
  readonly startDate: IsoDate;
  /** `cleared` of the balance read back from Actual. */
  readonly cleared: Money;
};

/** The result when a stored balance could be used. */
export type ActualComparison = {
  /** "unconfirmed": there is a difference, but the balance before the newest one does not show it, or there is none. */
  readonly kind: "equal" | "mismatch" | "unconfirmed";
  /** The day of the stored balance that was used. */
  readonly day: IsoDate;
  /** Positive when the bank's balance is higher than Actual's. Also given when it is within the tolerance. */
  readonly difference: Money;
};

/** Nothing could be compared. It never means that the balance is right. */
export type ActualUnknown = {
  readonly kind: "unknown";
  readonly reason: "not-configured" | "balance-includes-pending" | "no-usable-balance";
};

// ---- Read and check for Actual ----

/** The stored data could not be read or compared. */
export type ActualCheckError = {
  readonly kind: "error";
  readonly code: "storage" | "stored-invalid" | "amount-out-of-range";
};

/** What reading the stored balances of one account gives. */
export type StoredBalancesResult =
  { readonly kind: "read"; readonly value: StoredBalances } | ActualUnknown | ActualCheckError;

/** What was pushed for one account, and what Actual then held. */
export type PushedAccount = {
  readonly accountId: string;
  readonly startDate: IsoDate;
  /** The records given to the push, as `storedRecords` gave them. */
  readonly records: readonly IngestRecord[];
  readonly cleared: Money;
};
