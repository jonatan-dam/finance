// Types of src/reconcile (SPEC.md § Public API › Balance check, T089).
import type { IsoDate, Money } from "../core/index.js";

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
