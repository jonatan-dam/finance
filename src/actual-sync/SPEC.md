# Actual sync: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Pushes clean transactions to a self-hosted Actual Budget through `@actual-app/api`, using an API key
scoped to one budget, and reads Actual's balances back for reconcile. It never writes a balance.

The module has two parts:

- **Push** (T047, amended in T048): pure logic. From the stored records and what Actual holds now, it decides
  what to create, update, delete or leave alone.
- **Connection** (follow-up spec task): everything that talks to the Actual server.

## Public API (TypeScript signatures)

All exports go through `src/actual-sync/index.ts`.

<a id="push"></a>

### Push

```ts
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

/** Splits the configured accounts into those to push and those left out, in input order. Pure. */
export function resolvePushTargets(
  accounts: readonly PushAccountConfig[],
  actualAccounts: readonly ActualAccount[],
): { readonly targets: readonly PushTarget[]; readonly issues: readonly PushAccountIssue[] };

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
  readonly changes: { readonly date?: IsoDate; readonly amount?: Money; readonly cleared?: boolean };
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
  | { readonly kind: "invalid-date"; readonly source: "record" | "target"; readonly index: number | null };

export type PushResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: PushError };

/** Plans one account. `entries` is every entry in the Actual account; `pushed` is the last list saved for this target. Pure. */
export function planPush(
  target: PushTarget,
  records: readonly PushRecord[],
  entries: readonly ActualEntry[],
  pushed: readonly string[],
): PushResult<PushPlan>;

// ---- Balance ----

/** Balance of one Actual account. The bank's booked balance is comparable to `cleared`. */
export type ActualBalance = { readonly cleared: Money; readonly uncleared: Money };

/** Adds up all entries of one Actual account; a reconciled entry counts as cleared. Throws RangeError like core `sum`. Pure. */
export function actualBalance(entries: readonly ActualEntry[]): ActualBalance;
```

#### Who owns what

| Field in Actual | On creation | Afterwards |
|---|---|---|
| amount, date, cleared | from the record | the app: a later push puts them back to the record's values |
| payee | the record's description | the user |
| category, notes | not set | the user |

Only entries whose `importedId` equals the `id` of a given record belong to the app. Any other entry is
never changed, deleted or reported. That includes hand-typed entries, the starting balance, and entries
from other imports. A hand-typed entry that looks like a record is not matched to it: the app creates its
own entry, and the user deletes the extra one.

#### Values

- **Date**: `bookingDate` for a booked record, `transactionDate` for a pending one.
- **Cleared**: true for a booked record, false for a pending one.
- **Amount**: the integer øre value, unchanged and with the same sign. Actual's integer is the value times
  100 [V] (fact `actual.api.amount_integer_minor_unit`), which for NOK is øre, so nothing is multiplied,
  divided or rounded.
- **Valid date**: a string `YYYY-MM-DD` that names a real calendar day, as in `src/ingest/SPEC.md` §Dates.
  The check is an internal helper. It is not exported and adds no dependency.
- **Order**: strings are compared by UTF-16 code unit (`<`), never by locale.

#### Planning rules

1. **Validate.** Any `PushError` fails the account, and there is no partial plan. Checked: every record's
   `accountId` equals `target.accountId`; record ids are distinct (`index` is the later one); a booked
   record has a booking date; `transactionDate`, a non-null `bookingDate` and `target.startDate` are valid
   dates (`index` is null for the target). When several errors apply, which one is returned is not
   specified.
2. **Match.** A record's entries are those with `importedId` equal to its `id`. For each record, the first
   rule that applies decides:
   1. **Several entries.** None is touched. Keep with reason `duplicate`.
   2. **One entry, `vanished` record.** If the entry is reconciled, keep with reason `locked`. Else, if it is
      split, keep with reason `split`. Else, if it is a transfer, keep with reason `transfer`. Else delete
      it, even when the user has given it a category.
   3. **One entry, pending or booked record.** If date, amount and cleared all equal the record's values, do
      nothing. Else, if it is reconciled, keep with reason `locked`. Else, if it is split, keep with reason
      `split`. Else, if it is a transfer and the amount differs, keep with reason `transfer` and change
      nothing, not even a date or cleared status that also differs. Else update the fields that differ.
   4. **No entry, `vanished` record.** Do nothing.
   5. **No entry, date before `startDate`.** Do nothing. The start date only stops creation: an entry that
      already exists is still updated or deleted.
   6. **No entry, `id` in `pushed`.** The user deleted the entry or moved it to another account. Do not
      create it again. Keep with reason `deleted`.
   7. **No entry otherwise.** Create it.
3. **Next `pushed` list** (`pushedAfter`): sorted, without repeats. It holds every id in `pushed`, every
   record id that has an entry, and every created id. It leaves out the ids that rule 2.2 deletes and
   rule 2.4 finds. So an item that vanishes and comes back is created again, without its old category.

#### Transfers

The user can link an entry to another account in Actual as a transfer. Deleting one side then normally
deletes the other, and updating one side sets the other side's amount, but not its date or cleared status
[V] (fact `actual.api.transfer_side_effects`). The other side can be locked, or belong to another record.
So push never deletes a transfer or changes its amount. It still updates a date or cleared status when the
amount is equal, for example when a pending transfer is booked.

#### Repeated and interrupted pushes

- Actual itself is the main record of what has been pushed, because it is read before each plan. The
  `pushed` list only tells "never pushed" from "deleted by the user".
- A `pushed` list belongs to one target: one `accountId` together with one `actualAccountId`. When an
  account is mapped to another Actual account, the caller starts with an empty list, so everything from the
  start date is created there. The old entries stay where they are. `planPush` cannot check this; the task
  that stores the list implements it.
- The caller saves `pushedAfter` only after all operations have succeeded. If a push stops halfway, the
  next one reads Actual again and plans only what is missing.
- A user who deletes an entry between an interrupted push and the next one gets it back once, because the
  list was not saved. This is accepted: a missing purchase is worse than one to delete again.

#### Balances

"Push balances" means reading back, never writing. The user enters the starting balance in Actual: the
bank's booked balance at the end of the day before `start_date`. After a push, the connection reads the
entries again and returns `actualBalance` for each account, and reconcile compares it with the bank's. The
app never creates an opening balance or an adjustment entry.

#### Privacy

Record ids can contain amounts, dates and description text (`src/ingest/SPEC.md` §Keys). So record ids,
`importedId`s and plans are financial data: they are never logged or put in an error message. Counts,
configured account ids, `reason` values and error kinds may be logged.

### Connection

TBD (follow-up spec task). It covers the API calls, the API key, reading accounts and entries, the order in
which a plan is carried out, errors, logging, the local budget copy and version differences.

## Acceptance criteria

### Push (T047, amended in T048)

- [ ] P1 `resolvePushTargets` returns a target for each account whose `actual.account_id` is an open Actual
      account, with `start_date` copied. It returns an issue `unmapped`, `not-found` or `closed` for every
      other account. Each account appears exactly once, in input order, and one account's issue does not
      affect the others.
- [ ] P2 A pending record without an entry is created with its `transactionDate` and `cleared: false`. A
      booked one is created with its `bookingDate` and `cleared: true`. `importedId` is the record id,
      `amount` is the same integer, `payeeName` is the description (null for `""`), and the create object has
      no other keys.
- [ ] P3 When a pending record with an entry becomes booked, the plan has one update of that entry and no
      create. `changes` holds exactly the fields among date, amount and cleared that differ.
- [ ] P4 An entry that the user has re-dated, re-priced or marked cleared or uncleared, and that is not
      reconciled, split or a transfer, is updated back to the record's values (transfers: P15).
- [ ] P5 A `vanished` record with one entry that is not reconciled, split or a transfer gives one delete, and
      its id is not in `pushedAfter`. If the same record is later `pending` or `booked`, it is created again.
- [ ] P6 A reconciled or split entry that differs from its record, or whose record is `vanished`, gives no
      operation and one `kept` item, `locked` or `split` (`locked` when both apply). When nothing differs,
      it is not in `kept`.
- [ ] P7 A pending or booked record on or after the start date, whose id is in `pushed` but which has no
      entry, gives no create and one `kept` item `deleted`. Its id stays in `pushedAfter`.
- [ ] P8 Several entries with the same record's id give no operation and one `kept` item `duplicate`.
- [ ] P9 A record without an entry and dated before `startDate` gives nothing; one dated exactly on
      `startDate` is created. A pending record from before the start date is created once it is booked on or
      after it. A record before `startDate` that has an entry is still updated or deleted.
- [ ] P10 Entries whose `importedId` is null or matches no given record never appear in the plan, also when
      their amount and date equal a record's. Ids in `pushed` without a given record stay in `pushedAfter`.
- [ ] P11 Each `PushError` kind is returned for its case with the right `index` (null for the target's
      date), and an error gives no plan. No error holds a record id, amount or description.
- [ ] P12 `actualBalance` returns the sum of the cleared or reconciled entries and the sum of the others. A
      split entry counts once, and an empty list gives zero for both.
- [ ] P13 The functions do no I/O and do not change their inputs. `index.ts` exports exactly the names in
      §Push, and the boundary test sees no import outside the allowed list in `CLAUDE.md`.
- [ ] P14 Every synthetic example below passes as a test; every fixture carries `"_synthetic": true`.
- [ ] P15 A transfer entry that is neither reconciled nor split gives no operation and one `kept` item
      `transfer` when its record is `vanished` or has another amount, also when date or cleared differ too.
      When only date or cleared differ, it is updated as usual. When nothing differs, it is not in `kept`. A
      transfer that is also reconciled or split follows P6 (`locked`, then `split`).

## Invariants

Property tests for Push. "Carrying out" a plan means applying its creates, updates and deletes to the list
of entries in a test helper, where each create gets a new `actualId` and is not reconciled, split or a transfer.

- Idempotent: after carrying out a plan, planning again with `pushedAfter` gives no creates, updates or
  deletes, and the same `kept` and `pushedAfter`.
- Interrupted: carry out any subset of a plan's operations, then plan again with the old `pushed` list and
  carry that plan out in full. The entries are then the same as after one full push (apart from
  `actualId`), and no record's id is on more than one entry unless it already was before the push.
- The plan does not depend on the order of `records`, `entries` or `pushed`.
- Each record id is in at most one of `creates`, `updates`, `deletes` and `kept`.
- No update or delete names an entry that is reconciled, split or not the app's own.
- No delete and no update with an amount names a transfer.
- A record that is missing from `records` never causes a delete.
- After carrying out a plan, every entry with a given record's id that is not in `kept` has the record's
  date, amount and cleared status.

General:

- The API key is scoped to one budget [V] and never logged.
- The app never writes a balance, an opening balance or an adjustment entry.
- Loan accounts are off-budget in Actual; transfers to them need a category [L], which the user sets.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

Every example and fixture carries `"_synthetic": true`. Shared setup, unless stated: target `acc-001` →
`act-001`, `startDate` `2026-03-01`. Record `r1` has `transactionDate` 2026-03-10, amount −12000 and
description "GROCERY 1". When booked, its `bookingDate` is 2026-03-12. `e1` is the entry with `importedId`
`r1`, not reconciled, split or a transfer unless stated. Short ids stand in for the real record ids. Amounts are in øre.

| # | Record | Entries in Actual | `pushed` | Expected plan |
|---|---|---|---|---|
| X1 new pending | `r1` pending | none | none | create 03-10, −12000, "GROCERY 1", uncleared; `pushedAfter` `[r1]` |
| X2 new booked | `r1` booked | none | none | create 03-12, −12000, "GROCERY 1", cleared |
| X3 booking | `r1` booked, amount −12550 | `e1` 03-10, −12000, uncleared | `[r1]` | update `e1`: date 03-12, amount −12550, cleared true |
| X4 unchanged | `r1` booked | `e1` 03-12, −12000, cleared | `[r1]` | no operations, `kept` empty |
| X5 vanished | `r1` vanished | `e1` 03-10, −12000, uncleared | `[r1]` | delete `e1`; `pushedAfter` empty |
| X6 comes back | `r1` pending | none (after X5) | none | as X1 |
| X7 locked | `r1` booked, amount −12550 | `e1` 03-12, −12000, cleared, reconciled | `[r1]` | kept `r1` `locked` |
| X8 split | `r1` vanished | `e1` 03-10, −12000, uncleared, split | `[r1]` | kept `r1` `split`; `pushedAfter` `[r1]` |
| X9 user deleted | `r1` booked | none | `[r1]` | kept `r1` `deleted`; `pushedAfter` `[r1]` |
| X10 interrupted | `r1` booked | `e1` 03-12, −12000, cleared | none (not saved) | no operations; `pushedAfter` `[r1]` |
| X11 hand-typed | `r1` booked | one with `importedId` null, 03-12, −12000 | none | create as X2; the other entry is not mentioned |
| X12 start date | `r1` pending, `transactionDate` 2026-02-27 | none | none | empty plan; booked 2026-03-02 instead: create 03-02, cleared |
| X13 duplicate | `r1` vanished | two with `importedId` `r1` | `[r1]` | kept `r1` `duplicate` |
| X14 error | `r1` booked, `bookingDate` null | none | none | `missing-booking-date`, index 0 |
| X17 transfer booked | `r1` booked | `e1` 03-10, −12000, uncleared, transfer | `[r1]` | update `e1`: date 03-12, cleared true |
| X18 transfer, new amount | `r1` booked, amount −12550 | `e1` 03-10, −12000, uncleared, transfer | `[r1]` | no operations; kept `r1` `transfer` |
| X19 transfer vanished | `r1` vanished | `e1` 03-10, −12000, uncleared, transfer | `[r1]` | no operations; kept `r1` `transfer`; `pushedAfter` `[r1]` |

X15, accounts. Configured: `acc-001` → `act-001`, `acc-002` without `actual`, `acc-003` → `act-003`,
`acc-004` → `act-004`. Actual has `act-001` (open) and `act-003` (closed). Result: one target, `acc-001`.
Issues: `acc-002` `unmapped`, `acc-003` `closed`, `acc-004` `not-found`.

X16, balance. Entries: +1000000 cleared (starting balance), −12000 reconciled, −5000 uncleared. Result:
`cleared` 988000, `uncleared` −5000.

## Config options

New instance-config fields. A follow-up config task adds them to the `src/config` schema. Owner values live
in the private instance config; the values below are synthetic.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `accounts[].actual` | object | absent (the account is not pushed) | Maps the account to an account in Actual | see below |
| `accounts[].actual.account_id` | non-empty string, different for every account | required within `actual` | Id of the account in Actual, which the user has created there | `"synthetic-actual-account-1"` |
| `accounts[].actual.start_date` | `YYYY-MM-DD` | required within `actual` | First day that is pushed; the starting balance in Actual covers everything before it | `"2026-03-01"` |

The config task also adds the check that each `account_id` is used once. `resolvePushTargets` does not
check it.

Existing and unchanged: `actual.server_url`, `actual.budget_ref` and `actual.api_key_ref`.

## Out of scope

- Follow-up task: Actual sync: connection to the Actual server (spec). See §Connection.
- Follow-up task: Config: map accounts to Actual with a start date.
- Storing the `pushed` list, records and balances (store), and wiring fetch → store → push.
- Comparing balances and matching transfers (reconcile). Both sides of a transfer between own accounts are
  pushed as two ordinary entries.
- Sending the `kept` list, deletes and account issues anywhere (alerts). `kept` repeats on every push while
  the difference exists, so limiting repeated messages belongs there.
- Creating accounts, categories, rules or balances in Actual, and reading categories back.
- Matching hand-typed entries to records, and removing entries when `start_date` moves to a later day.
- Pushing loans and loan balances.

## Open questions

The facts below were checked on 2026-12-19 by reading the source of one Actual release, not by running it.
None of the open points blocks Push; the connection spec settles them.

- A new entry can carry a chosen `imported_id`, which is returned unchanged [V]; Actual does not make it
  unique [V] (fact `actual.api.imported_id`). No length limit was found, but long ids are untested [?]. If
  they do not fit, the connection spec has to choose a shorter form.
- `importTransactions` can merge a new entry into a hand-typed one, which would break P10;
  `addTransactions` does no matching [V] (fact `actual.api.import_matching`).
- The user's Actual rules run when an entry is created [V] (same fact). If a rule changes the amount, date
  or cleared status, the next push puts it back (P4). Whether rules also run on an update is unknown [?].
- When the user turns an entry into a transfer, Actual creates a new entry in the other account without
  looking for an existing one [V] (fact `actual.api.transfer_side_effects`). If that account is also pushed,
  the transfer counts twice there until the user removes one; reconcile would report it [L].
- `@actual-app/api` keeps an unencrypted copy of the budget on disk [V] (fact `actual.api.local_budget_copy`).
  ADR 0003 lets only `src/store` write to disk, so the connection spec must settle this.
- Whether the API package must match the server's release is unknown [?] (fact
  `actual.api.version_compatibility`).
- A split entry is never changed, so an item that the user splits while it is pending stays uncleared after
  booking. It stays in `kept` until the user corrects it [L]. The same holds for a transfer whose amount changes.
- A bank that gives a booking date before the purchase date could move an existing entry to before
  `start_date`, where it is also part of the starting balance [U]. Reconcile would show the difference.
