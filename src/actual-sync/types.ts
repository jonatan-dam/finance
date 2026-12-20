// Types of src/actual-sync (SPEC.md § Public API › Push, › Connection and › The client, T047 to T052).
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

// ---- The client (implemented by a follow-up task) ----

/** Why a client call failed. The kind is all there is: no message, path, URL, key or id. */
export type ActualClientErrorKind =
  | "unreachable" // no contact with the server
  | "redirected" // the server answered with a redirect, which is never followed (T053)
  | "timeout" // the call passed the time limit; its effect is unknown
  | "unauthorized" // the API key was refused
  | "budget-not-found"
  | "password-required" // end-to-end encrypted budget, no password configured
  | "wrong-password"
  | "incompatible" // the library cannot open this budget file
  | "invalid-response" // the answer does not have the expected form
  | "busy" // another run is using the client or its work folder
  | "work-folder" // the folder for the budget copy cannot be used
  | "cleanup-failed" // the budget copy could not be deleted
  | "failed"; // anything else

export type ClientResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ActualClientErrorKind };

/** Access to one Actual budget, for one run. Failures are values. */
export type ActualClient = {
  /** Connects and opens the budget as the server has it now. `serverVersion` is null when it cannot be read. */
  open(): Promise<ClientResult<{ readonly serverVersion: string | null }>>;
  /** Every account in the budget, closed ones included. */
  accounts(): Promise<ClientResult<readonly ActualAccount[]>>;
  /** Every entry in one account, whatever its date. */
  entries(actualAccountId: string): Promise<ClientResult<readonly ActualEntry[]>>;
  /** Adds new entries, without matching them to existing ones. */
  create(actualAccountId: string, creates: readonly EntryCreate[]): Promise<ClientResult<null>>;
  /** Changes exactly the fields in `changes`. */
  update(update: EntryUpdate): Promise<ClientResult<null>>;
  /** Deletes one entry. */
  remove(entry: EntryDelete): Promise<ClientResult<null>>;
  /** Succeeds only when the server has every change made so far. */
  sync(): Promise<ClientResult<null>>;
  /** Disconnects and deletes the local budget copy. Safe after any failure, also of `open`. */
  close(): Promise<ClientResult<null>>;
};

// ---- The client: work folder ----

/** Why the work folder cannot be used. The kind is all there is: no path and no system message. */
export type WorkFolderError = Extract<
  ActualClientErrorKind,
  "work-folder" | "busy" | "cleanup-failed"
>;

export type WorkFolderResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: WorkFolderError };

export type WorkFolderOptions = {
  /** Config `actual.work_dir`. */
  readonly workDir: string;
  /** Absolute path of this repository; a work directory inside it is refused. */
  readonly repoDir: string;
};

/** The private folder of one run. The work directory stays locked until `remove`. */
export type WorkFolder = {
  /** Absolute path, with symbolic links resolved. */
  readonly path: string;
  /** Deletes the folder with everything in it and releases the lock. Safe to call again. */
  remove(): WorkFolderResult<null>;
};

// ---- The run ----

/** One configured account with its stored data. */
export type PushRunAccount = {
  readonly config: PushAccountConfig;
  readonly records: readonly PushRecord[];
  /** The list saved after the last push to the same Actual account; empty for a new mapping. */
  readonly pushed: readonly string[];
};

export type PushRunOptions = {
  /** "preview" connects, reads and plans, but changes nothing. */
  readonly mode: "push" | "preview";
  /** Config `actual.max_deletes_per_account`. */
  readonly maxDeletes: number;
};

export type PushCounts = {
  readonly creates: number;
  readonly updates: number;
  readonly deletes: number;
};

/** The outcome for one account that exists and is open in Actual, or that was not reached. */
export type PushAccountOutcome =
  /** Everything is on the server. The caller saves `pushed`. */
  | {
      readonly accountId: string;
      readonly status: "done";
      readonly counts: PushCounts;
      readonly kept: readonly KeptEntry[];
      readonly pushed: readonly string[];
      readonly balance: ActualBalance;
      /** Operations that a new plan would still hold, for example because an Actual rule changed an entry. */
      readonly differences: number;
    }
  /** Preview only: what a push would do. */
  | {
      readonly accountId: string;
      readonly status: "planned";
      readonly counts: PushCounts;
      readonly kept: readonly KeptEntry[];
    }
  /** The stored data gave no plan. Nothing was written in this account. */
  | { readonly accountId: string; readonly status: "invalid"; readonly error: PushError }
  /** The plan has more deletes than `maxDeletes`. Nothing was written in this account. */
  | { readonly accountId: string; readonly status: "too-many-deletes"; readonly counts: PushCounts }
  /** The run stopped before this account was done. It may be partly written; the next run completes it. */
  | { readonly accountId: string; readonly status: "not-done" };

export type PushStep =
  | "open"
  | "accounts"
  | "entries"
  | "plan"
  | "create"
  | "update"
  | "remove"
  | "sync"
  | "read-back"
  | "close";

export type PushRun = {
  /** Null when unknown, or when it is not a plain version string. */
  readonly serverVersion: string | null;
  /** Why the run stopped early; null when every account was handled. */
  readonly stopped: {
    readonly step: PushStep;
    readonly accountId: string | null;
    readonly error: ActualClientErrorKind | "unexpected";
  } | null;
  /** Set when closing failed. An unencrypted budget copy may then still be on disk. */
  readonly closeError: ActualClientErrorKind | "unexpected" | null;
  /** Accounts that are not mapped to an open Actual account, in input order. */
  readonly issues: readonly PushAccountIssue[];
  /** All other accounts, in input order. */
  readonly accounts: readonly PushAccountOutcome[];
};

/** One log line per client call. It holds nothing but these fields. */
export type PushLogEntry = {
  readonly step: PushStep;
  readonly accountId: string | null;
  /** Number of accounts or entries read or sent; null when it does not apply or the call failed. */
  readonly count: number | null;
  readonly error: ActualClientErrorKind | "unexpected" | null;
};
