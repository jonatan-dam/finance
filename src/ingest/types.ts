// Types of src/ingest (SPEC.md § Public API › Dedup, § Pending to booked; T004, T019 and T024 amendments;
// § Schedule, the parts of T067, T068, T069 and T105; § SB1 route, T184).
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1TransportError } from "../adapters/sb1/index.js";
import type { AccountBalance, FetchBatch, IsoDate, Money, MoneyResult } from "../core/index.js";
import type { ImportRepository } from "../store/index.js";

// ---- Rules ----

/** Effective dedup and matching rules for one bank, after profile overrides. */
export type IngestRules = {
  readonly dedupFields: readonly string[];
  readonly pendingHasStableId: boolean;
  /** Field holding the bank's id; non-null exactly when `pendingHasStableId` is true. */
  readonly stableIdField: string | null;
  readonly matchWindowDays: number;
  readonly amountToleranceOre: Money;
  readonly staleAfterDays: number;
};

// ---- Stored state ----

export type IngestStatus = "pending" | "booked" | "vanished";

/** One transaction as ingest tracks it; `store` persists these unchanged. */
export type IngestRecord = {
  /** The first key the item got (pending key or booked key), with a reuse suffix if that id was taken (SPEC § Keys, T024); never changes. */
  readonly id: string;
  readonly accountId: string;
  readonly status: IngestStatus;
  /** Identity while pending; kept after booking so a late pending copy is ignored. Null if first seen booked. */
  readonly pendingKey: string | null;
  /** Dedup key once booked; null while pending or vanished. */
  readonly bookedKey: string | null;
  /** Value of `stableIdField` when the rules have one and the bank gave it; else null. */
  readonly stableId: string | null;
  readonly amount: Money;
  readonly bookingDate: IsoDate | null;
  readonly transactionDate: IsoDate;
  readonly description: string;
  readonly fields: Readonly<Record<string, string | null>>;
  readonly rawRef: string;
  /** Fingerprint of the last delivered version; `booked-changed` fires when a delivery differs from it. */
  readonly lastSeen: string;
  /** True once `pending-stale` was emitted for this item. */
  readonly staleFlagged: boolean;
};

// ---- Plan ----

/** Amount, dates and text of one version, for review events. */
export type TransactionSnapshot = {
  readonly amount: Money;
  readonly bookingDate: IsoDate | null;
  readonly transactionDate: IsoDate;
  readonly description: string;
};

export type IngestEvent =
  | {
      readonly kind: "booked";
      readonly id: string;
      readonly from: "pending" | "vanished";
      readonly amountDiff: Money;
    }
  | {
      readonly kind: "booked-changed";
      readonly id: string;
      readonly stored: TransactionSnapshot;
      readonly delivered: TransactionSnapshot;
    }
  | {
      readonly kind: "pending-changed";
      readonly id: string;
      readonly before: Money;
      readonly after: Money;
    }
  | { readonly kind: "pending-vanished"; readonly id: string }
  | { readonly kind: "pending-revived"; readonly id: string }
  | { readonly kind: "pending-stale"; readonly id: string; readonly ageDays: number };

export type ImportPlan = {
  readonly accountId: string;
  /** New records, sorted by id. */
  readonly inserts: readonly IngestRecord[];
  /** Full new versions of existing records, sorted by id. */
  readonly updates: readonly IngestRecord[];
  /** Sorted by id, then by kind in the order of the `IngestEvent` union. */
  readonly events: readonly IngestEvent[];
};

export type IngestError =
  /** A transaction or record of another account. */
  | { readonly kind: "account-mismatch"; readonly index: number }
  /** Booked item with bookingDate null. */
  | { readonly kind: "missing-booking-date"; readonly index: number }
  /** Rule field not a key of `fields`. */
  | { readonly kind: "missing-field"; readonly index: number; readonly field: string }
  /** window.from > window.to. */
  | { readonly kind: "invalid-window" }
  /** applyPlan: update of unknown id or insert of existing id. */
  | { readonly kind: "plan-mismatch"; readonly id: string }
  /** T019: a date that is not a valid YYYY-MM-DD calendar date; index is null for "window" and "asOf". */
  | {
      readonly kind: "invalid-date";
      readonly source: "transaction" | "record" | "window" | "asOf";
      readonly index: number | null;
    }
  /** T024: a transaction's or stored record's amount outside ±MAX_INGEST_AMOUNT (SPEC § Amounts). */
  | {
      readonly kind: "amount-out-of-range";
      readonly source: "transaction" | "record";
      readonly index: number;
    };

export type IngestResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: IngestError };

// ---- Fetch state (T067, SPEC § Schedule) ----

/** A wall-clock minute in the configured time zone; `time` is `HH:MM`, from 00:00 to 23:59. */
export type LocalMinute = { readonly day: IsoDate; readonly time: string };

/** What ingest remembers about fetching one account; stored as the account's `state`. */
export type FetchState = {
  /** Attempts ever made. An attempt's number is this count after it; its raw response gets the same number. */
  readonly attempts: number;
  /** The last attempt, and how many attempts its day has had, itself included. */
  readonly lastAttempt: { readonly at: LocalMinute; readonly countThatDay: number } | null;
  /** After a rate limit: no request before this instant (ISO 8601, UTC). */
  readonly pausedUntil: string | null;
  /** The consent id for which the bank said that the consent has expired. */
  readonly expiredConsent: string | null;
  /** The latest `window.to` of an imported transactions response that was complete (§ Incomplete answer, T182). */
  readonly importedTo: IsoDate | null;
  /** Stored raw responses, ascending by number, with the day of the attempt. */
  readonly raws: readonly { readonly number: number; readonly day: IsoDate }[];
  /** Newest raw response with transactions that are not imported yet. */
  readonly pendingTransactions: number | null;
  /** Newest raw response with a balance that is not saved yet. */
  readonly pendingBalance: number | null;
};

// ---- When and which dates (T067, SPEC § When a fetch is due, § Which dates) ----

/** The bank's current consent. `id` changes at every renewal; it is not the session id and not secret. */
export type Consent = { readonly id: string; readonly validUntil: Date };

export type ScheduleRules = {
  /** Config `sync.times` and `sync.timezone`. */
  readonly times: readonly string[];
  readonly timezone: string;
  /** Most attempts per account and local day. */
  readonly maxPerDay: number;
};

export type SkipReason =
  | "stopped"
  | "not-linked"
  | "no-consent"
  | "consent-expired"
  | "clock"
  | "paused"
  | "not-due"
  | "daily-limit"
  | "busy";

export type FetchDecision =
  | { readonly kind: "fetch"; readonly at: LocalMinute }
  | { readonly kind: "skip"; readonly reason: SkipReason };

export type WindowRules = { readonly overlapDays: number; readonly firstFetchDays: number };

// ---- Routes (T068, SPEC § Aggregator route) ----

export type RouteError =
  | { readonly kind: "rate-limited"; readonly retryAfterSeconds: number | null }
  | { readonly kind: "consent-expired" }
  /** `code` is the name of an error kind, never text from a bank. */
  | { readonly kind: "failed"; readonly code: string };

export type RawTransactionPages = {
  readonly window: { readonly from: IsoDate; readonly to: IsoDate };
  readonly pages: readonly string[];
};

/** One bank's access route, bound to its profile and links. Only `fetchAccount` uses the network. */
export type BankRoute = {
  /** One fetch attempt for one account: all transaction pages, the balance and any retries. */
  fetchAccount(
    accountId: string,
    window: { readonly from: IsoDate; readonly to: IsoDate },
  ): Promise<{
    readonly transactions: MoneyResult<RawTransactionPages, RouteError>;
    readonly balances: MoneyResult<string, RouteError>;
  }>;
  /**
   * `leftOut` counts the items that the parser could not use. `incomplete` says why the answer does not count as complete
   * (§ Incomplete answer, T182): kind names, never text from a bank; absent or empty for a complete answer. The error is a kind name.
   */
  parseTransactions(
    accountId: string,
    raw: RawTransactionPages,
    rawRef: string,
  ): MoneyResult<
    {
      readonly batch: FetchBatch;
      readonly leftOut: number;
      readonly incomplete?: readonly string[];
    },
    string
  >;
  parseBalance(accountId: string, raw: string, rawRef: string): MoneyResult<AccountBalance, string>;
  readonly rules: IngestRules;
};

// ---- SB1 route (T184, SPEC § Types of the SB1 route) ----

/** An access token. It is behind a function, so that printing the object does not show it. */
export type Sb1RouteAccess = {
  readonly accessToken: () => string;
  readonly accessTokenUntil: Date;
  /** The consent after the refresh; its `id` can differ from the one that was passed in. */
  readonly consent: { readonly id: string };
};

/** Why there is no access token. No variant holds a token, an id or a text from the bank. */
export type Sb1RouteAccessError =
  | {
      readonly kind:
        | "no-consent"
        | "consent-expired"
        | "busy"
        | "conflict"
        | "not-saved"
        | "storage"
        | "stored-invalid";
    }
  | { readonly kind: "refresh-failed"; readonly cause: Sb1TransportError };

/** `ingest.fetch.overlap_days` is too low for this bank; `needed` is the lowest value that is accepted. */
export type Sb1RouteError = { readonly kind: "overlap-too-short"; readonly needed: number };

// ---- Import of a stored response (T068, SPEC § Import of a stored response) ----

/** What the import of a stored response did with each part of it. */
export type ImportOutcome = {
  readonly transactions:
    | { readonly kind: "none" }
    /** `incomplete` is there only when the answer was not complete; it is then not empty (§ Incomplete answer, T182). */
    | {
        readonly kind: "imported";
        readonly inserted: number;
        readonly updated: number;
        readonly events: number;
        readonly leftOut: number;
        readonly incomplete?: readonly string[];
      }
    | { readonly kind: "failed"; readonly code: string };
  readonly balance:
    | { readonly kind: "none" }
    | { readonly kind: "saved" }
    | { readonly kind: "failed"; readonly code: string };
};

// ---- Run (T069, SPEC § Order of a run) ----

export type ImportBank = {
  readonly bankId: string;
  readonly consent: Consent | null;
  readonly route: BankRoute;
  /** `linked` is false when the current consent does not cover the account. */
  readonly accounts: readonly { readonly accountId: string; readonly linked: boolean }[];
};

export type ImportRunInput = {
  readonly banks: readonly ImportBank[];
  readonly times: readonly string[];
  readonly timezone: string;
  /** Fact `enable_banking.background_fetches_per_day`. */
  readonly factMaxPerDay: number;
  /** Config `sync.max_fetches_per_day`, or null. */
  readonly configMaxPerDay: number | null;
  readonly window: WindowRules;
  readonly rawRetentionDays: number;
  /** Fact `enable_banking.rate_limit_pause`. */
  readonly rateLimitPauseMinutes: number;
};

export type ImportDeps = {
  readonly imports: ImportRepository;
  readonly now: () => Date;
  /** True once the run should start no further account. */
  readonly stopped?: () => boolean;
  /** Called with each outcome as soon as the account is finished. */
  readonly report?: (outcome: AccountOutcome) => void;
};

export type FetchOutcome =
  | { readonly kind: "skipped"; readonly reason: SkipReason }
  /** One attempt was made; each part is "ok" or the kind or code of its error. */
  | { readonly kind: "attempted"; readonly transactions: string; readonly balances: string }
  /** The store failed or holds data that ingest cannot read. */
  | { readonly kind: "error"; readonly code: "storage" | "stored-invalid" | "conflict" };

/** Ids, counts and kinds only. */
export type AccountOutcome = {
  readonly accountId: string;
  /** Import of a response left from an earlier run; null when there was none. */
  readonly retried: ImportOutcome | null;
  readonly fetch: FetchOutcome;
  /** Import of the response fetched in this run; null when nothing was fetched and stored. */
  readonly imported: ImportOutcome | null;
};

export type ImportRunError =
  | { readonly kind: "limit-above-fact" }
  | { readonly kind: "too-many-sync-times"; readonly times: number; readonly maxPerDay: number };

// ---- Import progress (T105, SPEC § Import progress) ----

/** How far the import of one account has come. */
export type StoredImportProgress =
  /** Transactions are imported up to this day. */
  | { readonly kind: "imported"; readonly to: IsoDate }
  /** Tried, but no complete answer with transactions was ever imported (T182). `triedOnOtherDay`: there was also an attempt on another day than `lastTried`. */
  | {
      readonly kind: "never-imported";
      readonly lastTried: IsoDate;
      readonly triedOnOtherDay: boolean;
    }
  /** No attempt was ever made. */
  | { readonly kind: "never-tried" };
