# Reconcile: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Daily balance checks (computed balance against the bank's balance) and matching transfers between the user's own accounts.

§Balance check is specified by T085. §Transfer matching is not specified yet (T086).

## Public API (TypeScript signatures)

All exports go through `src/reconcile/index.ts`.

<a id="balance-check"></a>

### Balance check

For each account, the check compares how much the bank's balance changed with the sum of the booked records that were
stored in between. The sum of all records is not the balance of the account, because the first import covers a limited
window and no opening balance is stored; so only a **change between saved balances** can be checked. The check reads and
reports. It never changes a record, a balance or an entry in Actual, and it never writes to the store.

```ts
import type { IsoDate, Money } from "../core/index.js";
import type { AccountConfig, InstanceConfig } from "../config/index.js";
import type { ImportRepository } from "../store/index.js";

// ---- Compare (pure) ----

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
export type BookedAmount = { readonly number: number; readonly bookingDate: IsoDate; readonly amount: Money };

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

/** Compares the saved balances of one account with its booked records. Pure. `RangeError` as in §Wrong input. */
export function compareBalances(input: BalanceCheckInput): BalanceComparison | BalanceUnknown;

// ---- Read and check ----

/** The rules for one account from the config, or the reason why it cannot be checked. Pure. */
export function balanceCheckRules(
  account: AccountConfig,
  config: InstanceConfig,
):
  | { readonly ok: true; readonly value: BalanceCheckRules }
  | { readonly ok: false; readonly error: "not-configured" | "balance-includes-pending" };

/** The result of one configured account. */
export type AccountBalanceCheck = {
  readonly accountId: string;
  readonly result:
    | BalanceComparison
    | BalanceUnknown
    | { readonly kind: "error"; readonly code: "storage" | "stored-invalid" | "amount-out-of-range" };
};

/** Checks every configured account, in config order. Only reads the store. Never rejects. */
export function checkBalances(imports: ImportRepository, config: InstanceConfig): Promise<readonly AccountBalanceCheck[]>;
```

#### Which records count for a balance

Every raw response of an account has a number that rises with each fetch, and both a balance and a record name theirs in
`rawRef` (`src/ingest/SPEC.md` §Import of a stored response). A booked record gets its `rawRef` when it is first
delivered as booked, and it never changes after that (`src/ingest/SPEC.md` §Pending to booked, step 2) [V]. So its
number tells which balances were fetched before the bank delivered the record as booked.

**A booked record counts for a balance when its number is at or below the number of the balance.** Booking dates do not
decide this. Pending and vanished records never count.

- A record booked on the day of a balance counts when it came with that response or an earlier one. When the next
  response brings it, it counts from the next balance on.
- A record that arrives late with an earlier booking date counts from the response that brought it. If the bank's
  balance had already changed, there is a gap until then, and the late record solves it (§Gaps, step 3).

#### Which balances are used

The balances are taken in order of their number. That is also the order of their days, unless the clock was put back.
A balance is used when all of this holds:

1. Its `balanceType` equals `rules.balanceType`, and its `day` is not before a non-null `rules.from`. So after a change
   of the type in the config, the comparison starts again with balances of the new type.
2. `importedTo` is not null, and `day ≤ importedTo`. Else no transactions have been imported for that day yet, for
   example because their import failed while the balance was saved. When a later import moves `importedTo` to that day
   or past it, the balance is used from then on, so one import can make several balances usable at once (example B18).
3. `referenceDate` is null, or no record that counts for the balance has a `bookingDate` after it. Else the bank dates
   the balance earlier than a record that it had already delivered, and the stored data cannot tell whether the balance
   includes that record.
4. It is not from before the first import of the records. With `q` the lowest number of any booked record: a balance
   with a number below `q` is not used when a record with number `q` has a `bookingDate` on or before the balance's
   `day`. That happens when the first fetches saved a balance but no transactions; the later import of the whole first
   window is not a change of the balance.

With fewer than two such balances the result is `unknown` with `too-few-balances`.

#### Gaps

For a used balance `k`, `amount(k)` is its amount, with the sign turned round for `owed_positive`, and `records(k)` is
the sum of the records that count for it. Its **drift** is `(amount(k) − records(k)) − (amount(1) − records(1))`, with 1
the first used balance. A drift of 0 means that the records explain the whole change since the first used balance.

The list of open gaps starts empty. For each used balance after the first, in order:

1. `step` = its drift minus the sum of the differences of all open gaps.
2. `|step| ≤ toleranceOre`: nothing new. Small differences are not forgotten: they add up in the drift, and become a gap
   when together they are above the tolerance.
3. Else, look for a run of one or more open gaps that follow each other in the list, for which
   `|sum of the run + step| ≤ toleranceOre`. Such a run has solved itself and is removed. With several such runs, it is
   the one whose last gap is newest, and of those the shortest.
4. Else, add a gap with `difference` = `step`, from the day of the used balance just before this one to the day of this
   one.

So one old gap never hides a new one: each has its own days and difference. A gap is `confirmed` when there is a used
balance newer than the one that opened it. `difference` of the result is the drift of the newest used balance.

#### Wrong input

`compareBalances` throws `RangeError`, with a message that names only the argument, when a `number` is not a safe
integer ≥ 1, two balances have the same number, or `toleranceOre` is not a safe integer ≥ 0. It also throws
`RangeError`, as core `sum` does, when a sum or difference is outside the safe range. The order of `balances` and
`records` has no effect.

#### Rules from the config

`balanceCheckRules` finds the account's bank and that bank's profile. The first that applies:

1. The bank has no profile, or the profile has no `balance_type` or no `balance_check`: `not-configured`.
2. `balance_check.includes_pending` is true: `balance-includes-pending`. The store does not keep when an item was first
   seen as pending, so the change of such a balance cannot be explained from stored data. The user of the app can name a
   booked type in `balance_type` when the bank delivers one.
3. Else the rules: `balanceType` is `balance_type`, `sign` is `balance_check.sign`, `from` is the account's
   `balance_check_from` or null, and `toleranceOre` is `alerts.balance_mismatch_tolerance_ore`.

Nothing is guessed from a bank, a balance type code or the kind of the account. A stored balance has the sign that the bank
delivered (`src/core/SPEC.md` §Adapter output types, "Sign of a balance"; `src/adapters/enable-banking/SPEC.md` A24), and
only `sign` says how to read it. No other module reads the sign of a stored balance today.

#### Reading the stored data

`checkBalances` handles the accounts one at a time, in config order. For an account without rules it reads nothing, and
the result is `unknown` with the reason. For every other account it reads, in this order:

1. `imports.balances`;
2. the day up to which transactions were imported, with `storedImportedTo` of `src/ingest/index.ts` (§Out of scope,
   second follow-up task);
3. the records, with `storedRecords` of `src/ingest/index.ts`.

The balances come first, so an import that runs at the same time and handles a newer response can only add records with
higher numbers, which count for none of the balances that were read. No lock is needed.

The first failure ends the account, and the next account is still checked. Nothing is skipped or repaired:

| Code | When |
|---|---|
| `storage` | a store call gives an error or rejects |
| `stored-invalid` | `storedImportedTo` or `storedRecords` says so, or a balance or `rawRef` does not pass the checks below |
| `amount-out-of-range` | `compareBalances` throws `RangeError` |

A stored balance is valid when all of this holds:

- It is an object with exactly the keys of `AccountBalance`. `accountId` is the account asked for, `amount` is valid
  `Money`, `balanceType` is a non-empty string, and `referenceDate` is null or a valid date (`src/ingest/SPEC.md`
  §Dates).
- Its `rawRef` is `"raw:" + accountId + ":" + number`, with a safe integer ≥ 1 in decimal digits without leading zeros.
  No other balance of the account has the same number.

The `rawRef` of every booked record must have the same form; several records may share a number. That of a pending or
vanished record is not read. Every balance is checked, also one of another type.

#### What runs the check

A separate small command, in its own module `src/check-command`, started with `pnpm finance:check` (§Out of scope,
fourth follow-up task). Its own SPEC is written first; these are the requirements for it:

- It reads the config and the two store secrets, opens the store, calls `checkBalances` once and prints the result. It
  contacts no bank and no Actual server, opens no port and changes no import data. It can run at any time, also during
  an import.
- By default it prints one line per account with the account's id, the kind, the reason or code, and the counts
  `compared`, `newerNotCompared` and the number of gaps. As with the import command, it prints no amount and no date, so
  the output can go to a log.
- With `--show-amounts` it also prints `from`, `to` and `difference` of the account and of each gap. That is how the
  user of the app sees the difference itself. The option is refused when stdout is not a terminal, so amounts do not end
  up in a log file or a mail of the scheduler.
- Exit codes: 0 when every account is `equal`, `unconfirmed` or `unknown`; 1 when the command was refused; 2 when an
  account is `mismatch` or `error`. An `unknown` account is always named as such in its line.

#### What alerts read

Alerts (roadmap G5) call `checkBalances` and use only `mismatch`, and in it only the gaps with `confirmed: true`. An
account and the `to` of a gap name one condition, so each gap can be reported once. `unconfirmed` is never an alert. The
alert's text has no amount (`src/alerts/SPEC.md` §Invariants); it can name the command. What alerts do with `error`, and
with an account that has been `unknown` or has had `newerNotCompared` above 0 for a long time, is decided there.

Today `src/alerts/CLAUDE.md` §Imports forbids alerts to import `reconcile`. The spec task of the balance alert changes
that rule before any code: `src/reconcile/index.ts` moves to the allowed imports, only for `checkBalances` and types.
The other direction stays forbidden (`src/reconcile/CLAUDE.md` §Imports), so there is no import cycle.

#### Privacy and imports

- Results hold amounts and days and are financial data. This module logs nothing, and no error or message of it carries
  an amount, a date, a record id, a `rawRef` or text from a bank or an exception.
- The module imports only the index files of `src/core`, `src/config`, `src/store` and `src/ingest`. From the last one it
  uses only `storedRecords`, `storedImportedTo` and types. No package and no `node:` built-in.

<a id="transfer-matching"></a>

### Transfer matching

TBD (spec phase, T086)

## Acceptance criteria

### Balance check (T085)

Tests use synthetic records and balances. BC2 to BC8 need no store; BC9 to BC12 use a fake or temporary store.

- [ ] BC1 `src/reconcile/index.ts` exports exactly the types and the three functions of §Balance check, with these
      signatures.
- [ ] BC2 Every row of the Balance check examples below passes as a test of `compareBalances`; the fixture carries
      `"_synthetic": true`.
- [ ] BC3 A record counts for a balance exactly when its number is at or below that of the balance, whatever its booking
      date: a record booked on the day of a balance, one that arrives with the next response, and one that arrives late
      with an earlier booking date each behave as in §Which records count for a balance.
- [ ] BC4 A balance that fails one of the four rules of §Which balances are used has no effect on `kind`, `from`, `to`,
      `compared`, `difference` and `gaps`: they are the same as without it. Each rule is tested on both sides of its
      limit (`day` equal to `rules.from` and to `importedTo`, `bookingDate` equal to `referenceDate`, and `bookingDate`
      equal to `day` in rule 4). `newerNotCompared` counts every balance with a number above that of the newest one
      used, of any type.
- [ ] BC5 A step equal to the tolerance opens no gap, and one øre more does. Steps within the tolerance that together are
      above it open one gap. A later step that solves one gap, or a run of gaps, within the tolerance removes exactly
      those, chosen as in §Gaps, step 3, and the others keep their days and differences.
- [ ] BC6 `confirmed` is false exactly for a gap that the newest used balance opened. `kind` is `equal` without gaps,
      `mismatch` with at least one confirmed gap, and else `unconfirmed`. Fewer than two used balances give `unknown`
      with `too-few-balances`, never `equal`.
- [ ] BC7 `compareBalances` throws `RangeError` in each case of §Wrong input. It does not change its input, and the order
      of `balances` and `records` has no effect on the result.
- [ ] BC8 `balanceCheckRules` gives each result of §Rules from the config: a bank without a profile, a profile without
      `balance_type`, one without `balance_check`, `includes_pending` true, and the rules with both values of `sign`,
      with and without `balance_check_from`.
- [ ] BC9 `checkBalances` returns one result per configured account, in config order, and an empty list without accounts.
      For an account without rules it makes no store call. For every other one without a failure it reads the balances,
      the imported day and the records once each, in that order. It never calls `commit`, and the stored data is the
      same before and after.
- [ ] BC10 With a store that holds records, a state and balances in the forms of `src/ingest`, `checkBalances` gives the
      result of `compareBalances` for the same data. Pending and vanished records have no effect on it.
- [ ] BC11 Each fault in a stored balance (a missing or extra key, another account, an amount that is not `Money`, an
      empty type, a wrong date, a wrong `rawRef`, a number that occurs twice) and a wrong `rawRef` of a booked record
      give `stored-invalid` for that account. An error or a rejection of each of the three reads, and an amount out of
      range, give the code in the table of §Reading the stored data. The other accounts get their normal result.
- [ ] BC12 `checkBalances` never rejects and writes nothing to `console`. With distinctive markers in the text of a
      stored balance, a record and a store rejection, no `error` or `unknown` result and no message of a `RangeError`
      holds a marker.

### Transfer matching (T086)

- [ ] TBD (spec phase, T086)

## Invariants

- A mismatch is reported with the difference in øre; it is never auto-corrected.
- An account of which nothing could be compared is never reported as equal.
- A transfer is matched only between accounts listed in the instance config.
- Matching is deterministic: same input, same pairs.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

Property tests for `compareBalances`, over generated balances and records:

- Same input gives the same result, in any order of `balances` and `records`.
- `|difference − sum of the differences of all gaps| ≤ toleranceOre`. With tolerance 0 they are equal.
- Every gap's `|difference|` is above `toleranceOre`, and at most one gap, the last one, is not confirmed.
- When each balance is the one before it plus the records with a number above that one's and up to its own, the result is
  `equal` with difference 0, or `unknown`, whatever the booking dates (one type, `owed_negative`).
- Adding the same amount to all balances changes nothing. So a constant credit limit in the balance has no effect.
- Turning the sign of all balances round and choosing the other `sign` gives the same result.
- One new response at a time. Take an input with at least one booked record, a non-null `importedTo` and no balance whose
  `day` is after `importedTo`. Add one balance whose number is higher than every number in the input and whose `day` is
  on or after `importedTo`, move `importedTo` to that day, and add any records whose numbers are also higher than every
  number in the input. Then the list of gaps stays the same, or loses one run of gaps that follow each other, or gets
  one new gap at its end; an `unknown` result counts as an empty list. A gap that stays keeps its days and its
  difference, and a confirmed gap that stays is still confirmed. When the input has a balance after `importedTo`, this
  need not hold: moving `importedTo` can then make that balance usable too (§Which balances are used, rule 2), and
  several gaps can be added at once (example B18).

## Synthetic examples

Every example and fixture carries `"_synthetic": true`.

### Balance check (T085)

Amounts are in øre. Balance `n` has number `n`, day 2026-03-0n, the type `"ITBD"` and no reference date;
`[100000, 88000]` are the balances 1 and 2. A record is `(number, booking date, amount)`, with dates as month-day.
`r0` is the record (1, 02-20, −5000), which counts for every balance and so changes nothing. Unless stated, `importedTo`
is the day of the last balance, the tolerance is 0, `sign` is `owed_negative`, `rules.from` is null, `rules.balanceType`
is `"ITBD"`, and `newerNotCompared` is 0.

| # | Balances | Records | Other input | Expected |
|---|---|---|---|---|
| B1 all explained | `[100000, 88000]` | `r0`, (2, 03-02, −12000) | | `equal`, 03-01 to 03-02, compared 2, difference 0 |
| B2 record missing | `[100000, 88000]` | `r0` | | `unconfirmed`, difference −12000, gap 03-01 to 03-02 of −12000, not confirmed |
| B3 still missing | `[100000, 88000, 88000]` | `r0` | | `mismatch`, compared 3, difference −12000, gap 03-01 to 03-02 of −12000, confirmed |
| B4 arrives late | `[100000, 88000, 88000]` | `r0`, (3, 03-02, −12000) | | `equal`, compared 3, difference 0 |
| B5 booked on the day of balance 1, delivered after it | `[100000, 98000]` | `r0`, (2, 03-01, −2000) | | `equal`, compared 2, difference 0 |
| B6 two gaps | `[100000, 88000, 88000, 85000, 85000]` | `r0` | | `mismatch`, compared 5, difference −15000, gaps 03-01 to 03-02 of −12000 and 03-03 to 03-04 of −3000, both confirmed |
| B7 the older gap is solved | as B6 | `r0`, (5, 03-02, −12000) | | `mismatch`, compared 5, difference −3000, gap 03-03 to 03-04 of −3000, confirmed |
| B8 one response solves two gaps | `[100000, 90000, 70000, 70000]` | `r0`, (4, 03-02, −10000), (4, 03-03, −20000) | | `equal`, compared 4, difference 0 |
| B9 small differences add up | `[100000, 99950, 99900, 99850]` | none | tolerance 100 | `unconfirmed`, compared 4, difference −150, gap 03-03 to 03-04 of −150, not confirmed |
| B10 equal to the tolerance | `[100000, 99900]` | none | tolerance 100 | `equal`, compared 2, difference −100, no gap |
| B11 earlier reference date | `[100000, 100000, 88000]` | `r0`, (2, 03-02, −12000) | reference dates 03-01, 03-01, 03-03 | balance 2 is not used: `equal`, 03-01 to 03-03, compared 2, difference 0 |
| B12 transactions not imported | `[100000, 88000, 80000]` | `r0`, (2, 03-02, −12000) | `importedTo` 03-02 | `equal`, 03-01 to 03-02, compared 2, `newerNotCompared` 1, difference 0 |
| B13 one balance | `[100000]` | `r0` | | `unknown`, `too-few-balances` |
| B14 first import failed | `[100000, 88000, 88000]` | (2, 02-10, −40000), (2, 03-02, −12000) | | balance 1 is not used: `equal`, 03-02 to 03-03, compared 2, difference 0 |
| B15 debt as a positive balance | `[20000, 25000]` | `r0`, (2, 03-02, −5000) | `sign` `owed_positive` | `equal`, compared 2, difference 0 |
| B16 another type | `[100000, 90000, 90000]`, the first of type `"CLBD"` | none | | balance 1 is not used: `equal`, 03-02 to 03-03, compared 2, difference 0 |
| B17 start day | as B3 | `r0` | `rules.from` 03-02 | balance 1 is not used: `equal`, 03-02 to 03-03, compared 2, difference 0 |
| B18 B12 after the next import | `[100000, 88000, 80000, 70000]` | as B12 | `importedTo` 03-04 | balance 3 is now used too: `mismatch`, 03-01 to 03-04, compared 4, difference −18000, gaps 03-02 to 03-03 of −8000, confirmed, and 03-03 to 03-04 of −10000, not confirmed |

## Config options

Options are documented generically; owner values live in the private instance config.

Existing field that the balance check reads, besides `accounts`, `banks` and `profiles.<id>.balance_type`:

| Name | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `alerts.balance_mismatch_tolerance_ore` | Money, ≥ 0 | required | Largest difference that is not a gap | `0` |

New fields, not in `src/config` yet (first follow-up task). They are optional, so existing configs still load:

| Name | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `profiles.<id>.balance_check` | object with exactly the two fields below | absent: accounts at banks with this profile are `unknown`, `not-configured` | How to read the balance that `balance_type` names | `{"includes_pending": false, "sign": "owed_negative"}` |
| `profiles.<id>.balance_check.includes_pending` | boolean | required within `balance_check` | Whether that balance already includes pending items; with `true` it cannot be checked | `false` |
| `profiles.<id>.balance_check.sign` | `"owed_negative"` \| `"owed_positive"` | required within `balance_check` | Whether the bank gives a debt, such as a used credit card, as a negative or a positive balance | `"owed_negative"` |
| `accounts[].balance_check_from` | `YYYY-MM-DD` | absent: all saved balances | First day whose balance is used. Moving it past an old gap that the user of the app has looked into starts the check again from that day | `"2026-03-01"` |

## Out of scope

Later work for the balance check, in the order in which it must be built:

- Follow-up task: Config: balance check settings. It adds the new fields of §Config options to `src/config` and to the
  example config. `src/config/SPEC.md` rejects unknown keys, so its §Public API (`BankProfile`, `AccountConfig`), its
  schema rules and its §Config options get the fields first. No approved test lists all keys of a profile or an account,
  so none has to change.
- Follow-up task: Ingest: read the day up to which an account is imported. It adds
  `storedImportedTo(imports: ImportRepository, accountId: string): Promise<MoneyResult<IsoDate | null, RepositoryError | { readonly kind: "stored-invalid" }>>`
  to `src/ingest/index.ts`: `importedTo` of the stored fetch state, checked as in `src/ingest/SPEC.md` "Checks on read";
  null when nothing is saved for the account. It only reads, and changes no rule of an import. The new export makes these
  existing rules and approved tests wrong, and the task amends them:
  - `src/ingest/SPEC.md`: §Public API gets the function, and the export rules of D23, D28, F28 ("no other value"), F36
    and F37, with the note on them at the start of the Schedule criteria, get a ninth name.
  - The tests phase may change exactly two checks in approved tests, their titles and comments included: the lists of
    exported functions (D23 in `src/ingest/dedup.boundaries.test.ts`, D28 in `src/ingest/dedup.amounts.test.ts`), which
    then have nine names.
  - `src/ingest/CLAUDE.md` §Invariants: other modules read stored records only through `storedRecords`, and the imported
    day only through `storedImportedTo`.
- Follow-up task: Reconcile: balance check of stored records (BC1 to BC12). It also corrects one comment in
  `src/core/types.ts`: that of `AccountBalance.amount` still says that negative means a debt, and gets the text of
  `src/core/SPEC.md`. The type does not change, so no approved test does.
- Follow-up task: Check command: run the balance check and show the result. The SPEC of `src/check-command` comes first,
  then the function, the entry file and the new script, by §What runs the check.
- Follow-up task: Push command: compare Actual's balance with the bank's balance. A push returns `actualBalance`, which
  is not stored, so this comparison belongs to a run of the push and needs its own spec.

Not part of the balance check:

- Correcting a record, a balance or an entry in Actual, and proposing a correction.
- Finding which record is missing, doubled or changed.
- Checking a balance that includes pending items.
- Sending an alert, and remembering which gaps were reported (alerts, roadmap G5).
- Storing results: they are computed again at each call.
- Accounts at banks on a route that saves no balance, loans, and balances that the user of the app enters by hand.
- A change to the rules of an import, to which balance is saved for a day, or to which type the adapter reports.

Transfer matching: TBD (spec phase, T086).

## Open questions

Balance check:

- What the aggregator's documentation says about each balance type: whether it includes pending items, what sign a debt
  has, and what `reference_date` means [?] (fact `enable_banking.balance_semantics`). The code does not depend on the
  answer: the two profile fields are set in the instance config, and rule 3 leaves out a balance whose reference date
  leaves doubt.
- How far a real bank's balance and its list of transactions agree within one fetch [?]. When the list is behind by one
  fetch day, the gap stays `unconfirmed` and is then solved. When it is behind for longer, a confirmed gap is reported
  and later disappears [U]. When it is behind at the very first balance used, the gap stays, and `balance_check_from`
  is the way to leave it out [U].
- A bank that gives a balance as of an earlier day but no reference date would give false gaps [?]. To be checked before
  first use with that bank; without `balance_check` it is not checked.
- Whether accounts of different kinds at one bank can need different signs [?]. The field belongs to the profile, so
  they would then need two profiles, and so two entries in `banks`.
- With a closing balance whose reference date is the day before, days with new bookings are left out, so a very active
  account is compared less often [L].
- A changed credit limit shows as a gap when the balance includes the limit [L].

Transfer matching (T086):

- Matching window in days and tolerance rules [?].
