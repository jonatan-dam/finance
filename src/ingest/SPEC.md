# Ingest: specification

Status: Dedup and Pending to booked approved (T004 spec gate); T019 amendment (D20–D23, E16–E20,
marked "T019") draft, awaiting spec gate; not yet implemented. Schedule is still TBD.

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
import type { Money } from "../core/index.js";
import type { BankProfile, IngestConfig, IsoDate } from "../config/index.js";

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

/** Merges a bank profile (or the adapter's default profile) with the `ingest` config section. */
export function ingestRules(profile: BankProfile, ingest: IngestConfig): IngestRules;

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
  | { readonly kind: "invalid-date"; readonly source: "transaction" | "record" | "window" | "asOf"; readonly index: number | null };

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
   1. The booked key is already stored: this is a duplicate, and nothing is inserted. If the fingerprint
      differs from the record's `lastSeen`, emit `booked-changed`. The stored amount, dates and text stay
      as they are; only `lastSeen` is updated.
   2. Else, if the item has a stable id and an open record in the account has the same `stableId`:
      transition that record to `booked`. Amount and tolerance are not checked.
   3. Else, if `pendingHasStableId` is false: find candidates among open records. A candidate has the
      same sign as the item (negative, zero or positive), `|booked.amount − record.amount| ≤
      amountToleranceOre`, and `record.transactionDate ≤ booked.bookingDate ≤ record.transactionDate +
      matchWindowDays`. Pick the smallest amount difference, then the earliest `transactionDate`, then the
      smallest id. Transition it.
   4. Else insert a new `booked` record with `id` = booked key.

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
   3. Else insert a new `pending` record with `id` = pending key.
4. **Vanished.** Only if `pendingComplete` is true. Each `pending` record of the account with
   `transactionDate ≥ window.from` that was not matched in steps 2 and 3 becomes `vanished`, and
   `pending-vanished` is emitted. Booked records are never marked missing.
5. **Stale.** Each record that is `pending` after step 4, with `staleFlagged` false and `asOf −
   transactionDate > staleAfterDays` days, gets `staleFlagged: true`, and `pending-stale` is emitted.

### Schedule

TBD (spec phase)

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
- Fetch frequency never exceeds the configured limit; the default limit comes from facts.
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

On the aggregator route, `transaction_id` is not stable: it may change when the list is fetched again
[V] (fact `enable_banking.pending_id_stable_on_booking`). A profile for that route should therefore
not name it in `stable_id_field` or `dedup_fields`; `entry_reference` is the documented stable id.

## Out of scope

- Fetching, the schedule, storing raw responses, and the store's schema and encryption.
- Sending events anywhere (alerts) and mirroring transitions into Actual (actual-sync).
- Matching transfers between own accounts (reconcile), refunds or reversals to their originals,
  and dedup across accounts.
- Currency conversion: amounts arrive in øre from the adapter.
- Re-keying stored records when `dedup_fields` change on a live instance (needs a migration task).
- Detecting a booked item whose dedup-field values changed. It gets a new key and is inserted as new;
  this is a known limitation.
- Validating date strings inside `fields` (the adapter's job) and shared date helpers for other
  modules (a future `src/core` dates task) (T019).
- Updating a stable-id pending record when only its description, dates or fields change: it keeps
  the stored values until booking, which copies the booked data (step 3.1, kept as approved, T019).

## Open questions

- Which source fields are stable enough for dedup per route, and the adapters' default profiles [?] (T005; SB1 adapter spec).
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
- Whether the SB1 personal client returns pending (reserved) items, and with which ids [?]: fact `sb1.personal_client.pending_transactions`.
- Whether some banks list a pending item and its booked version in the same response [?]. If so, the first import can insert both, and the pending one later vanishes.
- When two look-alike booked items differ only in description and one description is enriched later, their ordinals can swap, which emits `booked-changed` for both [L]. This is accepted.
- `FetchedTransaction` moves to `src/core` when T005 defines the adapter output [L].
- Whether banks return booked items outside the requested date range [?]. Step 1a ignores them
  either way, so the answer doesn't change behaviour (T019).
- When `src/core` specifies dates, ingest's internal date helper is replaced by the core one; the
  behaviour in §Dates must stay the same [L] (T019).
- How long raw responses are kept [?].
- Where the composition root (scheduler wiring modules together) lives [?].
