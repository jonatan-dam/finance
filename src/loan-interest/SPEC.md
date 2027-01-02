# Loan interest: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

Specified by T210; no code yet. T210 specifies the first part: what is read from the store (YR1 to YR6), and an addition to `src/loans` that gives the planned payment days of a loan (DL1 to DL6). Each is a code task of its own (§ Out of scope).
The second part, the interest itself, is only a draft at the end of this file (§ Draft: the interest of an income year). It has no acceptance criteria, and nothing is built from it before a follow-up spec task has completed it.

## Purpose

The module gives the tax projection the interest on each configured loan in one income year: what was paid according to the stored records, and a forecast for the rest of the year. The
finished result is the argument `loans` of `projectTax` (`src/tax/SPEC.md` § Projection), and next to it the reason for each loan whose interest is unknown.

The module exists because neither `src/tax` nor `src/loans` may import what is needed. It repeats no rule of `src/loans`: what a payment is, how it is divided, which payment day is missing
and how a schedule runs is decided there.

**Why the first part stands on its own.** What is read, and on which days a loan is paid, do not depend on the facts that are still unknown: for which year interest is deducted, and whether fees count. The interest itself
depends on both.

<a id="loan-interest-of-a-year"></a>

## Loan interest of a year

Reading and computing are two functions, as in `src/planner-baseline`: the computing is then pure, and one read serves several years. This section specifies the reading.

### Public API

```ts
import type { LoanConfig } from "../config/index.js";
import type { IsoDate } from "../core/index.js";
import type { LoanBalance, LoanPaymentRecord } from "../loans/index.js";
import type { Store } from "../store/index.js";

/** Why something could not be read. */
export type LoanInterestReadError = "storage" | "stored-invalid";

/** What the store holds for one account that a loan names. `records` is empty when `importedTo` is null. Financial data: never logged. */
export type LoanAccountData =
  | {
      readonly kind: "read";
      readonly accountId: string;
      readonly importedTo: IsoDate | null;
      readonly records: readonly LoanPaymentRecord[];
    }
  | { readonly kind: "not-read"; readonly accountId: string; readonly error: LoanInterestReadError };

/** The entered balances of one loan, as `readLoanBalances` gave them. */
export type LoanBalanceData =
  | { readonly kind: "read"; readonly loanId: string; readonly balances: readonly LoanBalance[] }
  | { readonly kind: "not-read"; readonly loanId: string; readonly error: LoanInterestReadError };

/** Everything that is read for the interest of any year. */
export type LoanInterestData = {
  /** One per account that is the `detection.from_account` of a loan, in the order in which the loans name them first. */
  readonly accounts: readonly LoanAccountData[];
  /** One per loan, in the order of the loans. */
  readonly loans: readonly LoanBalanceData[];
};

/** Reads the accounts and the entered balances of `loans`. Only reads the store. Never rejects. */
export function readLoanInterestData(
  store: Pick<Store, "imports" | "loanBalances">,
  loans: readonly LoanConfig[],
): Promise<LoanInterestData>;
```

The caller passes `config.loans`.

### Reading (`readLoanInterestData`)

The reads are one at a time, in this order:

| Step | For each | Reads |
|---|---|---|
| 1 | account that is the `detection.from_account` of a loan, once, in the order in which the loans name them first | `storedImportedTo`; then `storedRecords`, unless the first failed or gave null |
| 2 | loan, in order | `loanBalances.list`, then `readLoanBalances` on what it gave |

- **The imported day comes before the records.** An import between the two can then only add records that the day does not cover yet. The other way round, a payment could seem to be missing.
- **Without an imported day** the records are not read, because nobody can say which days they cover. `records` is then `[]`.
- **A failure does not end the read.** It makes that account or that loan `not-read`, and every other read is still made. The error is `stored-invalid` when `storedImportedTo`,
  `storedRecords` or `readLoanBalances` says so, and `storage` for every other error and for anything that throws or rejects. No message, cause or day is kept.
- Only `imports.state`, `imports.records` and `loanBalances.list` of the store are called. Nothing is written. Without a loan no call is made.
- The whole is not one transaction. A balance can be entered after the records were read; it then counts from the next read, or is newer than the records.
- All stored records of an account and all balances of a loan are given, whatever their date. Which of them count is for the function that computes.

### Privacy

The function logs nothing and stores nothing. `LoanInterestData` is financial data, and the records hold texts from the bank: a caller never logs or prints it. A `not-read` element holds only its three keys.

### Known limits

- After a first import that was not complete, the first days can lack records although they count as covered (`src/ingest/SPEC.md` § Incomplete answer).

<a id="planned-payment-days"></a>

## Planned payment days

One addition to `src/loans`. It changes no result of an existing function. The spec phase of its task moves this section to `src/loans/SPEC.md`.

```ts
/** The planned payment days of `loan` that lie in `days`, both ends included; ascending. */
export function loanPaymentDays(loan: LoanConfig, days: LoanDays): readonly IsoDate[];
```

- The days are the *planned payment days* of `src/loans/SPEC.md` § Due day: for a loan that maps to a `term`, one in every month from the first payment on; for one that maps to a `payment`, one in every calendar month. In a shorter month it is
  the month's last day.
- They go on after `term_months`. A payment holiday, an extra payment and a balance remove none.
- A day after 9999-12-31 does not exist. A loan whose first payment would be later has none. Without a day in the range the result is `[]`.
- `days` that are not valid throw `TypeError`, as in § Thrown errors of payment detection.
- **Rows of a schedule:** row `k` of `loanScheduleFromConfig(loan, balance, asOf, facts)` has the `k`-th of these days after `asOf`.

**Why an addition.** A schedule row has no day, and the interest of a year needs one for each row. Without this function this module would have to copy the rules for a short month and for the first payment, or misuse another function.
`missingLoanPayments` leaves out the days in a `full` holiday, and a schedule has a row for each of them. Nothing else of `src/loans` has to change: `checkLoanYear` gives the interest, the gaps and the rates, and `missingLoanPayments` the
payment days without a payment.

## Acceptance criteria

W1 to W9 and R1 are in § Synthetic examples.

### Planned payment days (an addition to `src/loans`)

- [ ] DL1 `src/loans/index.ts` also exports the function `loanPaymentDays` with the signature above, and no other new name. The imports and the source checks of `src/loans` stay as they are. Two approved tests change, only as stated below.
- [ ] DL2 W1 to W8 give the stated days: a short month and a leap year, both ends of the range, before the first payment, after the term, in a holiday, an empty range and a loan without a payment day.
- [ ] DL3 Rows: for the loans of W1 to W6 and balances above 0, the number of days after `asOf` and up to a day `d` equals `rows` of `compareLoanBalances` for a balance on `asOf` and one on `d`, as long as the schedule has not ended. For a loan with a
      rate from a fact series, the first row with a new rate is the one that follows the first of these days on or after the day before the new period (W9).
- [ ] DL4 Payments: the `dueDay` of every payment that `findLoanPayments` gives for the loan is among the days of a range that holds it. Without payments, balances and `full` holidays, every day that `missingLoanPayments` gives for a range is among them.
- [ ] DL5 Each `days` that is not valid throws `TypeError` with a message that holds no value: a `from` or `to` that is not a calendar date, and a `from` after `to`.
- [ ] DL6 Property tests (fast-check) over generated loans and ranges: the days rise strictly, lie in the range and have one in each calendar month that lies wholly in the range and after the month of the first payment. The result for a range is that for its two parts
      joined. The function changes no argument and accepts frozen ones.

**Approved tests that change (DL1).** The tests phase changes only these two, and only as stated. If any other approved test fails, it stops and reports it.

| Approved test | Change |
|---|---|
| `src/loans/amortisation.exports.test.ts`, "the runtime exports are exactly the six functions and DEFAULT_LOAN_CONVENTIONS" | its list `SPEC_FUNCTIONS` also holds `loanPaymentDays` |
| `src/loans/monthly-balances.exports.test.ts`, "exports exactly the 22 runtime names and the 42 types" | the expected names also hold `loanPaymentDays`: 23 runtime names and 42 types |

The titles of these two tests and of their `describe` blocks, and comments in the two files, may change to match.

### Reading

- [ ] YR1 `src/loan-interest/index.ts` exports the function `readLoanInterestData` and the types `LoanInterestReadError`, `LoanAccountData`, `LoanBalanceData` and `LoanInterestData`, and nothing else. The module imports only what
      `src/loan-interest/CLAUDE.md` allows, and uses no clock, no randomness, no process and no console.
- [ ] YR2 The store calls of R1 are exactly the stated ones, in that order, and none starts before the one before it has answered. An account that two loans name is read once. No other function of the store is called, and without a loan none is.
- [ ] YR3 `importedTo`, `records` and `balances` are what `storedImportedTo`, `storedRecords` and `readLoanBalances` give. For an account without an imported day (never imported, or only incomplete answers) `records` is `[]` and `imports.records` is not
      called. A loan without entries has `balances` `[]`.
- [ ] YR4 For each store call, each of these makes only that account or loan `not-read` with `storage`: the call gives an error, throws, or rejects. All later reads are made, and the promise never rejects.
- [ ] YR5 A stored state, record or loan document that is not valid gives `stored-invalid` for its account or loan only. A `not-read` element has exactly its three keys, and no marker placed in the store's errors and documents is in the result.
- [ ] YR6 When an import is saved between any two store calls, the read succeeds, and the records of an account hold every record of the import that saved its `importedTo`.

## Invariants

- `readLoanInterestData` never writes to the store and never rejects. It changes no argument.
- `accounts` has each account that a loan names exactly once, and `loans` has the ids of the given loans, in their order, whatever fails.
- A failure changes only the element of its own account or loan.
- `loanPaymentDays` is pure and deterministic, and its days rise strictly and lie in the range (DL6).

## Synthetic examples

All values are invented, and amounts are in øre. The examples were worked out by hand.

**Loan A** (`loan-a`): serial, `term_months` 24, `start_date` 2029-01-01, `payment_day` 15, no fee, rate `"12"` from the config, so 1 % for each month, `detection` with `from_account` `acc-001` and `payee_account` `"SYNTHETIC-PAYEE"`. All
other options have their defaults.

**Loan B** (`loan-b`) is loan A with `payment_day` 28. **Loan E** (`loan-e`) is loan A with `from_account` `acc-002`. **Loan F** (`loan-f`) is serial, `term_months` 12, `start_date` 2030-01-01, `payment_day` 20, with the rate from the
series `example.loan_rate` of `fixtures/loans/facts-fx.json`: 4 % to 2030-06-30 [V], then 5 % to 2030-12-31 [L].

### Planned payment days

| # | Loan | `days` | Result |
|---|---|---|---|
| W1 | annuity with `monthly_payment_ore`, `payment_day` 31 | 2030-01-15 to 2030-04-30 | 2030-01-31, 2030-02-28, 2030-03-31, 2030-04-30 |
| W2 | the same with `payment_day` 30 | 2028-02-01 to 2028-02-29 | 2028-02-29 |
| W3 | A | 2028-12-01 to 2029-02-15 | 2029-01-15, 2029-02-15 |
| W4 | A | 2030-12-01 to 2031-02-28 | 2030-12-15, 2031-01-15, 2031-02-15: also after the term |
| W5 | A with a `full` holiday 2030-07-01 to 2030-08-31 | 2030-07-01 to 2030-08-31 | 2030-07-15, 2030-08-15 |
| W6 | A | 2030-01-15 to 2030-01-15 | 2030-01-15 |
| W7 | A | 2030-01-16 to 2030-02-14 | `[]` |
| W8 | A with `start_date` 9999-12-20 | 9999-01-01 to 9999-12-31 | `[]` |
| W9 | F, schedule from 1 200 000 on 2030-01-01 | 2030-01-02 to 2030-12-31 | the 20th of each month; the step to 5 % is at row 8, the row after 2030-07-20 |

### Reading

**R1.** The loans are `loan-a` (`acc-001`), `loan-e` (`acc-002`) and `loan-b` (`acc-001`). The calls are `state` and `records` of `acc-001`, `state` and `records` of `acc-002`, and then `list` of `loan-a`, `loan-e` and `loan-b`. When `state` of `acc-001` fails,
`records` of `acc-001` is not called, and all others are.

## Config options

No new field. These exist and are read here, most of them through `src/loans`:

| Option | Type | Default | Used for | Synthetic example |
|---|---|---|---|---|
| `loans[]` (`src/loans/SPEC.md` § Config options) | list | – | the loans whose accounts and balances are read, and their payment days | loan A |
| `loans[].detection.from_account` | account id | required | the account whose records are read | `"acc-001"` |
| `loans[].own_interest_percent` | percent string, or null | `null` | only in the draft: passed on as `ownShare` | `"50"` |

## Out of scope

Later work, in the order in which it must be built:

- Follow-up task: Loans: the planned payment days in a range (`loanPaymentDays`, DL1 to DL6). Its module is `loans`. It waits for nothing.
- Follow-up task: Loan interest: read the accounts and balances of the loans (`readLoanInterestData`, YR1 to YR6). It waits for nothing.
- Follow-up task: Loan interest: the interest of an income year (`loanInterestOfYear`, spec). It completes § Draft: the interest of an income year and writes its criteria, at most 12. It waits for the facts
  `tax.interest_deduction.timing` and `tax.interest_deduction.loan_fees`, checked.
- Follow-up task: Loan interest: the interest of an income year (`loanInterestOfYear`, code). It waits for the three tasks above, and for the task that builds `projectTax`, because the type `LoanYearInterest` of `src/tax` comes from there.

The command that shows the projection is specified by T211 (`src/tax-command/SPEC.md`). It relies on `LoanYearInterest` of `src/tax/SPEC.md` and on `readLoanInterestData`. What it takes from the draft, the signature of `loanInterestOfYear` and the kinds of `LoanInterestReason`, can still change:
the third task above then also changes that file (§ Loan interest and § Reasons of a loan there). The command's code needs all four tasks above.

Not planned here:

- The user's share of the interest, which the projection applies, and how two borrowers divide it.
- A change to an existing function or type of `src/loans`, `src/tax` or `src/config`, and any write to the store.

## Open questions

- None is blocking for DL1 to DL6 and YR1 to YR6. The open questions of the interest itself are at the end of the draft.

<a id="draft-interest-of-an-income-year"></a>

## Draft: the interest of an income year

**Not approved with T210.** This is the design of the second part so far, kept for the follow-up spec task (§ Out of scope). Nothing is built from it: it has no acceptance criteria, and its rules, types and examples can still change. It follows the
requirements of `src/tax/SPEC.md` § Loan interest of the year.

**Every amount is an estimate**, for the whole loan and not for the user's share.

`src/loans` also exports a type with the name `LoanYearInterest`, for the year-end check. In this file `LoanYearInterest` is always the type of `src/tax`. This module never imports the other one.

### Types and function (draft)

```ts
import type { LoanConfig } from "../config/index.js";
import type { IsoDate } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { LoanScheduleError, LoanYearGap } from "../loans/index.js";
import type { LoanYearInterest } from "../tax/index.js";

/** One reason why the interest of a loan is unknown. */
export type LoanInterestReason =
  | { readonly kind: "account-not-read"; readonly error: LoanInterestReadError }
  | { readonly kind: "balances-not-read"; readonly error: LoanInterestReadError }
  | LoanYearGap // not-covered, missing, unclear, undivided, returned: unchanged from checkLoanYear
  | { readonly kind: "open-payment"; readonly days: readonly IsoDate[] }
  | { readonly kind: "no-balance" }
  | { readonly kind: "no-schedule"; readonly error: LoanScheduleError } // unchanged from loanScheduleFromConfig
  | { readonly kind: "out-of-range" };

/** A loan whose interest is unknown, with every reason that was found; at least one. */
export type UnknownLoanInterest = { readonly loanId: string; readonly reasons: readonly LoanInterestReason[] };

/** The interest of one income year. */
export type LoanInterestOfYear = {
  /** One per loan, in the order of the loans: the argument `loans` of `projectTax`. */
  readonly loans: readonly LoanYearInterest[];
  /** One per loan in `loans` of kind `unknown`, in the same order. */
  readonly unknown: readonly UnknownLoanInterest[];
};

/** The interest on each loan in `year`, seen on `today`. Pure. */
export function loanInterestOfYear(
  loans: readonly LoanConfig[],
  data: LoanInterestData,
  facts: FactIndex,
  year: number,
  today: IsoDate,
): LoanInterestOfYear;
```

The caller passes `config.loans`, `tax.income_year` as `year`, and the calendar day in `sync.timezone` as `today`.

### Which records count

For each account that was read, `T` is the earlier of its imported day and `today`, and null when it has no imported day. **Records dated after `T` are not used at all**, and with `T` null none is:
such records can be there after an incomplete answer, and the days around them can lack others. **Balances dated after `today` are not used** either. So an imported day or a balance after
`today`, which a clock that was set back can cause, changes nothing.

`findLoanPayments` is called once, with all loans whose account was read, in order, and the records that count of all these accounts. A loan whose balances could not be read takes part too. So a record
that fits two loans is unclear for both, and is never given to one of them because the other has a problem. `divideLoanPayments` is then called for each loan whose balances were read.

`today` has no other use. Whether the year is over, running or not begun follows from `T`:

| `T` | `paid` | `ahead` |
|---|---|---|
| null, or before 1 January of the year | null | the whole year |
| in the year, before 31 December | 1 January to `T` | the rest of the year |
| 31 December or later | the whole year | null |

So a year that is over by `today`, but whose import stopped in it, still has a forecast for the days after `T`. `through` shows this to the caller.

### The part that is paid

`through` is `T`, but at most 31 December of the year. `paid` is null when `T` is null or before 1 January.

Otherwise `checkLoanYear` of `src/loans` is called for this one loan, with the year, both figures null, its balances, its divisions, the whole list of unclear records, and `days` from the earliest booked
record of the account that counts to `T`; `days` is null when there is none. Its `interest` is that of `totalLoanPayments` for the year, and no payment dated after `T` is in it.

- **`amount`** is the `interest` of the loan's element in `interest.loans`. When that element is `no-estimate` and no gap below makes the loan unknown, the amount is 0: the records cover the days up to
  `through` and hold no payment.
- **The gaps** of that element make the loan unknown and are its reasons, unchanged and in their order, with one exception. `not-covered` is no reason when `days` is not null and `days.from` is on or before
  `needed.from`: then only days after `T` are not covered, and § The part that is ahead deals with those.
- **Payment days before the year** are thereby looked at as in the year-end check: when a payment in the year is estimated from a balance of the year before, the payment days between that balance and
  the year are needed too. A December payment that no record shows would leave its interest to January.
- The `debt` and the differences of the result are not used.

**Nothing is counted that has a gap.** A sum that lacks a payment would be shown as the year's interest, so the loan is unknown instead. The user of the app then corrects the detection rule or enters a
balance, or enters `tax.expected_interest_ore`, which counts for all loans.

### The part that is ahead

**Which payment days count.** The *days ahead* are the planned payment days (§ Planned payment days) for which all of this holds:

1. The day is in the year. When `paid` is not null, a day in the December before counts too, because its payment would now come in this year.
2. No payment that counts has this due day.
3. It is not inside a payment holiday of kind `full`, and the newest balance on or before it is not 0.
4. When `paid` is not null: its payment can still come.

They come from `missingLoanPayments`, with the loan's balances and payments, and need no rule of their own. Called with `days` from 1 November of the year before to 31 January of the year after, which are not the days that the
records cover, it gives all days of 2 and 3 (`U`). Called with `days` from the same 1 November to `T`, it gives those whose payment can no longer come (`M`). The days ahead are `U` without `M`, limited by 1. With `paid` null, `M` is
not needed.

So **each planned payment day of the year counts once**:

| Payment day | Where its interest is |
|---|---|
| paid on time, or late but dated on or before `through` | `paid`, in the year in which the payment is dated |
| on or before `T`, not paid, and the payment can still come | `ahead`; when `through` is 31 December, the loan is unknown (`open-payment`, below) |
| on or before `T`, not paid, and the payment can no longer come | nowhere: the loan is unknown (`missing`) |
| after `T`, but already paid | `paid` when that payment is dated in the year, else in the year before; never `ahead` |
| after `T`, not paid | `ahead` |
| in a `full` holiday | nowhere: no interest is paid on that day |
| after a balance of 0 | nowhere: the loan is paid off |

An extra payment has the due day of the payment day nearest to it. When it comes before the regular payment, it carries the period's interest (`src/loans/SPEC.md` § Division rules), and the day is no longer ahead.

**The balance that the forecast starts from** is the newest one dated **before the first day ahead**, and `balanceDay` is its day. A balance holds the payments of its own day and of the days before it, so a schedule from
a later balance would have no row for that first day. When there are no days ahead, it is the newest balance on or before 31 December of the year, and `amount` is 0. Without such a balance the loan
is unknown with `no-balance`. So it is when that balance is 0 although there are days ahead: the loan then got its debt on the first day ahead itself, and a forecast from 0 would say nothing. `principal_ore` is never used.

**The amount.** With days ahead, `loanScheduleFromConfig(loan, balance, balanceDay, facts)` is called. A failure gives `no-schedule` with its error, for example when the rate is not known on `balanceDay` or the term has ended with debt
left. Otherwise `amount` is the sum of `interest` over the rows whose payment day is a day ahead. A day ahead after the last row adds nothing: by the forecast the loan is then paid off.

**The payment day of a row.** Row `k` has the `k`-th planned payment day after `balanceDay` (`src/loans/SPEC.md` § Row rate rules), but it does not hold the day. The days come from `loanPaymentDays` (§ Planned payment
days), called for `balanceDay` to 31 December, without `balanceDay` itself. The other rows are not counted, but they lower the balance as planned.

**When `through` is 31 December** `ahead` is null, and no balance or schedule is needed. A day ahead has then no place to go: its payment can still come, but probably in the next year. The loan is unknown with `open-payment` and
these days. That ends when the payment is imported, or about half a month after the payment day, when the day is `missing`.

### Reasons and their order

The interest of a loan is `estimated` when it has no reason, and else exactly `{ kind: "unknown" }`. Every reason that is found is listed, in this order:

1. `account-not-read`, `balances-not-read`. With one of these nothing else is looked at for this loan.
2. The gaps of the part that is paid: `not-covered`, `missing`, `unclear`, `undivided`, `returned`.
3. `open-payment`, or `no-balance`, or `no-schedule`.

A `RangeError` from `src/loans` or `src/core` in the steps of one loan gives that loan the single reason `out-of-range`. Any other exception propagates. One loan changes the result of another only through a record that fits both, wholly or in part
(`src/loans/SPEC.md` § How a matcher compares).

**Interest is 0 only when that is known**: the records cover the days and hold no interest, or no payment with interest is planned. It is never 0 because an account, a balance, a rate or a payment is missing.

The config refuses a loan whose `detection` has no matcher, so there is no loan without a detection rule. A matcher that never fits leaves the payment days without a payment, and the loan is unknown with `missing`.

`ownShare` is `own_interest_percent` of the loan, unchanged, also null and also for an unknown loan. The projection applies it.

### Rate label

`rateLabel` is the lowest label, in the order V, L, U, of these rates that come from a fact, and null when there is none:

- **Paid:** `rates` of the element that `checkLoanYear` gave. `divideLoanPayments` does not return its rates; `checkLoanYear` finds them by the same rules. The list can hold a rate that added nothing, and never lacks one that did.
- **Ahead:** the rates of `rateSteps` with `fromRow` up to the last row that was counted. That includes the rows before the first day ahead, because they shaped the balance, and a rate that is carried on, which has the label of the fact
  that was last found. Without a counted row there is none.

A label is copied and never upgraded. It is never `?`, because a fact with that label has no value, and no rate comes from it. A rate that is carried on is used in the forecast only. In the part that is paid, a payment without a rate for
its period is `undivided`, and the loan is unknown.

### What the two open facts would change

Both parts count interest by **the day of the payment**, and without fees. Whether that is what the tax counts is unknown [?], and this draft does not claim it. The follow-up spec task waits for both facts:

| Fact | If it says | What changes |
|---|---|---|
| `tax.interest_deduction.timing` | the day of the payment | nothing |
| the same | the day on which it is due | the payments are added up by `dueDay` in place of `day`; the December before never counts; a payment that is open at the end of the year belongs to the year, so `open-payment` goes away and `ahead` can have an amount with `through` 31 December, which also changes a rule of `src/tax/SPEC.md` § Wrong input |
| the same | the period for which it is counted | both parts need the interest that has run on 1 January and on 31 December, which no function gives today. The difference is up to about one month's interest (`src/loans/SPEC.md` § The differences). Interest added to the debt in a `full` holiday would then count too |
| `tax.interest_deduction.loan_fees` | fees count as interest | `paid` also gets `fee` of the same element, and `ahead` also gets `fee` of the counted rows and of the rows in a `full` holiday, which are not days ahead |

### Wrong use

`loanInterestOfYear` throws `TypeError` before anything else, with a message that names only the argument and holds no value, in this order:

- `today` is not a valid calendar date;
- `year` is not an integer from 1 to 9998;
- `data.accounts` does not have exactly the accounts that the loans name, each once, in the order in which they are first named;
- `data.loans` does not have exactly the given loans, in their order.

What the functions of `src/loans` throw for records, balances or a loan that no reader would accept propagates, except `RangeError` (§ Reasons and their order).

### Privacy of the result

The function logs nothing. The result is financial data. It holds no record id, no account, no name and no detection rule. A caller may show the
loan ids, the kinds of the reasons, the labels, and the numbers of records and days without being asked. Amounts and days it shows only at a terminal and on request, as `src/tax/SPEC.md` § Privacy of the projection says.

### Known limits of the interest

- The limits of § Known limits of payment detection, of the comparison and of § Dated plan in `src/loans/SPEC.md` hold here too. Among them: one twelfth of the yearly rate for each month, and one rate for a loan with `rate.value`.
- **The last payment of a loan** is often a little more than the balance and its interest, and then not divided. The loan is then unknown for that year, with `undivided`. The way out is `tax.expected_interest_ore`.
  Also, until a balance of 0 is entered, the payment days after the last payment become `missing`.
- **The first year of an import** is often unknown, because the records do not cover 1 January (`not-covered`). So is the year in which a loan began, when its account has records only from a later day.
- After a first import that was not complete (§ Known limits), an extra payment or a return of the first days is not noticed.
- **The forecast knows only what the config plans.** An extra payment that was made but not planned lowers it from the next entered balance on.
- **A payment around a balance.** When a payment comes a few days early, and a balance with that payment in it is entered before the payment day, the schedule subtracts the instalment once more, and the forecast is a little too low. When a late payment
  comes after the balance, it is a little too high. The difference is the interest on one instalment for the rest of the year, and ends with the next entered balance that has neither.
- **Without an imported day** the forecast is for the whole year, from the balance before its first payment day. A balance that was entered later in the year is then used only to see that the loan was paid off.
- **A payment that crosses the end of the year** moves its interest to the other year when it is imported. Before that, the forecast expects every payment on its planned day.
- A payment day without a payment makes the loan unknown also when it was really not paid.

### Properties that should always hold

- `loanInterestOfYear` is pure and deterministic: no clock and no store, and no argument is changed.
- `loans` has the ids of the configured loans, in their order. A loan is in `unknown` exactly when its interest is `unknown`, and then it has at least one reason.
- `projectTax` accepts every result: the amounts are a `Money` of at least 0, `through` is in the year, `ahead` is null exactly when `through` is 31 December, and never both parts are null.
- **No payment day is lost or counted twice.** Take a loan with a config rate, no planned extra payment, one entered balance before the year, and a schedule from it that does not end in the year. When the records begin early enough, and a payment of each row's amount
  and fee is booked on its payment day (none when both are 0), `paid` plus `ahead` is the same for every imported day from the day of the balance to 31 January of the year after. It is the interest of the schedule's rows in the year.
- The result does not depend on records dated after `T`, on balances dated after `today`, or on the order of the records.
- When no record fits two loans, wholly or in part, the result of each loan is the same as when it is computed alone.
- A loan with a config rate has `rateLabel` null. A lower label on a fact never gives a higher `rateLabel`.

### Examples of the draft

The loans A, B, E and F are those of § Synthetic examples. The amounts of X1 to X21 and X25 were worked out by hand and then checked with the functions of `src/loans` as they are on 2027-01-02. X22 to X24 were only worked out by hand, apart from the `RangeError` of X24.

Loan A has the balance `b0` of 1 200 000 on 2029-12-31, when 12 months remain. The planned interest of 2030 is then 12 000 in January, 11 000 in February, and so on to 1 000 in December: **78 000** in all. Each payment is 100 000 more than its interest.

`acc-001` has one booked record that is no payment, dated 2029-10-01. Unless stated, the year is 2030, `today` is the imported day, every payment of 2030 up to it was booked on its payment day with the planned amount, and the balance is `b0`. There is no record of a payment before 2030.

**X1.** Loan A with `own_interest_percent` `"50"`, imported to 2030-04-20, with `b0` and 900 000 on 2030-03-31. January to April are paid: 112 000, 111 000, 110 000 and 109 000. The first day ahead is 2030-05-15.

```ts
{
  loans: [
    {
      loanId: "loan-a",
      ownShare: /* parsePercent("50") */,
      interest: {
        kind: "estimated",
        paid: { amount: 42000, through: "2030-04-20" },       // 12 000 + 11 000 + 10 000 + 9 000
        ahead: { amount: 36000, balanceDay: "2030-03-31" },   // 8 000 + … + 1 000
        rateLabel: null,
      },
    },
  ],
  unknown: [],
}
```

Years:

| # | Change | `paid` | `ahead` |
|---|---|---|---|
| X2 | not begun: imported to 2029-11-20, balance 1 400 000 on 2029-10-31 | null | 78 000 from 2029-10-31; the rows of November and December 2029 are not counted |
| X3 | no imported day, `today` 2030-04-20, balances as in X1 | null | 78 000 from 2029-12-31, because the first day ahead is 2030-01-15 |
| X4 | just begun: imported to 2030-01-10 | 0 through 2030-01-10 | 78 000 from 2029-12-31 |
| X5 | over: imported to 2031-01-20 | 78 000 through 2030-12-31 | null |
| X5 | over, but the import stopped: imported to 2030-04-20, `today` 2031-02-10 | 42 000 through 2030-04-20 | 36 000 from 2029-12-31 |
| X6 | as X1, and a booked payment of 108 000 on 2030-05-15 | as X1 | as X1 |
| X6 | as X1, imported to 2030-05-20, with that payment, `today` 2030-04-20 | as X1 | as X1 |
| X6 | as X1, and a balance of 0 on 2030-04-21 | as X1 | as X1 |

Late and early payments:

| # | Change | Result |
|---|---|---|
| X7 | as X1, without the payment of April, and a balance of 900 000 on 2030-04-18 too | `paid` 33 000 through 2030-04-20, `ahead` 45 000 from 2030-03-31: April is the first day ahead, so the balance of 2030-04-18 is not used |
| X7 | the same, imported to 2030-04-29 | the same amounts, through 2030-04-29 |
| X7 | the same, imported to 2030-04-30, the last day that is nearest to 2030-04-15 | unknown: `missing` 2030-04-15 |
| X8 | imported to 2030-05-13, and the payment of May, 108 000, booked on that day | `paid` 50 000 through 2030-05-13, `ahead` 28 000 from 2029-12-31 |
| X9 | loan B, December not paid yet, imported to 2031-01-01 or to 2031-01-11 | unknown: `open-payment` 2030-12-28 |
| X9 | the same, imported to 2031-01-12 | unknown: `missing` 2030-12-28 |
| X9 | loan B, December paid on 2031-01-02, imported to that day | `paid` 77 000 through 2030-12-31, `ahead` null |
| X9 | the year 2031, a balance of 100 000 on 2030-11-30 too, December not paid yet, imported to 2031-01-01 | `paid` 0 through 2031-01-01, `ahead` 1 000 from 2030-11-30 |
| X9 | the same, December paid on 2031-01-02, imported to that day | `paid` 1 000 through 2031-01-02, `ahead` 0 from 2030-11-30 |
| X9 | loan A with `payment_day` 1, balance 1 200 000 on 2029-12-02, January paid on 2029-12-30, imported to 2029-12-31 | `paid` null, `ahead` 66 000 from 2029-12-02, without the 12 000 of January |

Extra payments and holidays, imported to 2030-04-20:

| # | Change | `paid` | `ahead` |
|---|---|---|---|
| X10 | an extra payment of 40 000 was made on 2030-04-18 and is not in the config | 42 000 | 36 000 from 2029-12-31 |
| X11 | the same, and a balance of 760 000 on 2030-04-19 | 42 000 | 34 200 from 2030-04-19: 95 000 for each of 8 months |
| X12 | `extra_payments` 100 000 on 2030-06-15, `after_extra_payment` `keep-payment` | 42 000 | 30 000: 8 000, 7 000, 5 000, 4 000, 3 000, 2 000, 1 000, and no row for December |
| X13 | a `principal` holiday 2030-07-01 to 2030-08-31 | 42 000 | 45 000: 8 000, 7 000, three times 6 000, 5 000, 4 000, 3 000 |
| X13 | the same as a `full` holiday | 42 000 | 33 362: 8 000, 7 000, nothing in July and August, 6 121, 5 101, 4 080, 3 060 |
| X13 | a `full` holiday 2030-02-01 to 2030-02-28; paid 112 000 in January, 122 110 in March and 110 000 in April; a balance of 1 000 000 on 2030-03-31 too | 33 110: 12 000, 11 110, 10 000 | 44 000 from 2030-03-31: February is no day ahead and is not missing |

Without a balance, and the end of a loan:

| # | Change | Result |
|---|---|---|
| X14 | no balance, imported to 2030-04-20 | unknown: `undivided` 442 000, then `no-balance` |
| X14 | no balance and no imported day | unknown: `no-balance` |
| X15 | no imported day, `today` 2030-03-01, balances 0 on 2029-12-31 and 1 200 000 on 2030-02-15 | unknown: `no-balance`, because the balance before the first day ahead, 2030-02-15, is 0 |
| X16 | paid as planned to June, 600 000 more on 2030-06-18, a balance of 0 on 2030-06-20, imported to 2030-08-01 | `paid` 57 000 through 2030-08-01, `ahead` 0 from 2030-06-20 |
| X17 | `loan-d`: annuity with `monthly_payment_ore` 50 000, else as A; no imported day, `today` 2030-04-20, 90 000 on 2029-12-31 | `paid` null, `ahead` 1 309: 900 and 409, and no row after February |
| X18 | A with `term_months` 12; no imported day, `today` 2030-04-20, 50 000 on 2029-12-31 | unknown: `no-schedule` with `term-ended` |

Gaps, imported to 2030-04-20:

| # | Change | Reasons |
|---|---|---|
| X19 | the record of 2029-10-01 and the payment of January are not there | `not-covered`, `days` 2030-02-15 to 2030-04-20, `needed` 2029-12-31 to 2031-01-01 |
| X19 | the only balance is 1 300 000 on 2029-11-30 | `missing` 2029-12-15: January would hold 26 000, the interest of two months |
| X19 | the same, with the payment of 113 000 booked on 2029-12-15 | none: `paid` 42 000, `ahead` 36 000 from 2029-11-30 |
| X20 | a second loan `loan-c` has the same rule, balance and terms, so that no record fits only one | for both loans: `missing` 2030-01-15, 2030-02-15 and 2030-03-15, then `unclear` 4 |
| X21 | 9 000 came back from the lender on 2030-04-17 | `returned` 9 000 |

Failures. `acc-002` of loan E has the same records as `acc-001` in X1:

| # | Change | Result |
|---|---|---|
| X22 | X1 with `loan-e` too; `acc-002` is `not-read` with `storage`, and the balances of `loan-e` are `not-read` with `stored-invalid` | `loan-a` as in X1; `loan-e` unknown: `account-not-read` `storage`, `balances-not-read` `stored-invalid` |
| X23 | X20, and the balances of `loan-c` are `not-read` with `storage` | `loan-a` as in X20; `loan-c` unknown: only `balances-not-read` |
| X24 | X1 with `loan-e` too, which is an annuity with `term_months` 13 and the balance `Number.MAX_SAFE_INTEGER` on 2029-12-31; `acc-002` has no imported day | `loan-a` as in X1; `loan-e` unknown: `out-of-range` |

Rate labels, for loan F with a balance of 1 200 000 on 2030-01-01:

| # | Change | `paid` | `ahead` | `rateLabel` |
|---|---|---|---|---|
| X25 | no imported day, `today` 2030-01-10 | null | 27 250 from 2030-01-01 | L |
| X25 | the same, `start_date` 2029-07-01 and the balance 600 000: it ends in June | null | 7 000 | V |
| X25 | imported to 2030-07-25, paid as planned | 21 000 | 6 250 | L, from the rows ahead |
| X25 | imported to 2031-01-25, paid as planned | 27 250 | null | L |
| X25 | the same, with the label of the fact for 5 % changed to U | 27 250 | null | U |
| X25 | the year 2031, no imported day, `today` 2031-01-10, `start_date` 2030-07-01, a balance of 600 000 on 2030-12-31 | null | 8 750 | L: the 5 % is carried on |
| X25 | the same with `start_date` 2030-10-01, a balance of 900 000 on 2030-12-31, imported to 2031-02-25, 50 000 paid on 2031-01-20 and on 2031-02-20 | – | – | unknown: `undivided` 50 000, because February has no rate |
| X25 | no imported day, `today` 2030-01-10, only a balance of 1 200 000 on 2029-12-31 | – | – | unknown: `no-schedule` with `rate-unavailable`, `no-period` |

### Not planned for the interest

- Interest by day count, and interest that has run but is not paid.
- Bringing a forecast in line with extra payments that were made but not planned, other than by the next entered balance.
- A forecast for days at the start of the year that the records do not cover.
- Comparing the result with the pre-filled tax return: the year-end check does that (`src/loans/SPEC.md` § Year-end check).

### Open questions of the draft

- [?] For which year interest is deducted (fact `tax.interest_deduction.timing`). Blocking for the follow-up spec task; § What the two open facts would change says what follows.
- [?] Whether fees on a loan count as interest (fact `tax.interest_deduction.loan_fees`). Blocking for the same task.
- [U] Whether a loan should be unknown while a payment of late December can still come, or be shown with a doubt. Not blocking: the rule is the careful one, and ends by itself after about half a month.
- [U] Whether a caller needs to know that a rate was carried on. Not blocking: the label of the fact is passed on, and a field can be added next to `unknown`.
