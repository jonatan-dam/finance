// Types of src/ingest (SPEC.md § Public API › Dedup, § Pending to booked; T004, T019 amendment).
import type { IsoDate } from "../config/index.js";
import type { Money } from "../core/index.js";

// ---- Input from adapters (contract; T005 moves this type to src/core, ingest re-exports it) ----

/** One transaction as an adapter delivers it, already normalised. */
export type FetchedTransaction = {
  /** `accounts[].id` from the instance config. */
  readonly accountId: string;
  readonly status: "pending" | "booked";
  /** Signed øre; negative is money out (the adapter has applied the profile's `amount_sign`). */
  readonly amount: Money;
  /** Booking date; null only when `status` is "pending". */
  readonly bookingDate: IsoDate | null;
  /** Purchase or transaction date; the booking date when the bank gives none. Never null. */
  readonly transactionDate: IsoDate;
  /** Free text as the bank gives it, trimmed; "" when absent. */
  readonly description: string;
  /**
   * Source fields by name as canonical strings (amounts as integer øre, dates YYYY-MM-DD), null when
   * the bank left them empty. Every field the route knows is present as a key.
   */
  readonly fields: Readonly<Record<string, string | null>>;
  /** Reference to the stored raw response this item was parsed from. */
  readonly rawRef: string;
};

/** One fetch of one account. */
export type FetchBatch = {
  readonly accountId: string;
  /** Whole days, inclusive: every booked item of each covered day is in `transactions`. */
  readonly window: { readonly from: IsoDate; readonly to: IsoDate };
  /** True when the fetch succeeded and its pending list is the bank's full current pending list. */
  readonly pendingComplete: boolean;
  readonly transactions: readonly FetchedTransaction[];
};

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
  /** The first key the item got (pending key or booked key); never changes. */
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
    };

export type IngestResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: IngestError };
