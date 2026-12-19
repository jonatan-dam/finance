// Types of src/actual-sync (SPEC.md § Public API › Push, T047 and T048).
import type { IsoDate, Money } from "../core/index.js";

// ---- Accounts ----

/** The part of a configured account that push reads; an `AccountConfig` is assignable. */
export type PushAccountConfig = {
  readonly id: string;
  /** Absent when the account is not mapped to Actual. */
  readonly actual?: { readonly account_id: string; readonly start_date: IsoDate };
};

/** An account that exists in the Actual budget. */
export type ActualAccount = { readonly actualAccountId: string; readonly closed: boolean };

/** One account to push, with its place in Actual. */
export type PushTarget = {
  readonly accountId: string;
  readonly actualAccountId: string;
  /** First day that is pushed; the starting balance in Actual covers everything before it. */
  readonly startDate: IsoDate;
};

/** Why a configured account is not pushed. */
export type PushAccountIssue = {
  readonly accountId: string;
  readonly reason: "unmapped" | "not-found" | "closed";
};

// ---- Input ----

/** The part of a stored transaction that push reads; ingest's `IngestRecord` is assignable. */
export type PushRecord = {
  readonly id: string;
  readonly accountId: string;
  readonly status: "pending" | "booked" | "vanished";
  readonly amount: Money;
  readonly bookingDate: IsoDate | null;
  readonly transactionDate: IsoDate;
  readonly description: string;
};

/** One entry as Actual holds it now. A split entry is given once, as its parent with the full amount. */
export type ActualEntry = {
  readonly actualId: string;
  /** The record id for entries this app created; null or any other text for all others. */
  readonly importedId: string | null;
  readonly amount: Money;
  readonly date: IsoDate;
  readonly cleared: boolean;
  /** True when the user has reconciled (locked) the entry in Actual. */
  readonly reconciled: boolean;
  readonly split: boolean;
  /** True when the entry is one side of a transfer between two accounts in Actual. */
  readonly transfer: boolean;
};

// ---- Plan ----

/** A new entry; `importedId` is the record id, unchanged. Category and notes are never set. */
export type EntryCreate = {
  readonly importedId: string;
  readonly date: IsoDate;
  readonly amount: Money;
  /** The record's description; null when it is "". */
  readonly payeeName: string | null;
  readonly cleared: boolean;
};

/** Changes to an entry this app created; holds only the fields that differ, at least one. */
export type EntryUpdate = {
  readonly actualId: string;
  readonly importedId: string;
  readonly changes: {
    readonly date?: IsoDate;
    readonly amount?: Money;
    readonly cleared?: boolean;
  };
};

/** An entry to delete, because the bank dropped the pending item. */
export type EntryDelete = { readonly actualId: string; readonly importedId: string };

/** A difference that push leaves for the user. */
export type KeptEntry = {
  readonly importedId: string;
  readonly reason: "duplicate" | "locked" | "split" | "transfer" | "deleted";
};

/** What to do in one Actual account. Every list is sorted by `importedId`. */
export type PushPlan = {
  readonly target: PushTarget;
  readonly creates: readonly EntryCreate[];
  readonly updates: readonly EntryUpdate[];
  readonly deletes: readonly EntryDelete[];
  readonly kept: readonly KeptEntry[];
  /** The `pushed` list for the next run; saved only after every operation in the plan succeeded. */
  readonly pushedAfter: readonly string[];
};

/** Why no plan was made. Carries positions only, because record ids can hold amounts and text. */
export type PushError =
  | { readonly kind: "account-mismatch"; readonly index: number }
  | { readonly kind: "duplicate-record"; readonly index: number }
  | { readonly kind: "missing-booking-date"; readonly index: number }
  | {
      readonly kind: "invalid-date";
      readonly source: "record" | "target";
      readonly index: number | null;
    };

export type PushResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: PushError };

// ---- Balance ----

/** Balance of one Actual account. The bank's booked balance is comparable to `cleared`. */
export type ActualBalance = { readonly cleared: Money; readonly uncleared: Money };
