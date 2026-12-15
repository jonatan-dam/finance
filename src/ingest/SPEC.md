# Ingest: specification

Status: Dedup and Pending to booked approved (T004 spec gate); T019 amendment (D20–D23, E16–E20,
marked "T019") approved and implemented in T019 (PR #51). T024 amendment (D24–D28, E21–E23, marked
"T024") approved at the T024 spec gate and merged (PR #60). Schedule is still TBD.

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

### Amendment (T024)

- [ ] D24 Reused pending key (E21): a stored `pending` record whose `id` is pending key K1 but whose `pendingKey` is K2 (after a step 3.2 re-key), with a batch that delivers pending items with keys K2 and K1, gives exactly one insert: `id` = canonical JSON of `[...K1, "r", 1]`, `pendingKey` = K1, `status: "pending"`. The stored record is unchanged, no event is emitted, `applyPlan` succeeds, and planning the same batch against the result gives an empty plan.
- [ ] D25 Freed key of a booked record (E22): a stored `booked` record with `id` K1 and `pendingKey` K2 stays unchanged when a pending item with key K1 arrives; the item is inserted with `id` `[...K1, "r", 1]` and `pendingKey` K1, and `applyPlan` succeeds.
- [ ] D26 The suffix takes the smallest free `n`: when ids K1 and `[...K1, "r", 1]` are both taken by stored records whose `pendingKey` is something else, a new item with key K1 gets `id` `[...K1, "r", 2]`. A key whose plain id is free gets no suffix (all earlier examples keep their ids).
- [ ] D27 For any stored set with distinct ids and any batch, a successful `planImport` gives a plan that `applyPlan` accepts (never `plan-mismatch`); in the result, ids are distinct and no two records share a non-null `pendingKey`. (Property test; the stored sets are built by applying earlier generated plans.)
- [ ] D28 `planImport` returns `amount-out-of-range` with the right `source` and `index` when a transaction (also one dated outside the window) or a stored record has `|amount| > MAX_INGEST_AMOUNT`; an error gives no plan. Amounts of exactly `±MAX_INGEST_AMOUNT` are accepted, and on the stable-id path a pair at `+MAX_INGEST_AMOUNT` booked and `−MAX_INGEST_AMOUNT` pending gives `amountDiff` `2 × MAX_INGEST_AMOUNT` without throwing (E23). `IngestEvent` gains no kind; `src/ingest/index.ts` exports the same names as before.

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
| E21 reused key (T024) | pending record, `id` K1 = `["p","acc-001","2026-03-10",-10000,"SHOP 9",0]`, `pendingKey` K2 = `["p","acc-001","2026-03-10",-10300,"SHOP 9",0]`, amount −10300 (re-keyed earlier) | pending 03-10 −10300 "SHOP 9" and pending 03-10 −10000 "SHOP 9" | 1 insert: `id` `["p","acc-001","2026-03-10",-10000,"SHOP 9",0,"r",1]`, `pendingKey` K1, amount −10000; no updates, no events; same batch again → empty plan |
| E22 freed key, booked (T024) | as E21, but the record is `booked` (booked 03-12 −10300 "SHOP 9", `bookedKey` set) | pending 03-10 −10000 "SHOP 9" | 1 insert as in E21; booked record unchanged; no events |
| E23 amount range (T024), M = `MAX_INGEST_AMOUNT` | (a) none; (b) rules as E12, pending `entry_reference` "SYN-2" 03-10 amount −M | (a) pending 03-10 amount M + 1 "BIG 1"; (b) booked `entry_reference` "SYN-2" 03-12 amount M | (a) `amount-out-of-range`, source `transaction`, index 0; (b) → `booked`, amountDiff 2 × M |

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
- Linking a suffixed record to the record that held its key, a review event for reused keys, and
  changing the step 3.2 re-key rule itself (T024).
- Bounding amount strings inside `fields`, and any business limit on transaction size (T024).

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
- How long raw responses are kept [?].
- Where the composition root (scheduler wiring modules together) lives [?].
