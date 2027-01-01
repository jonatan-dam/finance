# Reconcile: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Daily balance checks (computed balance against the bank's balance) and matching transfers between the user's own accounts.

§Balance check is specified by T085 and built by T089. §Transfer matching is specified by T086 and built by T092. §Balance in Actual,
which compares the balance in Actual with the bank's stored balance after a push, is specified by T111 and built by T113.
§Balance check on the SB1 route, at the end, says how the first of these is set up and read for a bank with the adapter `sb1` (T187); it changes no code.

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

**After an answer that was not complete** (T182, `src/ingest/SPEC.md` § Incomplete answer, What it means for the readers). Its balance is
saved, but items that the balance includes can be missing and come only with a later response. Rules 2 and 4 cannot see this, because
nothing in the store shows which answers were complete:

- When the first used balance is of such an answer, each of these items opens a gap that stays, although nothing is missing any more. That
  happens when the first import was not complete and the first complete answer came on a later day. The user of the app then sets
  `accounts[].balance_check_from` to a day whose last answer was complete.
- A later balance of such an answer does no lasting harm. One of a day after `importedTo` is used only once a complete answer has brought the
  missing items, and the gap is then solved (§Gaps, step 3). One of the day `importedTo` itself can show an unconfirmed gap until then.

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
integer ≥ 1, two balances have the same number, or `toleranceOre` is not a safe integer ≥ 0. This is checked first, for
every balance and record, so also when a balance is not used or the result would be `unknown`. Dates are only compared
with each other, as text; whether they are valid is checked before (§Reading the stored data).

With at least two used balances, it also throws `RangeError` when one of these values of a used balance `k` is outside the
safe range (below `-Number.MAX_SAFE_INTEGER` or above `Number.MAX_SAFE_INTEGER`): `records(k)`,
`amount(k) − records(k)`, its drift, or its `step` (§Gaps). These values are exact. A partial sum outside the range on
the way to a value inside it is no fault, and neither is the sum of a run of gaps. So core `sum`, which throws on a
partial sum, cannot be used for `records(k)` as it is: the order of the records would then decide. The order of
`balances` and `records` has no effect, neither on the result nor on whether the function throws.

#### Rules from the config

`balanceCheckRules` finds the account's bank and that bank's profile. The first that applies:

1. The bank has no profile, or the profile has no `balance_type` or no `balance_check`: `not-configured`. A bank or
   profile that is not in the config gives the same; that never happens with a config that `src/config` has loaded.
2. `balance_check.includes_pending` is true: `balance-includes-pending`. The store does not keep when an item was first
   seen as pending, so the change of such a balance cannot be explained from stored data. The user of the app can name a
   booked type in `balance_type` when the bank delivers one.
3. Else the rules: `balanceType` is `balance_type`, `sign` is `balance_check.sign`, `from` is the account's
   `balance_check_from` or null, and `toleranceOre` is `alerts.balance_mismatch_tolerance_ore`.

Nothing is guessed from a bank, a balance type code or the kind of the account. A stored balance has the sign that the bank
delivered (`src/core/SPEC.md` §Adapter output types, "Sign of a balance"; `src/adapters/enable-banking/SPEC.md` A24), and
only `sign` says how to read it. One other module reads the sign of a stored balance: `src/planner-baseline` (T173) takes
`sign` from the rules that `readStoredBalances` gives, for the balance of a card that it only passes on to be shown
(`src/planner-baseline/SPEC.md` § Reading).

#### Reading the stored data

`checkBalances` handles the accounts one at a time, in config order. For an account without rules it reads nothing, and
the result is `unknown` with the reason. For every other account it reads, in this order:

1. `imports.balances`;
2. the day up to which transactions were imported, with `storedImportedTo` of `src/ingest/index.ts` (T088,
   `src/ingest/SPEC.md` §Imported day);
3. the records, with `storedRecords` of `src/ingest/index.ts`.

What each read gives is checked before the next read starts.

The balances come first, so an import that runs at the same time and handles a newer response can only add records with
higher numbers, which count for none of the balances that were read. No lock is needed.

The first failure ends the account, and the next account is still checked. Nothing is skipped or repaired:

| Code | When |
|---|---|
| `storage` | a store call gives an error, throws or rejects |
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

A separate small command, in its own module `src/check-command`, started with `pnpm finance:check`. It is specified in
`src/check-command/SPEC.md` §Check command (T090), which gives the exact lines and messages. These are the requirements
for it:

- It reads the config and the two store secrets, opens the store, calls `checkBalances` once and prints the result. It
  contacts no bank and no Actual server, opens no port and changes no import data. It can run at any time, also during
  an import. Amended by T102: it also reads the public files in `data/`, for the line of the tax card. Amended by T107: with
  `--show-imports` it also reads how far the import of each account has come, for the lines of the imports.
- By default it prints one line per account with the account's id, the kind, the reason or code, and the counts
  `compared`, `newerNotCompared` and the number of gaps. As with the import command, it prints no amount and no date, so
  the output can go to a log.
- With `--show-amounts` it also prints `from`, `to` and `difference` of the account and of each gap. That is how the
  user of the app sees the difference itself. The option is refused when stdout is not a terminal, so amounts do not end
  up in a log file or a mail of the scheduler. Amended by T102: the option also adds the amounts of the tax card to its line.
- Exit codes: 0 when every account is `equal`, `unconfirmed` or `unknown`; 1 when the command was refused; 2 when an
  account is `mismatch` or `error`. An `unknown` account is always named as such in its line. Amended by T095: 2 and never 0
  when the transfers are `error` (§What shows the pairs). Amended by T102: also 2 and never 0 when the tax card is `error`, because
  `data/` cannot be loaded, whatever the accounts and the transfers give and also when no account is configured. A tax-card gap of
  any size and an `unknown` one do not change the code (`src/check-command/SPEC.md` §Exit codes, CG5 to CG7). Amended by T107: with
  `--show-imports`, also 2 and never 0 when the import of an account is `error`, because its stored state cannot be read or is not
  valid, also when every account is `equal`, `unconfirmed` or `unknown`. An account that was never tried or never imported, and any
  imported day, do not change the code. Without that option the stored state counts only as far as `checkBalances` reads it (CP8 there).

The line of the tax card and those of the imports are no result of this module. `src/check-command/SPEC.md` §Output, Tax card and
Imports, specifies them.

#### What alerts read

Alerts (`src/alerts/SPEC.md` §Balance that does not match, T096) get the result of `checkBalances`. They report the gaps of
a `mismatch` with `confirmed: true`. An account and the `to` of a gap name one condition, so each gap is reported once. An
`error` is one alert until the account can be checked again. `unconfirmed` is never an alert, and neither is an account that
has been `unknown` or has had `newerNotCompared` above 0 for a long time. The alert's text has no amount; it names the
command.

`src/alerts` imports only types from `src/reconcile/index.ts`. The alert command (`src/alert-command`, not built yet) calls
`checkBalances` and gives the result to alerts (`src/alerts/SPEC.md` §What runs the alerts). The other direction stays forbidden (`src/reconcile/CLAUDE.md` §Imports), so there is no import cycle.

#### Privacy and imports

- Results hold amounts and days and are financial data. This module logs nothing, and no error or message of it carries
  an amount, a date, a record id, a `rawRef` or text from a bank or an exception.
- The module imports only the index files of `src/core`, `src/config`, `src/store` and `src/ingest`. From the last one it
  uses only `storedRecords`, `storedImportedTo` and types. No package and no `node:` built-in.

<a id="transfer-matching"></a>

### Transfer matching

A transfer between two accounts in the instance config is stored as two records: money out of one account and the same
amount into the other. This part finds the two records and gives them as a pair. It uses only account, booking date and
amount, so a pair means "these two look like one transfer", not a proof (§Open questions). It reads and reports. It
never changes a record or an entry in Actual, and it never writes to the store.

```ts
import type { IsoDate, Money } from "../core/index.js";
import type { InstanceConfig } from "../config/index.js";
import type { ImportRepository } from "../store/index.js";

// ---- Match (pure) ----

/** One booked record, with only what matching uses. `id` is the id of the stored record. */
export type TransferRecord = {
  readonly accountId: string;
  readonly id: string;
  readonly bookingDate: IsoDate;
  /** Signed øre; negative is money out. */
  readonly amount: Money;
};

/** The two sides of one transfer: `from.amount` is negative, and `to.amount` is its opposite. */
export type TransferPair = { readonly from: TransferRecord; readonly to: TransferRecord };

/** The result of matching. A record that is in neither list has no partner. */
export type TransferMatches = {
  readonly pairs: readonly TransferPair[];
  /** Groups of at least three records that could be paired in more than one way; none of them is in a pair. */
  readonly ambiguous: readonly (readonly TransferRecord[])[];
};

/** Finds the transfers among the records of all accounts. Pure. `RangeError` as in §Wrong input to matching. */
export function matchTransfers(records: readonly TransferRecord[], maxDays: number): TransferMatches;

// ---- Read and match ----

/** The transfers between the configured accounts, or why they were not looked for. */
export type TransferCheck =
  | { readonly kind: "matched"; readonly matches: TransferMatches }
  | { readonly kind: "not-configured" }
  | { readonly kind: "error"; readonly accountId: string; readonly code: "storage" | "stored-invalid" };

/** Matches the stored booked records of all configured accounts. Only reads the store. Never rejects. */
export function findTransfers(imports: ImportRepository, config: InstanceConfig): Promise<TransferCheck>;
```

#### Which records can be a pair

Two records are **candidates** for each other when all of this holds:

1. Their `accountId`s differ. A payment and its refund in one account are never a transfer.
2. Their amounts are exactly opposite and not zero. There is no tolerance: a transfer with a fee taken from the amount
   is not found.
3. Their booking dates are at most `maxDays` calendar days apart, in either order. Banks can date the two sides
   differently, so the money may come in before it goes out.

Days are counted as in `src/ingest/SPEC.md` §Dates, with an internal date helper of this module.

#### Order of matching

For each distance `d` = 0, 1, … up to `maxDays`:

1. Take the records that are not in a pair or an ambiguous group yet. Join every two of them that are candidates and
   whose booking dates are exactly `d` days apart. Records that are joined, directly or through others, form a
   **group**. A record that is joined to nothing is in no group and goes on to the next distance.
2. A group is paired when it has as many records with money out as with money in, all those with money out have the same
   account and booking date, and so do all those with money in. Both sides are sorted by `id`, and the first is paired
   with the first, and so on. A group of two is the usual case. In a larger one it makes no difference which records are
   paired: for each record the other account, the other date and the amount are the same in every choice.
3. Every other group is ambiguous, and it is reported as a whole. Its records are not used at a larger distance, because
   that would be a guess.

So a nearer partner always wins over one further away, and a tie is never settled by a guess. What is left in the end is
in neither list. That is not an error: most records are ordinary purchases, and the other side can arrive later or
belong to an account that is not in the config. A `maxDays` above the number of days between the first and the last
booking date gives the same result as that number, so a very large one needs no more work.

**Order of the result.** Records are compared by `bookingDate`, then `accountId`, then `id`, each by UTF-16 code unit
(`<`), never by locale. A group is sorted this way, the groups are ordered by their first record, and the pairs by their
`from`. The order of the input has no effect.

#### Wrong input to matching

`matchTransfers` throws `RangeError`, with a message that names only the argument, when `maxDays` is not a safe integer
≥ 0, a `bookingDate` is not a valid date (`src/ingest/SPEC.md` §Dates), or two records have the same `accountId` and
`id`. An `amount` is `Money`, as its type says, and is not checked again.

#### Reading the stored records

`findTransfers` takes `maxDays` from `reconcile.transfer_match_days`. Without that section the result is
`not-configured`, and nothing is read. Else it reads each configured account once, one at a time and in config order,
with `storedRecords` of `src/ingest/index.ts`. It keeps the `booked` records, makes a `TransferRecord` of each with
exactly its four keys, and calls `matchTransfers` once with those of all accounts together.

- A pending record is not used until it is booked, because its amount and date can still change. A vanished one is never
  used.
- Every account in `accounts` counts, whatever its `kind`, `on_budget` or `actual`. Stored records of an account that is
  no longer in the config are not read.
- **An account that cannot be read ends the whole search**, with no pairs at all: without its records, another account
  could be taken for the other side. The result names the first such account, and no further account is read. The code
  is `storage` when the store gives an error or the call rejects, and `stored-invalid` when `storedRecords` says so or
  gives the same `id` twice.
- After these checks `matchTransfers` does not throw: `src/config` has checked the number of days, and `storedRecords` the
  dates and amounts.
- Nothing is stored. The pairs are computed from the stored records at each call, so they can change when a record
  arrives later, for example a nearer partner. This also covers an import that runs at the same time: a side that was
  missed is there at the next call.

#### What shows the pairs

The check command that §What runs the check describes (`pnpm finance:check`) also shows the transfers (T095;
`src/check-command/SPEC.md` §Output gives the exact lines). These requirements are added to the ones listed there:

- After the balance check it calls `findTransfers` once. After the lines of the accounts it prints one line for the
  transfers, with the kind and, for `matched`, the number of pairs and of ambiguous groups; for `error`, the account's
  id and the code. That line has no amount and no date.
- With a further option, `--show-transfers`, it also prints each pair (both account ids, both booking dates and the
  amount) and each ambiguous group (account id, booking date and amount of every record). Like `--show-amounts` it is
  refused when stdout is not a terminal. It never prints a record's `id` or text.
- `error` gives exit code 2, also when every account is `equal`. `not-configured` and ambiguous groups do not change the
  exit code: a group can stay ambiguous forever, and it is not a fault.

Alerts do not read the transfers.

#### Privacy of the transfers

§Privacy and imports holds for this part too. A record's `id` can contain amounts, dates and description text
(`src/ingest/SPEC.md` §Keys), so a result is financial data and is never logged. Matching never reads a description, a
source field or an account number.

<a id="balance-in-actual"></a>

### Balance in Actual

The balance check reads only stored records, so it cannot see what is wrong in Actual itself. This part compares the cleared balance
that a push read back from Actual with the newest usable stored balance of the bank, for one account. It reads and reports, like the
rest of this module.

**The approved text is `src/push-command/SPEC.md` §Balance in Actual (T111).** It has the signatures, the rules, the faults and the
reasons for them, and they are not repeated here. This table says what the module offers and where its rules are; the names in the last
column are headings there:

| Export of `src/reconcile/index.ts` | What it does | Rules |
|---|---|---|
| `readStoredBalances` | Reads the balances and the imported day of one account from the store, and gives them with the rules from the config. Never rejects | "Reading and checking" |
| `compareWithActual` | Compares the cleared balance with the newest usable stored balance. Pure; throws `RangeError` for wrong input | "What is compared", "Result", "Wrong input" |
| `checkActualBalance` | Takes what `readStoredBalances` gave and what was pushed, and gives the result of the comparison or a fixed code. Pure; never throws | "Reading and checking" |
| the types `StoredBalances`, `ActualComparisonInput`, `ActualComparison`, `ActualUnknown`, `ActualCheckError`, `StoredBalancesResult` and `PushedAccount` | Their inputs and results | "Who does what" |

From this SPEC the part uses, unchanged: the types and `balanceCheckRules` of §Balance check, §Which records count for a balance, the
four rules of §Which balances are used, the sign as in §Gaps, the first checks of §Wrong input, and the checks of a stored balance and
of a `rawRef` in §Reading the stored data. So a change to one of these changes this part too. Nothing in the balance check or in
transfer matching changes.

- Actual's balance comes in as an amount, in `cleared`. The module still imports nothing of `src/actual-sync`.
- §Privacy and imports holds for this part too.
- The push command calls `readStoredBalances` and `checkActualBalance` (T114), by "In the push command" there. `compareWithActual` is
  called only inside this module.
- `src/planner-baseline` (T173) also calls `readStoredBalances`, to show the balance of a card. It compares nothing, so it may call it after
  the records are read (`src/push-command/SPEC.md`, "Reading and checking").

## Acceptance criteria

### Balance check (T085)

Specified in T085, built in T089. Tests use synthetic records and balances. BC2 to BC8 need no store; BC9 to BC12 use a fake
or temporary store.

- [ ] BC1 `src/reconcile/index.ts` exports exactly the types and the three functions of §Balance check, with these
      signatures. A test that reads the module's source files (not its tests) finds only the imports that §Privacy and
      imports allows.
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
- [ ] BC7 `compareBalances` throws `RangeError` in each case of §Wrong input, a wrong number of a balance that is not used
      included. It does not change its input, and the order of `balances` and `records` has no effect on the result. With
      `M` = `Number.MAX_SAFE_INTEGER`, records with number 1 and the amounts `M`, 1 and −1 do not throw in any order,
      with two balances of 0 (`equal`, difference 0); the amounts `M` and 1 throw in both orders.
- [ ] BC8 `balanceCheckRules` gives each result of §Rules from the config: a bank without a profile, a bank and a profile
      that are not in the config, a profile without `balance_type`, one without `balance_check`, `includes_pending`
      true, and the rules with both values of `sign`, with and without `balance_check_from`.
- [ ] BC9 `checkBalances` returns one result per configured account, in config order, and an empty list without accounts.
      For an account without rules it makes no store call. For every other one without a failure it reads the balances,
      the imported day and the records once each, in that order. It never calls `commit`, and the stored data is the
      same before and after.
- [ ] BC10 With a store that holds records, a state and balances in the forms of `src/ingest`, `checkBalances` gives the
      result of `compareBalances` for the same data. Pending and vanished records have no effect on it.
- [ ] BC11 Each fault in a stored balance (a missing or extra key, another account, an amount that is not `Money`, an
      empty type, a wrong date, a wrong `rawRef`, a number that occurs twice) and a wrong `rawRef` of a booked record
      give `stored-invalid` for that account. An error or a rejection of each of the three reads, and an amount out of
      range, give the code in the table of §Reading the stored data. After a failure there is no further read for that
      account. The other accounts get their normal result.
- [ ] BC12 `checkBalances` never rejects and writes nothing to `console`. With distinctive markers in the text of a
      stored balance, a record and a store rejection, no `error` or `unknown` result and no message of a `RangeError`
      holds a marker.

### Transfer matching (T086)

Specified in T086, built in T092. BC1 lists the exports of the balance check alone; with this part, `index.ts` has those and
the ones of TM1. TM2 to TM8 need no store; TM9 to TM12 use a fake or temporary store with synthetic records in the form of
`src/ingest`.

- [ ] TM1 `src/reconcile/index.ts` also exports exactly the types and the two functions of §Transfer matching, with these
      signatures, beside those of BC1.
- [ ] TM2 Every row of the Transfer matching examples below passes as a test of `matchTransfers`; the fixture carries
      `"_synthetic": true`.
- [ ] TM3 Two records alone are paired exactly when they are candidates: two with one account, with amounts that differ by
      one øre, with the same sign, or with amount 0 give two empty lists. `maxDays` days apart is paired and one day more
      is not, with either side first, also across the end of a month, of a year and of February in a leap year and in
      another year.
- [ ] TM4 With two possible partners at different distances the nearer one is paired. The other is paired when
      exactly one candidate is left for it within `maxDays`, and is in neither list when none is left.
- [ ] TM5 A group that §Order of matching, step 2, does not pair is in `ambiguous` as a whole. None of its records is in a
      pair, also when a free candidate exists at a larger distance.
- [ ] TM6 Two and three equal records on each side, each side with one account and one date, are paired in the order of
      `id`. With one record more on either side, or one record of a side in a third account or on another date at the same
      distance, the whole group is ambiguous.
- [ ] TM7 The pairs, the groups and the records in a group have the order of §Order of matching, with ids for which
      code-unit order and locale order differ. The order of `records` has no effect, and the input is not changed. An
      empty input gives two empty lists.
- [ ] TM8 `matchTransfers` throws `RangeError` for a `maxDays` of −1, 1.5, `NaN` and 2^53, for a `bookingDate` that is not
      a valid date (`"2026-02-30"`, `""`), and for two records with the same `accountId` and `id`. The same `id` in two
      accounts is accepted, and so is a `maxDays` of 2^53 − 1, with the result at once. No message holds a value of a
      record.
- [ ] TM9 `findTransfers` without the section `reconcile` gives `not-configured` and makes no store call. With it, it reads
      each configured account once, in config order, and gives `matched` with the result of `matchTransfers` for the
      booked records of all of them, each with exactly four keys. Without accounts both lists are empty. It never calls
      `commit`, and the stored data is the same before and after.
- [ ] TM10 Pending and vanished records, and records of an account that is not in the config, have no effect on the result.
      A pending record that would complete a pair does so once it is stored as booked.
- [ ] TM11 When the records of one account give a store error, a rejection, `stored-invalid` or the same `id` twice, the
      result is `error` with that account and the code of §Reading the stored records, without pairs, and no later account
      is read.
- [ ] TM12 `findTransfers` never rejects and writes nothing to `console`. With distinctive markers in the description, a
      source field and `rawRef` of the stored records and in the text of a store rejection, no result holds a marker. (The
      `id`s in the test have none, because a result does hold those.)

### Balance in Actual (T111)

Specified in T111, built in T113. The criteria are BA1 to BA7 of `src/push-command/SPEC.md` §Acceptance criteria, Balance in Actual,
with their tests in this module. BC1 and TM1 list the exports of the other two parts; with this part, `index.ts` has those and the ones
of BA1. The tests phase may change exactly one check in an approved test, its title included: the list of exports in
`src/reconcile/balance-check.exports.test.ts`. BC2 to BC12 and TM2 to TM12 hold unchanged.

## Invariants

- A mismatch is reported with the difference in øre; it is never auto-corrected.
- An account of which nothing could be compared is never reported as equal.
- A transfer is matched only between accounts listed in the instance config.
- Matching is deterministic: same input, same pairs.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

Property tests for `compareBalances`, over generated balances and records with amounts small enough that no value leaves the
safe range (§Wrong input):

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

Property tests for `matchTransfers`, over generated records with few different accounts, dates and amounts (0 included), so
that ties occur, and `maxDays` from 0:

- Same input gives the same result, in any order of `records`.
- A record is in at most one pair or ambiguous group, and every record in the result is in the input.
- In every pair the two are candidates (§Which records can be a pair), and `from.amount` is negative.
- Every ambiguous group has at least three records, of at least two accounts, all with the same absolute amount, and with
  both signs.
- No two records that are in neither list are candidates. A record in neither list is no candidate, at the distance of a
  pair or nearer, for a side of that pair.
- With `maxDays` one higher, every pair and every ambiguous group is still in the result.
- Records with different absolute amounts have no effect on each other: matching them apart gives the same pairs and
  groups as matching them together.
- Turning the sign of all amounts round gives the same pairs with `from` and `to` changed over, and the same groups.

The property tests for `compareWithActual` are listed in `src/push-command/SPEC.md` §Invariants. The last one ties it to
`compareBalances`.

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

### Transfer matching (T086)

Records `a1` and `a2` are in `acc-001`, `b1` and `b2` in `acc-002`, `c1` and `c2` in `acc-003`, with these names as ids. Dates
are month-day of 2026. "Out" is an amount of −50000 øre and "in" one of 50000. `maxDays` is 3 unless stated. `a1→b1` is a pair
from `a1` to `b1`, and `[…]` is an ambiguous group. A record that Expected does not name is in neither list.

| # | Records | Expected |
|---|---|---|
| T1 same day | `a1` 03-02 out, `b1` 03-02 in | `a1→b1` |
| T2 arrives later | `a1` 03-02 out, `b1` 03-04 in | `a1→b1` |
| T3 money in is dated first | `a1` 03-02 out, `b1` 03-01 in | `a1→b1` |
| T4 three days, across a month end | `a1` 02-27 out, `b1` 03-02 in | `a1→b1` |
| T5 four days | `a1` 02-27 out, `b1` 03-03 in | none |
| T6 `maxDays` 0, same day | as T1 | `a1→b1` |
| T7 `maxDays` 0, next day | `a1` 03-02 out, `b1` 03-03 in | none |
| T8 the nearer one wins | `a1` 03-02 out, `b1` 03-03 in, `c1` 03-02 in | `a1→c1` |
| T9 two transfers near each other | `a1` 03-02 out, `a2` 03-04 out, `b1` 03-02 in, `c1` 03-04 in | `a1→b1`, `a2→c1` |
| T10 two accounts possible | `a1` 03-02 out, `b1` 03-02 in, `c1` 03-02 in | `[a1, b1, c1]` |
| T11 one day before and one day after | `a1` 03-02 out, `b1` 03-01 in, `b2` 03-03 in | `[b1, a1, b2]` |
| T12 equal numbers | `a1` and `a2` 03-02 out, `b1` and `b2` 03-03 in | `a1→b1`, `a2→b2` |
| T13 unequal numbers | `a1` and `a2` 03-02 out, `b1` 03-02 in | `[a1, a2, b1]` |
| T14 T13, and the other side a day later | as T13, `b2` 03-03 in | `[a1, a2, b1]` |
| T15 two senders, one receiver | `a1` and `b1` 03-02 out, `c1` and `c2` 03-02 in | `[a1, b1, c1, c2]` |
| T16 an ambiguous record is not used later | `a1` 03-02 out, `a2` 03-03 out, `b1` 03-02 in, `c1` 03-02 in | `[a1, b1, c1]` |
| T17 the pairs cross | `a1` 03-02 out, `a2` 03-03 out, `b1` 03-03 in, `b2` 03-05 in | `a1→b2`, `a2→b1` |
| T18 there and back on one day | `a1` 03-02 out, `a2` 03-02 in, `b1` 03-02 in, `b2` 03-02 out | `a1→b1`, `b2→a2` |
| T19 one account | `a1` 03-02 out, `a2` 03-02 in | none |
| T20 one øre more | `a1` 03-02 out, `b1` 03-02 with 50001 | none |
| T21 zero | `a1` and `b1` 03-02, both with 0 | none |
| T22 same sign | `a1` 03-02 out, `b1` 03-02 out | none |

### Balance in Actual (T111)

The examples J1 to J20 of `compareWithActual` are in `src/push-command/SPEC.md` §Synthetic examples.

## Config options

Options are documented generically; owner values live in the private instance config.

Existing field that the balance check reads, besides `accounts`, `banks` and `profiles.<id>.balance_type`:

| Name | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `alerts.balance_mismatch_tolerance_ore` | Money, ≥ 0 | required | Largest difference that is not a gap | `0` |

Fields that T087 added to `src/config` for it (`src/config/SPEC.md` §Balance check options). They are optional:

| Name | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `profiles.<id>.balance_check` | object with exactly the two fields below | absent: accounts at banks with this profile are `unknown`, `not-configured` | How to read the balance that `balance_type` names | `{"includes_pending": false, "sign": "owed_negative"}` |
| `profiles.<id>.balance_check.includes_pending` | boolean | required within `balance_check` | Whether that balance already includes pending items; with `true` it cannot be checked | `false` |
| `profiles.<id>.balance_check.sign` | `"owed_negative"` \| `"owed_positive"` | required within `balance_check` | Whether the bank gives a debt, such as a used credit card, as a negative or a positive balance | `"owed_negative"` |
| `accounts[].balance_check_from` | `YYYY-MM-DD` | absent: all saved balances | First day whose balance is used. Moving it past an old gap that the user of the app has looked into starts the check again from that day | `"2026-03-01"` |

Section that T091 added to `src/config` for transfer matching (`src/config/SPEC.md` §Transfer matching options). It is
optional, so a config without it still loads:

| Name | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `reconcile` | object with exactly the field below | absent: transfers are `not-configured` | Settings of transfer matching | `{"transfer_match_days": 3}` |
| `reconcile.transfer_match_days` | integer 0–31 | required within `reconcile` | Most days between the booking dates of the two sides of a transfer. A higher value finds slower transfers, and more records that only look like one | `3` |

The upper bound 31 is a technical range check, not a bank's limit. Fractions, strings, `null` and values out of range are
rejected when the config is loaded, as everywhere in `src/config`.

§Balance in Actual needs no new option. It reads the fields of the balance check. The first day that is pushed
(`accounts[].actual.start_date`) comes in as an argument.

## Out of scope

The balance check is built in parts, in this order. The first three have their own task:

- T087, config: the fields of §Config options (`src/config/SPEC.md` §Balance check options).
- T088, ingest: `storedImportedTo` (`src/ingest/SPEC.md` §Imported day).
- T089, reconcile: the balance check of stored records (BC1 to BC12). It also corrects one comment in
  `src/core/types.ts`: that of `AccountBalance.amount` still says that negative means a debt, and gets the text of
  `src/core/SPEC.md`. The type does not change, so no approved test does.
- The check command, by §What runs the check: T090 wrote its SPEC. T093 built the function, and T094 the entry file and the
  new script.
- Comparing Actual's balance with the bank's balance: §Balance in Actual. A push returns `actualBalance`, which is not stored, so the
  comparison belongs to a run of the push. T111 wrote its spec, T113 built its types and functions in this module, and T114 builds the
  command's part. `src/push-command/SPEC.md` §Out of scope has what the comparison leaves out.

Not part of the balance check:

- Correcting a record, a balance or an entry in Actual, and proposing a correction.
- Finding which record is missing, doubled or changed.
- Checking a balance that includes pending items.
- Sending an alert, and remembering which gaps were reported (`src/alerts/SPEC.md`, T096).
- Storing results: they are computed again at each call.
- Accounts at banks on a route that saves no balance, loans, and balances that the user of the app enters by hand.
- A change to the rules of an import, to which balance is saved for a day, or to which type the adapter reports.

Transfer matching is also built in parts, each with its own task, in this order:

- T091, config: the section `reconcile` of §Config options, with the type `ReconcileConfig` (`src/config/SPEC.md` §Transfer
  matching options).
- T092, reconcile: matching transfers between stored records (TM1 to TM12). The tests phase may change exactly one check in an
  approved test, its title and comments included: the list of exports in the test of BC1, which then also has the names of
  TM1.
- T095, check command: show the transfers, by §What shows the pairs. `src/check-command/SPEC.md` has the line, the option and the
  exit codes (CT1 to CT11), and it names the approved tests of the command that this changes.

Not part of transfer matching:

- Creating or linking transfers in Actual. Push never makes a transfer (`src/actual-sync/SPEC.md` §Transfers); to change that
  is a decision about ADR 0014.
- Refunds and reversals, payments on loans, and transfers to or from an account that is not in the config.
- A transfer with a fee or an exchange between currencies, where the two amounts differ, and one that a bank books in parts.
- Using descriptions, account numbers or other source fields to choose between candidates.
- Storing pairs, and letting the user of the app confirm, reject or settle one.
- Saying which records have no partner, and limiting the output to a period.

## Open questions

Balance check:

- What the aggregator's documentation says about each balance type: whether it includes pending items, what sign a debt
  has, and what `reference_date` means [?] (fact `enable_banking.balance_semantics`). The code does not depend on the
  answer: the two profile fields are set in the instance config, and rule 3 leaves out a balance whose reference date
  leaves doubt.
- How far a real bank's balance and its list of transactions agree within one fetch [?]. When the list is behind by one
  fetch day and has caught up at the next, the gap stays `unconfirmed` and is then solved. When it is behind for longer, or
  when another item is behind at the next fetch day (corrected by T187, examples Q5 and Q6), a confirmed gap is reported
  and later disappears [L] (worked out from §Gaps). When it is behind at the very first balance used, the gap stays, and
  `balance_check_from` is the way to leave it out [L]. §Balance check on the SB1 route has every case.
- A bank that gives a balance as of an earlier day but no reference date would give false gaps [?]. To be checked before
  first use with that bank; without `balance_check` it is not checked. The SB1 route never has a reference date: the
  checks by hand are in §Balance check on the SB1 route.
- Whether accounts of different kinds at one bank can need different signs [?]. The field belongs to the profile, so
  they would then need two profiles, and so two entries in `banks`.
- With a closing balance whose reference date is the day before, days with new bookings are left out, so a very active
  account is compared less often [L].
- A changed credit limit shows as a gap when the balance includes the limit [L].

Transfer matching (T086):

- How many days real banks put between the booking dates of the two sides [?]. The code does not depend on the answer: the
  number is set in the instance config, and without it nothing is matched.
- How often two records that are no transfer look like one, for example a purchase from one account and a payment from someone
  else into another, with the same amount within the window [?]. Such a pair is wrong, and nothing in the stored account, date
  and amount shows it. It does no harm today, because a pair is only shown. Before anything else uses pairs, its spec must
  decide whether that is good enough.
- When equal amounts are sent on days near each other and the other side is always booked later, the nearest dates can
  belong to two different transfers, so the pairs cross (example T17). One transfer can then be left without a partner [L].
- Two equal transfers on one day whose other sides are booked on different days stay ambiguous (example T14), although both
  are transfers [U]. This keeps the rule simple and is never a wrong pair.

<a id="sb1-balance-check"></a>

## Balance check on the SB1 route

Specified in T187. **No code changes.** The rules of §Balance check already hold for an account at a bank with the adapter `sb1`: they
read stored records, stored balances and the profile, and nothing in them depends on a bank or an adapter (ADR 0003). This section says
which settings the user of the app gives, what the check says until then, and what its results mean on this route.

There is no new export, signature, config option or fact. The functions are `balanceCheckRules`, `compareBalances` and `checkBalances`
of §Balance check, and `compareWithActual` for the comparison after a push.

### What the check gets from this route

The adapter is specified in `src/adapters/sb1/SPEC.md` (§ Parsing, Balance; § The day of a transaction), and the import in
`src/ingest/SPEC.md` (§Import of a stored response, § SB1 route).

| Value | On this route | What follows |
|---|---|---|
| `balanceType` | `"balance"` or `"availableBalance"`, the names of the API. One balance is saved for each fetch: the one that the profile names, else `"balance"` | Rule 1 of §Which balances are used compares exactly this name |
| `referenceDate` | always null: the API gives no date | Rule 3 never leaves out a balance. So an active day is compared too, but nothing warns when the balance is older or newer than the list |
| `amount` of a balance | the sign as delivered | Only `balance_check.sign` says how to read it |
| `day` of a balance | the day of the fetch | as at the aggregator |
| `bookingDate` of a record | the day on which the item was performed, on or before the day on which the bank booked it [L] | Only rule 4 looks at it (below) |
| the number in `rawRef` | that of the answer that first listed the item as booked | It decides which records count, as at the aggregator |

In one fetch the list of transactions is asked for first, and the balance after it. So an item that is booked between the two requests
is in the balance one fetch before it is in the records (example Q3).

**The day of performance needs no new rule.** An item that is performed on one day and booked days later gets the number of the answer
that lists it as booked. Its day has no effect on that (example Q1). In rule 4 an earlier day can only leave out more balances, never
fewer, and only balances from before the first answer with a booked item. That happens when the first answers had no booked item at all: the
comparison then starts some days later, and an account that was `equal` can be `too-few-balances` again until the next day (example Q12).
It never opens a gap.

### Settings

| The profile of the bank | Result of the check |
|---|---|
| `profile: null` | `unknown`, `not-configured` |
| a profile without `balance_check` | `unknown`, `not-configured` |
| a profile with `balance_check` but without `balance_type` | `unknown`, `not-configured` |
| both, with `includes_pending: true` | `unknown`, `balance-includes-pending` |
| both, with `includes_pending: false` | the balances of that type are compared |
| `balance_type` is a name that this route does not deliver | `unknown`, `too-few-balances`. The import leaves the bank out and says why (`src/import-command/SPEC.md` § Banks on the SB1 route) |

- **The default profile gets no `balance_check`.** It is unknown [?] whether `balance` is the booked balance, whether either balance includes
  pending items, and which sign a debt has (fact `sb1.personal_client.api.balance_fields`). Until the user of the app has set
  `balance_check`, the result stays `unknown`. Nothing is guessed.
- **The import and the check may differ about a missing `balance_type`.** `checkBank` fills in `"balance"`, so the import saves that balance.
  `balanceCheckRules` reads the config, finds no name and says `not-configured`. This stays so: the default belongs to the adapter,
  which this module may not import. Nothing is lost by it. Once the profile names `"balance"`, every balance that was saved under that name
  can be used, also those from before.
- **Which balance.** Recommended is `"balance"` [U]: it is the one that the import saves already. The checks by hand decide. After a change
  to the other name the comparison starts again, because only balances saved from then on have it (rule 1).
- **A profile of its own after the first import** must have the values of the default profile in `dedup_fields`, `amount_sign` and
  `booking_date_field` (`src/adapters/sb1/SPEC.md` § Profiles). Other `dedup_fields` give new keys, and another `amount_sign` turns the amounts
  round, so items could be stored twice. It is simplest to write the profile before the first import, without `balance_check`, and to add that later.
- **The profile holds for all accounts of the bank.** So `balance_check` is set only when it is right for each of them.
- **The tolerance** (`alerts.balance_mismatch_tolerance_ore`) is no remedy for a lag: it holds for every account, and it would hide real gaps.

A synthetic profile, equal to the default one apart from its last field (`consent_days` is not used on this route):

```json
{
  "consent_days": 20,
  "dedup_fields": ["transaction_date", "amount"],
  "pending_has_stable_id": false,
  "amount_sign": "debit_negative",
  "booking_date_field": "transaction_date",
  "balance_type": "balance",
  "balance_check": { "includes_pending": false, "sign": "owed_negative" }
}
```

### When the balance and the list differ

An item is in the balance from one fetch on, and in the records as booked from the same or another fetch on. How often they differ at this bank is
unknown [?]. For an expense the difference is **negative** while only the balance has it, and **positive** while only the records have it. For
money in it is the other way round.

| Case | The check says | Right? | What the user of the app can do |
|---|---|---|---|
| Both at the same fetch, whatever the day of performance (Q1) | `equal` | yes | nothing |
| One is one fetch ahead, and both agree at the next (Q2, Q3) | `unconfirmed`, then `equal` | yes | nothing |
| One is two or more fetches ahead (Q4) | `unconfirmed`, then `mismatch` with a confirmed gap, then `equal` | a false `mismatch` that goes away by itself | wait for the next imports; when it happens often, take `balance_check` out |
| Each lag is one fetch, but another item lags at the next fetch (Q5, Q6) | `mismatch` from the second fetch on, until a fetch at which both agree | the same | the same |
| Two items open one gap and arrive at different fetches (Q7) | `mismatch` with two gaps in between, then `equal` | the same | the same |
| They differ at the first balance that is used (Q8, Q9) | a gap that stays | a false `mismatch` that does not go away | compare the bank's own list of these days with the entries in Actual; when nothing is missing, set `accounts[].balance_check_from` to the last day of the gap (`to`) |
| The balance includes an item while it is pending | as when the balance is ahead: the gap goes when the item is booked | a false gap | name the other balance, or set `includes_pending: true` |
| The item was never listed as booked while a window covered its day | a gap that stays | yes: a record is missing | a higher `ingest.fetch.overlap_days` asks for older days again. When the item then arrives, the gap is solved (§Gaps, step 3) |
| The day of a booked item changed later, and it is stored twice (Q10) | a gap that stays, with the opposite sign of the item | yes: the records are wrong | look at the entries of these days; `balance_check_from` starts the check after the gap |

- With several fetches a day only the last balance of the day is kept, so a lag that ends before the last fetch of the day leaves no trace.
- A lag that ends leaves nothing behind: with tolerance 0 the result is `equal` as soon as the newest used balance agrees with the records (§ Invariants on the SB1 route).
- **Lags in a row are a known limit** of the rules in §Gaps, at every bank. A gap is confirmed when a newer balance has not solved it, and a new
  lag looks like that. Nothing in the stored data tells the two apart. The rules stay, because a change would also change the results at the
  aggregator, and whether it happens is unknown [?]. Each such gap can give one alert (§What alerts read).

### An answer that was not complete

`src/ingest/SPEC.md` § Incomplete answer, What it means for the readers, and §Which balances are used above hold unchanged, and this
route needs no more. An incomplete answer is likelier here, because one item that cannot be read is enough for it. What the user of the app then sees:

- The imported day stands still, so balances of later days are not used. The result stays that of the last complete answer, and `newerNotCompared` rises
  (example Q13). This is no fault of the balance, and the alert "import stopped" covers it. The next complete answer makes the
  balances usable.
- A gap that opened on the imported day itself stays `unconfirmed` until then.
- When the first complete answer came on a later day than the first import, `balance_check_from` is set to a day whose last answer was complete.

### The comparison after a push

`src/push-command/SPEC.md` §What is compared and §Result hold unchanged. Three things are different or easy to miss on this route:

- **Items around `start_date`.** A record has the day of performance, so an item that was performed before `accounts[].actual.start_date` is not pushed, also when the
  bank booked it on that day or later. But the bank's booked balance of the evening before `start_date` does not have it yet. With that balance as the starting balance
  Actual lacks the item, and every push shows its amount as a `mismatch` (example Q14). So on this route the starting balance is the bank's booked balance at the end of
  the day before `start_date` **plus every item performed before `start_date` that was booked later**. Until such an item is booked, the push then shows it as a difference; after that
  the two agree. The user of the app sees nothing of this in the balance check, which does not read Actual.
- **Lags in a row** give a `mismatch` here too, until a fetch at which both agree (example Q15). A lag at the first balance does no lasting harm here, because only the two newest are compared.
- **A credit limit** in `"availableBalance"` does not disturb the balance check, but it is a constant difference after every push (example Q16).

### Checks by hand before the result is relied on

Done by the user of the app with the user's own access, outside this repository. Only the rule is reported, never the data. The runbook (T188) takes this list over. Steps 1 to
4 come before `balance_check` is set. No command shows a stored balance, so the last answer comes from a trial: step 5 sets the field, and step 6 decides whether it stays.

1. **The sign of money out** has been checked (`src/adapters/sb1/SPEC.md` § Open questions of parsing). It comes first, because a wrong `amount_sign` together with a wrong `sign` gives `equal`
   (example Q11).
2. **The profile** is the bank's own, with the values that §Settings names, and it has `balance_type`.
3. **The first complete answer**: when it came on a later day than the first import, `balance_check_from` is set.
4. **The sign**: an account with money in it shows it as a positive balance [L], which is `owed_negative`. What the bank gives when an account owes money is unknown [?]. When an account
   of the bank can be overdrawn, the first time that it happens is looked at too: a gap of twice the amount owed means that the sign is not the expected one, and `balance_check` is taken out.
5. **Trial**: `balance_check` is set to `{ "includes_pending": false, "sign": "owed_negative" }`. After each import `pnpm finance:check --show-amounts` is run in a terminal, over days that have at least one expense, one
   payment in, and one item that is first pending and booked on a later day. During the trial a `mismatch` gives exit code 2, and it says nothing about the records yet.
6. **What was seen**:

| Seen | Meaning | Then |
|---|---|---|
| `equal` on all days, also while the item was pending | the settings are right | they stay |
| a gap of twice each change | `sign` or `amount_sign` is wrong | step 1 again |
| a gap of the pending item that goes away when it is booked | the balance includes pending items, or counts an item before the list does | try the other `balance_type`, or set `includes_pending: true` |
| a gap of an item after the list has it as booked, which goes away later | the balance counts items later than the list | rare: the settings stay. Often: `balance_check` is taken out |
| a gap that stays | one of the cases that stay in §When the balance and the list differ | as there |

### Acceptance criteria on the SB1 route

For the tests-only follow-up task (§ Out of scope on the SB1 route). They describe what the present code does, so each test passes without a change to code or to an approved test. When one fails, the task stops and
reports it. BV1 to BV4 and BV9 are tests of this module and import no adapter. BV5 to BV8 run the functions of the import command and the check command on one store, with a fake bank and a fixed
clock, as the tests of T101 do. (T190: from the code task of `src/adapters/sb1/SPEC.md` § Cut lists on, the fake bank also has older items than each window, so that an answer without errors is shown to be complete. These
items are never imported, and BV5 to BV8 do not change.) In these, a day is a day with one import, `acc` is one account at an SB1 bank with a booked item in the first answer, every other change of its balance is explained by an item unless stated, and "own profile" is
the synthetic one of §Settings.

- [ ] BV1 **Lags.** Every row Q1 to Q13 gives the named results of `compareBalances` at each stage; the fixture carries `"_synthetic": true`.
- [ ] BV2 **After a push.** Every row Q14 to Q16 gives the named results of `compareWithActual`; the fixture carries `"_synthetic": true`.
- [ ] BV3 **Days.** With `referenceDate` null, any other `bookingDate` for records whose number is above the lowest one gives a deep-equal result of `compareBalances`. With an earlier `bookingDate` for a
      record with the lowest number, the balances used are the same or fewer, and each one left out has a number below that one.
- [ ] BV4 **Settings.** `balanceCheckRules` gives the result of each of the first five rows of §Settings, for a bank with the adapter `sb1` and for both names of the balance. For the rows that give `unknown`, `checkBalances` makes no
      store call.
- [ ] BV5 **Default, then a profile of its own.** After two days with `profile: null` the line is `acc: unknown, not-configured`. With the own profile, and without a new import, it is
      `acc: equal, compared 2, newer not compared 0, gaps 0`. The import of a third day adds only the new items, the ids of the stored records stay the same, and the line has `compared 3`. With the own profile without
      `balance_type` it is `acc: unknown, not-configured`.
- [ ] BV6 **The other balance.** After two days with the own profile, `balance_type` becomes `"availableBalance"`. The line is `acc: unknown, too-few-balances` before and after the import of the third day, and
      `acc: equal, compared 2, newer not compared 0, gaps 0` after that of the fourth, also when that balance is higher than `balance` by a constant amount.
- [ ] BV7 **Incomplete.** Two days are complete. The answer of the third day has errors and lacks an item that the balance includes: `acc: equal, compared 2, newer not compared 1, gaps 0`. The answer of the fourth day is complete
      and has the item: `acc: equal, compared 4, newer not compared 0, gaps 0`.
- [ ] BV8 **Pending, then booked.** An item is pending on the second day and booked on the third, with the same `date`. When `balance` has it from the third day on, the line is `equal` on both days. When `balance` has it from the
      second day on, it is `acc: unconfirmed, compared 2, newer not compared 0, gaps 1` and then `acc: equal, compared 3, newer not compared 0, gaps 0`.
- [ ] BV9 **Invariants.** Property tests check every invariant below.

### Invariants on the SB1 route

With tolerance 0, `referenceDate` null and amounts small enough that no value leaves the safe range. An item has an amount, the number of the fetch from which the balance has it, and the number of the answer that first lists it
as booked. The first balance used agrees with the records.

- `difference` is the sum of the items that the newest used balance has and the records do not, minus the sum of those that the records have and it does not.
- The result is `equal`, without a gap, exactly when that difference is 0, whatever the lags before it were.
- The result is `mismatch` exactly when both the newest used balance and the one before it have a difference other than 0, and `unconfirmed` when only the newest has.
- Turning the amounts of all records round and choosing the other `sign` gives the same kinds, days and counts, and every difference with the opposite sign. So `equal` alone never proves that the two signs are right.

### Synthetic examples on the SB1 route

The setup and the notation are those of §Synthetic examples, Balance check, but the type of every balance and of the rules is `"balance"`. "After 3" is the result once the first three balances and the records with a number up to 3
are stored, with `importedTo` the day of balance 3 unless stated. Gaps are `from–to difference`, and "conf." means confirmed. Every row carries `"_synthetic": true`.

| # | Balances | Records | After 2 | After 3 | After 4 |
|---|---|---|---|---|---|
| Q1 performed days before | `[100000, 88000, 88000]` | `r0`, (2, 02-27, −12000) | `equal`, 0 | `equal`, 0 | |
| Q2 records one fetch ahead | `[100000, 100000, 88000]` | `r0`, (2, 03-02, −12000) | `unconfirmed`, 12000 | `equal`, compared 3, 0 | |
| Q3 balance one fetch ahead | `[100000, 88000, 88000]` | `r0`, (3, 03-02, −12000) | `unconfirmed`, −12000 | `equal`, compared 3, 0 | |
| Q4 balance two fetches ahead | `[100000, 88000, 88000, 88000]` | `r0`, (4, 03-02, −12000) | `unconfirmed`, −12000 | `mismatch`, gap 03-01–03-02 −12000 conf. | `equal`, compared 4, 0 |
| Q5 lags in a row | `[100000, 88000, 85000, 85000]` | `r0`, (3, 03-02, −12000), (4, 03-03, −3000) | `unconfirmed`, −12000 | `mismatch`, −3000, gaps 03-01–03-02 −12000 conf. and 03-02–03-03 9000 not conf. | `equal`, compared 4, 0 |
| Q6 the same with equal amounts | `[100000, 90000, 80000, 80000]` | `r0`, (3, 03-02, −10000), (4, 03-03, −10000) | `unconfirmed`, −10000 | `mismatch`, −10000, gap 03-01–03-02 −10000 conf. | `equal`, compared 4, 0 |
| Q7 one gap, solved in two parts | `[100000, 85000, 85000, 85000]` | `r0`, (3, 03-02, −12000), (4, 03-02, −3000) | `unconfirmed`, −15000 | `mismatch`, −3000, gaps 03-01–03-02 −15000 conf. and 03-02–03-03 12000 not conf. | `equal`, compared 4, 0 |
| Q8 the first balance lacks an item that is listed | `[100000, 88000, 88000]` | `r0`, (1, 03-01, −12000) | `unconfirmed`, −12000 | `mismatch`, gap 03-01–03-02 −12000 conf.; with `rules.from` 03-02 `equal`, 03-02 to 03-03, compared 2, 0 | |
| Q9 the first balance has an item that is not listed | `[88000, 88000, 88000]` | `r0`, (2, 03-01, −12000) | `unconfirmed`, 12000 | `mismatch`, gap 03-01–03-02 12000 conf.; with `rules.from` 03-02 `equal`, 03-02 to 03-03, compared 2, 0 | |
| Q10 one item stored twice | `[100000, 88000, 88000, 88000]` | `r0`, (2, 03-01, −12000), (3, 03-02, −12000) | `equal`, 0 | `unconfirmed`, 12000 | `mismatch`, gap 03-02–03-03 12000 conf. |
| Q11 signs | `[100000, 88000, 88000]` | `r0`, (2, 03-02, −12000), with `sign` `owed_positive` / the same with 5000 and 12000 as amounts, `owed_negative` / those, `owed_positive` | | `mismatch`, 24000 / `mismatch`, −24000 / `equal`, 0 | |
| Q12 no booked item in the first answer | `[100000, 88000, 88000]` | only (2, 03-01, −12000) / only (2, 03-02, −12000) | `too-few-balances` / `equal`, 0 | `equal`, 03-02 to 03-03, compared 2, 0 / `equal`, compared 3, 0 | |
| Q13 incomplete answers | `[100000, 88000, 83000, 83000]` | `r0`, (2, 03-02, −12000), with `importedTo` 03-02 from then on | `equal`, 0 | `equal`, compared 2, `newerNotCompared` 1, 0 | `equal`, compared 2, `newerNotCompared` 2, 0 |

For `compareWithActual`, with `startDate` 03-01, and `cleared` as Actual has it at that stage:

| # | Balances | Records | `cleared` | Expected |
|---|---|---|---|---|
| Q14 performed before `startDate`, booked after it | `[100000, 88000]` | `r0`, (2, 02-28, −12000) | after 2: 100000, the bank's balance as starting balance / after 1 and after 2: 88000, the item included | `mismatch`, 03-02, −12000 / `unconfirmed`, 03-01, 12000, then `equal`, 03-02, 0 |
| Q15 lags in a row | as Q5 | as Q5 | after 2: 100000 / after 3: 88000 / after 4: 85000 | `unconfirmed`, −12000 / `mismatch`, −3000 / `equal`, 0 |
| Q16 a limit in the balance | `[150000, 138000]` | `r0`, (2, 03-02, −12000) | after 2: 88000 | `mismatch`, 03-02, 50000; `compareBalances` gives `equal`, 0 |

### Config options on the SB1 route

None is new. `profiles.<id>.balance_type`, `profiles.<id>.balance_check`, `accounts[].balance_check_from` and `alerts.balance_mismatch_tolerance_ore` are in §Config options; what they mean here is in §Settings.

### Out of scope on the SB1 route

- Follow-up task: Tests only: the balance check on the SB1 route. BV1 to BV9 with the examples Q1 to Q16 and the invariants. No code, and no approved test changes. It is worth a task, because no approved test runs an import of this
  route and the check on one store, and because the results for lags are what the user of the app reads the trial by.
- Follow-up task: Reconcile: a balance that is often ahead of the list or behind it (spec). Only when the trial shows that lags in a row happen at a bank. It would say when a gap counts as confirmed, for every bank.
- A default for `balance_check` on this route, and showing a stored balance so that it can be compared by hand.
- A balance that includes pending items, credit cards on this route, and loans.
- Telling a lag from a missing record, and saying which item a gap belongs to.
- Marking in the store which answers were complete (`src/ingest/SPEC.md` § Out of scope of an incomplete answer).

### Open questions on the SB1 route

None holds up the tests. The first three are answered by the checks by hand.

- Whether `balance` is the booked balance, and whether either balance includes pending items [?] (fact `sb1.personal_client.api.balance_fields`).
- Which sign a balance has when the account owes money [?] (same fact).
- How many fetches the balance and the list can be apart, and how often [?].
- Whether an account that can be overdrawn needs another sign than the others of its bank [?]: §Open questions, accounts of different kinds.
