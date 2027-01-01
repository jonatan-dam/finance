# Ingest: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Scheduled fetch (at most 4 a day), raw response store, deduplication, and turning pending transactions into booked ones.

## Public API (TypeScript signatures)

All exports go through `src/ingest/index.ts`.

<a id="dedup"></a>

### Dedup

Dedup and pending-to-booked are one pure step: `planImport` takes the records already stored for one
account plus one fetch batch for that account and returns a plan (inserts, updates, events). It does
no I/O; `store` persists the plan, and the composition root wires fetch → raw store → parse →
`planImport` → store. Bank differences come only from the effective rules (ADR 0003, ADR 0009).

```ts
import type { FetchBatch, FetchedTransaction, IsoDate, Money } from "../core/index.js";
import type { BankProfile, IngestConfig } from "../config/index.js";

// ---- Input from adapters ----

/**
 * Defined in src/core/SPEC.md §Adapter output types (T023; the shapes approved here in T004, unchanged).
 * Ingest re-exports them so its callers and tests keep importing them from `src/ingest/index.ts`.
 */
export type { FetchBatch, FetchedTransaction } from "../core/index.js";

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

/** Merges a bank profile (or the adapter's default profile) with the `ingest` config section. */
export function ingestRules(profile: BankProfile, ingest: IngestConfig): IngestRules;

// ---- Stored state ----

export type IngestStatus = "pending" | "booked" | "vanished";

/** One transaction as ingest tracks it; `store` persists these unchanged. */
export type IngestRecord = {
  /** The first key the item got (pending key or booked key), with a reuse suffix if that id was taken (§Keys, T024); never changes. */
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
  | { readonly kind: "booked"; readonly id: string; readonly from: "pending" | "vanished"; readonly amountDiff: Money }
  | { readonly kind: "booked-changed"; readonly id: string; readonly stored: TransactionSnapshot; readonly delivered: TransactionSnapshot }
  | { readonly kind: "pending-changed"; readonly id: string; readonly before: Money; readonly after: Money }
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
  | { readonly kind: "account-mismatch"; readonly index: number }        // a transaction or record of another account
  | { readonly kind: "missing-booking-date"; readonly index: number }    // booked item with bookingDate null
  | { readonly kind: "missing-field"; readonly index: number; readonly field: string } // rule field not a key of `fields`
  | { readonly kind: "invalid-window" }                                   // window.from > window.to
  | { readonly kind: "plan-mismatch"; readonly id: string }              // applyPlan: update of unknown id or insert of existing id
  // T019: a date that is not a valid YYYY-MM-DD calendar date; index is null for "window" and "asOf".
  | { readonly kind: "invalid-date"; readonly source: "transaction" | "record" | "window" | "asOf"; readonly index: number | null }
  // T024: a transaction's or stored record's amount outside ±MAX_INGEST_AMOUNT (§Amounts).
  | { readonly kind: "amount-out-of-range"; readonly source: "transaction" | "record"; readonly index: number };

export type IngestResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: IngestError };

/** Plans one batch against the stored records of the same account; `asOf` is today's date. Pure. */
export function planImport(
  stored: readonly IngestRecord[],
  batch: FetchBatch,
  rules: IngestRules,
  asOf: IsoDate,
): IngestResult<ImportPlan>;

/** Applies a plan to records: replaces updated ids, appends inserts; result sorted by id. Pure. */
export function applyPlan(stored: readonly IngestRecord[], plan: ImportPlan): IngestResult<IngestRecord[]>;
```

#### Keys

Keys are canonical strings: `JSON.stringify` of an array of strings, numbers and nulls.

- **Booked key**: `["b", accountId, bookingDate, ...dedupFields.map(f => fields[f]), ordinal]`.
  The booking date is always part of the key, whether or not `dedup_fields` names a date field.
- **Pending key**, with a stable id (`pendingHasStableId` and `fields[stableIdField]` non-null):
  `["s", accountId, fields[stableIdField]]`.
- **Pending key**, otherwise: `["p", accountId, transactionDate, amount, description, ordinal]`.
- **Ordinal**: within one batch, items with the same key-without-ordinal are sorted by fingerprint and
  numbered 0, 1, 2, … So identical-looking purchases on one day are all kept. A re-import of the same
  days gives the same ordinals, because a window covers whole days.
- **Fingerprint**: canonical JSON of `[amount, bookingDate, transactionDate, description, fields
  sorted by name]`.
- **String order (T019)**: wherever this section sorts or compares strings (keys, fingerprints, ids,
  field names, dates), it uses UTF-16 code-unit order (the `<` operator), never locale order. "Fields
  sorted by name" in the fingerprint is the array of `[name, value]` pairs in that order.
- **Record id (T024)**: a new record (steps 2.4 and 3.3) gets its key as `id`. If that string is
  already the `id` of a stored record or of an earlier insert in the same plan, the `id` is instead the
  canonical JSON of `[...key, "r", n]`, with `n` the smallest integer ≥ 1 that gives an id not yet
  taken. The record's `pendingKey` or `bookedKey` is still the plain key. This happens when step 3.2
  has moved a record to a new pending key and a later batch delivers its first key again. Inserts are
  handled in step order (step 2 in its order, then step 3 in pending-key order), so `n` does not
  depend on the order of `batch.transactions`. Existing ids never change, so no migration is needed.

#### Amounts (T024)

- `MAX_INGEST_AMOUNT` is `Math.floor(Number.MAX_SAFE_INTEGER / 2)` øre (4503599627370495). It comes
  from the range of `Money`, not from a rate or limit fact. It is an internal constant: it is not
  exported from `index.ts`.
- Validated amounts: every transaction's `amount` (including items that step 1a leaves out) and every
  stored record's `amount`. An amount `a` with `|a| > MAX_INGEST_AMOUNT` gives `amount-out-of-range`
  with `source` and the item's `index` in `batch.transactions` or `stored`.
- So every difference of two validated amounts, `booked.amount − record.amount` included, is a safe
  integer, and `planImport` never throws a RangeError on valid input. Amount strings inside `fields`
  are not validated.

#### Dates (T019)

- A valid date is a string `YYYY-MM-DD` (four, two and two digits) that names a real calendar day in
  the proleptic Gregorian calendar, 29 February included only in leap years. Dates have no time zone.
- Day differences ("days after", "age") count calendar days, across month ends, year ends and 29 February.
- Ingest does this with a small internal helper in `src/ingest`, which is not exported from
  `index.ts` and adds no dependency. It is replaced when `src/core` specifies dates.
- Validated dates: every transaction's `transactionDate` and non-null `bookingDate`, every stored
  record's `transactionDate` and non-null `bookingDate`, `window.from`, `window.to` and `asOf`.
  Date strings inside `fields` are not validated by ingest.

<a id="pending-to-booked"></a>

### Pending to booked

`planImport` runs these steps in order. "Open" means a stored record with status `pending` or
`vanished`. Each record is matched at most once per batch.

1. **Validate.** Any `IngestError` above fails the whole batch; no partial plan. Validation covers
   every transaction, including those step 1a leaves out. When several errors apply, which one is
   returned is not specified.
   1a. **Outside the window (T019).** A booked item whose `bookingDate` is before `window.from` or
   after `window.to` is left out of steps 2–5. It gets no insert, update or event, and does not count
   when ordinals are numbered. A later batch whose window covers that day delivers it in full.
   Pending items are never left out.
2. **Booked items**, in order of (bookingDate, booked key):
   1. The booked key is already stored, that is, a stored record's `bookedKey` equals it (a record's
      `id` is not compared): this is a duplicate, and nothing is inserted. If the fingerprint
      differs from the record's `lastSeen`, emit `booked-changed`. The stored amount, dates and text stay
      as they are; only `lastSeen` is updated.
   2. Else, if the item has a stable id and an open record in the account has the same `stableId`:
      transition that record to `booked`. Amount and tolerance are not checked.
   3. Else, if `pendingHasStableId` is false: find candidates among open records. A candidate has the
      same sign as the item (negative, zero or positive), `|booked.amount − record.amount| ≤
      amountToleranceOre`, and `record.transactionDate ≤ booked.bookingDate ≤ record.transactionDate +
      matchWindowDays`. Pick the smallest amount difference, then the earliest `transactionDate`, then the
      smallest id. Transition it.
   4. Else insert a new `booked` record with `bookedKey` = booked key and `id` per §Keys Record id.

   A transition sets `status: "booked"` and `bookedKey`, and copies amount, dates, description, fields
   and rawRef from the booked item. It keeps `id` and `pendingKey`, and emits `booked` with
   `amountDiff = booked.amount − previous amount` and `from` = the previous status.
   Every insert, transition and pending update sets `lastSeen` to the delivered item's fingerprint. A
   delivery that changes nothing else never changes `rawRef`, so a re-fetch of unchanged data plans
   nothing.
3. **Pending items**, in order of pending key:
   1. A record in the account has this `pendingKey`:
      - If it is `booked`, ignore the item.
      - If it is `vanished`, set it back to `pending` and emit `pending-revived`.
      - If it is `pending` and the amount changed (only possible with a stable id), update the record and
        emit `pending-changed`.
   2. Else, with no stable id: look for a stored `pending` record that has not been seen in this batch,
      with the same `transactionDate`, the same sign and an amount difference within tolerance. Use the
      tie-break from 2.3. If one is found, update its amount, description, fields, `pendingKey` and
      rawRef, and emit `pending-changed`.
   3. Else insert a new `pending` record with `pendingKey` = pending key and `id` per §Keys Record id
      (T024: when a re-keyed record still holds that id, the new record gets a reuse suffix). No extra
      event is emitted for a suffixed insert.
4. **Vanished.** Only if `pendingComplete` is true. Each `pending` record of the account with
   `transactionDate ≥ window.from` that was not matched in steps 2 and 3 becomes `vanished`, and
   `pending-vanished` is emitted. Booked records are never marked missing.
5. **Stale.** Each record that is `pending` after step 4, with `staleFlagged` false and `asOf −
   transactionDate > staleAfterDays` days, gets `staleFlagged: true`, and `pending-stale` is emitted.

### Schedule

One import run (T064, ADR 0019). An outside scheduler starts a short command often. The command (a separate module,
`src/import-command/SPEC.md`) resolves config, facts and secrets, builds one route per bank and calls `runImport`. For each account,
the run decides whether a fetch is due, fetches through the route, stores the raw response, plans the import and stores
the result. What it stores goes through `imports` of `src/store/SPEC.md` §Import data.

```ts
import type { FetchBatch, AccountBalance, IsoDate, MoneyResult } from "../core/index.js";
import type { BankConfig, BankProfile, IngestConfig } from "../config/index.js";
import type { ImportRepository, RepositoryError } from "../store/index.js";
import type { AccountLink, EnableBankingAdapter } from "../adapters/enable-banking/index.js";

// ---- Fetch state ----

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

// ---- When and which dates (pure) ----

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
  | "stopped" | "not-linked" | "no-consent" | "consent-expired" | "clock" | "paused" | "not-due" | "daily-limit" | "busy";

export type FetchDecision =
  | { readonly kind: "fetch"; readonly at: LocalMinute }
  | { readonly kind: "skip"; readonly reason: SkipReason };

/** Whether an account may be fetched now. Pure. `RangeError` for wiring errors (§When a fetch is due, T067). */
export function decideFetch(state: FetchState | null, consent: Consent | null, rules: ScheduleRules, now: Date): FetchDecision;

export type WindowRules = { readonly overlapDays: number; readonly firstFetchDays: number };

/** The days to ask for, both included. Pure. `RangeError` for arguments that are not valid (§Which dates, T067). */
export function fetchWindow(importedTo: IsoDate | null, today: IsoDate, rules: WindowRules): { readonly from: IsoDate; readonly to: IsoDate };

// ---- Routes ----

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
  fetchAccount(accountId: string, window: { readonly from: IsoDate; readonly to: IsoDate }): Promise<{
    readonly transactions: MoneyResult<RawTransactionPages, RouteError>;
    readonly balances: MoneyResult<string, RouteError>;
  }>;
  /**
   * `leftOut` counts the items that the parser could not use. `incomplete` says why the answer does not count as complete
   * (§ Incomplete answer, T182): kind names, never text from a bank; absent or empty for a complete answer. The error is a kind name.
   */
  parseTransactions(accountId: string, raw: RawTransactionPages, rawRef: string): MoneyResult<{ readonly batch: FetchBatch; readonly leftOut: number; readonly incomplete?: readonly string[] }, string>;
  parseBalance(accountId: string, raw: string, rawRef: string): MoneyResult<AccountBalance, string>;
  readonly rules: IngestRules;
};

/** The route of one bank on the aggregator. */
export function createEnableBankingRoute(input: {
  readonly adapter: Pick<EnableBankingAdapter, "fetchAccounts">;
  /** The effective profile, from the adapter's `checkBank`. */
  readonly profile: BankProfile;
  readonly ingest: IngestConfig;
  readonly links: readonly AccountLink[];
}): BankRoute;

// ---- Run ----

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

export type ImportOutcome = {
  readonly transactions:
    | { readonly kind: "none" }
    /** `incomplete` is there only when the answer was not complete; it is then not empty (§ Incomplete answer, T182). */
    | { readonly kind: "imported"; readonly inserted: number; readonly updated: number; readonly events: number; readonly leftOut: number; readonly incomplete?: readonly string[] }
    | { readonly kind: "failed"; readonly code: string };
  readonly balance: { readonly kind: "none" } | { readonly kind: "saved" } | { readonly kind: "failed"; readonly code: string };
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

/** Runs one import over all banks and accounts, in the order given. */
export function runImport(deps: ImportDeps, input: ImportRunInput): Promise<MoneyResult<readonly AccountOutcome[], ImportRunError>>;

/** The stored records of one account, checked; for the modules that read them (push, reconcile). */
export function storedRecords(imports: ImportRepository, accountId: string): Promise<MoneyResult<readonly IngestRecord[], RepositoryError | { readonly kind: "stored-invalid" }>>;

/** The day up to which the transactions of one account are imported, from its checked state; null when there is none. */
export function storedImportedTo(imports: ImportRepository, accountId: string): Promise<MoneyResult<IsoDate | null, RepositoryError | { readonly kind: "stored-invalid" }>>;

/** How far the import of one account has come (§Import progress). */
export type StoredImportProgress =
  /** Transactions are imported up to this day. */
  | { readonly kind: "imported"; readonly to: IsoDate }
  /** Tried, but no complete answer with transactions was ever imported (T182). `triedOnOtherDay`: there was also an attempt on another day than `lastTried`. */
  | { readonly kind: "never-imported"; readonly lastTried: IsoDate; readonly triedOnOtherDay: boolean }
  /** No attempt was ever made. */
  | { readonly kind: "never-tried" };

/** How far the import of one account has come, from its checked state. */
export function storedImportProgress(imports: ImportRepository, accountId: string): Promise<MoneyResult<StoredImportProgress, RepositoryError | { readonly kind: "stored-invalid" }>>;
```

Internal (T068), in `src/ingest/import-stored.ts`. It is not exported from `index.ts`; the run and this module's own tests
import it from its file. `ImportOutcome` is declared in `src/ingest/types.ts` and exported with the run.

```ts
/** Imports what the account's pointers name (§Import of a stored response). Sends no request. Never rejects. */
export function importStored(imports: ImportRepository, route: BankRoute, accountId: string, today: IsoDate): Promise<ImportOutcome>;
```

#### When a fetch is due

`decideFetch` compares wall-clock minutes in `timezone`, as (day, time) pairs, so a clock change needs no special rule.
`today` and `time` are `now` in that zone, and seconds are dropped. The first rule that applies gives the answer:

1. No consent: `no-consent`.
2. `now ≥ consent.validUntil`, or `state.expiredConsent` equals `consent.id`: `consent-expired`. A renewed consent has a
   new id, so fetching starts again by itself.
3. The last attempt's day is after `today`: `clock`. The machine's clock was or is wrong.
4. `now < pausedUntil`: `paused`.
5. Not due: `not-due`. The account is due when it has no attempt yet, or when its last attempt is before the **latest
   sync time**. That is the latest of `times` at or before `time` today. When none has passed today, it is yesterday's
   last sync time, but only if there are fewer sync times than `maxPerDay`; otherwise there is none.
6. The last attempt was today and `countThatDay ≥ maxPerDay`: `daily-limit`.
7. Else `fetch`, with `at` = (`today`, `time`).

So sync times missed while the machine was off are caught up with one fetch. The condition in rule 5 keeps a late fetch
after midnight from using up an attempt that a sync time of the new day needs. With as many sync times as attempts, the
last time of a day is therefore not caught up after midnight; the first sync time of the new day covers it.

**Daily limit.** `maxPerDay` is `configMaxPerDay`, or `factMaxPerDay` when that is null. One attempt for one account
counts as one, whatever number of requests it makes [U: decision, owner, T064]. What the bank counts is unknown [?]
(fact `enable_banking.access_limit_unit`); if it counts more strictly, the pause after a rate limit applies.

**Input that cannot be read (T067)** never leads to a fetch. A comparison with an invalid `Date` is always false, so
rules 2 and 4 are read the other way round:

- Rule 2 gives `consent-expired` unless `now` is before `consent.validUntil`; so also when `validUntil` is an invalid
  `Date`.
- Rule 4 gives `paused` when `pausedUntil` is not null, unless `now` is at or after it; so also when `pausedUntil` is
  text that `Date` cannot read.

These are wiring errors, and `decideFetch` throws `RangeError` before it applies any rule, also when an earlier rule
would skip the account: `now` is an invalid `Date` or its local year is not from 1970 to 9999 (a technical bound that
keeps the day in the form `YYYY-MM-DD`); a time zone the runtime does not accept; `times` that are empty, not `HH:MM`
from 00:00 to 23:59, or not strictly ascending; `maxPerDay` that is not a safe integer or is below 1. The message names
the argument only, never a value.

A last attempt later on the same day than `time` (the clock was put back) is not before any sync time that has passed,
so the account is `not-due` until the first sync time after that attempt.

#### Which dates

`fetchWindow`: `to` is `today`. `from` is `importedTo − overlapDays`, or `today − firstFetchDays` when `importedTo` is
null; if that is after `today`, `from` is `today`. So once `importedTo` is set, a long stop is covered by one longer
window. Today is never a finished day; the next fetch after its import covers it again, because its window starts on or
before `importedTo`. While `importedTo` is null, the window only goes `firstFetchDays` back, whatever earlier fetches asked
for (§ Incomplete answer, First import; T182).

`fetchWindow` throws `RangeError` (T067) when `today` or a non-null `importedTo` is not a valid date (§Dates),
`overlapDays` is not a safe integer or is below 0, `firstFetchDays` is not a safe integer or is below 1, or `from` would
be before the year 0000. The message names the argument only. Both rule fields are checked whichever one is used.

#### Stored records

`storedRecords` (T067) reads the records of one account with `imports.records` and checks each one. It returns the
documents unchanged and in the store's order, which is ascending by id. It returns the store's error as it is, and an
account id that the store refuses rejects with the store's `RangeError`. One invalid record gives `stored-invalid` for
the whole account; no record is skipped or repaired, nothing is written, and the error carries nothing but its kind.

A record is valid when all of this holds:

- It is an object with exactly the keys of `IngestRecord`, each with a value of its type. `status` is one of the three
  statuses. `fields` is an object (not an array) with only strings and nulls as values, and any names.
- `id` equals the id under which the store holds the document, and `accountId` is the account asked for.
- `amount` is valid `Money` (a safe integer, not negative zero) within `±MAX_INGEST_AMOUNT` (§Amounts).
- `transactionDate` and a non-null `bookingDate` are valid dates (§Dates).
- The keys fit the status: a `booked` record has a non-null `bookedKey` and `bookingDate`. A `pending` or `vanished`
  record has a non-null `pendingKey`, and its `bookedKey` is null.

Every record that `planImport` makes from valid input satisfies this. The form of the keys, `rawRef` and `lastSeen` is
not checked, and neither are date and amount texts inside `fields`.

#### Imported day

`storedImportedTo` (T088) reads the state of one account with one call of `imports.state` and returns its `importedTo`.
Of the fetch state, other modules get only this day and what §Import progress gives. The value is the latest `window.to`
of an imported transactions response that was complete; more transactions of that day can still come, since a window ends
on the day of its fetch. An incomplete answer does not move it, so records of later days can be stored (§ Incomplete
answer, T182).

- Revision 0 (nothing is saved for the account) gives null. So does a valid state whose `importedTo` is null: no
  complete answer has been imported yet. The caller cannot tell these two apart; §Import progress says more.
- Any other state is checked as a whole, by the rules for the state in "Checks on read" (§Import of a stored response).
  A state that breaks any of them gives `stored-invalid`, also when its `importedTo` is a valid date. A saved `null` (at
  a revision above 0) is such a state. Nothing is repaired or written, and the error carries nothing but its kind.
- Only the state is read. A raw response or a record that is missing or not valid does not matter here, and the day is
  not compared with today's.
- The store's error is returned as it is. An account id that the store refuses rejects with the store's `RangeError`,
  and any other rejection of the store is passed on, as in `storedRecords`.

#### Import progress

`storedImportProgress` (T105) gives the imported day too, and without one it tells an account that was tried from one that
never was. The check command and the alerts need that (`src/alerts/SPEC.md` §Import that fails or stops). It reads the
state of one account with one call of `imports.state`. The first row that applies gives the `value`, an object with
exactly the fields shown:

| # | Stored state | `value` |
|---|---|---|
| 1 | nothing is saved (revision 0) | `{ kind: "never-tried" }` |
| 2 | valid, and `importedTo` is not null | `{ kind: "imported", to }`: `to` is `importedTo` |
| 3 | valid, and `lastAttempt` is null | `{ kind: "never-tried" }` |
| 4 | valid, else | `{ kind: "never-imported", lastTried, triedOnOtherDay }`: `lastTried` is `lastAttempt.at.day`, and `triedOnOtherDay` is true when `attempts` is greater than `lastAttempt.countThatDay`, else false |

- A state that breaks a rule gives `stored-invalid`, and errors and rejections of the store are passed on, all as in
  §Imported day. The whole state is checked before rows 2 to 4, so one wrong field gives the error whichever row would
  apply.
- Row 2 goes before row 3, because "Checks on read" accepts an `importedTo` without an attempt. No run writes that.
- Only `importedTo`, `attempts` and `lastAttempt` count. A pause, an expired consent, a stored raw response and a pointer
  never change the result, so it does not show that a response still waits for its import. Nor does it show that the last
  answers were not complete, or that `never-imported` has some records already (§ Incomplete answer, T182).
- It reports and does not judge: it reads no clock and compares no day with today's.
- The result holds no number of attempts, time of day, pause, consent id or number of a raw response.
- `StoredImportProgress` has the form of the first three kinds of `ImportProgress` in `src/alerts/SPEC.md`. This module
  declares its own type and never imports `src/alerts`; the caller turns the error `stored-invalid` into the fourth kind.

#### Order of a run

**Before any account.** `configMaxPerDay > factMaxPerDay` gives `limit-above-fact`, and more sync times than
`maxPerDay` gives `too-many-sync-times`. Nothing is read, stored or requested. These are wiring errors, and the promise
rejects with `RangeError`: an account id that occurs twice, a time zone the runtime does not accept, `times` that are
empty, not `HH:MM`, or not strictly ascending, and a number that is not a safe integer or is below 1 (`overlapDays` may
be 0). Also (T068): a first `now()` that `decideFetch` refuses, and an `overlapDays` or `firstFetchDays` that, counted
back from today, gives a day before the year 0000. Also (T069): the same for `rawRetentionDays`, and a `bankId` that
occurs twice, since the rule for expired consents holds per bank. The message names the argument only. When a wiring
error and an error value both apply, the promise rejects. When both error values apply, it is `limit-above-fact`.

Banks and accounts are handled one at a time, in the order given. A failure at one account never stops the next one.
`stopped()` is asked before each account. When it is true, that account and all later ones get `skipped`, `stopped`,
with `retried` and `imported` null; an account that has started is finished. For a `stopped` account none of the steps
below is done, and nothing is read. A `stopped()` that throws counts as true (T069).

At the start of a bank the states of all its accounts are read. If any of them has `expiredConsent` equal to the
current consent id, or if an attempt in this run gets `consent-expired`, no (further) request is sent to that bank, and
its accounts get `skipped`, `consent-expired`. The second case also holds when the commit of step 6 fails (T068). Steps
1 to 3 are done for these accounts too. A state that cannot be read or is not valid counts here as one without
`expiredConsent`; its own account gets its error in step 1 (T069).

**Clock and store (T068).** `now()` is read before any account, at the start of each account (steps 1 to 6, `at`
included) and again when the route has answered (the pause of step 6, and `today` in step 7). A store call that rejects
counts as the error `storage`, and so does every store error for which no other rule is given.

**A clock that fails during the run (T069).** A `now()` that throws counts as one that `decideFetch` refuses. At the
start of an account, that account gets `skipped`, `clock`, and none of the steps is done. After the route has answered,
the `now` from the start of the account is used instead, so the response is still stored.

For each account (T069 puts the import of what is left before the deletion, so that a response that a pointer names is
never deleted without a last try):

1. **Load** the state and check it (§Import of a stored response, "Checks on read"). No saved state (revision 0) is the
   empty state: 0 attempts, no raws, all else null.
2. **Retry**: when a pointer (`pendingTransactions`, `pendingBalance`) is not null, call `importStored` without a
   request. This also happens when the account is not due, paused or without consent. The state is then loaded again and
   checked. Whatever the outcome in `retried` is, the account goes on with step 3: a failed import never stops a fetch,
   so new responses are still stored and balances still saved [U: decision, owner, T069].
3. **Delete old raw responses**: those whose day is before `today − rawRetentionDays`, imported or not. A pointer to a
   deleted one becomes null, in the same commit. Nothing is written when there are none. After a `revision-conflict` the
   state is loaded again and the step is repeated, at most 3 tries in all; then the account gets `error`, `conflict`.
4. **Decide**. The first that applies: `no-consent`; `consent-expired`, by `validUntil` or by the rule for the whole
   bank above; `not-linked`; else `decideFetch`. When the answer is `fetch`, the window is computed before step 5. If
   `fetchWindow` refuses the stored `importedTo`, the account gets `error`, `stored-invalid` (T068).
5. **Save the attempt** before the first request: `attempts` + 1, and `lastAttempt` with `at` and the new count of its
   day (1 on a new day). A `revision-conflict` means that another run is active: `skipped`, `busy`, no request. Any
   other error: no request. So a crash or a second run can never exceed the limit.
6. **Fetch and store the raw response**: `route.fetchAccount` with `fetchWindow(importedTo, at.day)`. Before anything is
   parsed, one commit saves:
   - the raw response under the attempt's number, as `{ day, transactions, balances }` with null for a failed part, and
     its entry in `raws`, which stays ascending by number. `day` is `at.day`. When both parts failed, no raw response is
     saved;
   - `pendingTransactions` and `pendingBalance`: the attempt's number for each part that succeeded; a failed part leaves
     its pointer as it is. **Late response (T068)**: when `raws` already holds a higher number, another run has fetched
     in the meantime. The raw response is then stored, but neither pointer changes, so it is never imported over newer
     data. If the newer response had no transactions, or was not complete (§ Incomplete answer, T182), it does not move
     `importedTo`. The next window then covers the days when `importedTo` is not null; while it is null, the next window
     goes `firstFetchDays` back from its own day;
   - after `rate-limited` in either part, `pausedUntil` = now + the longest pause, in the form of `toISOString()`, unless
     the stored one is later. A part's pause is `retryAfterSeconds`, or `rateLimitPauseMinutes` when that is null, not a
     number, or negative; more than 31 days counts as 31 days, a technical bound that keeps the date valid. A part of a
     millisecond is rounded up (T069);
   - after `consent-expired` in either part, `expiredConsent` = the consent id.

   When this commit fails, the fetch outcome is `error` with the code, `imported` is null, and nothing is parsed (T068).
   When none of these changes applies (both parts failed, with nothing new for `pausedUntil` or `expiredConsent`), there
   is no commit, and the outcome is still `attempted` (T069).

   After any other error the account waits for its next sync time. The commit applies these changes to the newest state:
   after a `revision-conflict` the state is loaded again, at most 3 tries in all, then the error `conflict`.
7. **Import** what the pointers name: `importStored` (§Import of a stored response). Which outcome `imported` gets
   (T069):
   - no raw response was stored: null, and `importStored` is not called;
   - a late response was stored: both parts `none`, and `importStored` is not called;
   - else the outcome of `importStored`. A part that this fetch did not get, but whose pointer still names an earlier
     response, is tried once more here and shows in `imported` too. When another run has stored a newer response just
     before this step, that one may be imported here, and the other run then finds `none`.

An invalid or unreadable state gives the fetch outcome `error` and no request, because the daily count is then unknown.
An `error` ends the account at that step: later steps are not done, `imported` is null, and `retried` keeps the outcome
of step 2, or is null when step 2 was not reached (T069).

**A route that breaks its contract.** When `fetchAccount` rejects or throws, or answers with something other than the
two results, both parts are `failed` with code `unexpected`. Text of a thrown error is never used. An exception from
`report` is ignored.

#### Import of a stored response

`importStored` (T068) handles each part that a pointer names, and saves the parts that succeed in one commit. A part
whose pointer is null is `none`. When both are `none` or failed, nothing is written.

- **Transactions**: read the raw response, parse it, read the records with `storedRecords`' checks, and call
  `planImport(records, batch, route.rules, today)`. On success the commit has the plan's inserts and updates, its
  events, `pendingTransactions` null, and `importedTo` = the later of `importedTo` and the stored `window.to`. An empty
  plan is saved too, since the pointer changes. The outcome is `imported` with the lengths of the plan's three lists and
  the parser's `leftOut`. When the parser says that the answer is not complete, `importedTo` stays as it is, and the
  outcome says why (§ Incomplete answer, T182).
- **Balance**: read the raw response and parse it. On success the commit has the balance for the **day of the attempt**
  (the raw response's `day`, not `today`), and `pendingBalance` null. The outcome is `saved`. The latest fetch of a day
  replaces an earlier one.
- The pointers may name different responses. Each part uses its own, with `rawRef` `"raw:" + accountId + ":" + number`.
- A part that fails keeps its pointer and changes nothing else; the other part is still saved. A later run tries again
  until a newer response replaces the pointer or the response is deleted.
- The raw response and its entry in `raws` stay after the import, until they are too old. All other fields of the state
  are written back unchanged.

A stored event is `{ day, event }`, with `day` = `today` and `event` an `IngestEvent`. A stored balance is an
`AccountBalance`. A stored record is an `IngestRecord`.

**Conflicts.** The commit uses the revision of the state that was read. A `revision-conflict`, or records read at
another revision than the state, ends the try. Everything is then read again and the step is repeated, at most 3 tries
in all; after that each part that is not `none` is `failed` with `conflict`. In a later try, a part whose pointer is not
the same as in the first try was handled by another run: `none`.

**Codes of a failed part**: the error kind of the parser, the kind of the `IngestError`, or one of these:

| Code | When | Parts |
|---|---|---|
| `raw-missing` | the pointer names a response that the store does not have | those that name it |
| `stored-invalid` | the state, the raw response or a record does not pass its check below | state: both; raw response: those that name it; record: transactions |
| `account-mismatch` | the parsed batch or balance is for another account (also an `IngestError`) | that part |
| `unexpected` | the parser throws; the text of the error is never used | that part |
| `storage` | any other error or a rejection from the store | state: both; a read: the parts that need it; the commit: those it would have saved |
| `conflict` | see Conflicts | both, unless `none` |

When the state cannot be read or is not valid, both parts are `failed`, since the pointers are then unknown.

**Checks on read** (T068). Nothing that fails a check is overwritten or repaired. Objects have exactly the keys of their
type. "Number" is a safe integer, and dates follow §Dates.

- **State** (`FetchState`). Revision 0 is the empty state and is valid; it has no pointers. Else all of this holds:
  - `attempts` is a number ≥ 0. `lastAttempt` is null exactly when `attempts` is 0. Otherwise its `at` is a valid date
    and a time from `00:00` to `23:59`, and `countThatDay` is a number from 1 to `attempts`.
  - `pausedUntil` is null or a text that equals `toISOString()` of the instant it names, such as
    `"2026-03-10T15:30:00.000Z"`. `Date` also reads other texts, some of them as local time, which could end a pause
    early.
  - `expiredConsent` is null or a string, and `importedTo` is null or a valid date.
  - `raws` is a list of `{ number, day }`, strictly ascending by number, with numbers from 1 to `attempts` and valid
    dates. The days need not be ascending, since the clock can be put back.
  - Each pointer is null or the number of an entry in `raws`.
- **Raw response** (`{ day, transactions, balances }`): `day` is the day of its entry in `raws`. `transactions` is null
  or `{ window: { from, to }, pages }`, with valid dates, `from ≤ to`, and `pages` a list of at least one string: a list
  without pages would look like an account where every pending item has vanished. `balances` is null or a string. The
  part that the pointer names is not null.
- **Records**: §Stored records.

#### Aggregator route

`createEnableBankingRoute` calls `fetchAccounts` with only the link of the account, so each account has its own window
and attempt. It throws `RangeError` when two links have the same account id, or the same `uid` (T068), since one account
would then be imported twice. The message holds neither.

- `rate-limited` and `consent-expired` are passed on; every other `EbError` gives `failed` with its `kind` as code and
  no other field of the error.
- `fetchAccount` for an account without a link, or an answer that is not exactly one result for that account, gives
  `failed` with code `invalid-response` for both parts. Without a link no request is sent. If the adapter rejects,
  `fetchAccount` rejects too, and the run handles it (§Order of a run).
- On success, `transactions` is `{ window, pages }` as the adapter gave them, and `balances` is the body. They hold
  neither the account id nor the `uid`.
- The parsers are the adapter's `parseTransactions` and `parseBalances` with the profile; the error is the `kind`, and
  `leftOut` is the number of `skipped` items. They need no link, so a response from an earlier consent can still be
  imported.
- `rules` is `ingestRules(profile, ingest)`.

The route of a bank with the adapter `sb1` is in § SB1 route (T183).

## Acceptance criteria

### Dedup and pending to booked (T004)

- [ ] D1 `ingestRules` takes `matchWindowDays` and `amountToleranceOre` from `profile.pending_match` when set, else from `ingest`; `staleAfterDays` always from `ingest`; `stableIdField` from `profile.stable_id_field`.
- [ ] D2 Importing the same batch twice (plan, apply, plan again) gives an empty second plan: no inserts, updates or events. This also holds when the second batch has different `rawRef` values but the same data.
- [ ] D3 Two booked items in one batch with identical key fields (same account, booking date, dedup-field values) are both inserted, with ordinals 0 and 1.
- [ ] D4 Two batches with overlapping whole-day windows that deliver the same booked items insert each item once.
- [ ] D5 The plan does not depend on the order of `batch.transactions` (any permutation gives a deep-equal plan).
- [ ] D6 A booked item whose key is stored but whose fingerprint differs from `lastSeen` emits one `booked-changed` with both snapshots. The stored amount, dates and description stay unchanged, and repeating the batch emits nothing.
- [ ] D7 With a stable id, a booked item transitions the open record with the same `stableId` regardless of amount difference or dates; the record keeps its id and `booked.amountDiff` is booked minus pending.
- [ ] D8 Without a stable id, a booked item transitions an open record only when it has the same sign, the amount difference is ≤ `amountToleranceOre`, and the booking date is within `[transactionDate, transactionDate + matchWindowDays]`. A difference of exactly the tolerance, or a booking exactly `matchWindowDays` after, still matches. One øre or one day more does not.
- [ ] D9 With several candidates, the record with the smallest amount difference is chosen, then the earliest `transactionDate`, then the smallest id.
- [ ] D10 With `pendingHasStableId` true, no tolerance-based matching happens: a booked item without a matching `stableId` is inserted as new.
- [ ] D11 Each record is transitioned to `booked` at most once; a pending item whose `pendingKey` belongs to a booked record is ignored.
- [ ] D12 On a batch with `pendingComplete: true`, a stored `pending` record that was not matched and has `transactionDate ≥ window.from` becomes `vanished` with one `pending-vanished` event. With `pendingComplete: false`, or `transactionDate < window.from`, it stays `pending`.
- [ ] D13 A `vanished` record that is delivered again as pending returns to `pending` with `pending-revived`. A `vanished` record matched by a booked item becomes `booked` with `from: "vanished"`.
- [ ] D14 Without a stable id, a stored `pending` record that is absent from the batch is updated with `pending-changed` (before and after amounts) when a new pending item has the same `transactionDate` and same sign and is within tolerance. No new record is inserted.
- [ ] D15 A `pending` record older than `staleAfterDays` on `asOf` emits `pending-stale` once and keeps status `pending`; exactly `staleAfterDays` old does not emit.
- [ ] D16 A booked record missing from a later batch whose window covers it is unchanged and emits nothing.
- [ ] D17 Each `IngestError` kind is returned for its case (transaction or stored record of another account, booked item without booking date, rule field absent from `fields`, `window.from > window.to`, and in `applyPlan` an update of an unknown id or an insert of an existing id); an error yields no plan.
- [ ] D18 `planImport` and `applyPlan` perform no I/O. The module's boundary test sees no imports outside the allowed list in `CLAUDE.md`.
- [ ] D19 Every synthetic example below passes as a test; every fixture carries `"_synthetic": true`.

### Amendment (T019)

- [ ] D20 A booked item with `bookingDate` before `window.from` or after `window.to` gives no insert, update or event, and does not change the ordinals or keys of the other items in the batch (the plan equals the plan of the batch without it). A booked item on exactly `window.from` or `window.to` is planned as usual.
- [ ] D21 `planImport` returns `invalid-date` with the right `source` and `index` (null for `window` and `asOf`) when any validated date (§Dates) is not a valid calendar date, such as `"2026-02-30"`, `"2026-3-01"`, `"2027-02-29"` or `""`. `"2028-02-29"` is valid. An error yields no plan.
- [ ] D22 Match windows and stale age count calendar days across a month end, a year end and 29 February in a leap year (examples E18, E19, E20).
- [ ] D23 The date helper is internal: `src/ingest/index.ts` exports exactly the names in §Public API, and the module adds no dependency.

### Amendment (T024)

- [ ] D24 Reused pending key (E21): a stored `pending` record whose `id` is pending key K1 but whose `pendingKey` is K2 (after a step 3.2 re-key), with a batch that delivers pending items with keys K2 and K1, gives exactly one insert: `id` = canonical JSON of `[...K1, "r", 1]`, `pendingKey` = K1, `status: "pending"`. The stored record is unchanged, no event is emitted, `applyPlan` succeeds, and planning the same batch against the result gives an empty plan.
- [ ] D25 Freed key of a booked record (E22): a stored `booked` record with `id` K1 and `pendingKey` K2 stays unchanged when a pending item with key K1 arrives; the item is inserted with `id` `[...K1, "r", 1]` and `pendingKey` K1, and `applyPlan` succeeds.
- [ ] D26 The suffix takes the smallest free `n`: when ids K1 and `[...K1, "r", 1]` are both taken by stored records whose `pendingKey` is something else, a new item with key K1 gets `id` `[...K1, "r", 2]`. A key whose plain id is free gets no suffix (all earlier examples keep their ids).
- [ ] D27 For any stored set with distinct ids and any batch, a successful `planImport` gives a plan that `applyPlan` accepts (never `plan-mismatch`); in the result, ids are distinct and no two records share a non-null `pendingKey`. (Property test; the stored sets are built by applying earlier generated plans.)
- [ ] D28 `planImport` returns `amount-out-of-range` with the right `source` and `index` when a transaction (also one dated outside the window) or a stored record has `|amount| > MAX_INGEST_AMOUNT`; an error gives no plan. Amounts of exactly `±MAX_INGEST_AMOUNT` are accepted, and on the stable-id path a pair at `+MAX_INGEST_AMOUNT` booked and `−MAX_INGEST_AMOUNT` pending gives `amountDiff` `2 × MAX_INGEST_AMOUNT` without throwing (E23). `IngestEvent` gains no kind; `src/ingest/index.ts` exports the same names as before.

### Schedule (T064)

Built by the follow-up tasks in §Out of scope, not by T064. Tests use a fake route, a fake clock and a real store in a
temporary directory, or a fake `ImportRepository` where a store error is needed. All data are synthetic. The
export rules of D23 and D28 are amended: `index.ts` also exports the names of §Schedule. Each follow-up task exports
only the names it builds (F28 for T067; F36 for T068, which adds one function to the list of F28; F37 for T069, which
adds the eighth; F42 for T088, which adds the ninth; F48 for T105, which adds the tenth). The lists and counts in D23,
D28, F28, F36, F37 and F42 are those of their own task; since T105, the list of F48 is the one that holds.
From T184 on it holds together with the names of SX1 (§ SB1 route), which add the eleventh function.

When and which dates (T067):
- [ ] F1 `decideFetch` applies its rules in the order given: when several reasons apply, the first one is returned.
- [ ] F2 An account without an attempt is due at any time of day. Otherwise it is due from the minute of a sync time,
      once per sync time, and several missed sync times give one fetch. An attempt in the same minute as a sync time
      counts as made for it.
- [ ] F3 Before the first sync time of a day, yesterday's last sync time counts only when there are fewer sync times
      than `maxPerDay`.
- [ ] F4 `daily-limit` is returned at `countThatDay` = `maxPerDay` and not at one below; the count starts again on a new
      local day. Midnight is `00:00` of the new day.
- [ ] F5 On both clock-change days, a sync time in the skipped or the repeated hour gives exactly one fetch.
- [ ] F6 `fetchWindow` gives the windows of examples W1 to W4, across month ends, year ends and 29 February.
- [ ] F26 (T067) An invalid `validUntil` gives `consent-expired` and an unreadable `pausedUntil` gives `paused`, never
      `fetch`. At exactly `validUntil` the answer is `consent-expired`, and at exactly `pausedUntil` it is not `paused`.
- [ ] F27 (T067) Each `RangeError` case of §When a fetch is due and §Which dates throws, for `decideFetch` also when the
      consent is null. No message contains a consent id or a value from the arguments.

Stored records and exports (T067):
- [ ] F24 `storedRecords` returns the checked records unchanged and ascending by id, `[]` for an account without data,
      `stored-invalid` when one record among valid ones breaks any rule of §Stored records (a missing key, an extra key,
      a wrong type, another account's id or another record's id, an amount or date that is not valid, keys that do not
      fit the status), and the store's error otherwise. The error is exactly `{ kind: "stored-invalid" }`, and the
      stored data and the revision are unchanged. A wrong account id rejects with `RangeError`.
- [ ] F28 `index.ts` exports the functions `applyPlan`, `decideFetch`, `fetchWindow`, `ingestRules`, `planImport` and
      `storedRecords` and no other value. It also exports the types `LocalMinute`, `FetchState`, `Consent`,
      `ScheduleRules`, `SkipReason`, `FetchDecision` and `WindowRules`. `decideFetch` and `fetchWindow` do no I/O and
      do not change their arguments. The tests phase may change exactly three checks in approved tests: the two lists of
      exported functions (D23 in `dedup.boundaries.test.ts`, D28 in `dedup.amounts.test.ts`), and the `Intl` check in
      `dedup.boundaries.test.ts`, which then allows `Intl.DateTimeFormat` for the time zone and still forbids
      `localeCompare` and every other use of `Intl`.

Aggregator route and import of a stored response (T068). The tests of `importStored` import it from its file and use a
real store in a temporary directory, or a fake `ImportRepository` where a store error or a conflict is needed. What F10,
F11, F29 and F43 say about `importedTo`, and F10 and F29 about the plan of the batch, holds for complete answers; PA2 has
the others. The same `from` in F16 is for an `importedTo` that is not null; PA8 has the other case (T182):
- [ ] F23 `createEnableBankingRoute` behaves as in §Aggregator route for each `EbError` kind, for an account without a
      link, for an answer with no result, two results or another account's result, and for an adapter that rejects;
      tested with a fake adapter. Each `fetchAccount` calls `fetchAccounts` once with exactly one link and the given
      window, and not at all without a link. Two links with one account id or one `uid` throw `RangeError`.
- [ ] F29 After `importStored`, `storedRecords` equals `applyPlan` of the earlier records and the plan of the batch; the
      stored events equal the plan's events in order, each with `today`; the balance is saved for the raw response's day,
      also when `today` is later; both pointers are null; `importedTo` is the later of the old value and `window.to`;
      every other field of the state is unchanged; the raw response is still stored; and the outcome has the right
      counts. All of it is one commit.
- [ ] F30 Null pointers give `none`, `none` and no commit, so a second call right after a successful one changes nothing.
      When the pointers name two different responses, each part uses its own response, `rawRef` and day.
- [ ] F11 Importing a newer response with the same data adds no record, update or event, and `importedTo` moves to its
      `window.to`. A second balance of one day replaces the first; a balance of another day adds one.
- [ ] F17 When the transactions fail, by a parser error, a parser that throws, an `IngestError` or a batch for another
      account, the outcome has the code of §Import of a stored response, the balance is still saved, and the records,
      the events, `importedTo` and `pendingTransactions` are unchanged. When the balance fails in one of these ways, the
      transactions are still imported and `pendingBalance` stays. When both fail, there is no commit.
- [ ] F31 A state that breaks any rule of "Checks on read" gives `stored-invalid` for both parts and no commit. Tested for
      each field with a wrong type and each rule, a missing key and an extra key, a saved `null`, and `pausedUntil`
      without a zone, without milliseconds, with another offset, and as a date only.
- [ ] F32 A raw response that breaks any rule of "Checks on read" (no pages and a null for the named part included) gives
      `stored-invalid`, and one that is not in the store gives `raw-missing`, for the parts that name it. An invalid
      stored record gives `stored-invalid` for the transactions only. Stored data are not overwritten.
- [ ] F33 After one or two conflicts, the import succeeds on the newest state and records, and nothing is stored twice.
      After three, each part that is not `none` is `failed` with `conflict`, and there is no fourth commit. Records read
      at another revision than the state count as a conflict. A part whose pointer changed between two tries is `none`.
- [ ] F34 A store error other than `revision-conflict` gives `storage` for the parts that the codes table names, and so
      does a store call that rejects. `importStored` never rejects.
- [ ] F35 No outcome, error or thrown message of the route and of `importStored` contains a marker placed in an amount, a
      description, a record id, a raw response, a link's `uid` or a thrown error. Neither writes to `console`.
- [ ] F36 `index.ts` also exports the function `createEnableBankingRoute` and the types `RouteError`,
      `RawTransactionPages` and `BankRoute`, and not `importStored`. The boundary test of D18 passes without a change to
      its source checks. The tests phase may change exactly two checks in approved tests, their titles and comments
      included: the lists of exported functions (D23 in `dedup.boundaries.test.ts`, D28 in `dedup.amounts.test.ts`),
      which then have seven names.

The run (T069). F11 and F17 above also hold in a run; F25 is for all parts:
- [ ] F7 `limit-above-fact`, `too-many-sync-times` and each `RangeError` case are returned or thrown before any call to
      the store or a route, also when `banks` is empty. As many sync times as `maxPerDay` are accepted. A `RangeError`
      goes before an error value, and `limit-above-fact` before `too-many-sync-times`.
- [ ] F8 The attempt is committed before `route.fetchAccount` is called. If `fetchAccount` never answers and a new run
      starts, the attempt counts and that sync time is not fetched again. If the commit fails, `fetchAccount` is not
      called: a `revision-conflict` gives `skipped`, `busy`, and any other error gives `error`, `storage`.
- [ ] F9 The raw response is committed before any parser is called for it. If that commit fails, no parser is called for
      it, `imported` is null and the outcome is `error`.
- [ ] F10 After a successful fetch, `storedRecords` equals `applyPlan` of the earlier records and the plan of the batch;
      the stored events equal the plan's events in order, each with its day; the balance is saved for the day of the
      attempt; `importedTo` is `window.to`; both pointers are null; and the outcome has the right counts. Fetching the
      same data again at the next sync time adds no record, update or event.
- [ ] F12 When only one part of a fetch fails, the other part is stored and imported. When both fail, no raw response is
      stored, `imported` is null, and `importedTo`, the records and the balances are unchanged.
- [ ] F13 `rate-limited` pauses only that account, by `retryAfterSeconds` when given (0 included), else by
      `rateLimitPauseMinutes` (also for a number that is negative or `NaN`); with both parts limited, by the longer one,
      and never by more than 31 days. A stored later `pausedUntil` is kept. The pause ends exactly at `pausedUntil`. The
      other accounts of the bank are still fetched.
- [ ] F14 After `consent-expired` no further request goes to that bank, in this run (also when the commit after the
      fetch fails) and in later runs, also when another account of the bank is first in the order; other banks go on.
      With a new consent id, fetching starts again. `now ≥ validUntil` and a missing consent give no request. The skip
      reasons come in the order of step 4.
- [ ] F15 After any other error, or a `fetchAccount` that throws, rejects or answers without the two results, the account
      is not fetched again before its next sync time. The last three give `unexpected` for both parts.
- [ ] F16 A crash after the raw commit and before the import commit is repaired by the next run without a request, also
      when the account is paused, not due or without consent, or the response is older than `rawRetentionDays`. When the
      next run is on the same day, the end state is the same as without the crash. After a failed import of the
      transactions, the account is still fetched when it is due, also when an invalid stored record is the cause; that
      fetch uses the same `from`, and its response replaces the pointer.
- [ ] F18 Two runs at the same time on one store make one attempt per account and sync time and give the same records as
      one run. A second run that commits during the first run's fetch does not make the first run lose its response. If
      the second run stored a newer raw response in that time, the first run's response is stored, in its place in
      `raws`, and not imported: both parts of `imported` are `none`. After 3 conflicts in a row, in step 3 or step 6, the
      outcome is `conflict`, and there is no fourth commit.
- [ ] F19 Raw responses are deleted once their day is before `today − rawRetentionDays`, and not on that day itself, for
      every account in the input that is not `stopped`, fetched or not. One that a pointer names is imported first; when
      that fails, it is deleted all the same and the pointer becomes null.
- [ ] F20 An invalid stored state, or a store error when the run itself reads the state or commits in steps 1 to 5,
      gives `error` for that account and no request, with `retried` as §Order of a run says; stored data are not
      overwritten, and the next account is still handled. An error inside `importStored` shows in `retried` or
      `imported` only.
- [ ] F21 Accounts are handled in the order given and never at the same time. `report` gets each outcome once, in order,
      as soon as the account is finished, and `runImport` returns the same list, with one outcome per account, also when
      `report` throws. After `stopped()` turns true or throws, the started account is finished and the rest are
      `stopped`. A `now()` that fails at the start of a later account gives `skipped`, `clock` for it; one that fails
      after the route has answered does not lose the response.
- [ ] F22 No outcome, error or thrown message contains a marker placed in an amount, a description, a record id, a raw
      response, a link uid, a consent id or a thrown error. The module writes nothing to `console`.
- [ ] F25 Every Schedule example below passes as a test; every fixture carries `"_synthetic": true`. The boundary test
      of D18 still passes. T067 covers the examples R1 to R15, W1 to W4 and S1 to S6, T068 covers A1 to A5 and I1 to
      I9, T069 covers X1 to X9, T088 covers L1 to L9, and T105 covers N1 to N12.
- [ ] F37 (T069) `index.ts` also exports the function `runImport` and the types `ImportBank`, `ImportRunInput`,
      `ImportDeps`, `ImportOutcome`, `FetchOutcome`, `AccountOutcome` and `ImportRunError`, and still not `importStored`.
      The boundary test of D18 passes without a change to its source checks. The tests phase may change exactly two
      checks in approved tests, their titles and comments included: the lists of exported functions (D23 in
      `dedup.boundaries.test.ts`, D28 in `dedup.amounts.test.ts`), which then have eight names.

The imported day (T088). The tests use a real store in a temporary directory, or a fake `ImportRepository` where a store
error or a count of calls is needed:
- [ ] F38 `storedImportedTo` returns the `importedTo` of a valid state unchanged. It returns null for an account for which
      nothing is saved, and for a valid state whose `importedTo` is null, with and without attempts. The state of another
      account, valid or not, does not change the answer.
- [ ] F39 A state that breaks any rule for the state in "Checks on read" gives exactly
      `{ ok: false, error: { kind: "stored-invalid" } }`. Tested with the cases that F31 names, a saved `null` included.
      In each case with an object as state, `importedTo` is a valid date, unless the case is about `importedTo` itself.
- [ ] F40 The store's error is returned as it is, for `storage` and `not-found`; a closed store gives `storage`. A wrong
      account id rejects with `RangeError`, and another rejection of the store rejects with the same error.
- [ ] F41 `storedImportedTo` only reads: its one call to the repository is `state` with the account id, once, for a valid
      state, an invalid one and none. The stored bytes and the revision are unchanged. No result contains a marker placed
      in `expiredConsent`, in `pausedUntil` or in an extra key, and nothing is written to `console`.
- [ ] F42 `index.ts` also exports the function `storedImportedTo`, with the signature in §Public API, and no new type. Its
      exported functions are then exactly these nine: `applyPlan`, `createEnableBankingRoute`, `decideFetch`,
      `fetchWindow`, `ingestRules`, `planImport`, `runImport`, `storedImportedTo` and `storedRecords`. The boundary test
      of D18 passes without a change to its source checks. The tests phase may change exactly two checks in approved
      tests, their titles and comments included: the lists of exported functions (D23 in `dedup.boundaries.test.ts`, D28
      in `dedup.amounts.test.ts`), which then have nine names.
- [ ] F43 The examples L1 to L9 pass as tests (the T088 part of F25), and property tests check both T088 invariants.

The import progress (T105). The tests use a real store in a temporary directory, or a fake `ImportRepository` where a store
error or a count of calls is needed:
- [ ] F44 `storedImportProgress` gives the `value` of the first row of §Import progress that applies, with exactly the
      fields shown there. `triedOnOtherDay` is false when `attempts` equals `countThatDay`, for one attempt and for several,
      and true when `attempts` is one more. The state of another account, valid or not, does not change the answer.
- [ ] F45 A state that breaks any rule for the state in "Checks on read" gives exactly
      `{ ok: false, error: { kind: "stored-invalid" } }`. Tested with the cases that F31 names, a saved `null` included.
      Each case with an object as state is tested with a valid date and with null as `importedTo`, unless the case is about
      `importedTo` itself.
- [ ] F46 The store's error is returned as it is, for `storage` and `not-found`; a closed store gives `storage`. A wrong
      account id rejects with `RangeError`, and another rejection of the store rejects with the same error.
- [ ] F47 `storedImportProgress` only reads: its one call to the repository is `state` with the account id, once, for a
      valid state of each kind, an invalid one and none. The stored bytes and the revision are unchanged. No result contains
      a marker placed in `expiredConsent`, in `pausedUntil`, in the time of `lastAttempt` or in an extra key, and nothing is
      written to `console`.
- [ ] F48 `index.ts` also exports the function `storedImportProgress` and the type `StoredImportProgress`, as in §Public API.
      Its exported functions are then exactly these ten: `applyPlan`, `createEnableBankingRoute`, `decideFetch`,
      `fetchWindow`, `ingestRules`, `planImport`, `runImport`, `storedImportProgress`, `storedImportedTo` and
      `storedRecords`; its exported types are those from before T105 and this one. The boundary test of D18 passes without a
      change to its source checks. The tests phase may change exactly three checks in approved tests, their titles and
      comments included: the lists of exported functions (D23 in `dedup.boundaries.test.ts`, D28 in
      `dedup.amounts.test.ts`), which then have ten names, and the list of exported types (F42 in `imported-day.test.ts`),
      which then has one name more.
- [ ] F49 The examples N1 to N12 pass as tests (the T105 part of F25), and property tests check the three T105 invariants.

## Invariants

- Every raw response is stored (encrypted, via store) before it is parsed.
- Re-running an import never creates duplicates (idempotent): for any records `s` and batch `b`, the plan of `b` against `applyPlan(s, planImport(s, b))` is empty.
- A pending transaction becomes booked exactly once; a vanished pending item is flagged, not deleted silently.
- `applyPlan` never removes a record: the ids of the input are a subset of the ids of the output.
- A `booked` record never changes afterwards except for `lastSeen` (set by `booked-changed`).
- The plan is a function of (stored set, batch as a multiset, rules, asOf): order of inputs does not matter.
- Every event refers to an id present in the records after `applyPlan`.
- Adding booked items dated outside the batch window never changes the plan (T019).
- A plan is only produced when every validated date is a valid calendar date (T019).
- A plan that `planImport` returns for a stored set with distinct ids is always accepted by `applyPlan`
  for that set; record ids stay distinct and non-null `pendingKey`s stay distinct within an account (T024).
- A plan is only produced when every validated amount is within `±MAX_INGEST_AMOUNT`, and then every
  `amountDiff` is a safe integer; `planImport` returns an `IngestError` rather than throwing for
  out-of-range amounts (T024).
- Fetch frequency never exceeds the configured limit; the default limit comes from facts. For any sequence of runs,
  clock steps, crashes and route answers, an account has at most `maxPerDay` attempts per local day, and
  `route.fetchAccount` is called at most once per saved attempt (T064).
- For any sequence of runs in which every answer is complete and the bank's data stay the same and lie inside every window
  asked for, crashes at any store call or request included: the records after the next successful fetch and import equal
  those of a sequence without crashes, apart from `rawRef`, and no transaction is stored twice (T064; T069: `rawRef` names
  the response that was imported first, and data that change between runs can give other ids; T182: complete answers only,
  § Invariants of an incomplete answer has the others).
- For any rules and any sequence of instants, also when they jump back and forth, starting without a state and saving
  each `fetch` as step 5 of §Order of a run does: `decideFetch` allows at most `maxPerDay` fetches per local day, and
  between two fetches in a row there is a sync time after the first and at or before the second, compared as
  (day, time). So asked again at the same instant after a saved `fetch`, it never answers `fetch` (T067).
- `fetchWindow` always gives `from ≤ to`, `to` = `today`, and `from ≤ importedTo` when that is not null (T067).
- For any records built by applying generated plans and committed to a store, `storedRecords` returns records equal to
  them (T067).
- `importedTo` never moves back, and it moves only when a complete answer for a window that ends there is imported. From the
  first complete answer on, the windows of the imported complete answers leave no day uncovered: each day from the start of
  the first one's window to `importedTo` lies in one of them. Before it, while `importedTo` is null, nothing is promised:
  windows of incomplete answers on different days can leave days between them (T064; T182, § Incomplete answer, First
  import).
- The transactions, or the balance, of a raw response are never imported after those of a newer one (T064; T068).
- For any sequence of valid batches, each stored as a raw response and imported with `importStored`, the stored records
  equal those of `planImport` and `applyPlan` alone, where the batch of an incomplete answer goes to `planImport` with
  `pendingComplete` false. A repeated call changes nothing, and the state that `importStored` writes always passes "Checks
  on read" (T068; T182).
- After each import in any sequence of valid batches, each stored as a raw response and imported with `importStored`,
  `storedImportedTo` gives the latest `window.to` of a complete answer imported so far, or null when there is none (T088;
  T182).
- For any valid saved state, `storedImportedTo` gives exactly its `importedTo`, whatever the other fields hold. The same
  state without one of its keys, or with one more key, gives `stored-invalid` (T088).
- For any saved state, valid or not, and for none, `storedImportProgress` agrees with `storedImportedTo`: the kind is
  `imported` exactly when that gives a day, and `to` is that day; and one gives an error exactly when the other does, the
  same one (T105).
- For any list of attempts, each saved as step 5 of §Order of a run does and none followed by an import: `storedImportProgress`
  gives `never-tried` for the empty list. Else it gives `never-imported`, with the day of the last attempt, and with
  `triedOnOtherDay` true exactly when the attempts are not all on one day (T105).
- Two valid states that differ only in `pausedUntil`, `expiredConsent`, `raws`, the pointers or the time of the last attempt
  give the same `storedImportProgress` (T105).
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

Every example and fixture carries `"_synthetic": true`. Shared setup, unless stated: account
`acc-001`. Rules: `dedupFields: ["entry_reference", "booking_date", "amount"]`, `pendingHasStableId:
false`, `stableIdField: null`, `matchWindowDays: 5`, `amountToleranceOre: 5000`, `staleAfterDays: 10`.
The batch has `pendingComplete: true`, window `2026-03-01..2026-03-20` and `asOf: 2026-03-20`.
Amounts are in øre, and `entry_reference` is null throughout.

| # | Stored before | Batch | Expected plan |
|---|---|---|---|
| E1 look-alikes | none | booked 03-02 −4500 "COFFEE 1", twice | 2 inserts, ordinals 0 and 1; same batch again → empty plan |
| E2 overlap | E1 applied (window 03-01..03-05) | window 03-01..03-07: E1's two items + booked 03-06 −9900 "BOOKS 1" | 1 insert (03-06) |
| E3 exact | pending 03-10 −12000 "GROCERY 1" | booked 03-12 −12000 "GROCERY 1" | update to `booked`; event `booked` (from pending, amountDiff 0); id unchanged |
| E4 tolerance | pending 03-10 −20000 "FUEL 1" | booked 03-11 −18550 "FUEL 1" | `booked`, amountDiff +1450 |
| E5 over tolerance | pending 03-10 −10000 "SHOP 1" | booked 03-11 −16000 "SHOP 1" | insert booked; pending → `vanished` with `pending-vanished` |
| E6 window | pending 03-01 −7000 "SHOP 2" | booked 03-07 −7000 "SHOP 2" (6 days) | insert booked; pending → `vanished` |
| E7 candidates | pending A 03-10 −10000, pending B 03-10 −10300 | booked 03-11 −10000 | A → `booked`; B → `vanished` |
| E8 partial fetch | pending 03-10 −5000 "SHOP 3" | `pendingComplete: false`, no items | empty plan |
| E9 revive | vanished 03-10 −5000 "SHOP 3" | pending 03-10 −5000 "SHOP 3" | → `pending`, `pending-revived` |
| E10 late booking | vanished 03-10 −5000 "SHOP 3" | booked 03-13 −5000 "SHOP 3" | → `booked`, event `booked` from `vanished` |
| E11 changed booked | booked 03-05 −3000 "SHOP 4" | same key, description "SHOP 4 REF 9" | `booked-changed`; stored description stays "SHOP 4"; again → empty |
| E12 stable id | rules `pendingHasStableId: true`, `stableIdField: "entry_reference"`; pending `entry_reference` "SYN-1" 03-10 −5000 (overrides the shared null) | booked `entry_reference` "SYN-1" 03-12 −5200 | → `booked`, amountDiff −200 |
| E13 stale | pending 03-09 −8000 "HOLD 1" | same pending again | age 11 > 10: `pending-stale` once; next batch → empty |
| E14 pending changed | pending 03-15 −30000 "HOTEL 1" | pending 03-15 −32000 "HOTEL 1" | update amount, `pending-changed` (before −30000, after −32000); no insert |
| E15 error | none | booked item with `bookingDate: null` | `missing-booking-date`, index 0 |
| E16 outside window (T019) | none | booked 02-28 −4000 "SHOP 5", booked 03-21 −4000 "SHOP 6" | empty plan |
| E17 invalid date (T019) | none | (a) booked item with `bookingDate` "2026-02-30"; (b) valid batch, `asOf` "2026-3-20" | (a) `invalid-date`, source `transaction`, index 0; (b) `invalid-date`, source `asOf`, index null |
| E18 month end (T019) | window 02-20..03-20; pending 02-26 −6000 "SHOP 7" | booked 03-03 −6000 "SHOP 7" (5 days, February 2026 has 28) | → `booked`, amountDiff 0; with booked 03-04 instead: insert booked, pending → `vanished` |
| E19 leap day (T019) | window 2028-02-20..2028-03-10, `asOf` 2028-03-10; pending 2028-02-26 −6000 "SHOP 8" | booked 2028-03-03 −6000 "SHOP 8" (6 days, 29 February counts) | insert booked; pending → `vanished`; with booked 2028-03-02 instead: → `booked` |
| E20 year end (T019) | window 2026-12-20..2027-01-05, `asOf` 2027-01-05; pending 2026-12-25 −8000 "HOLD 2" | same pending again | age 11 > 10: `pending-stale` once; with `asOf` 2027-01-04 (age 10): empty plan |
| E21 reused key (T024) | pending record, `id` K1 = `["p","acc-001","2026-03-10",-10000,"SHOP 9",0]`, `pendingKey` K2 = `["p","acc-001","2026-03-10",-10300,"SHOP 9",0]`, amount −10300 (re-keyed earlier) | pending 03-10 −10300 "SHOP 9" and pending 03-10 −10000 "SHOP 9" | 1 insert: `id` `["p","acc-001","2026-03-10",-10000,"SHOP 9",0,"r",1]`, `pendingKey` K1, amount −10000; no updates, no events; same batch again → empty plan |
| E22 freed key, booked (T024) | as E21, but the record is `booked` (booked 03-12 −10300 "SHOP 9", `bookedKey` set) | pending 03-10 −10000 "SHOP 9" | 1 insert as in E21; booked record unchanged; no events |
| E23 amount range (T024), M = `MAX_INGEST_AMOUNT` | (a) none; (b) rules as E12, pending `entry_reference` "SYN-2" 03-10 amount −M | (a) pending 03-10 amount M + 1 "BIG 1"; (b) booked `entry_reference` "SYN-2" 03-12 amount M | (a) `amount-out-of-range`, source `transaction`, index 0; (b) → `booked`, amountDiff 2 × M |

### Schedule (T064)

All values are invented. Shared setup, unless stated: `times: ["06:00", "16:00"]`, `timezone: "Europe/Oslo"`,
`maxPerDay` 4, a consent `{ id: "c1", validUntil: 2026-12-31T00:00:00Z }`, `overlapDays` 10, `firstFetchDays` 90,
`rawRetentionDays` 30, `rateLimitPauseMinutes` 60. "Last" is `lastAttempt`, with its count in brackets. Times in "Now"
are local, unless they end in Z.

`decideFetch`:

| # | State | Now | Expected |
|---|---|---|---|
| R1 | none | 2026-03-10T08:00Z | `fetch`, `at` `{ day: "2026-03-10", time: "09:00" }` |
| R2 | last 03-10 06:00 (1) | 03-10 15:59 | `not-due` |
| R3 | last 03-10 06:00 (1) | 03-10 16:00 | `fetch` |
| R4 | last 03-10 06:00 (1) | 03-11 00:30 | `fetch` (yesterday's 16:00; 2 times, 4 allowed) |
| R5 | times `["06:00", "11:00", "16:00", "21:00"]`; last 03-10 16:00 (3) | 03-11 00:30; 03-11 06:00 | `not-due`; `fetch` |
| R6 | last 03-10 10:00 (4) | 03-10 16:00 | `daily-limit` |
| R7 | times `["02:30"]`; last 2026-10-25 02:35 (1), made at 00:35Z | 2026-10-25T01:31Z (02:31 again) | `not-due` |
| R8 | times `["02:30"]`; last 2026-03-28 02:30 (1) | 2026-03-29T01:00Z (03:00; 02:30 was skipped) | `fetch`, `at` time `"03:00"` |
| R9 | last 03-12 06:00 (1) | 03-10 16:00 | `clock` |
| R10 | last 03-10 06:00 (1), `pausedUntil` 2026-03-10T15:30:00.000Z | 2026-03-10T15:29Z; 2026-03-10T15:30Z | `paused`; `fetch` |
| R11 | `expiredConsent` `"c1"` | 03-10 16:00; the same with consent id `"c2"` | `consent-expired`; `fetch` |
| R12 (T067) | none; consent `"c1"` with an invalid `Date` as `validUntil` | 03-10 16:00 | `consent-expired` |
| R13 (T067) | last 03-10 06:00 (1), `pausedUntil` `"not a time"` | 03-10 16:00 | `paused` |
| R14 (T067) | times `["00:00", "12:00"]`; last 03-09 12:00 (1) | 2026-03-09T23:00Z | `fetch`, `at` `{ day: "2026-03-10", time: "00:00" }` |
| R15 (T067) | last 03-10 20:00 (2); the clock was then put back | 03-10 16:00; 03-11 06:00 | `not-due`; `fetch` |

`fetchWindow`:

| # | `importedTo` | Today | Expected |
|---|---|---|---|
| W1 | null | 2026-03-10 | 2025-12-10 to 2026-03-10 |
| W2 | 2026-03-10 | 2026-03-11 | 2026-02-28 to 2026-03-11 |
| W3 | 2028-03-10 | 2028-03-10 | 2028-02-29 to 2028-03-10 |
| W4 | 2026-03-25, `overlapDays` 2 | 2026-03-20 | 2026-03-20 to 2026-03-20 |

`storedRecords` (T067). A is the record that example E3 has before its batch (pending 03-10 −12000 "GROCERY 1"), and B
the record of a booked item 03-06 −9900 "BOOKS 1", both of `acc-001`:

| # | Stored for `acc-001` | Expected |
|---|---|---|
| S1 | nothing | `[]` |
| S2 | A and B | both, equal to what was stored, ascending by id (B first: its key starts with `["b"`) |
| S3 | B, and A with an extra key `note` | `stored-invalid` |
| S4 | A with `transactionDate` `"2026-02-30"`; A with `amount` −120.5 | `stored-invalid`; `stored-invalid` |
| S5 | A stored under the id of B; A with `accountId` `"acc-002"` | `stored-invalid`; `stored-invalid` |
| S6 | B with `bookedKey` null; A with status `vanished` and `bookedKey` null | `stored-invalid`; the record |

`storedImportedTo` (T088), asked for `acc-001` unless stated. V is the valid state with `attempts` 2, last attempt 03-10
06:05 (1), `pausedUntil` null, `expiredConsent` null, `importedTo` `"2026-03-10"`, `raws`
`[{ number: 2, day: "2026-03-10" }]` and both pointers null:

| # | Saved | Expected |
|---|---|---|
| L1 | nothing; V for `acc-002` only | null; null |
| L2 | V | `"2026-03-10"` |
| L3 | V with `importedTo` null and `pendingTransactions` 2 (its import failed) | null |
| L4 | V with `pendingTransactions` 2, and no raw response 2 in the store | `"2026-03-10"` |
| L5 | V with `importedTo` `"2026-02-30"` | `stored-invalid` |
| L6 | V with `pausedUntil` `"2026-03-10T15:30:00Z"` (no milliseconds); V with an extra key `note` | `stored-invalid`; `stored-invalid` |
| L7 | V with `pendingBalance` 1, which is not in `raws` | `stored-invalid` |
| L8 | `null`, at revision 1 | `stored-invalid` |
| L9 | V, but the account asked for is `"ACC 001"` | rejects with `RangeError` |

`storedImportProgress` (T105), asked for `acc-001` unless stated. V is the state above. U is V with `importedTo` null, so with
2 attempts, of which 1 on the last day, 03-10:

| # | Saved | Expected |
|---|---|---|
| N1 | nothing; V for `acc-002` only | `{ kind: "never-tried" }`; the same |
| N2 | V | `{ kind: "imported", to: "2026-03-10" }` |
| N3 | V with last attempt 03-14 06:05 (1), `attempts` 6 and `raws` as in V (nothing was fetched after 03-10) | `{ kind: "imported", to: "2026-03-10" }` |
| N4 | U | `{ kind: "never-imported", lastTried: "2026-03-10", triedOnOtherDay: true }` |
| N5 | U with last attempt 03-10 16:00 (2) | `{ kind: "never-imported", lastTried: "2026-03-10", triedOnOtherDay: false }` |
| N6 | U with `attempts` 1, `raws` empty | `{ kind: "never-imported", lastTried: "2026-03-10", triedOnOtherDay: false }` |
| N7 | U with `pendingTransactions` 2, `pausedUntil` `"2026-03-10T15:30:00.000Z"` and `expiredConsent` `"c1"` | as N4 |
| N8 | a state with `attempts` 0, `raws` empty and all else null | `{ kind: "never-tried" }` |
| N9 | the state of N8 with `importedTo` `"2026-03-10"` | `{ kind: "imported", to: "2026-03-10" }` |
| N10 | U with `countThatDay` 3; U with `lastAttempt` null; U with `pausedUntil` `"2026-03-10T15:30:00Z"`; U with an extra key `note` | `stored-invalid` for each |
| N11 | `null`, at revision 1 | `stored-invalid` |
| N12 | V, but the account asked for is `"ACC 001"` | rejects with `RangeError` |

`createEnableBankingRoute` (T068), with the links `acc-001` to `uid-1` and `acc-002` to `uid-2`. `W` is the window
2026-02-28 to 2026-03-10:

| # | Call, and what the fake adapter answers | Expected |
|---|---|---|
| A1 | `fetchAccount("acc-001", W)`; both parts `ok`, one page `"P1"`, balances body `"B1"` | one call of `fetchAccounts` with `[{ accountId: "acc-001", uid: "uid-1" }]` and `W`; `{ window: W, pages: ["P1"] }` and `"B1"` |
| A2 | the same; transactions `rate-limited` without a time, balances `server-error` with status 503 | `{ kind: "rate-limited", retryAfterSeconds: null }`; `{ kind: "failed", code: "server-error" }` |
| A3 | `fetchAccount("acc-009", W)` | both parts `{ kind: "failed", code: "invalid-response" }`; no call of `fetchAccounts` |
| A4 | `fetchAccount("acc-001", W)`; one result, for `acc-002` | both parts `{ kind: "failed", code: "invalid-response" }` |
| A5 | the route is made with `acc-001` linked twice; with `acc-001` and `acc-002` both linked to `uid-1` | `RangeError`; `RangeError` |

`importStored` (T068) for `acc-001`, with the rules of the dedup examples. Shared state, unless stated: one attempt, last
03-10 06:05 (1), `raws` `[{ number: 1, day: "2026-03-10" }]`, both pointers 1, `importedTo` null. Raw response 1 has the
window 2025-12-10 to 2026-03-10, booked 03-09 −4500 "COFFEE 1" and balance 120000. `today` is the day of the newest raw
response. For I3, I4 and I9 the test stores the next raw response and state first, as step 6 of a run does:

| # | Before | Expected |
|---|---|---|
| I1 | shared state | `imported` with inserted 1, updated 0, events 0, leftOut 0; `saved`; balance 120000 for 03-10; `importedTo` 2026-03-10 |
| I2 | after I1, no new response | `none`, `none`; the revision is unchanged |
| I3 | after I1; response 2 of 03-10, window 02-28 to 03-10, the same item, balance 90000 | inserted 0, updated 0, events 0; one balance: 90000 for 03-10 |
| I4 | after I1; response 2 of 03-11, window 02-28 to 03-11, the same item and pending 03-11 −3000 "SHOP 1", balance 87000 | inserted 1, updated 0, events 0; balances for 03-10 and 03-11; `importedTo` 2026-03-11 |
| I5 | shared state, but the page has the currency `EUR` | `failed` with `unsupported-currency`; `saved`; `pendingTransactions` 1, `pendingBalance` null, `importedTo` null |
| I6 | two attempts; response 1 as shared; response 2 of 03-11 with null transactions and balance 90000; pointers 1 and 2 | inserted 1 with `rawRef` `"raw:acc-001:1"`; one balance: 90000 for 03-11 with `rawRef` `"raw:acc-001:2"`; `importedTo` 2026-03-10 |
| I7 | shared state, but the store has no raw response 1 | `failed` with `raw-missing` twice; the revision is unchanged |
| I8 | shared state with `pausedUntil` `"2026-03-10T15:30:00Z"`; with `"2026-03-10T15:30:00.000Z"` | `failed` with `stored-invalid` twice; as I1 |
| I9 | after I4; response 3 of 03-12, window 03-01 to 03-12, "COFFEE 1" and booked 03-12 −3000 "SHOP 1", balance 87000 | inserted 0, updated 1, events 1; stored event `{ day: "2026-03-12", event }` with `event` `booked` from `pending`, amountDiff 0 |

`runImport`, one bank with the accounts `acc-001` and `acc-002`, both linked. The rules are those of the dedup examples:

| # | Before, and what the route answers | Run at | Expected |
|---|---|---|---|
| X1 first fetch | empty store; `acc-001`: booked 03-09 −4500 "COFFEE 1" and balance 120000; `acc-002`: no items, balance 0 | 03-10 06:05 | window from 2025-12-10; `acc-001`: `ok`, `ok`, inserted 1, balance `saved`; `acc-002`: `ok`, `ok`, inserted 0, balance `saved`; `importedTo` 2026-03-10 for both |
| X2 same again | X1 | 03-10 06:20 | both `not-due`; no request |
| X3 rate limit | X1; `acc-001`: both parts `rate-limited`, no time given | 03-10 16:00, then 16:15 | `acc-001`: `rate-limited`, `rate-limited`, paused until 17:00; `acc-002` is fetched. At 16:15: `paused` and `not-due` |
| X4 consent | X1; `acc-001`: both parts `consent-expired` | 03-10 16:00 | `acc-001`: `consent-expired` twice; `acc-002`: `skipped`, `consent-expired`; one `fetchAccount` call |
| X5 crash | X1, then the process ends after the raw commit of 16:00 for `acc-001`, whose response adds booked 03-10 −9900 "BOOKS 1" | 03-10 16:15 | `acc-001`: `retried` inserted 1 and balance `saved`, fetch `not-due`; `acc-002`: fetched |
| X6 parse error | X1; `acc-001`: a page with currency `EUR`, balance 90000 | 03-10 16:00 | `failed` with `unsupported-currency`; balance `saved` (90000 for 03-10); records and `importedTo` unchanged |
| X7 late response (T069) | X1; the request of the first run for `acc-001` is still open when the second run fetches both accounts (attempt 3 of `acc-001`); then it answers `ok`, `ok` | 03-10 16:00, and the second run 03-11 06:05 | first run, `acc-001`: `attempted`, `ok`, `ok`; `imported` `none`, `none`; `raws` has the numbers 1, 2 and 3; both pointers null; records, balances and `importedTo` as the second run left them |
| X8 old leftover (T069) | the crash of X5, then no run for weeks | 04-20 10:00 | `acc-001`: `retried` inserted 1 and balance `saved` for 03-10; raw responses 1 and 2 deleted; then fetched with the window 02-28 to 04-20 |
| X9 damaged record (T069) | X1, then the stored record of `acc-001` gets an extra key; the route answers `ok`, `ok` each time | 03-10 16:00, 16:15, then 03-11 06:05 | 16:00: `imported` `failed` with `stored-invalid`, balance `saved`; 16:15: `retried` the same failure and balance `none`, fetch `not-due`; 06:05: the same `retried`, then fetched with the window 02-28 to 03-11 |

## Config options

These are new instance-config fields; follow-up task T010 adds them to the `src/config` schema.
Owner values live in the private instance config; the values below are synthetic.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `ingest.pending_match_window_days` | integer ≥ 0 | required | A booking may be at most this many days after the pending date | `5` |
| `ingest.pending_amount_tolerance_ore` | Money ≥ 0 | required | Largest booked − pending difference still treated as the same purchase | `5000` |
| `ingest.pending_stale_after_days` | integer ≥ 1 | required | A pending item older than this is flagged once | `10` |
| `profiles.<id>.pending_match.window_days` | integer ≥ 0 | absent (use `ingest`) | Per-bank override of the window | `3` |
| `profiles.<id>.pending_match.amount_tolerance_ore` | Money ≥ 0 | absent (use `ingest`) | Per-bank override of the tolerance | `0` |
| `profiles.<id>.stable_id_field` | string | required iff `pending_has_stable_id` is true | Name of the source field holding the bank's id, which must stay the same from pending to booked | `"entry_reference"` |
| `profiles.<id>.dedup_fields` (existing) | string[] | required | Source fields that, with account and booking date, identify a booked item | `["entry_reference", "booking_date", "amount"]` |
| `profiles.<id>.pending_has_stable_id` (existing) | boolean | required | The bank keeps the same id from pending to booked | `false` |

A bank with `profile: null` uses its adapter's default profile (T005 and the SB1 adapter spec define it).

Schedule (T064); T066 adds the new fields to the `src/config` schema (`src/config/SPEC.md` § Ingest fetch options). `ingest.fetch` is optional, so an
existing config stays valid; when it is present, its three fields are required. Without it, only the import command
refuses to start.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `sync.times` (existing) | `HH:MM[]` | required | Local times at which an account becomes due; at most as many as the daily limit | `["06:00", "16:00"]` |
| `sync.timezone` (existing) | IANA zone | required | Zone of `sync.times`, and of the day that the daily limit counts | `"Europe/Oslo"` |
| `sync.max_fetches_per_day` | integer ≥ 1 | the fact `enable_banking.background_fetches_per_day` | Lowers the daily limit per account; a value above the fact is refused | `2` |
| `ingest.fetch.overlap_days` | integer 0–3650 | required in `ingest.fetch` | Days fetched again before the end of the last imported window. A pending item older than the window is never marked as vanished, so a value of at least `pending_stale_after_days` is advised. A bank on the SB1 route needs at least 1 and at least its match window, else it is not imported (§ SB1 route, Overlap; T184) | `10` |
| `ingest.fetch.first_fetch_days` | integer 1–3650 | required in `ingest.fetch` | How many days back the first fetch of an account goes, and each later one until a complete answer is imported (T182) | `90` |
| `ingest.fetch.raw_retention_days` | integer 1–3650 | required in `ingest.fetch` | Raw responses are deleted when they are older than this | `30` |

From facts, not config: `enable_banking.background_fetches_per_day` and `enable_banking.rate_limit_pause` (minutes). Both
have a value [V] (the second one since 2026-12-22). If a later check sets one of them to unknown, the import command
refuses to start. Both hold for the banks of every route (§ SB1 route, Quota). An incomplete answer (T181) and the SB1 route
(T183) add no config option; § Config options of the SB1 route names the existing ones that count there.

On the aggregator route, `transaction_id` is not stable: it may change when the list is fetched again
[V] (fact `enable_banking.pending_id_stable_on_booking`). A profile for that route should therefore
not name it in `stable_id_field` or `dedup_fields`; `entry_reference` is the documented stable id.

## Out of scope

Schedule (T064). T064 is a spec only; each follow-up task is tested and merged on its own:
- T065: Store: import data tables (`src/store/SPEC.md` §Import data, IM1 to IM7).
- T066: Config: fetch settings for ingest (the new fields of §Config options).
- T067: Ingest: due rule, fetch window and stored state (F1 to F6, F24, F26 to F28 and its part of F25).
- T068: Ingest: aggregator route and import of a stored response (F11, F17, F23, F29 to F36 and its part of
  F25), with the check of a stored `FetchState` and raw response.
- T069: Ingest: import run (F7 to F10, F12 to F16, F18 to F22, F37 and its part of F25): `runImport`, with
  attempts, the daily limit, pauses, expired consents, deleting old raw responses, crashes and overlapping runs.
- T070 to T075, T077, T078 and T082: Consent command, with stored sessions, consent ids and account links. The run gets
  these as input.
- T079 to T081: Import command: the composition root that reads config, facts and secrets, builds the routes and
  prints the outcomes; how an outside scheduler starts it. The function is specified in `src/import-command/SPEC.md` (T079)
  and built by T080; T081 specifies and builds its entry file and how it is started.
- Reading stored records in the push command, in place of the synthetic records file: T084 (`src/push-command/SPEC.md`
  §Source of the records).
- Reading the day up to which an account is imported, for the balance check: T088 (§Imported day), and how far its import
  has come: T105 (§Import progress). Not part of them: any other part of the fetch state for other modules, and a change to
  the state, its checks or the rules of an import.
- A bank on the SB1 route. T181 specifies the first part of what ingest needs for it, § Incomplete answer (PA1 to PA12, built by T182), and T183 the
  second, § SB1 route (SX1 to SX12, built by T184). `src/adapters/sb1/SPEC.md` § Out of scope has the order of the tasks in other modules.
- An event or alert for a failed run, an expiring consent or a stored event (alerts), and the balance check
  (`src/reconcile/SPEC.md` §Balance check, T085). An account whose import fails or stops for too long gets an alert by
  `src/alerts/SPEC.md` §Import that fails or stops (T103, built by T108). What this module offers for it is §Import progress.
- Fetching on demand outside the sync times, and fetches with the person present.
- Repairing a state after a wrong clock, and removing the data of accounts that are no longer configured.

Dedup and pending to booked (T004, T019, T024):
- Fetching, the schedule and storing raw responses (§Schedule), and the store's schema and encryption.
- Sending events anywhere (alerts) and mirroring transitions into Actual (actual-sync).
- Matching transfers between own accounts (`src/reconcile/SPEC.md` §Transfer matching, T086), refunds or reversals to
  their originals, and dedup across accounts.
- Currency conversion: amounts arrive in øre from the adapter.
- Re-keying stored records when `dedup_fields` change on a live instance (needs a migration task).
- Detecting a booked item whose dedup-field values changed. It gets a new key and is inserted as new;
  this is a known limitation.
- Validating date strings inside `fields` (the adapter's job) and shared date helpers for other
  modules (a future `src/core` dates task) (T019).
- Updating a stable-id pending record when only its description, dates or fields change: it keeps
  the stored values until booking, which copies the booked data (step 3.1, kept as approved, T019).
- Linking a suffixed record to the record that held its key, a review event for reused keys, and
  changing the step 3.2 re-key rule itself (T024).
- Bounding amount strings inside `fields`, and any business limit on transaction size (T024).

## Open questions

- Which source fields are stable enough for dedup per route [?] (T005; `src/adapters/sb1/SPEC.md` § Profiles, T179). The aggregator route has
  no default profile. The default profile of the SB1 route has day and amount, because no id and no text is known to be stable there; the user of
  the app checks by hand what is still unknown, before the first import on that route.
- Resolved [V] (fact `enable_banking.pending_id_stable_on_booking`, checked 2026-12-10): on the
  aggregator route, `entry_reference` stays the same from pending to booked, and is set on pending
  items, only when the bank keeps its id; otherwise pending items carry no `entry_reference`.
  `transaction_id` is not stable and can change between fetches. So `pending_has_stable_id` is a
  per-bank profile setting with `stable_id_field: "entry_reference"` when true. Which banks keep the
  id is per-instance config, not part of this repository.
- If a profile sets `pending_has_stable_id: true` but a pending item still arrives with a null
  `entry_reference`, it gets a `"p"` key and is not matched by tolerance (D10); its booked version is
  inserted as new and the pending record later vanishes [L]. This follows the aggregator's advice to
  leave pending items without an id out of matching.
- Whether pending items are returned regardless of the requested date range [?]: fact `enable_banking.pending_date_range`. This matters for the `window.from` rule in step 4.
- Whether the SB1 personal client returns all pending (reserved) items [?]: the status exists [V], and its transaction ids are not persistent [V]. Facts `sb1.personal_client.pending_transactions` and `sb1.personal_client.api.transaction_fields`.
- Whether some banks list a pending item and its booked version in the same response [?]. If so, the first import can insert both, and the pending one later vanishes.
- When two look-alike booked items differ only in description and one description is enriched later, their ordinals can swap, which emits `booked-changed` for both [L]. This is accepted.
- Settled in T023: `FetchedTransaction` and `FetchBatch` are defined in `src/core` (§Adapter output
  types) and re-exported here; their shapes did not change.
- Whether banks return booked items outside the requested date range [?]. Step 1a ignores them
  either way, so the answer doesn't change behaviour (T019).
- When `src/core` specifies dates, ingest's internal date helper is replaced by the core one; the
  behaviour in §Dates must stay the same [L] (T019).
- A pending item that arrives with a freed key (E21, E22) is treated as a new purchase. It could
  instead be an older version that the bank delivers again; in that case it vanishes on the next
  complete fetch that leaves it out [?] (T024).
- `MAX_INGEST_AMOUNT` relies on `Number.MAX_SAFE_INTEGER` being 2^53 − 1, as `src/core` money already
  does [L] (T024).
- Settled in T064 [U: decision, owner]: raw responses are kept for `ingest.fetch.raw_retention_days`, and the composition
  root is a separate command module, started often by an outside scheduler.
- What counts against the bank's daily limit [?] (fact `enable_banking.access_limit_unit`). One attempt is at least two
  requests. If every request counts, a bank may answer `rate-limited` before `maxPerDay` attempts are made; the pause
  then applies. `sync.max_fetches_per_day` can lower the number of attempts (T064).
- In which time zone a bank counts a day [?]. The run counts days in `sync.timezone` (T064).
- Resolved [V] (fact `enable_banking.rate_limit_pause`, checked 2026-12-22): the aggregator recommends a fixed wait after
  a rate limit, and the fact holds it in minutes. Whether a bank's limit has always reset by then is unknown [?]; if
  not, the account is paused again (T067).
- Resolved in part [V] (fact `enable_banking.background_history_depth`, checked 2026-12-22): how far back a fetch may go
  depends on the bank and on the time since the authorisation. The limit of a given bank is not published, and a too
  early start gives the error `WRONG_TRANSACTIONS_PERIOD`. If a stop lasts longer than the bank's history, each fetch
  may fail until someone acts; the outcome shows the error, and the window is not shortened silently (T064, T067).
- Whether a bank that limits its history to a number of days counts today as one of them [?]. `firstFetchDays` counts
  back from today, so a first fetch of exactly that number of days could be one day too early; a lower
  `ingest.fetch.first_fetch_days` avoids it (T067).
- The API reads `date_from` and `date_to` as UTC days [V] (fact `enable_banking.api.transactions_endpoint`), and the
  window uses local days. Just after local midnight, `to` can be one day ahead of UTC. Whether a bank refuses that is
  unknown [?]; the overlap covers the missing hours either way (T064).
- Settled in T070 [U: decision, owner]: a renewal links the new uids to the same account ids, and the run gets each bank's
  consent and links from `readBankConsent` (`src/consent-command/SPEC.md`), or from `readSb1Consent` for a bank on the SB1
  route (T183, T185). The run depends only on account ids (T064).
- Settled in T068 [U: decision, owner]: the route's method is named `fetchAccount`, because the approved boundary test
  (D18) refuses the text `fetch(` in every ingest source. That check stays as it is.
- Settled in T068 [U: decision, owner]: a response that arrives after a newer one was stored is kept but not imported
  (§Order of a run, step 6).
- An account whose stored state is not valid is not fetched until the state is repaired, and no tool for that exists
  yet. Only a bug or a damaged file should cause it [L] (T068).
- Settled in T069 [U: decision, owner]: a response that is left over is imported before old responses are deleted, and a
  failed import never stops the next fetch.
- While a stored record is not valid, no transactions of that account are imported. The window then grows with each
  fetch and can reach back further than the bank's history, so the fetch can start to fail [L]. The outcome of every run
  shows it, and no tool for repair exists yet (T069).

<a id="incomplete-answer"></a>

## Incomplete answer

Specified in T181, built by T182 (PA1 to PA12). It was built before the route for the SB1 adapter (§ SB1 route, T184), which is the first one that gives an
incomplete answer. Nothing changes for the aggregator route.

A bank can answer without an error and still leave items out, and its answer can hold items that nobody can read with certainty
(`src/adapters/sb1/SPEC.md` § Incomplete answers). What did arrive is then imported, but the days of the window do not count as imported, so the next fetch asks
for them again (before the first complete answer only as far as `firstFetchDays` goes back, see First import below). If they did count, the missing transactions
would be missing for good.

### How a route says it

`parseTransactions` of a `BankRoute` has one more member in its result, `incomplete` (§ Schedule, Routes):

- It lists why the answer does not count as complete, as kind names in an order that the route chooses. It never holds text from a bank, an id, an amount or a day.
- Absent or an empty list means that the answer is complete. The aggregator route never has it.
- The route finds this in the stored text alone. So a response that is imported days later, after a crash or by another run, gives the same.

`fetchAccount` does not change: an answer that arrived is `ok` there and is stored like any other, whether it is complete or not.

### What the import does with it

`importStored` handles an incomplete answer like a complete one (§Import of a stored response), except for this:

1. **No item vanishes.** The batch goes to `planImport` with `pendingComplete` false, also when the route says true.
2. **`importedTo` stays as it is**, also when it is null.
3. **The outcome** of the transactions is `imported` with the four counts and one more key, `incomplete`, with the reasons that the route gave, in its order.
   For a complete answer the outcome has no such key.

`pendingTransactions` becomes null as always: everything in the response has been imported, and reading it again would give nothing more. So the next run does not
try it again. The raw response stays until it is too old. The balance is not affected: it is saved, and `pendingBalance` becomes null.

An incomplete answer that cannot be imported (a parser error, an `IngestError`, a store error, a conflict) is `failed` like any other. Its pointer stays, and the
outcome does not say `incomplete`.

### What follows

- **Next window.** When `importedTo` is not null, `fetchWindow` counts from it, so the next fetch asks for the same first day again, up to its own day. The next
  complete answer moves `importedTo` to the end of its window. Items that are stored already are not stored again, because equal items of one day are numbered from 0 (§Keys): the
  complete answer adds only what was missing.
- **Look-alikes with different texts.** Items of one day with the same `dedup_fields` can still differ in another field, such as the description. They are numbered in the
  order of their fingerprints (§Keys). When an incomplete answer has only the later one in that order, that one gets the number 0. In the complete answer the number 0 is the
  other one: the stored record keeps the text it has and gets an event `booked-changed`, and number 1 is added. Both records then have the text of the same item. The
  number of records is right, and so is each amount when `amount` is one of the `dedup_fields`. This is step 2.1 of §Pending to booked, and T182 does not change it.
- **First import.** `importedTo` stays null, so each later fetch goes `firstFetchDays` back from its own day. On the same day that is the same window. On a later
  day it starts as many days later. The days that fall off at the beginning are then not asked for again, and can lack items [L]. When a fetch is
  more than `firstFetchDays` + 1 days after the one before it, the days between the two windows are not asked for at all (PX7). The user of the app can prevent both: while `importedTo` is
  null, a higher `ingest.fetch.first_fetch_days` asks for those days again. What it means for other modules is in "What it means for the readers" below.
- **A response left from an earlier run** (step 2 of §Order of a run) follows the same rules, and the reasons are in `retried`.
- **A late response** (step 6) is stored and never imported, whether it or the newer one is complete. An incomplete newer response does not move
  `importedTo`. So when `importedTo` is not null, the next fetch covers the days of both. While it is null, First import above holds: a fetch on a later day starts later.
- **Imported day.** `storedImportedTo` gives the end of the latest complete answer. Records of later days can be stored, and its readers already treat those days as not
  finished. It does not say how far back the records are complete: "What it means for the readers" below.
- **Import progress.** Before the first complete answer it stays `never-imported`, also when records are stored. Its form does not change.
- **Alert.** While every answer is incomplete the imported day stands still, and "import stopped" follows by the rules that exist (`src/alerts/SPEC.md` §Import that
  fails or stops): when that day is too far away; before the first complete answer, from the second day with an attempt on. The first complete answer ends it.
- **An answer that never becomes complete.** When `importedTo` is not null, the first day of the window does not move, so one item that can never be read, such as a
  purchase in a currency that the route does not take, keeps every later answer incomplete. Everything else is still imported at each fetch. But the alert stays, and
  the window grows until the bank refuses it or cuts the list. The app has no way out of that yet (§ Out of scope of an incomplete answer). While `importedTo` is
  null, the window does not grow, and such an item falls out of it once its day is more than `firstFetchDays` back.

The stored fetch state and the stored raw response keep their form, and nothing that is stored is rewritten.

**The promise of `FetchBatch.window`.** An incomplete batch does not hold every booked item of each covered day. The comment in `src/core/SPEC.md` § Adapter output
types has this exception, and T182 copies it into `src/core/types.ts`. The type itself does not change. Numbering equal items within a day still works, for the
reason above, as long as `amount` is one of the profile's `dedup_fields`. Without it, two purchases of one day with different amounts can have one key, and an
incomplete answer can then leave a wrong sum.

<a id="incomplete-readers"></a>

### What it means for the readers

Other modules get the imported day, the balances and the records, and nothing tells them that an answer was not complete. For the days after the imported day that does no
harm. Two other cases make approved rules give a wrong result. T182 changes no code for them; each rule now says it at its own place, with the mark T182.

**1. Days before the first complete window.** The *first complete window* is that of the first complete answer. It starts `firstFetchDays` before the day of its fetch. From
that first day up to the imported day the records are complete, except that more items of the imported day itself can still come. Before that first day, the store can hold
records of an earlier, incomplete answer: those days can lack items, and some may never have been asked for. The earliest stored record can lie there, so it does not show from which day the records are complete. There are no such days when
the first complete answer comes on the same day as the first attempt. The user of the app can work out the first day: `pnpm finance:check --show-imports` shows an
imported day as soon as the first complete answer is imported, and the window starts `ingest.fetch.first_fetch_days` before that day.

**2. A balance of an incomplete answer.** The balance itself is right, but the answer beside it can lack items that the balance includes. Such an item gets the number of the
later response that brings it, so by its number it seems to come after the balance.

| Rule that is affected | Effect | What holds |
|---|---|---|
| `src/reconcile/SPEC.md` §Which balances are used, rules 2 and 4: the first used balance | Once a complete answer has set `importedTo`, the balances of the earlier incomplete answers are used too, unless rule 4 or the config leaves them out. When the first used balance is one of them, each missing item that comes later is a gap that stays: a false `mismatch`, and its alert. A change on a day that was never asked for does the same | The rules stay. The user of the app sets `accounts[].balance_check_from` to a day whose last answer was complete. The check then starts from a balance whose items are all stored |
| the same rules: a later balance | A later answer on the imported day can be incomplete, and its balance replaces the earlier one of that day. The gap is `unconfirmed`, and the next complete answer solves it | Nothing to do. The balance of a later day is used only from the next complete answer on, and that answer brings the missing items too |
| `src/push-command/SPEC.md` §What is compared and §Result | The older of the two balances can be one of case 2. A difference of the newest one is then `mismatch` one import too early, instead of `unconfirmed`. And with `accounts[].actual.start_date` in the days of case 1, items that are missing there are missing in Actual too: the same difference at every push | The same `balance_check_from`, and a `start_date` that is not before the first complete window |
| `src/loan-command/SPEC.md` § Reading for `payments`, step 4.3, which `year-end` uses too; `src/loans/SPEC.md` § How the stored records reach these functions | The covered days start at the earliest booked record, which can lie in the days of case 1. A payment that was made there can be called missing, a total can lack it, and a year can lack ` (in part)` or the gap `not-covered` | A known limit: the user of the app looks the payment up at the bank. No setting takes these days out; the follow-up spec task in § Out of scope of an incomplete answer would |
| `src/planner-baseline/SPEC.md` § Months that count, condition 2 | A month in the days of case 1 can count as whole although items are missing, so its amounts can be wrong | `planner_baseline.from` is by its definition the first day from which the records are complete. The user of the app sets it no earlier than the first complete window of each on-budget account |
| `src/check-command/SPEC.md` §Output, Imports: `never imported` | Records can be stored for such an account | The line means that no complete answer was imported yet. Its text stays |

Matching transfers does not use the imported day. While one side is missing, the other is handled as when a bank lists a side late (`src/reconcile/SPEC.md` §Transfer
matching). Nothing of a match is stored, so a later search is right once both sides are there. In the days of case 1 a side can be missing for good.

### Acceptance criteria of an incomplete answer

The tests use a stand-in for a route and a real store in a temporary directory. "Incomplete" means that the route gives at least one reason.

- [ ] PA1 **Types.** `incomplete` is an optional `readonly string[]` in the result of `BankRoute.parseTransactions` and in the kind `imported` of `ImportOutcome`.
      `createEnableBankingRoute` still gives exactly the keys `batch` and `leftOut`, and the outcome of a complete answer has exactly the keys it had. `index.ts` exports
      no new name.
- [ ] PA2 **Import.** After `importStored` of an incomplete answer, the records equal `applyPlan` of the earlier records and the plan of the batch with
      `pendingComplete` false; the events are those of that plan, each with `today`; the balance is saved; both pointers are null; `importedTo` and every other field
      of the state are unchanged; the raw response is still stored. The outcome has the four counts and the reasons in the order of the route. All of it is one commit.
- [ ] PA3 **Nothing vanishes.** A stored pending record inside the window that matches no item of an incomplete batch stays `pending` without an event
      `pending-vanished`, also when the batch has `pendingComplete` true. With the same batch, `pendingComplete` true and no reason, it becomes `vanished`.
- [ ] PA4 **Empty list.** With `incomplete` `[]` the import does the same as without the key: `importedTo` moves, `pendingComplete` counts, and the outcome has no
      key `incomplete`.
- [ ] PA5 **First import.** With `importedTo` null an incomplete answer leaves it null: `storedImportedTo` gives null, and `storedImportProgress` gives `never-imported` with
      the day of the attempt. A complete answer after it gives `imported` with its `window.to`.
- [ ] PA6 **Failures.** An incomplete answer whose plan gives an `IngestError`, whose batch is for another account, or whose commit fails with `storage` or with three
      conflicts, has the same outcome and leaves the same stored data as without the reasons: `failed`, no key `incomplete`, and the pointer stays. After one
      conflict it is imported as in PA2.
- [ ] PA7 **Leftover.** When the process ends between the raw commit and the import of an incomplete answer, the next run imports it without a request: `retried` has
      the reasons, `importedTo` stays, and the pointer is null. In the run after that, `retried` is null. This is also tested with a stored window that ends after
      `importedTo` (PX8, the second crash), because only there would a day that moves be seen.
- [ ] PA8 **Next window.** The clock is not put back here. In a run, the fetch after an incomplete answer has the same `from` as the one before it when `importedTo` is
      not null, also after several of them on different days, and `to` is its own day. When `importedTo` is null, `from` is `firstFetchDays` before the day of the fetch.
- [ ] PA9 **Complete after incomplete.** A complete answer with the items of the incomplete ones and more adds only the missing ones and moves `importedTo` to its
      `window.to`, also with look-alikes on one day (PX4). An item is missing when its `bookedKey` is not stored; look-alikes with different texts follow the rule of
      that name in "What follows". The balance of each response is saved for its own day.
- [ ] PA10 **Late response.** A late incomplete response is stored and not imported. When the newer response was incomplete and the late one is complete, the late one is
      not imported either, and `importedTo` stays. When it is not null, the next fetch covers the days of both; when it is null, the next fetch has the `from` of PA8.
- [ ] PA11 **Secrecy.** With markers in the amounts, texts, ids and raw response of an incomplete answer, no outcome holds one. Of the parser's result only the
      reasons and `leftOut` are in the outcome, beside the counts of the plan.
- [ ] PA12 **Examples and invariants.** PX1 to PX8 pass as tests, property tests check the invariants below, and every fixture carries `"_synthetic": true`. The
      comment on `FetchBatch.window` in `src/core/types.ts` is that of `src/core/SPEC.md`, and nothing else in that file changes.

**Approved tests that change: none.** The new key is optional, and no present route gives it. This was looked up for each use of the types:

| Where | Why it stays right |
|---|---|
| `src/ingest/route.test.ts` (keys of the parse result), `import-stored.*.test.ts`, `import-run.*.test.ts` (whole outcomes) | their routes give no reasons, so both results have the keys they had |
| `src/ingest/dedup.boundaries.test.ts`, `dedup.amounts.test.ts`, `imported-day.test.ts` (lists of exports) | no new name |
| `src/import-command/output.test.ts` and `src/import-command/output.ts` | they compile unchanged. In T182 the line of an account does not show `incomplete`, and no route that the command makes gives it; T186 changes both, by § Banks on the SB1 route of `src/import-command/SPEC.md` |
| `src/alerts`, `src/check-command`, `src/reconcile`, `src/push-command`, `src/loan-command`, `src/loans`, `src/planner-baseline` | neither their code nor the form of what they read changes, and no test there has an incomplete answer. That is about the tests only: after an incomplete answer some of their rules can give a wrong result, and "What it means for the readers" names each one |

The helpers `fakePages`, `fakeBatch` and `fakeRoute` in `tests/helpers/import-stored.ts`, and those in `tests/helpers/import-run.ts`, may take reasons as an option.
Without the option they do what they do now.

**Approved text that changes** (done in T181, with the mark T182): the comments on `parseTransactions`, `ImportOutcome`, `importedTo` and `StoredImportProgress` in § Schedule; a
sentence or two in §Which dates, §Imported day, §Import progress, step 6 of §Order of a run, §Import of a stored response and before F23; four invariants (the one on
crashes, the one on `importedTo`, and those on the records and on `storedImportedTo` after `importStored`); `ingest.fetch.first_fetch_days` in § Config options; the comment on
`FetchBatch.window` in `src/core/SPEC.md`; and a rule in `src/alerts/SPEC.md` §Import that fails or stops. T182 copies the comments into `src/ingest/types.ts`.
Notes that change no behaviour are at each rule in the table of "What it means for the readers", and at `ingest.fetch.first_fetch_days` in `src/config/SPEC.md` § Config options.

### Invariants of an incomplete answer

- For any sequence of answers, each stored and then imported: `importedTo` is the latest `window.to` of the complete ones, or null when there is none.
- An incomplete answer never gives an event `pending-vanished`.
- For any set of booked items inside a window, and any sequence of incomplete answers that each hold some of them, followed by a complete one with all of them: the
  stored booked records have the same `bookedKey`s, each with the same amount, as after the complete answer alone. Both start from an empty store. This holds with
  `amount` in `dedup_fields`. No other field of the records is compared, because a record keeps the text of its first import ("Look-alikes with different texts").
- When the same incomplete answer is imported twice on one day, as two responses, the second import has inserted, updated and events 0 and changes no record.
- For any sequence of complete answers, the stored data and the outcomes are those from before T182.

### Synthetic examples of an incomplete answer

The setup is that of the examples of `importStored` and `runImport` (§ Synthetic examples, Schedule), with a stand-in route that gives the reasons named here. "After I1" has
"COFFEE 1" of 03-09 stored and `importedTo` 2026-03-10.

| # | Before, and what is stored or answered | Expected |
|---|---|---|
| PX1 incomplete | after I1; response 2 of 03-11, window 02-28 to 03-11, "COFFEE 1" and booked 03-11 −9900 "BOOKS 1", leftOut 1, reasons `["skipped"]`, balance 87000 | `{ kind: "imported", inserted: 1, updated: 0, events: 0, leftOut: 1, incomplete: ["skipped"] }`; `saved`; balance 87000 for 03-11; `importedTo` 2026-03-10; both pointers null |
| PX2 nothing left | after PX1, no new response | `none`, `none`; the revision is unchanged |
| PX3 complete again | after PX1; response 3 of 03-12, window 02-28 to 03-12, the two items of PX1 and booked 03-11 −3000 "SHOP 1", no reasons | inserted 1, updated 0, events 0, leftOut 0 and no key `incomplete`; three records; `importedTo` 2026-03-12 |
| PX4 look-alikes | after I1; response 2 of 03-11 with booked 03-11 −4500 "COFFEE 1" once, reasons `["row-limit"]`; then response 3 of 03-12 with it twice, no reasons; both also with the item of I1 | inserted 1; then inserted 1; two records of 03-11, with the ordinals 0 and 1 |
| PX5 first import | the shared state of I1, reasons `["errors"]` | inserted 1, `incomplete` `["errors"]`; `importedTo` null; progress `{ kind: "never-imported", lastTried: "2026-03-10", triedOnOtherDay: false }` |
| PX6 windows | X1; then the route answers with reasons at 03-11 06:05 and at 03-12 06:05, and without at 03-13 06:05 | all three fetches ask for 02-28 to their own day; `importedTo` stays 2026-03-10 until the third is imported, and is then 2026-03-13 |
| PX7 first windows | empty store; the route answers with reasons at 03-10 06:05 and 16:00 | windows from 2025-12-10 for both; the fetch of 03-11 06:05 starts at 2025-12-11. With `firstFetchDays` 1 and answers with reasons at 03-10 06:05 and 03-13 06:05, the windows are 03-09 to 03-10 and 03-12 to 03-13: no fetch asks for 03-11, and `importedTo` is null |
| PX8 crash | as X5, where the response of 16:00 also has the reasons `["errors", "skipped"]` | at 16:15 `retried` has inserted 1 and `incomplete` `["errors", "skipped"]`, balance `saved`, fetch `not-due`; `importedTo` 2026-03-10; at 16:30 `retried` is null. A second crash, on its own: the same, but the run that ends is that of 03-11 06:05, so the window is 02-28 to 03-11. At 03-11 06:20 `retried` and the fetch are as above, the balance is that of 03-11, and `importedTo` is still 2026-03-10 (without the reasons 2026-03-11); at 06:35 `retried` is null |

### Out of scope of an incomplete answer

- Showing `incomplete` in the line of the import command, and whether it gives exit code 2: `src/import-command/SPEC.md` § Banks on the SB1 route (specified in T185, built by T186).
- The first route that gives an incomplete answer: § SB1 route, specified in T183 and built by T184.
- Follow-up task: Ingest: an answer that never becomes complete (spec). How the user of the app can accept an item that can never be read, so that the imported day moves
  on. It has to say what is accepted, for how long, and how the missing amount stays visible. Recommended: after the first imports show whether it happens [U].
- Follow-up task: Ingest: the first day from which the records are complete (spec). The store would keep the first day of the first complete window. The loan command and the
  planner's baseline could then leave out the days before it, and the balance check the balances before the first complete answer, without a setting ("What it means for the
  readers"). It adds a field to the stored fetch state, so the user of the app decides on it. Recommended: when a first import stays incomplete for more than one day [U].
- Asking for the missing items alone, dividing a window, or fetching again in the same run.
- A field in the stored fetch state for the reasons, or for the time since the last complete answer.

### Open questions of an incomplete answer

- How often an answer will be incomplete on the SB1 route [?]: `src/adapters/sb1/SPEC.md` § Open questions of fetching and § Open questions of parsing. If ordinary answers always carry
  errors, the imported day never moves, and the follow-up task above comes first.
- How often the days before the first complete window matter [?]. Their effects are in "What it means for the readers"; the follow-up spec task on the first day from which the
  records are complete would settle them, with a new field in the stored state. Recommended: not now, because the first complete answer probably comes on the first day [U].

<a id="sb1-route"></a>

## SB1 route

Specified in T183, from the design that T181 left; built by T184 (SX1 to SX12). It is the first route that gives an incomplete answer. The import command
is the only one that makes this route (`src/import-command/SPEC.md` § Banks on the SB1 route, specified in T185, built by T186).

`createSb1Route` makes the `BankRoute` of one bank with the adapter `sb1`, from the reader and
the parsers of `src/adapters/sb1/SPEC.md`. The rules of the run (§ Schedule) do not change, and the decisions of ADR 0019 and ADR 0024 hold as they are.

### Types of the SB1 route

```ts
import type { AccountLink, Sb1ParseRules, Sb1Reader, Sb1TransportError } from "../adapters/sb1/index.js";

/** An access token. It is behind a function, so that printing the object does not show it. */
export type Sb1RouteAccess = {
  readonly accessToken: () => string;
  readonly accessTokenUntil: Date;
  /** The consent after the refresh; its `id` can differ from the one that was passed in. */
  readonly consent: { readonly id: string };
};

/** Why there is no access token. No variant holds a token, an id or a text from the bank. */
export type Sb1RouteAccessError =
  | { readonly kind: "no-consent" | "consent-expired" | "busy" | "conflict" | "not-saved" | "storage" | "stored-invalid" }
  | { readonly kind: "refresh-failed"; readonly cause: Sb1TransportError };

/** `ingest.fetch.overlap_days` is too low for this bank; `needed` is the lowest value that is accepted. */
export type Sb1RouteError = { readonly kind: "overlap-too-short"; readonly needed: number };

/** The route of one bank on the SB1 route, for one run. `RangeError` for wiring errors. Sends nothing itself. */
export function createSb1Route(input: {
  readonly reader: Pick<Sb1Reader, "fetchAccount">;
  /** Gets a new access token for the consent with this id. Every call can cost a refresh. */
  readonly access: (consentId: string) => Promise<MoneyResult<Sb1RouteAccess, Sb1RouteAccessError>>;
  readonly now: () => Date;
  /** The id of the consent that the links belong to, the same as in `ImportBank.consent`; null without a consent. */
  readonly consentId: string | null;
  /** The effective profile, from the adapter's `checkBank`. */
  readonly profile: BankProfile;
  readonly ingest: IngestConfig;
  readonly links: readonly AccountLink[];
  readonly parseRules: Sb1ParseRules;
  /** Config `ingest.fetch.overlap_days`, the same as in `ImportRunInput.window`. */
  readonly overlapDays: number;
}): MoneyResult<BankRoute, Sb1RouteError>;
```

- The two types of the access fit `Sb1Access` and `Sb1AccessError` of `src/consent-command/SPEC.md` § Functions for a run. Ingest never imports that module, so it
  declares them itself. The import command passes in a function that calls `refreshSb1Access` with its own dependencies, the bank and the id.
- In this section `AccountLink` is that of the SB1 adapter, with an `accountKey`. The links of `readSb1Consent` fit it as they are.
- **Wiring errors.** `createSb1Route` throws `RangeError` when two links have the same account id or the same account key, since one account would then be imported
  twice, and when `overlapDays` is not a safe integer or is below 0. The message holds no value.
- `rules` is `ingestRules(profile, ingest)`.
- The route keeps the access token, the id of the consent, the reason why it stopped and one number for each account (§ Numbers of other accounts, T203) in memory, for one run. It is made anew for each run, and its
  `fetchAccount` is called for one account at a time, as the run does.

<a id="sb1-overlap"></a>

### Overlap

On this route a booked item has the day on which it was performed, not the day on which the bank booked it (`src/adapters/sb1/SPEC.md` § The day of a transaction). An
item that is performed on one day and booked *k* days later is seen as booked only when a window still covers the first day. The last complete fetch without it was at
most *k* days after that day, so the next window is certain to cover it when `overlapDays` is at least *k*.

How long a purchase takes is unknown [?]. But the user of the app has already set how long a booking may take after the pending item: `rules.matchWindowDays`, from
`profiles.<id>.pending_match.window_days` or `ingest.pending_match_window_days`. With a shorter overlap, bookings that this setting allows would be left out for good. (To match
the two versions of an item, this route often needs less, because the booked item can keep the day of the pending one. Here the setting counts as what the user of the app
says about the time.) So:

- `needed` is the higher of 1 and `rules.matchWindowDays`. The 1 covers a first or last day of a window that the bank leaves out [?].
- `overlapDays` below `needed` gives `overlap-too-short` instead of a route. The caller then does not import this bank and says why; other banks go on. A response left from
  an earlier run waits too. Nothing is lost by the wait: once the setting is right, the first run imports what was left before it deletes old responses (§Order of a run, steps 2
  and 3), and when `importedTo` is not null its window goes back to that day and further. While it is null, § Incomplete answer, First import, holds.
- At least `ingest.pending_stale_after_days` is advised, as for the other route, and more when the check by hand shows that purchases take longer. The route does
  not check that.

<a id="sb1-access"></a>

### Fetching an account

`fetchAccount(accountId, window)` does this. "Both parts" are `transactions` and `balances`.

1. **Nothing to ask.** The first that applies: no link for the account: both parts are `failed` with `invalid-response`, as on the aggregator route; the route has stopped
   (below): both parts have the remembered error; `consentId` is null: both parts are `consent-expired`. No token is asked for and nothing is sent.
2. **Access token.** The one that the route holds is used while `now()` is before its `accessTokenUntil`. Without one, or when it has ended (an invalid `Date` and a
   `now()` that throws count as ended), `access` is called once with the id of the consent. A token that was just received is used without this check. From then on
   the id is the one in the result. An `accessToken()` that throws counts as an `access` that throws.
3. **Request.** `reader.fetchAccount` is called with the token, the link, the window and `othersMost`, the longest answer for another account (§ Numbers of other accounts, T203).
4. **When the bank refuses the token**, the route forgets it.
   - `access-refused` for the transactions: `access` is called once more, and with the new token `reader.fetchAccount` is called once more. That second answer
     counts. When it is `access-refused` for the transactions too, both parts are `failed` with `access-refused`, and the route forgets this token as well and stops. The
     refusals are counted for each account: when the token is refused for a later account, that account gets a second try of its own.
   - `access-refused` for the balance only, in the first or in the second answer, for example because the token ended between the two requests: the result of the transactions
     is kept, and the balance is `failed` with `access-refused`. Nothing is asked for again, because that would send the request for the transactions twice. The route does not
     stop because of it, and the next account gets a new token.
   - `access-refused` for the extra request only (`requests.stoppedBy`): both parts are kept, nothing is asked for again, and the next account gets a new token (§ Numbers of other accounts, T203).
5. **Result.** `transactions` is `{ window, pages }` and `balances` is the body, as the reader gave them, or the errors of the two tables below. The account id in the
   answer of the reader is left out.

So a token is asked for only when a request is about to be sent: not when the route is made, not for a leftover, and not for an account that is not due. One
token serves all accounts of the bank until it ends. A run in which no account of the bank is due costs no refresh. The refresh is a request to the bank too. It comes after
the attempt is saved, because the run saves that before it calls `fetchAccount` (ADR 0019).

**Stopped.** After an error of `access`, after a second refusal and after a rate limit, also one of the extra request (T203), the route asks for no token and sends no request for the rest of the run. Each
later account of the bank that has a link gets the same error for both parts (step 1 has the order); after a rate limit the run therefore pauses each of them too. Trying again would only cost another refresh, or
another request against a limit that is reached. What arrived beside the error is kept: a balance next to transactions that are `rate-limited` is stored.

**Errors of `access`.** Each stops the route:

| Error | Both parts | New login | Tried again |
|---|---|---|---|
| `no-consent`, `consent-expired` | `consent-expired` | yes: `give <bank>` | after the login |
| `busy` | `failed`, `access-busy` | no | at the next sync time |
| `conflict` | `failed`, `access-conflict` | no: the stored access was changed after the command had read it, by a login, by a refresh of another process that gave a new id, or by a `revoke` during the request; so the links may be of the earlier consent | at the next sync time, with what is stored then |
| `not-saved` | `failed`, `access-not-saved` | not known yet | at the next sync time |
| `storage` | `failed`, `access-storage` | no | at the next sync time |
| `stored-invalid` | `failed`, `access-stored-invalid` | yes, after `revoke --forget` | after the login: until then `readSb1Consent` gives no consent |
| `refresh-failed` with the cause `rate-limited` | `rate-limited` with the `retryAfterSeconds` of the cause | not known yet | when the pause has ended and a sync time has passed |
| `refresh-failed` with another cause | `failed`, `access-refresh-failed` | not known yet; only a later `consent-expired` means yes | at the next sync time |
| `access` rejects or throws | `failed`, `unexpected`; the error is not looked at | no | at the next sync time |

**Errors of the reader** (`Sb1ReadError`), for each part on its own. The error of the extra request belongs to no part; its table is in § Numbers of other accounts (T203):

| Error | Part | New login | Route |
|---|---|---|---|
| `access-refused` | as in step 4 | not known: the refresh worked, so the access may well be valid | stops after the second refusal |
| `rate-limited` | `rate-limited` with its `retryAfterSeconds` | no | stops; when both parts are limited, the error of the transactions is remembered |
| `network`, `server-error`, `client-error`, `invalid-response`, `invalid-window`, `invalid-link` | `failed` with the kind as code, and no other field of the error | no; for `client-error` see the next row | goes on |
| `account-not-listed` | `failed`, `account-not-listed` | not known: the list can have errors, or the account has another key now [?] (fact `sb1.personal_client.api.account_id_stable`), and the transactions then give `client-error` [L]. When it stays so, `give <bank>` links the account again | goes on |
| the reader rejects or throws | both parts `failed`, `unexpected`; the error is not looked at | no | goes on |

Each of these is tried again at the next sync time, and `rate-limited` only when its pause has ended too.

**"At the next sync time".** The run saves the attempt before it calls the route. So an account that got an error is due again at the next sync time and not at the next
start of the command, as after every other error (§Order of a run, step 6). That holds for `busy` too: a run that overlaps with one that refreshes can cost some
accounts one sync time [U: accepted]. The next window covers the days when `importedTo` is not null (§ Incomplete answer, First import, has the other case).

### The consent id

`ImportBank.consent` is what the import command read before the run, and the run keeps it to the end. A refresh can give the consent a new id, when its end becomes
later. The route uses the new id in its next call of `access`; the run does not learn it. That is safe:

- **`expiredConsent` is stored only after `consent-expired`**, and with a consent this route gives that only when `access` said `no-consent` or `consent-expired`. The access was
  then given up, refused by the bank, or has reached the end that the app counts. The same id never becomes valid again: a login always gives a new one, and so does a
  refresh that moves the end (`src/consent-command/SPEC.md` § Reading for a run and for the alerts). So a stored `expiredConsent` never blocks a valid access, as long as
  `access` says these two only of an access that has ended. The last point below has the two rare cases in which it can be wrong.
- **A refused access token is not `consent-expired`.** As `consent-expired` it would block every later run until a new login, although the refresh worked. As `failed` it is
  tried again at the next sync time.
- When the id changed during the run and `access` then says `consent-expired`, the run stores the id it started with, which blocks nothing. The next run reads the new
  id with the end that the consent command saved at the refusal, and `decideFetch` stops there. If that could not be saved, the refresh is tried and refused once more.
- When the end that the run read passes while the run goes on, the later accounts are `skipped`, `consent-expired`, without an attempt, also when a refresh has moved the
  end. Nothing is stored for them, and the next run reads the new end and catches up.
- **Two rare cases** in which `access` says `consent-expired` of an access that still works: the clock jumps past the counted end between the check of the run and the refresh, and is
  put right later; or a refresh is held up until its claim has run out, another process refreshes, the bank refuses the older token, and just then the newest document cannot be
  judged (`src/consent-command/SPEC.md` § Getting an access token, step 5). The route cannot tell. The bank is then skipped as `consent-expired` until a login with `give`, which
  always gives a new id. The next windows cover the days in between as after every other stop [U: accepted].

<a id="sb1-quota"></a>

### Quota

The API allows a number of requests an hour for each of its APIs [L] (fact `sb1.personal_client.api.request_limits`). The fact names no limit a day. In one round each of
the *n* accounts of the bank is fetched once. With *r* = `adapters.sb1.max_retries` it sends (`src/adapters/sb1/SPEC.md` § Requests and answers, Number of requests):

| Round | Transactions API | Accounts API |
|---|---|---|
| without a fault | at most 2 × *n* | *n* |
| at most, when no token is refused | *n* × (*r* + 1); 2 × *n* when *r* is 0 | *n* × (*r* + 1) |
| at most, when tokens are refused | *n* × 2 × (*r* + 1); 3 × *n* when *r* is 0 | *n* × (*r* + 1) |

The reader can send one extra request for the transactions of an account, for a longer period, in place of a retry that was not needed (`src/adapters/sb1/SPEC.md` § Cut lists, Requests, which
also has the reason for each number). The table also holds when the route passes the numbers of other accounts (§ Numbers of other accounts, Quota with the numbers; T203).

- **Fetches a day.** `ImportRunInput.factMaxPerDay` and `configMaxPerDay` hold for this route too: one limit for all banks, from the fact
  `enable_banking.background_fetches_per_day` and from `sync.max_fetches_per_day`. The quota of this route allows more, and the lower of the two counts. A higher limit for this
  route alone would change nothing: an account is fetched at most once for each sync time, and all banks share the sync times, of which there are at most as many as the limit.
- **Pause after a rate limit.** `retryAfterSeconds` when the bank gives it, else `ImportRunInput.rateLimitPauseMinutes`, from the fact `enable_banking.rate_limit_pause`, for this
  route too. That fact is about the aggregator, but its value is now longer than the hour that this quota counts. If it ever becomes shorter, an account can be
  limited once more and is paused again; nothing is lost.
- **Within an hour.** The quota is kept when the last row, times the number of rounds in any hour, is not above the number in the fact. With 5 accounts and `max_retries` 2 that row is
  30. Sync times at least an hour apart give each round the whole quota [U: advice]. The code does not check this, because the fact is a text with the label [L]. If the
  quota is used up all the same, the first 429 stops the route for that run, also when it answers the extra request (T203).
- The Accounts API also gets the requests of `give` for the list of accounts. Whether the quota is counted for each client is not stated [?]. When several banks of the config use the same
  client, it is safest to take *n* as the accounts of all of them.
- Whether calls without the user are allowed at all is not stated [?] (same fact). The user of the app reads the agreement before the first use.

### What is stored, and what is shown

- The run stores the texts of the reader unchanged (`src/adapters/sb1/SPEC.md` § What is stored): the answer with the transactions, the days of its window and the two
  numbers that can show that its list is whole (§ What is stored for a cut list there; `others` counts items of another account of the bank, T203), and the three members of the balance. Beside them it stores the window and the day of the attempt.
- **Not stored** by the route or the run: the access token and the account key. The consent id is stored only as `expiredConsent`.
- An outcome, an error and a message hold kinds, codes, reasons and counts only: no token, account key, consent id, amount, or text from the bank or of a thrown error.
  The answer with the transactions can name other people; it is only in the sealed raw response, and what is read from it in the sealed records.

### Parsing on the SB1 route

- `parseTransactions(accountId, raw, rawRef)` is the adapter's `parseTransactions` with the profile and `parseRules`. `batch` is passed on. `leftOut` is the number of items in
  `skipped`, whatever their reason. `incomplete` has the reasons of the adapter (`errors`, `not-shown`, `skipped`) in its order, and is absent when there are none. What
  follows from it is in § Incomplete answer.
- `parseBalance` is the adapter's `parseBalance` with the profile.
- The error of both is the `kind` alone.
- Neither needs a link, a token or a consent, so a response from before a new login can still be imported.

<a id="sb1-others"></a>

### Numbers of other accounts

Specified in T203. The code task in § Out of scope of the SB1 route builds it (OM1 to OM10). Until then the route passes no `othersMost` and does not use `requests`, and what has the mark T203 elsewhere in
§ SB1 route does not hold yet.

The reader can show that a *close* list is whole when another account of the bank got a longer answer in the same run (`src/adapters/sb1/SPEC.md` § Cut lists, Assessment). Only the route sees all accounts
of a run, so it passes that number on. It also uses what the reader says about its extra request.

No signature in "Types of the SB1 route" changes, and `index.ts` exports no new name. The call of the reader becomes:

```ts
/** What the route passes in every call of the reader (T203). Internal; `othersMost` is always there. */
type RouteRequest = {
  readonly accessToken: string;
  readonly link: AccountLink;
  readonly window: { readonly from: IsoDate; readonly to: IsoDate };
  /** The highest number of items in one answer for another account of this bank in this run; null without one. */
  readonly othersMost: number | null;
};
```

#### Which number is passed

- **The number of an account** is the `requests.most` of its answer, which counts the longer period too. When a refused token leads to a second call for the account, the second answer counts, as it does
  for everything else. The first one has no list, so its `most` is null. When the route is asked for an account more than once, which a run never does, the account's highest number counts.
- **`othersMost`** is the highest number of the accounts other than the one that is asked for, and null when none of them has a number. 0 is a number too.
- **Never its own.** The number of an account is never passed for that account. Both calls of one account get the same `othersMost`.
- **No number** comes from an account that was not asked for, whose reader rejected or threw, or whose `most` is null (its transactions failed, or the answer had errors or no list).
- **Other errors do not matter.** The number counts also when the balance failed, and when `stoppedBy` has an error: `most` is then that of the first list.
- **For one run and one bank.** The numbers are in the memory of the route, which is made anew for each bank and each run. Nothing of an earlier run, of a leftover or of another bank is used.

#### The order of the accounts

Accounts are handled in the order of the config (§ Order of a run). So the first account of a bank never gets a number, and a later one gets only those of the accounts before it. This stays `not-shown`:

- a close list without older items, when no account before it had an answer with more items; so also that of the only account of a bank;
- a list that is not close and has no older items: no number of another account counts for it, whatever the order. It waits for the follow-up about dividing a window.

Such an account can stay so at every fetch, because the first day of its window does not move while `importedTo` is not null. **The order of a run does not change**, and the route does not repair this. The ways to do it in code:

| Way | Why not |
|---|---|
| Ask for the quiet account again at the end of the run | a second attempt, and more requests for the same days, against § Order of a run and § Quota |
| Keep its answer back until the other accounts have answered | the run stores an answer before anything else happens (§ Order of a run, step 6). When the process ends in between, the answer would be lost |
| Import it later with the numbers of the run | a stored answer is judged by its own text, so that a leftover gives the same (§ How a route says it) |
| Sort the accounts by the number of an earlier run | needs a new stored field |

What helps is the config: the user of the app puts the account with the most transactions first among the accounts of the bank in `accounts`. Stored data is found by account id, so moving an account in the list loses nothing.
The runbook gets this advice in a task of its own (§ Out of scope of the SB1 route).

#### The error of the extra request

`requests.stoppedBy`, of the answer that counts, is the error of the request for the longer period. That request comes last, after the first list and the balance. **Whatever the error is, both parts of this account stay as
they are**, and nothing is asked for again: the list is `not-shown` until a later fetch. The error is in no outcome. What it means for the next account:

| `stoppedBy` | Route | Next account | Why |
|---|---|---|---|
| `access-refused` | forgets the token and goes on | `access` is called first | The bank has refused this token. Sent again, it would cost a refused request and then the same refresh |
| `rate-limited` | stops (§ Fetching an account, Stopped) | `rate-limited` with the same `retryAfterSeconds` for both parts, without a call; the run then pauses it | The rule for every other 429 on this route. The next first list would be one more request against a limit that is reached |
| `network`, `server-error`, `invalid-response`, and any other kind | goes on | asked for with the same token | Its first list has retries of its own |
| null | goes on | the same | Nothing failed, or it says nothing about the next request (a `client-error`, or an answer with errors) |

- **The account itself is not paused** after `rate-limited`, because both its parts are as they arrived. It is due at the next sync time. When the limit still holds then, it gets a 429 of its own and is paused; nothing is lost [U: accepted].
- **The price of stopping**: the next account does not get its balance in this run, which it would have got beside a 429 of its own. The accounts after that one are not asked for in either case [U: accepted].
- **If the bank refused only the long period**, which nothing suggests [?]: with 429, every later account would be paused at each run. That is seen: each has `rate-limited` in its line, the exit code is 2, and the alert "import
  stopped" follows. With 401, each later account would cost one refresh of its own, which is within the bounds of § Quota.
- **More than one error that stops**: the transactions come first, then the balance, then the extra request. The reader sends no extra request after a 429 for one of the two parts.

#### Quota with the numbers

The table in § Quota holds: a number can only save the extra request. Examples with 5 accounts and `max_retries` 2, each as before / after the code task. Every list needs the longer period, unless the row says something else:

| Case | Transactions API | Accounts API | Calls of `access` |
|---|---|---|---|
| no fault; the lists of the last four are close and shorter than an answer for the first | 10 / 6 | 5 / 5 | 1 / 1 |
| the extra request of the first account gets 429, and so does every later request for transactions | 3 / 2 | 2 / 1 | 1 / 1 |
| the extra request of the first account gets 401, and the next token works | 11 / 10 | 5 / 5 | 2 / 2 |
| at most, when tokens are refused | 30 / 30 | 15 / 15 | 10 / 10 |

The list of accounts is not asked for more often. One account still costs at most 2 calls of `access` and the requests of § Quota, so the longest time after a stop signal does not change.

#### Leftovers, and what is stored and shown

- **A leftover** needs nothing from the run that imports it. `others` is in its text, put there by the reader at the time of the request, and the parser judges by that text alone. The parsers of the route never look at the
  numbers of the run. An answer that was stored with `others` null stays `not-shown`; only a new answer can be complete.
- **Stored**: no new field. The sealed raw response already has `others`, which can now be a number: a count of items of another account of the same bank, and nothing else of that account.
- **Shown**: no number and no `stoppedBy`. Neither is in an outcome, an error, a message, a line or the stored fetch state, and printing the route does not show them.

#### If the accounts do not have one limit

All this rests on the assumption A1 of the adapter: one limit for every request of a run for one bank, whatever the account [U]. If accounts had limits of their own, a cut list could count as complete because another account
got a longer answer. That can happen only to a close list (all items within three days in a row), because no other list is judged by `others`. Items could then be missing for good, and only the balance check or a comparison
by hand would show it.

#### Acceptance criteria of other accounts

The code task builds these. The tests are set up like those of SX1 to SX12. "Number" is `requests.most` of an answer of the stand-in.

- [ ] OM1 **Request.** Every call of the reader has exactly the keys `accessToken`, `link`, `window` and `othersMost`. OX1 gives the named values. An account never gets its own number, also when it is asked for again on the same
      route: after the numbers 100 for `acc-001` and 2 for `acc-002`, a second request for `acc-001` has `othersMost` 2.
- [ ] OM2 **What counts.** OX2 gives the named values. After a reader that rejects or throws, the next account gets the `othersMost` that it would have got without that account. A number counts beside each error of the balance
      and beside each `stoppedBy` after which the route goes on.
- [ ] OM3 **Second call.** OX3 gives the named values: both calls of an account have the same `othersMost`, and the number of the second answer counts for later accounts.
- [ ] OM4 **Extra request refused.** OX4 gives the named result and calls. When the answer with this `stoppedBy` is the second one of the account, both parts are kept too, nothing is asked for a third time, the route does not
      stop, and the next account gets a new token.
- [ ] OM5 **Extra request limited.** OX5 gives the named outcomes, calls and `pausedUntil`. With `retryAfterSeconds` null, both parts of a later account are `rate-limited` with null. A later account without a link still gets
      `invalid-response`.
- [ ] OM6 **Other errors of it.** For each other kind of `Sb1ReadError` as `stoppedBy`, and for null, both parts are as they arrived, and the next account is asked for with the same token.
- [ ] OM7 **One run, one bank.** A new route passes null for its first account, whatever numbers earlier routes got. Two routes that are used in turns never pass each other's numbers.
- [ ] OM8 **Leftover.** For each text of OX6, `parseTransactions` gives the same on a new route, on one that has numbers, and on one that has stopped. In a run, a leftover with the second text of OX6 is imported as complete, without a
      call, and `importedTo` is then the last day of its window.
- [ ] OM9 **In the import command.** With the real reader and the fake bank of `src/import-command/SPEC.md` § Banks on the SB1 route, OX7 and OX8 give the named lines, requests, stored numbers and exit codes.
- [ ] OM10 **Secrecy, examples and invariants.** With the number 987654321 in each answer, and with each kind of error as `stoppedBy`, no error, outcome or stored fetch state holds that number, and neither does `JSON.stringify` or
      `util.inspect` (with `showHidden` and unlimited depth) of the route. No outcome of the account whose `stoppedBy` has the error names it. Every example passes as a test, property tests check the invariants below, and every fixture
      carries `"_synthetic": true`.

#### Invariants of other accounts

- For any order of calls and any answers, `othersMost` is the highest number that an earlier answer of the same route gave for another account, or null when there is none.
- For any answers, `stoppedBy` included, the reader never gets a token that the bank has refused, as long as each call of `access` gives another token.
- For any answers, `stoppedBy` included, one `fetchAccount` calls `access` at most twice and the reader at most twice, and neither after the route has stopped.
- With the real reader and parser, and a fake bank with one limit for all accounts: for any items, any order of the accounts, and any items that arrive or disappear between the requests, a list that counts as complete has every
  item of its window that the bank held when it gave that list.
- The same with a limit of its own for each account: a list that counts as complete and lacks such an item is close.

#### Synthetic examples of other accounts

The setup is that of § Synthetic examples of the SB1 route, with a third link, `acc-003` to `key-3`. Unless a row says something else, the accounts are asked for in the order of their ids, both parts arrive, and `stoppedBy` is null.
"Calls" are those of `access` / of the reader.

| # | Input | Expected |
|---|---|---|
| OX1 numbers | the numbers 3, 100 and 7 | `othersMost` null, 3 and 100 |
| OX2 what counts | (a) the numbers null, 0 and 5; (b) 4 beside a balance with `network`, then null because the transactions are `server-error`, then 1 | (a) null, null and 0; (b) null, 4 and 4 |
| OX3 second call | (a) `AT-1` is refused for the transactions of `acc-001`, and the answer to `AT-2` has the number 4; (b) `acc-001` has 100, `AT-1` is refused for the transactions of `acc-002`, and the answer to `AT-2` has 2 | (a) null and null for `acc-001`, then 4 for `acc-002`; (b) null, then 100 and 100 for `acc-002`, then 100 for `acc-003` |
| OX4 extra refused | `acc-001` has `stoppedBy` `access-refused` and the number 1 | both parts of `acc-001` as they arrived, calls 1 / 1; `acc-002` is asked for with `AT-2` and `othersMost` 1, calls 2 / 2 |
| OX5 extra limited | a run with `acc-001` and `acc-002`, both due at 03-10 06:05; the stored text of `acc-001` has one item, `longer` null and `others` null, and `stoppedBy` is `rate-limited` with 1800 seconds; then runs at 06:20 and 16:00, whose answers are complete | at 06:05 `acc-001`: `ok`, `ok`, `imported` with inserted 1 and `incomplete` `["not-shown"]`, balance `saved`, `pausedUntil` null; `acc-002`: `rate-limited` for both parts, and `pausedUntil` 30 minutes after the time of that result; calls 1 / 1. At 06:20 `acc-001` is `not-due` and `acc-002` `paused`, with no call. At 16:00 both are fetched |
| OX6 stored text | one item, `longer` null, and `others` null / 3 / 1 | `incomplete` `["not-shown"]` / no key `incomplete` / `["not-shown"]` |
| OX7 quiet account second | the setup of IX1 in `src/import-command/SPEC.md` without `bank-b`, at 06:05. The answer for the longer period of `acc-001` has 100 items. `acc-002` has one booked item of 2026-03-08, −20.00, and no older one, so its longer period has one item too | the lines of both accounts are complete, with inserted 1; the calls are the six SB1 calls of IX1, so no longer period for `acc-002`; its stored text has `longer` null and `others` 100; exit code 0 |
| OX8 quiet account first | the same, with `acc-002` before `acc-001` in the config | the line of `acc-002` comes first and has ` incomplete not-shown` after `left out 0`; that of `acc-001` is complete; seven calls, with a longer period for both; the stored text of `acc-002` has `longer` 1 and `others` null, and that of `acc-001` `longer` 100 and `others` 1; exit code 2 |

#### Config options of other accounts

None is new, and none changes its form. The order of the entries in `accounts` gets a meaning that it did not have (The order of the accounts, above).

#### Approved text and tests that change for other accounts

The tests phase of the code task changes only these approved tests, helpers included:

| Test or helper | Change |
|---|---|
| `src/ingest/sb1-route.request.test.ts`, SX3 | the two lists of requests also have `othersMost`: null in the first test, and null and then 100 in the second. 100 is the number in every answer of the stand-in |
| `src/ingest/sb1-route.run.test.ts`, RX4 | the list of requests: `othersMost` null for `acc-001` and 100 for `acc-002` |
| `src/ingest/sb1-route.properties.test.ts` | the answers of the stand-in can also have a number and a `stoppedBy`, and the checks on refused tokens and on the stop count the extra request. No check gets weaker |
| `tests/helpers/sb1-route.ts`, `sb1-cut-lists.ts`, `sb1-reader.ts`, `import-command-sb1.ts` | new options only, such as the `requests` of an answer, and more accounts at the fake bank. Without them they do what they do now |

**These stay as they are** and have to pass:

- the other tests of the route: their answers have no `stoppedBy`, and they do not compare the whole request;
- the tests in `src/import-command`, in which at most one account of each SB1 bank has items: an empty list is whole without a number. The code of that module does not change either;
- `src/reconcile/sb1-route.*.test.ts`, whose bank has one account, and everything in `src/adapters/sb1`.

No import list and no fixture changes.

**Approved text that changes.** T203 has changed all of it but the runbook. The mark T203 is where a rule holds only from the code task on:

- in § SB1 route: what is in memory (Types of the SB1 route); steps 3 and 4, Stopped, and Errors of the reader (Fetching an account); § Quota; § What is stored, and what is shown; SX3, SX5, SX8; the second invariant;
- in `src/adapters/sb1/SPEC.md` § Cut lists: the quota, the types, what is out of scope with its notes, and the last open question;
- in `src/import-command/SPEC.md`: "Lists of transactions" in § One SB1 bank, and the first open question of the SB1 route;
- `src/ingest/CLAUDE.md`. The code task takes "not built yet" out of it;
- `docs/runbooks/sb1-personal-client.md`, § The first import: in a task of its own.

### Notes for the import command

T185 has decided on them: `src/import-command/SPEC.md` § Banks on the SB1 route holds where it says more or something else. These notes are no criteria of this section.

- It builds the route with `checkBank`, `createSb1Reader` and `createSb1Login` of the adapter, and `sb1ReaderOptions`, `sb1LoginOptions`, `readSb1Consent` and `refreshSb1Access` of the consent
  command. `consentId` and `ImportBank.consent` come from the same `readSb1Consent`. `parseRules` follows `src/adapters/sb1/SPEC.md` § Fact of the parser.
- `overlap-too-short` is a problem of the bank, like a setup error of `checkBank`: recommended is a line that names the settings, and `bank-problem` for the accounts.
- For a bank whose consent or secret cannot be read, or for which a fact of the login or of the reader is missing, it passes `consentId` null, no links, and null as `ImportBank.consent`. A
  leftover is then still imported, and nothing is sent: the route calls neither `access` nor the reader, so both can be functions that only reject.
- After `overlap-too-short` there is no route, so a leftover of that bank waits (§ Overlap).
- For the longest time after a stop signal: one account costs at most 2 calls of `access`, 2 × (*r* + 1) requests for transactions (3 when *r* is 0) and *r* + 1 for the balance (§ Quota).
- It has to show `incomplete` in the line of the account, for the leftover and for the import. Recommended: with exit code 2, because transactions can be missing.
- The column "New login" says for which codes a line can name `give`.

### Acceptance criteria of the SB1 route

Built by T184. The tests use a stand-in for the reader and for `access` that record their calls, a fake clock, the real parsers of the adapter, and for SX11 and SX12 `runImport` with a real
store in a temporary directory. All tokens, ids and answers are invented.

- [ ] SX1 **Wiring.** Two links with one account id or one account key, and an `overlapDays` of −1, 1.5 or `NaN`, throw `RangeError` with a message that holds none of the values. `index.ts` also
      exports the function `createSb1Route` and the types `Sb1RouteAccess`, `Sb1RouteAccessError` and `Sb1RouteError`, with the signatures in "Types of the SB1 route", and no other new name.
      The boundary test of D18 passes without a change to its source checks.
- [ ] SX2 **Overlap.** The cases of RX1 give a route or `overlap-too-short` with the named `needed`. A route has `rules` equal to `ingestRules(profile, ingest)`.
- [ ] SX3 **Request.** `fetchAccount` calls the reader once, with the token, the link of the account, the window and `othersMost` (OM1, T203), and gives exactly `{ window, pages }` and the body. The result holds neither the
      account id nor the account key. Without a link both parts are `failed` with `invalid-response`, and with `consentId` null `consent-expired`; neither `access` nor the reader is called.
- [ ] SX4 **When a token is asked for.** Making the route, `parseTransactions` and `parseBalance` never call `access`. Several accounts in a row share one call. At `accessTokenUntil` exactly and
      after it the next account gets a new token; one millisecond before it does not. An invalid `accessTokenUntil` and a `now()` that throws give a new token for each account. A token that
      has ended when it arrives is still used for the request that it was asked for.
- [ ] SX5 **Refused token.** Each case of RX2 gives the named result, with the named calls of `access` and of the reader, for the account and for the next one. OM4 has the refused extra request (T203).
- [ ] SX6 **Consent id.** The first call of `access` has `consentId`, and each later one the id of the access that was given last.
- [ ] SX7 **No access.** Each error of the table "Errors of `access`", and one that rejects or throws, gives the named error for both parts, for the first token and for the one after a refusal; an
      `accessToken()` that throws does the same as an `access` that throws. The reader is not called after it. For every later account that has a link both parts have the same error, without a call of
      `access` or of the reader; one without a link still gets `invalid-response`.
- [ ] SX8 **Errors of the reader.** Each `Sb1ReadError` gives the named error for its part, and the other part is kept. After `rate-limited` in one part or in both, later accounts get `rate-limited`
      with the remembered seconds for both parts, and nothing is called. After each error in a row "goes on", the next account is asked for with the same token. `fetchAccount` never rejects. OM5 and OM6 have the errors of the extra request (T203).
- [ ] SX9 **Parsing.** The answers of RX3 give the named results. `batch` equals the adapter's, an error is the kind alone, and the keys are `batch` and `leftOut`, with `incomplete` only when
      there is a reason. The same holds for an account without a link, with `consentId` null and after the route has stopped.
- [ ] SX10 **Secrecy.** With markers as access token, account key and consent id, in every text of an answer, and in an error that `access`, the reader or `now` throws: no error of `fetchAccount` or of
      the parsers, no message, and no `JSON.stringify` or `util.inspect` (with `showHidden` and unlimited depth) of the route holds one. Nothing is written to `console`.
- [ ] SX11 **Access in a run.** RX4 to RX7 and RX9 give the named outcomes and stored states. No outcome holds a token, an account key, a consent id or a marker from an answer, and no stored state and no
      stored raw response holds a token or an account key.
- [ ] SX12 **Answers in a run, examples and invariants.** RX8 gives the named outcomes and `importedTo`. Every example passes as a test, property tests check the invariants below, and every fixture
      carries `"_synthetic": true`.

**Approved tests that change.** The tests phase of T184 changes only these, titles and comments included:

| Test in `src/ingest` | Change |
|---|---|
| the lists of exported functions: D23 in `dedup.boundaries.test.ts` and D28 in `dedup.amounts.test.ts` | one name more, `createSb1Route`: eleven |
| the list of exported types: F42 in `imported-day.test.ts` | three names more: `Sb1RouteAccess`, `Sb1RouteAccessError` and `Sb1RouteError` |

From that task on, the list of F48 is read together with SX1: its ten functions and `createSb1Route`, and its types and the three of SX1. `import-progress.test.ts` (F48) and
`incomplete-answer.types.test.ts` (PA1) only point to these lists and stay as they are. The helpers in `tests/helpers` may take new options; without them they do what they do now.

### Invariants of the SB1 route

- For any answers, one `fetchAccount` calls `access` at most twice and the reader at most twice. After the route has stopped, it calls neither.
- The reader only ever gets a token that `access` gave to this route in this run, and never one that the bank has refused in it (also for the extra request, T203), as long as
  each call of `access` gives another token.
- For any answers, a part is `consent-expired` only when `consentId` is null or `access` said `no-consent` or `consent-expired`.
- For any sequence of runs, refreshes and logins in which a login and a refresh that moves the end give a new id, and in which `access` says `no-consent` and `consent-expired` only of an access
  that has ended: while the stored access is valid, a run that starts skips no account because of a stored `expiredConsent`.
- For any stored text that the adapter can parse, `parseTransactions` of the route has a non-empty `incomplete` exactly when the adapter's is not empty, and `leftOut` is the length of `skipped`.
- No access token and no account key is in an error, a message, an outcome or a stored state.

### Synthetic examples of the SB1 route

Every value is invented. The bank has the links `acc-001` to `key-1` and `acc-002` to `key-2`, the consent `c1`, the default profile of the adapter, `ingest.pending_match_window_days` 5 and
`overlapDays` 10. `access` gives `AT-1`, then `AT-2` and so on, each valid for 5 minutes, with the id `c1`. "Calls" are those of `access` / of the reader. A stored text of transactions is
`{"longer":100,"others":null,"lists":[{"as":"first","from":"<from>","to":"<to>","answer":{"transactions":[…]}}]}`, with the two days of the window that is stored with it, and with items in the form of `ITEM` in `src/adapters/sb1/SPEC.md` § Synthetic examples of parsing and profiles. For `runImport` the times, the
limits and the other rules are those of the examples in § Synthetic examples, Schedule. Each run gets a new route.

| # | Input | Expected |
|---|---|---|
| RX1 overlap | `overlapDays` 5 / 4 / 4 with `pending_match.window_days` 3 in the profile / 10 with 12 there / 0 with a match window of 0 / 1 with a match window of 0 | a route / `needed` 5 / a route / `needed` 12 / `needed` 1 / a route |
| RX2 refused | (a) `AT-1` refused for the transactions, `AT-2` accepted; (b) both refused; (c) `AT-1` refused for the balance only; (d) `AT-1` refused, then `access` gives `consent-expired`; (e) `AT-1` refused for the transactions, `AT-2` for the balance only; (f) with `AT-1` the transactions are `rate-limited` without a time, and the balance is refused | (a) the answer to `AT-2`, calls 2 / 2; the next account uses `AT-2`; (b) `failed`, `access-refused` for both parts, calls 2 / 2; the next account the same, with no call; (c) the transactions, and `failed`, `access-refused` for the balance, calls 1 / 1; the next account calls `access` first; (d) `consent-expired` for both parts, calls 2 / 1; the next account the same, with no call; (e) the transactions, and `failed`, `access-refused` for the balance, calls 2 / 2; the next account calls `access` first; (f) `rate-limited` with null for the transactions, and `failed`, `access-refused` for the balance, calls 1 / 1; the next account `rate-limited` with null for both parts, with no call |
| RX3 parsing | one item / the same with `"errors":["E"]` / `longer` 1 and one item / one item and one with the status `X` / `<html>` | `leftOut` 0 and no key `incomplete` / 0, `["errors"]` / 0, `["not-shown"]` / 1, `["skipped"]` / the error `invalid-response` |
| RX4 one refresh | both accounts due at 03-10 06:05, both answers complete; then a run at 06:20 | `ok`, `ok` for both, with one call of `access` in all; at 06:20 `not-due` for both and no call |
| RX5 login needed | both due at 03-10 06:05; `access` gives `consent-expired`; then a run at 16:00 with the consent `c2` and an `access` that works and gives the id `c2` | `acc-001`: `consent-expired` for both parts, and `expiredConsent` `c1`; `acc-002`: `skipped`, `consent-expired`, no attempt; at 16:00 both are fetched |
| RX6 refused twice | both due at 03-10 06:05; the bank refuses every token; then a run at 16:00 with the same `c1`, whose tokens it takes | `access-refused` for both parts of both accounts, with two calls of `access` in all; `expiredConsent` null for both; at 16:00 both are fetched |
| RX7 new id | both due; `AT-1` comes with the id `c2` and has ended when `acc-002` starts; `access` then gives `conflict` | the second call of `access` has `c2`; `acc-001`: `ok`, `ok`; `acc-002`: `access-conflict` for both parts; `expiredConsent` null for both |
| RX8 incomplete | `acc-001` after a complete first import at 03-10 06:05; at 03-11 06:05 an answer with one new readable item and one with the status `X`; at 03-12 06:05 a complete one | at 03-11 `imported` with inserted 1, `leftOut` 1 and `incomplete` `["skipped"]`, `importedTo` 2026-03-10; at 03-12 the window is 02-28 to 03-12, and `importedTo` is then 2026-03-12 |
| RX9 rate limit | both due at 03-10 06:05; for `acc-001` the transactions are `rate-limited` with 1800 seconds, and the balance arrives; then runs at 06:20 and 16:00, whose answers are complete | at 06:05 `acc-001`: `rate-limited`, `ok`, and the balance is `saved`; `acc-002`: `rate-limited` for both parts; one call of `access` and one of the reader in all; `pausedUntil` is 30 minutes after the answer for both; at 06:20 both are `paused`, with no call; at 16:00 both are fetched |

### Config options of the SB1 route

None is new. These existing ones count here; the values are synthetic.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `ingest.fetch.overlap_days` | integer 0–3650 | required in `ingest.fetch` | On this route at least 1 and at least the match window of the bank (§ Overlap). With a lower value the bank is not imported | `10` |
| `ingest.pending_match_window_days`, `profiles.<id>.pending_match.window_days` | integer ≥ 0 | as in § Config options | The most days that a booking may come after the purchase; on this route also the lowest overlap | `5` |
| `sync.max_fetches_per_day` | integer ≥ 1 | the fact `enable_banking.background_fetches_per_day` | One limit for the banks of every route (§ Quota) | `2` |
| `adapters.sb1.max_retries` | integer 0–10 | required in `adapters.sb1` | Counts in the quota (§ Quota) | `2` |

### Out of scope of the SB1 route

- The import command for banks on this route: `src/import-command/SPEC.md` § Banks on the SB1 route (specified in T185, built by T186).
- Follow-up task: Ingest: tell the SB1 reader how long the answers for other accounts were. It builds § Numbers of other accounts, OM1 to OM10, in `src/ingest/sb1-route.ts`. The tests of OM9 are in `src/import-command`, whose code does
  not change.
- Follow-up task: Docs: the order of the accounts in the SB1 runbook. After the code task: the account with the most transactions comes first among those of its bank in `accounts`; which accounts can still stay `not-shown`; and that a
  429 to the extra request pauses the later accounts.
- Changing the order of a run, asking for an account twice in one run, and keeping a number for a later run (§ Numbers of other accounts, The order of the accounts).
- The balance check, credit cards and the runbook: the follow-up tasks in `src/adapters/sb1/SPEC.md` § Out of scope.
- For the task of the balance check: what a first import that was not complete does to the check is settled in § Incomplete answer, What it means for the readers.
- A daily limit or a pause for each route, counting requests in the code, and waiting for the quota.
- Waiting for another process that refreshes, and getting a new token before the old one has ended.
- Telling the run a new consent id or end, so that it could go on past the end that it read.
- Asking for the list of accounts once for several accounts (`src/adapters/sb1/SPEC.md` § Out of scope of fetching).

### Open questions of the SB1 route

None holds up the code. Those about the bank are checked by hand by the user of the app, outside this repository; only the rule is reported.

- Whether automatic calls without the user are allowed [?] (fact `sb1.personal_client.api.request_limits`). To be settled before the first use.
- How long a purchase takes to be listed and booked [?] (`src/adapters/sb1/SPEC.md` § Open questions of parsing). When it is longer than the match window, both settings have to be higher.
- Whether a 429 has a `retry-after` header, and whether the token address has a quota of its own [?]. The rules hold in both cases.
- Whether all accounts of the bank have one limit for a list [U] (A1 in `src/adapters/sb1/SPEC.md` § Cut lists). If not, a close list can count as complete although it was cut (§ Numbers of other accounts). The comparison by
  hand that is asked for there can show it.
- Whether the bank answers the long period alone with 429 or 401 [?]. The rules hold, but a 429 would pause every later account at each run (§ Numbers of other accounts, The error of the extra request).
- Whether the quota is counted for each client [?] (same fact). Only the advice in § Quota depends on it.
- Whether an account that stays `account-not-listed` or gives `client-error` at every fetch should be told apart from a fault that passes [U]. The alert for an import that stops covers it.
