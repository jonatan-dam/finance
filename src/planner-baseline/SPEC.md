# Planner baseline: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

T130 specified the first part: building the baseline (`buildBaseline`, PB1 to PB12), which T170 built, and the config fields for its rules, which T131 built. T171 specified the second
part, reading the store and making the debts (`readBaselineData` and `baselineDebts`, RD1 to RD12), which T173 built. It is at the end of this file (§ Reading and debts), with its own
criteria, invariants and examples.

## Purpose

Builds the baseline of the planner (`Plan`, `src/planner/SPEC.md` § Scenarios) from the stored bank records, the entered loan balances, the
rules in the instance config and what the user of the app entered by hand. It also says where each number comes from and what is missing.

The result is an estimate for planning. **Where the data leaves a doubt, the budget must not look better than the data**: a doubtful expense
counts as spending, and doubtful money in does not count as income and lowers no cost, also when a rule fits it (§ Which item a record belongs to).

<a id="baseline-from-stored-data"></a>

## Baseline from stored data

Specified in T130, built by T170. One pure function: the caller passes the stored records, the debts and the day. It does no I/O and reads no clock.

### Public API

```ts
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import type { InstanceConfig } from "../config/index.js";
import type { IngestRecord } from "../ingest/index.js";
import type { ResolvedRate } from "../loans/index.js";
import type { Debt, Plan } from "../planner/index.js";

// ---- Input ----

/** What the store holds for one configured account: the answers of `storedImportedTo` and `storedRecords`. Financial data: never logged. */
export type StoredAccount = {
  readonly accountId: string;
  readonly importedTo: IsoDate | null;
  readonly records: readonly IngestRecord[];
};

/** A debt made from a configured loan, with the day of its balance and the rate that was used. */
export type LoanDebt = { readonly debt: Debt; readonly balanceDay: IsoDate; readonly rate: ResolvedRate };

/** Why a configured loan gives no debt. */
export type NoDebtReason = "no-balance" | "paid-off" | "no-rate" | "term-ended" | "no-schedule";

/** Each configured loan is in exactly one of the lists; both are in config order. `debt.id` is the id of the loan. */
export type LoanDebts = {
  readonly debts: readonly LoanDebt[];
  readonly absent: readonly { readonly loanId: string; readonly reason: NoDebtReason }[];
};

export type BaselineInput = {
  readonly config: InstanceConfig;
  /** One per configured account, in config order, whatever its `kind` or `on_budget`. */
  readonly accounts: readonly StoredAccount[];
  readonly debts: LoanDebts;
  /** What the user of the app entered by hand; five empty lists when nothing. */
  readonly manual: Plan;
  /** The current day in `sync.timezone`. */
  readonly today: IsoDate;
};

// ---- Result ----

/** A calendar month, `YYYY-MM`. */
export type Month = string;

/** The months that count, ascending and without a gap, or why there are none. */
export type BaselineMonths =
  /** `wanted` is `planner.past_spending_months`; there can be fewer `months` than that. */
  | { readonly kind: "counted"; readonly months: readonly Month[]; readonly wanted: number }
  | { readonly kind: "none"; readonly reason: "no-account" | "not-imported" | "no-whole-month" };

/** What the records of one rule add up to. */
export type RecordTotals = {
  /** The months that were used for the amount in the plan, ascending; for a category all counted months, also those that `historyMonths` cuts off. */
  readonly months: readonly Month[];
  /** One total per month of `months`, before a total below 0 is raised to 0. */
  readonly totals: readonly Money[];
  /** How many records are in `totals`. */
  readonly records: number;
};

export type BaselineNote = "no-records" | "none-in-newest-month" | "raised-to-zero" | "fits-several";

export type BaselineList = "incomes" | "debts" | "fixedCosts" | "categories" | "borrowers";

/** Where one item of the plan comes from. */
export type BaselineItem = {
  readonly list: BaselineList;
  readonly id: string;
  readonly origin:
    /** `stored` holds what the records of the rule with this id add up to; null when there is no such rule or no month to use for it. */
    | { readonly kind: "manual"; readonly stored: RecordTotals | null }
    | { readonly kind: "records"; readonly stored: RecordTotals; readonly monthly: "average" | "newest" | "each-month" }
    | { readonly kind: "loan"; readonly balanceDay: IsoDate; readonly rate: ResolvedRate };
  /** In the order of the `BaselineNote` union; empty for the origins `manual` and `loan`. */
  readonly notes: readonly BaselineNote[];
};

/** An item of the config that is not in the plan, and why. */
export type AbsentItem =
  | { readonly list: "debts"; readonly id: string; readonly reason: NoDebtReason }
  | {
      readonly list: "incomes" | "fixedCosts" | "categories";
      readonly id: string;
      readonly reason: "no-months" | "only-special-months";
    };

/** Records and the sum of their signed amounts. */
export type RecordSum = { readonly records: number; readonly amount: Money };

/** What happened with the records of the counted months that are in no rule's item. */
export type BaselineRest = {
  /** Sides of a sure transfer. `fitsRule`: how many of them a rule would have taken. */
  readonly transfers: RecordSum & { readonly fitsRule: number };
  /** Sure payments on, and returns from, a loan that the debts hold or that is paid off. */
  readonly loanPayments: RecordSum;
  /** Money in that no rule fits, and all doubtful money in; one total per counted month. It is not in the plan. */
  readonly moneyIn: readonly Money[];
  /** Records that may be something else than ordinary ones. Those with money out are in an item, those with money in are in `moneyIn`. */
  readonly doubtful: readonly (RecordSum & {
    readonly reason: "unclear-loan" | "loan-without-debt" | "ambiguous-transfer";
  })[];
};

export type StoredBaseline = {
  readonly plan: Plan;
  readonly months: BaselineMonths;
  /** One per item of `plan`, in the order of its lists and items. */
  readonly items: readonly BaselineItem[];
  readonly absent: readonly AbsentItem[];
  /** How many past months every category of the plan has; null when `months` is `none`. */
  readonly historyMonths: number | null;
  /** Null when `months` is `none`. */
  readonly rest: BaselineRest | null;
};

export type BaselineBuildError =
  /** A category entered by hand has the id `unsorted`. */
  | { readonly kind: "reserved-id" }
  /** A category entered by hand has no past month while the stored ones have some. */
  | { readonly kind: "manual-history-empty"; readonly id: string }
  | { readonly kind: "amount-out-of-range" };

/** Builds the baseline from the stored records, the debts and what was entered by hand. Pure. */
export function buildBaseline(input: BaselineInput): MoneyResult<StoredBaseline, BaselineBuildError>;
```

`src/planner-baseline/index.ts` exports this function and the types above, what § Reading and debts adds, and nothing else.

### Where each part comes from

| Part of `Plan` | From stored data | By hand only |
|---|---|---|
| `incomes` | a net income per rule in `planner_baseline.incomes` | a gross income with its tax card |
| `debts` | those of `input.debts`, unchanged | a credit line with its limit, any other debt |
| `fixedCosts` | one per rule in `planner_baseline.fixed_costs` | a cost that the records do not hold |
| `categories` | one per rule in `planner_baseline.categories`, and `unsorted` | – |
| `borrowers` | – | all: income and other debt |

An income from records is net, because a bank record holds what was received [L]. A balance that a bank gives is not an argument, so none is in the plan.

### Months that count

The **counted accounts** are those with `on_budget: true`. Only **booked** records count, and the month of a record is that of its `bookingDate`. A
pending record can still change, and a vanished one is never used.

A calendar month is **whole** when all of this holds:

1. its first day is on or after `planner_baseline.from`;
2. it is not before the month of the earliest booked record of all counted accounts;
3. its last day is before `today` and before the `importedTo` of every counted account. More records of the imported day itself can still come
   (`src/ingest/SPEC.md` § Imported day).

`months` is the newest whole months, at most `planner.past_spending_months`. So:

| Case | Result |
|---|---|
| a month that was not imported in full | does not count, and neither does any later one |
| fewer whole months than wanted | those that exist count, and `wanted` shows it; no month is made up |
| no counted account | `none`, `no-account` |
| a counted account whose `importedTo` is null | `none`, `not-imported`, whatever the other accounts have |
| no whole month, or no booked record | `none`, `no-whole-month` |
| a whole month without any spending | counts, with 0 |

With `none`, every rule of the config that no item by hand replaces is absent with `no-months`, there is no `unsorted`, and the debts and the parts entered by hand are used as they
are. Nothing in the app can tell that `from` is too early; condition 2 catches only months before the first record.

After a first import that was not complete, the first record can be of a day on which others are missing (T182, `src/ingest/SPEC.md` § Incomplete answer, What it means for the readers). Condition 2
then does not catch a month that was not imported in full, and its amounts can be wrong. So `from` must not be before the first complete window of any counted account.

### Which item a record belongs to

Every booked record of a counted account in a counted month, with an amount other than 0, belongs to **exactly one** place. The first line that
applies decides:

| # | The record is | Place |
|---|---|---|
| 1 | in `payments` of `findLoanPayments`, and its loan is in the debts (from `input.debts` or by hand, by id) or is absent with `paid-off` | `rest.loanPayments` |
| 2 | in a pair of `matchTransfers` | `rest.transfers` |
| 3 | money in, and doubtful (below) | `rest.moneyIn`, also when a rule fits |
| 4 | money in, and an income rule fits | that income |
| 5 | a fixed-cost rule fits | that fixed cost |
| 6 | a category rule fits | that category |
| 7 | money out | the category `unsorted` |
| 8 | money in | `rest.moneyIn` |

`findLoanPayments` gets all loans and `matchTransfers` gets `reconcile.transfer_match_days`; both get the booked records of **all** configured accounts
and of all days, so their answer does not depend on which months count.

**Several rules fit.** Lines 4 to 6 go in this order, and within a list the rule that comes first in the config wins. The order is the user's own choice, so
a narrow rule can be put before a wide one. An item that got a record which another rule of lines 4 to 6 would also have taken has the note `fits-several`.

**Doubtful records.** A record that lines 1 and 2 do not take is doubtful when it is:

- in `unclear` of `findLoanPayments` (`unclear-loan`);
- a sure payment on, or return from, a loan that is absent for another reason than `paid-off` (`loan-without-debt`). Its cost is in no debt, so
  leaving it out would make the budget better than the data;
- in an ambiguous group of `matchTransfers` (`ambiguous-transfer`).

Every doubtful record is counted in `rest.doubtful`, and its place depends only on its sign:

- **money out** goes on to lines 5 to 7, so it always counts as spending;
- **money in** skips all rules and goes to `rest.moneyIn` (line 3). It is never an income, and it never lowers a fixed cost or a category. When it was an
  income after all, the user of the app sees it in `doubtful` and can enter that income by hand with the id of the rule.

With two reasons, the first of this list is used. A record that line 1 or 2 takes is never doubtful. `doubtful` holds only reasons with at least one
record, in this order.

**Money that comes back.** Lines 5 and 6 take money in as well as money out, and money in lowers the total of its month. Doubtful money in does not get that
far. An income rule takes money in only: money paid back to a payer is spending.

### How a rule compares

A rule has one or more matchers in `match`. The rule fits when **at least one** of its matchers fits, and a matcher fits when **all** the fields it has fit. So a
second matcher makes a rule wider and a second field makes a matcher narrower.

| Field | Compared with, for money out | For money in |
|---|---|---|
| `account` | the record's `accountId`, equal | the same |
| `party_account` | `fields.creditor_account` | `fields.debtor_account` |
| `party_name_contains` | `fields.creditor_name`; when it has no value, `description` | `fields.debtor_name`; when it has no value, `description` |
| `description_contains` | `description` | `description` |

`party_account` is compared as `payee_account`, and the other two texts as `payee_name_contains`, in `src/loans/SPEC.md` § How a matcher compares; when a field
has no value is defined there too (§ Which records are read). What is "not found" there does not fit here. White space is what JavaScript's `\s` matches, as in the code of
`src/loans` and in `src/config/SPEC.md` § Validation rules (T131), so a text that the config accepts is never empty here. `src/loans` exports no function for this, so this module has
an internal helper of its own with the same rules.

**When a bank changes the text of a payee**, the rule stops fitting. The money is then in `unsorted` or in `moneyIn`, never lost, and the item gets the note
`none-in-newest-month` or `no-records`. The user of the app adds a matcher with the new text and keeps the old one for the older months.

### Monthly amounts

For each rule, a month's **total** is the sum of its records in that month: money in for an income; money out minus money in for a cost and a
category. Sums are exact, and the order of the records never decides.

| Item | Months used | Amount |
|---|---|---|
| income, `monthly` `average` | the counted months, without the special ones | their sum divided by their number, rounded **down** to whole øre |
| income, `monthly` `newest` | the newest of these months | its total |
| fixed cost, `average` | the counted months | the same, rounded **up** |
| fixed cost, `newest` | the newest counted month | its total |
| category and `unsorted` | the newest `historyMonths` counted months | one `pastMonthly` amount per month |

- **Special months** are the calendar months `tax.holiday_pay_month` and `tax.half_tax_month`. The pay is often higher in them, and the planner's month is an ordinary
  one. With `special_months` `leave-out` they are not used for that income, also when their total is 0. When no other month is left, the income is absent with
  `only-special-months`. With `count` they are months like any other. Costs and categories always use them.
- **A month with two payments, or with none**: `average` spreads them, and a month without a payment counts as 0. `newest` takes the newest month as it is,
  so it is for an amount that has changed for good and is paid once every month.
- **A cost or category total below 0** (more came back than was paid) is raised to 0 in the plan, before the average, with the note `raised-to-zero`. `totals`
  shows it as it was. The note is there only when a month that the amount in the plan uses was raised: not for an older month with `newest`, and not for a category month that `historyMonths` cuts off.
- `stored.months`, `stored.totals` and `stored.records` cover the months used: for `average` all of them, for `newest` one month, and for a category all
  counted months. Two notes look at all months that `average` would use, also for `newest`: `no-records` means that the rule has no record in them, and
  `none-in-newest-month` that it has some, but none in the newest of them.
- An item without records is in the plan with 0. For an income that is the careful reading, and for a cost the money is in `unsorted`.

**`unsorted`** is a category with this fixed id and the label `Spending without a rule`. It is there whenever months are counted, also when all its amounts are
0. So the planner's budget and its stress test always count all spending. Its origin is `records` with `each-month`, as for every category. It has no
rule and takes only money out, so its `notes` are always empty.

### Putting the parts together

In each list of the plan, the items by hand come first, in their own order and unchanged. After them come the stored ones, in config order, and `unsorted` last.

- **An item by hand counts before a stored one** with the same id in the same list. The stored one is left out, and no value of the two is mixed. For an income, fixed
  cost or category the rule still takes its records, and `origin.stored` shows what they add up to. That is how the user of the app sets an amount by hand for
  something the records also hold: with the id of a rule. A cost by hand under another id is counted twice, once by hand and once in the records.
- A debt by hand with the id of a loan replaces what `input.debts` has for that loan, a debt or a reason. Its payments are left out as in line 1.
- **History.** The planner needs the same number of past months for every category. When months are counted, `historyMonths` is the smallest of the number of
  counted months and the lengths of all categories by hand, and every category keeps its newest `historyMonths` amounts, those by hand too. This is the one change to
  an item by hand. A category by hand without any month gives the error `manual-history-empty` (the first one), because all history would be lost.
- `borrowers` is the list by hand.

`absent` has the debts first, then incomes, fixed costs and categories, each in config order. An item that was replaced by hand is not in it.

`src/planner` checks the finished plan. Duplicate ids and wrong values in the part by hand are reported there, as for a baseline file today. Two limits of the
planner can also be broken by a loan in the config, whose id and nickname have no greatest length there: the planner then gives `invalid-plan`.

### Errors and wrong use

`buildBaseline` checks `reserved-id` first, then `manual-history-empty` (only when months are counted). A sum in the result or an amount of the plan outside the
safe-integer range gives `amount-out-of-range`; a partial sum never does. The errors hold no amount, date or text; an `id` is one that the user of the app chose.

`TypeError`, with a message that names only the argument, for programmer errors: `today` is not a valid calendar date; `config` has no `planner_baseline`, `planner`
or `reconcile` section; `accounts` does not have exactly the configured accounts, in config order; `debts` does not have each configured loan in exactly one of its lists, in config
order. These are checked before anything else.

A booked record without a booking day, in any configured account, also gives a `TypeError` that names only `accounts`, because leaving the record out would drop money. It is found after `reserved-id` and
before the months are counted, so it is thrown also when no month is counted.

`findLoanPayments` and `matchTransfers` are called only when months are counted. What they throw for wrong use then propagates; without counted months neither is called, so neither can throw.

The records are those that `storedRecords` accepted, so apart from the booking day this function does not check them again. A stored document that is missing or not valid is found by the reading
(§ Reading and debts), before this function is called.

### Privacy

The results are financial data. The module logs nothing. No result holds a record's id, description, field, or a value of a rule. The page may show labels, ids,
amounts, days and months (T132).

## Acceptance criteria

Those of the first part, built by T170. Those of the second part are in § Reading and debts.

- [ ] PB1 The counted months follow § Months that count: `from` in the middle of a month, the month of the first record, `importedTo` on the last day of a month and
      one day later, `today`, more and fewer whole months than wanted (examples E1).
- [ ] PB2 Without counted months the three reasons are right, every rule that is not replaced by hand is absent with `no-months`, `rest` and `historyMonths` are null, and debts and items
      by hand are in the plan unchanged.
- [ ] PB3 Each field of a matcher compares as in § How a rule compares, for money out and money in. All fields of a matcher must fit, and one matcher of a rule is enough.
      A field without a value does not fit, apart from the name, which then uses the description. White space is what `\s` matches.
- [ ] PB4 A record that reaches the rules and fits several goes to the first by the order income, fixed cost, category and then config order, with `fits-several` on that item. An income
      rule never takes money out. Pending, vanished and off-budget records and those of other months are in no amount.
- [ ] PB5 Both sides of a transfer pair, also one with an off-budget account or with its other side in a month that does not count, are left out, and each side that is in a counted account
      and month is counted in `transfers`, with `fitsRule`. A sure payment on a loan with a debt from `input.debts` or by hand, or on a paid-off loan, is left out and counted in `loanPayments`.
- [ ] PB6 A record of an ambiguous transfer, an unclear loan record and a sure payment on, or return from, a loan without a debt are doubtful. With money out they go to the
      fixed-cost and category rules, and else to `unsorted`. With money in they go to `moneyIn`, also when an income, fixed-cost or category rule fits. `doubtful` has the right
      reason, number and amount for each.
- [ ] PB7 The amount of an income is right for `average` (rounded down) and `newest`, with special months left out and counted, with two payments in a month and with none. With
      special months only, the income is absent with `only-special-months`.
- [ ] PB8 The amount of a fixed cost is right for `average` (rounded up) and `newest`. Money that comes back lowers its month, and a total below 0 is raised to 0 with its note, for
      fixed costs and for categories.
- [ ] PB9 Every category has one amount per month, with 0 for a month without spending. `unsorted` is the last category whenever months are counted, and `moneyIn` has, per month,
      the money in without a rule and the doubtful money in.
- [ ] PB10 An item by hand replaces the stored one with its id in the same list only, with `origin.stored` as specified, and the order of the lists, of `items` and of `absent` is right.
      A debt by hand with a loan's id also makes that loan's payments left out.
- [ ] PB11 All categories are cut to `historyMonths`, also with a shorter and a longer history by hand. The three errors occur as specified, and each wrong use of § Errors and wrong use
      throws `TypeError` without a value in the message.
- [ ] PB12 The whole of example E2 gives the plan, the items with their notes and the rest shown there, each change of E3 has its effect, and `evaluateScenario` accepts the plan of E2.
      It also accepts the plan when each rule has an `id` of 64 characters and a `label` of 100 UTF-16 code units, the greatest that the config accepts.
      The module imports only what `src/planner-baseline/CLAUDE.md` allows.

## Invariants

- **Each record once.** When every rule has `average` and every income `special_months` `count`, the sum of the amounts of all booked records of the counted accounts in the counted months
  equals the income totals, minus the fixed-cost totals, minus the category totals (`unsorted` included), plus the sum of `moneyIn`, plus `transfers.amount`, plus
  `loanPayments.amount`. The totals are those of `origin.stored`, so replaced items are included.
- Money out of a counted account in a counted month belongs to `transfers`, to `loanPayments`, or to a fixed cost or category. It is never dropped.
- Doubtful money in is in `moneyIn` and in no total of an item, whatever the rules are. So it never raises an income and never lowers a cost.
- The order of the records within an account never changes the result. The same input always gives the same result.
- Every amount in the plan from the records is a whole number of øre, at least 0. All categories have the same number of months, when months are counted.
- `items` has exactly one entry per item of `plan`. Each configured loan and each rule is in `items` or in `absent`, never in both.
- With nothing entered by hand and debts that the planner accepts, `evaluateScenario` gives no `invalid-plan` or `duplicate-id` error for the baseline.
- The function reads no clock and no store, and changes no argument. Nothing is stored: the baseline is computed again each time.
- A debt, its day and its rate with the label are in the result as they came in.

## Synthetic examples

All values are invented. Amounts are in øre.

### E1 Months, `past_spending_months` 3

One counted account; `today` is 2026-05-10.

| `from` | First booked record | `importedTo` | Months |
|---|---|---|---|
| 2026-01-01 | 2026-01-05 | 2026-05-09 | 02, 03, 04 |
| 2026-01-01 | 2026-01-05 | 2026-04-30 | 01, 02, 03 |
| 2026-01-01 | 2026-01-05 | 2026-05-01 | 02, 03, 04 |
| 2026-02-15 | 2026-01-05 | 2026-05-09 | 03, 04 |
| 2026-01-01 | 2026-03-20 | 2026-05-09 | 03, 04 |
| 2026-01-01 | 2026-05-02 | 2026-05-09 | `none`, `no-whole-month` |
| 2026-01-01 | 2026-01-05 | null | `none`, `not-imported` |

A second counted account with `importedTo` 2026-03-15 makes the first row 01, 02. With `today` 2026-04-30 and `importedTo` 2026-04-30 the first row is 01, 02, 03.

### E2 A whole baseline

`today` 2026-05-10, `from` 2026-01-01, `past_spending_months` 3, `transfer_match_days` 3, holiday-pay month 6 and half-tax month 12. Accounts: `acc-001` (checking) is on budget
and `acc-002` (savings) is not. Both are imported to 2026-05-09, and the first record of `acc-001` is from 2026-01-05. So the months are February, March and April.

The only loan is `loan-001`, with detection by `payee_account` `SYNTHETIC-PAYEE-ACCOUNT` from `acc-001`. `debts` holds one debt for it: label `example loan`, balance 12000000, rate `"6"`
from the config, annuity, term payment 250000, fee 0, no limit or property value, other secured debt 0, `balanceDay` 2026-04-30.

Rules: income `inc-pay` (label `pay`), `party_name_contains` `EXAMPLE EMPLOYER`; fixed cost `fc-rent` (`rent`), `party_account` `SYNTHETIC-RENT-ACCOUNT`; category `cat-food`
(`food`), `party_name_contains` `EXAMPLE GROCER`. All other options have their defaults.

| Records of `acc-001` in the months | February | March | April |
|---|---|---|---|
| from EXAMPLE EMPLOYER | 3000000 | 3000000 | 3100000 |
| to the rent account | -1000000 (1st) | -1000000 (1st), -1000000 (31st) | – |
| with EXAMPLE GROCER | -400000 | -500000, +50000 | -450000 |
| to another shop | – | – | -70000 |
| to the loan's account | -250000 | -250000 | -250000 |
| to savings, on the 10th; `acc-002` has +200000 on the 12th | – | -200000 | – |
| from a person, without a rule | – | – | 30000 |

Entered by hand: a fixed cost `fc-club` (`club`) of 20000, and a borrower `b1` with a gross yearly income of 60000000 and other debt 0. Result:

| List | Items in the plan | Origin and notes |
|---|---|---|
| `incomes` | `inc-pay`, net 3033333 (9100000 / 3, rounded down) | records, totals 3000000, 3000000, 3100000, 3 records |
| `debts` | `loan-001`, 12000000 | loan, balance of 2026-04-30, rate from the config |
| `fixedCosts` | `fc-club` 20000; `fc-rent` 1000000 (3000000 / 3) | manual, `stored` null; records, totals 1000000, 2000000, 0, 3 records, note `none-in-newest-month` |
| `categories` | `cat-food` 400000, 450000, 450000; `unsorted` 0, 0, 70000 | records (4 and 1), no notes |
| `borrowers` | `b1` | manual, `stored` null |

`rest`: `transfers` 1 record, -200000, `fitsRule` 0; `loanPayments` 3 records, -750000; `moneyIn` 0, 0, 30000; `doubtful` empty. `absent` is empty and `historyMonths` is 3.

### E3 Changes to E2

Each row is applied to E2 alone.

| Change | Effect |
|---|---|
| `debts` has `loan-001` as absent, `no-balance` | `absent` has it; `unsorted` 250000, 250000, 320000; `loanPayments` 0 records; `doubtful` `loan-without-debt`, 3 records, -750000 |
| `debts` has `loan-001` as absent, `paid-off` | `absent` has it; `loanPayments` and the categories are unchanged |
| a second +200000 on `acc-002`, on the same day as the first | no pair; `unsorted` 0, 200000, 70000; `transfers` 0 records; `doubtful` `ambiguous-transfer`, 1 record, -200000 |
| `acc-002` has -3100000 twice on the day of the pay in April | the pay of April is doubtful money in, although `inc-pay` fits: `inc-pay` 2000000, totals 3000000, 3000000, 0, 2 records, note `none-in-newest-month`; `moneyIn` 0, 0, 3130000; `doubtful` `ambiguous-transfer`, 1 record, 3100000 |
| `debts` has `loan-001` as absent, `no-balance`; a second fixed-cost rule `fc-loan` with `party_account` `SYNTHETIC-PAYEE-ACCOUNT`; and +50000 from that account in April | `absent` has the loan; `fc-loan` 250000, totals 250000, 250000, 250000, 3 records: the return does not lower it; `unsorted` 0, 0, 70000; `moneyIn` 0, 0, 80000; `loanPayments` 0 records; `doubtful` `loan-without-debt`, 4 records, -700000 |
| `fc-rent` with `monthly` `newest` | 0, because only April is used: totals 0, 0 records; the note `none-in-newest-month` stays |
| `inc-pay` with `monthly` `newest` | 3100000 |
| a fixed cost by hand `fc-rent` of 1100000 | 1100000 in the plan, manual, with the totals of E2 in `origin.stored` |
| `tax.holiday_pay_month` 4 | April is not used for `inc-pay`: 3000000; the costs are unchanged |
| a category by hand with the months 100000, 90000 | `historyMonths` 2; `cat-food` 450000, 450000; `unsorted` 0, 70000 |

<a id="config-options"></a>

## Config options

T131 added these fields to `src/config`. The section `planner_baseline` is optional, unless `planner_web.stored_baseline` is present: then it is required, and a config without it is refused (T132, built by
T172; `src/planner-web/SPEC.md` § Config options). Without the section no baseline is built from stored data, and the file by hand is used as before. The section alone changes nothing on the page: only
`planner_web.stored_baseline` turns the stored data on there.

| Field | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `planner_baseline.from` | date `YYYY-MM-DD` | required | First day from which the records of all on-budget accounts are complete | `"2026-01-01"` |
| `planner_baseline.incomes` | list of rules | `[]` | Rules for net incomes | see below |
| `planner_baseline.fixed_costs` | list of rules | `[]` | Rules for fixed monthly costs | see below |
| `planner_baseline.categories` | list of rules | `[]` | Rules for spending categories | see below |
| rule `id` | text | required | Id of the item in the plan: `^[a-z0-9][a-z0-9-]*$`, at most 64 characters, unique in its list | `"cat-food"` |
| rule `label` | text | required | Name shown, 1 to 100 UTF-16 code units | `"food"` |
| rule `match` | list of matchers | required | At least one; one that fits is enough | see below |
| rule `monthly` (income, fixed cost) | `"average"` or `"newest"` | `"average"` | How one monthly amount is made | `"newest"` |
| rule `special_months` (income) | `"leave-out"` or `"count"` | `"leave-out"` | Whether the holiday-pay and half-tax months are used | `"count"` |
| matcher `account` | account id | absent | Only records of this account | `"acc-001"` |
| matcher `party_account` | text | absent | Account of the other party | `"SYNTHETIC-RENT-ACCOUNT"` |
| matcher `party_name_contains` | text | absent | Part of the other party's name | `"EXAMPLE GROCER"` |
| matcher `description_contains` | text | absent | Part of the record's description | `"EXAMPLE INSURANCE"` |

```json
"planner_baseline": {
  "from": "2026-01-01",
  "incomes": [
    { "id": "inc-pay", "label": "pay", "match": [{ "party_name_contains": "EXAMPLE EMPLOYER", "account": "acc-001" }] }
  ],
  "fixed_costs": [
    { "id": "fc-rent", "label": "rent", "monthly": "newest", "match": [{ "party_account": "SYNTHETIC-RENT-ACCOUNT" }] }
  ],
  "categories": [
    { "id": "cat-food", "label": "food", "match": [{ "party_name_contains": "EXAMPLE GROCER" }, { "party_name_contains": "EXAMPLE MARKET" }] }
  ]
}
```

What the config must refuse, besides unknown keys and wrong types:

- `planner_web.stored_baseline` without `planner_baseline` (T132, built by T172);
- `planner_baseline` without the section `planner` or without `reconcile`: without the search for transfers, moving money would count as spending;
- the category id `unsorted`;
- the same id twice in one list (the same id in two lists is allowed);
- a matcher with none of `party_account`, `party_name_contains` and `description_contains`;
- one of these texts that is empty after the rewriting of § How a rule compares;
- an `account` that is not in `accounts`, or that has `on_budget: false`.

Fields that exist and are read here: `planner.past_spending_months`, `accounts[].on_budget`, `reconcile.transfer_match_days`, `tax.holiday_pay_month`,
`tax.half_tax_month`, and `loans[]` for the payment detection.

## Out of scope

Follow-up tasks, in the order in which they must be built:

- Config: rules for the baseline from stored data (T131, built). § Config options.
- Planner baseline: build the baseline from the records and the entries by hand (T170, built). PB1 to PB12.
- Planner baseline: read the stored data and make the debts (spec in T171, built by T173). § Reading and debts, RD1 to RD12.
- Planner page: show a baseline from stored data (T132, spec): `src/planner-web/SPEC.md` § Baseline from stored data. It takes `readBaselineData`, `baselineDebts` and the kinds and parts
  of the read error from § Reading and debts.
- The config option (T172, built), and then the code of the page (built by T174): § Out of scope of `src/planner-web/SPEC.md`.
- Planner page: show the card balances (spec in T175, to be built by T176): `src/planner-web/SPEC.md` § Card balances. It takes `cards` of `readBaselineData`; nothing here changes.

Not planned:

- Finding an income or a cost without a rule, and rules proposed by the app.
- Reading categories or amounts from Actual, and any write to the store, to Actual or to the file by hand.
- Savings: a `Plan` has no place for them.
- Yearly costs that are older than the counted months, price changes and seasons.
- A loan balance brought forward to today, and dated extra payments or payment holidays in a debt: a `Debt` has no place for them.

Known limits:

- A pair of `matchTransfers` looks like one transfer but is not a proof. An expense and an income of the same amount in two accounts within a few days are left out together. `fitsRule`
  shows it when a rule would have taken one.
- An income that is doubtful, for example because the same amount left another account of the user twice on that day, is missing from its month. `doubtful` shows it, and the
  user of the app can enter the income by hand.
- A card bill whose two sides are not found as a pair (dates too far apart, a different amount) counts as spending in `unsorted`, on top of the purchases. A rule cannot leave a record out.
- The purchases on a card that is off budget are in no item, because only records of accounts on budget are counted. When both sides of its bill are found as a pair, the bill is in `transfers` and not
  in an item either, so that spending is missing from the plan. The planner page says next to such a card that its purchases do not count (T175).
- An income that has ended stays in an average until its months are over. `none-in-newest-month` shows it.

## Open questions

- [?] Whether a bank gives a payee the same name and account from month to month. Not blocking: § How a rule compares says what happens when it changes. It can only be checked with the user's own data,
  outside this repository, before first use.
- [?] Fact `payments.norway.iban_format`: the comparison of account numbers follows `src/loans/SPEC.md` § How a matcher compares. Not blocking: if the fact turns out otherwise, a number written in
  the other form does not fit, the money is in `unsorted` or `moneyIn`, and the user of the app writes the number in the rule as the bank delivers it.
- [U] The names and values that the adapter `sb1` will give its fields for the other party are not decided. A route without them leaves only `description_contains` and the fallback of the name.
- [U] That the pay is higher in the holiday-pay month and the half-tax month holds for most payers in Norway, not for all. The option `special_months` settles it per income.
- [L] A record holds what was received, so an income from records is net.

<a id="reading-and-debts"></a>

## Reading and debts

Specified in T171, built by T173. Two functions: `readBaselineData` reads the store and never writes, and `baselineDebts` (pure) makes the `LoanDebts` that `buildBaseline` takes. The
caller calls all three in a row, with the same config and the same day:

```ts
const data = await readBaselineData(store, config); // an error ends it here
const debts = baselineDebts(config.loans, data.value.loans, facts, today);
const baseline = buildBaseline({ config, accounts: data.value.accounts, debts, manual, today });
```

### Public API of the second part

```ts
import type { InstanceConfig, LoanConfig } from "../config/index.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { LoanBalance } from "../loans/index.js";
import type { Store } from "../store/index.js";

/** The stored data of all configured accounts and loans, checked. Financial data: never logged. */
export type BaselineData = {
  /** One per configured account, in config order: `input.accounts` of `buildBaseline`. */
  readonly accounts: readonly StoredAccount[];
  /** One per configured loan, in config order. `balances` is what `readLoanBalances` gave. */
  readonly loans: readonly { readonly loanId: string; readonly balances: readonly LoanBalance[] }[];
  /** One per configured account of kind `credit_card`, in config order. For show only. */
  readonly cards: readonly CardBalance[];
};

/** What the bank says is owed on a card. `day` is the day on which it was fetched. `owed` below 0: the bank owes the user of the app. */
export type CardBalance =
  | { readonly kind: "balance"; readonly accountId: string; readonly day: IsoDate; readonly owed: Money }
  | {
      readonly kind: "unknown";
      readonly accountId: string;
      readonly reason: "not-configured" | "balance-includes-pending" | "no-balance";
    };

/** Which read failed. `id` is the id of the account or loan in the config. */
export type BaselineDataError = {
  readonly kind: "storage" | "stored-invalid";
  readonly part: "imported-day" | "records" | "loan-balances" | "card-balance";
  readonly id: string;
};

/** Reads everything that the baseline needs. Only reads the store. Never rejects. */
export function readBaselineData(
  store: Pick<Store, "imports" | "loanBalances">,
  config: InstanceConfig,
): Promise<MoneyResult<BaselineData, BaselineDataError>>;

/** One debt, or the reason for none, per loan; both lists in the order of `loans`. */
export function baselineDebts(
  loans: readonly LoanConfig[],
  balances: BaselineData["loans"],
  facts: FactIndex,
  today: IsoDate,
): LoanDebts;
```

`src/planner-baseline/index.ts` exports the two functions and the types `BaselineData`, `CardBalance` and `BaselineDataError` next to what it has. The error is not called `BaselineReadError`,
because `src/store` and `src/planner-web` have that name for the baseline file.

### Reading (`readBaselineData`)

The reads are one at a time, and one starts only when the one before it has succeeded. The order is:

| Step | For each, in config order | Reads | `part` of an error |
|---|---|---|---|
| 1 | configured account | `storedImportedTo` | `imported-day` |
| | the same account, before the next one | `storedRecords` | `records` |
| 2 | configured loan | `loanBalances.list`, then `readLoanBalances` on what it gave | `loan-balances` |
| 3 | account of kind `credit_card` | `readStoredBalances` of `src/reconcile` | `card-balance` |

- All accounts are read, whatever their kind or `on_budget`: a transfer can have its other side in any of them. The records are read also when the imported day is null.
- `readStoredBalances` reads the balances of the account and then its imported day once more. That day is not used, but a failure to read it is one of the part `card-balance`. For an
  account without rules for its balance it reads nothing.
- Only `imports.state`, `imports.records`, `imports.balances` and `loanBalances.list` of the store are called: never `commit` or `add`, and never `raw` or `events`.

**The first failure ends the whole read.** No later read is started, and no result is built from a part of the data.

| What happens in a read | `kind` |
|---|---|
| the store gives an error of any kind, or anything throws or rejects | `storage` |
| `storedImportedTo`, `storedRecords` or `readLoanBalances` gives `stored-invalid` | `stored-invalid` |
| `readStoredBalances` gives `error` with the code `storage` | `storage` |
| `readStoredBalances` gives `error` with any other code | `stored-invalid` |

The error has `kind`, `part` and `id` and nothing else: no message, cause, day, amount, number or record id.

**While an import runs.** Each call of the store is one atomic read, but the whole is not one transaction. So an import, or an entry in the loan command, can come between two reads:

- The imported day of an account is read before its records. An import between the two can only make the records newer than the day says, so no month counts as complete too early.
- An import between two accounts can give the new records of the second and not those of the first. Then one side of a transfer can count as spending, or be in `moneyIn`, until the next read.
- A card balance can be newer than the records, because step 3 comes after all records. It is only shown and never compared with them. A caller that compares the two reads the balance first
  (`src/push-command/SPEC.md` § Balance in Actual, "Reading and checking"); that rule does not hold here.

Nothing is read again to find out, and nothing is kept: the next call reads all of it again.

**Card balance.** Of the stored balances whose type is `rules.balanceType` of `readStoredBalances` (the `balance_type` of the bank's profile), the one with the highest `number` counts,
also when another one has a later day.

- `day` is its `day`. `owed` is its amount with the sign turned round for `rules.sign` `owed_negative`, and unchanged for `owed_positive`. An amount of 0 gives 0, never -0.
- Its `referenceDate`, the imported day, the tolerance and `accounts[].balance_check_from` are not used. They are for comparing a balance with the records, and here it is only shown.
- `unknown` of `readStoredBalances` gives `unknown` with the same reason: `not-configured` or `balance-includes-pending`. Without a balance of the right type the reason is `no-balance`. The
  type of that function also has the reason `no-usable-balance`, which it never gives; it would be `no-balance` too.
- An unknown card balance is not a failure. The amount of a balance that includes pending items is not shown.

A card balance is **never put in the plan**. The purchases on a card that is on budget are spending already, so a debt for the same purchases would count
them twice, and a `Debt` needs a rate, a term and a limit, which the bank's balance does not give. The user of the app enters a credit line by
hand and can compare it with `cards`, which the planner page shows (`src/planner-web/SPEC.md` § Card balances, T175). The balances of other accounts are not read at all.

### Debts from the loans (`baselineDebts`)

For each loan, the first line that applies decides:

| # | Condition | Result |
|---|---|---|
| 1 | `latestLoanBalance(balances, today)` is null | absent, `no-balance`. `principal_ore` is never used instead |
| 2 | that balance is 0 | absent, `paid-off`; no rate is looked up |
| 3 | `resolveLoanRate(loan.rate, today, facts)` fails, or the rate is below 0 | absent, `no-rate` |
| 4 | `scheduleInputFromConfig` with the balance, the rate and `today` gives `term-ended` | absent, `term-ended` |
| 5 | the schedule that the planner will build fails (below) | absent, `no-schedule` |
| 6 | else | a debt |

A balance dated after `today` is not used, but it is no error: an older one then counts.

The debt comes from a second call of `scheduleInputFromConfig`, now with **the day of the balance** as `asOf`, because the remaining months must
fit the balance. It cannot give `term-ended`: on an earlier day at least as many months remain.

- `id` is `loan.id`, `label` is `loan.nickname`, `balance` is the entered balance, unchanged, and `annualRate` is the rate on `today`.
- `amortisation` is `loan.amortisation`. `term` is `{ kind: "months", months: termMonths }` for a result of kind `term`, and
  `{ kind: "payment", payment }` for one of kind `payment`. `feePerPayment` is `fees_per_payment_ore`.
- `creditLimit` and `propertyValue` are null, and `otherSecuredDebt` is 0.
- Next to the debt, `balanceDay` is the day of the balance and `rate` is what `resolveLoanRate` gave. The label of a rate from a fact is copied and never upgraded.

**The schedule of line 5** is `amortisationSchedule` or `scheduleFromPayment` with the debt's values and without conventions, exactly as the planner calls it. The result is `no-schedule` for any error it
gives, for example a payment that does not cover the interest, and for a `RangeError` that it throws because an amount leaves the safe range. Any other exception propagates. So:

- `interest_rounding` and `max_schedule_rows` of the loan are not used, because a `Debt` has no place for them. More than 1200 remaining months, the default of `src/loans`, give `no-schedule`,
  also when `max_schedule_rows` is higher.
- The planner never gives its error `loan` for a debt in the result, as long as no change of a scenario touches it. It can still throw a `RangeError` for sums near the end of the
  safe range, as for any plan.

**What a debt does not show:**

- The balance is not brought forward from its day to `today`. `balanceDay` shows how old it is, and a balance entered some time ago gives a debt that is a little too high.
- The dated extra payments are not used at all, and payment holidays do not change a payment. But with `after_payment_holiday` `extend`, `scheduleInputFromConfig` does not count the payment
  days inside a holiday, so a holiday before the day of the balance gives more remaining months, and one before `today` can keep line 4 from applying.
- After an extra payment with `after_extra_payment` `keep-payment`, the loan ends earlier than its term, but the debt still has the months of the term. Its monthly cost is then too low, and
  the budget looks better than it is. `src/loans` has the same limit, because the config does not hold the payment that was kept. The user of the app corrects it with a debt by hand
  that has the id of the loan.

### Wrong use

`readBaselineData` never rejects, whatever the store does. `baselineDebts` checks its arguments before it makes any debt, `today` first. It throws `TypeError`, with a message that names only the argument and
holds no value, when:

- `today` is not a valid calendar date;
- `balances` does not have exactly the given loans, in their order;
- an entry of `balances` has a balance of another loan, an amount that is not a whole number of øre of at least 0, a day that is not a valid calendar date, or days that do not rise strictly.

What `resolveLoanRate` and `scheduleInputFromConfig` throw for a loan or a fact that no loader would accept propagates.

### Privacy of the second part

`BaselineData` and `LoanDebts` are financial data, and `BaselineData` also holds texts from the bank, in the records. Nothing is logged. The page gets `accounts` only through `buildBaseline`,
whose result has no such text (§ Privacy). An error or an exception holds at most an id that the user of the app chose in the config.

### Acceptance criteria of the second part

Built by T173.

- [ ] RD1 The result has one entry per configured account, per configured loan and per account of kind `credit_card`, each list in config order. Accounts of every kind, on and off budget, are there.
      `importedTo`, `records` and `balances` are what `storedImportedTo`, `storedRecords` and `readLoanBalances` give, also for an account that was never imported (null and no records) and a
      loan without entries (no balances).
- [ ] RD2 The store calls are made in the order of the table in § Reading, one at a time: none starts before the one before it has answered. No other function of the store is called. For a card without rules
      `imports.balances` is not called.
- [ ] RD3 For each store call of each read, all three failures give `storage` with the right `part` and `id`: the call gives an error, throws, or rejects. No later store call is made, the
      promise never rejects, and the error has exactly its three fields.
- [ ] RD4 A stored state, record, loan document and card balance that is not valid gives `stored-invalid` with the right `part` and `id`, and no later store call is made. A failure of only the second read of a
      card's imported day has the part `card-balance`.
- [ ] RD5 When an import is saved between any two store calls, the read succeeds, and the records of an account hold every record of the import that saved its `importedTo`. The next call gives the new data.
- [ ] RD6 The balance of a card is right in each row of example E4: the type, the highest number, both signs, 0, and the three reasons for `unknown`. `referenceDate`, `balance_check_from`, the tolerance and the
      imported day change nothing.
- [ ] RD7 For each loan the first line of the table in § Debts from the loans that applies decides, also when later ones apply too. A loan with the balance 0 is `paid-off` also without a rate, and a loan with
      `principal_ore` but without a balance up to `today` is `no-balance`. Each loan is in exactly one list, in config order.
- [ ] RD8 Each field of a debt is as stated, for a loan with a fixed payment, a serial loan and an annuity with a term, with and without a fee. The remaining months are those on the day of the balance, also
      with a payment holiday before that day under `extend` and `keep-end`, and extra payments and later holidays change nothing (example E5).
- [ ] RD9 The rate is that of `today` and not of the day of the balance, from the config and from a fact, and `rate` has the fact's id and its label as stored. No series, no period, an unknown value, a wrong unit and a rate
      below 0 each give `no-rate` (example E6).
- [ ] RD10 `term-ended` is decided on `today`. `no-schedule` is given for a payment that does not cover the interest, for more than 1200 remaining months whatever `max_schedule_rows` is, and for an
      amount outside the safe range; a lower `max_schedule_rows` and `interest_rounding` change nothing (example E5).
- [ ] RD11 Each wrong use of § Wrong use throws `TypeError` with the name of the argument and without a value, also when the loan it is about would be absent, and `today` is checked first. No argument is changed.
- [ ] RD12 Example E7: from a store, the three functions in a row give the baseline of E2, and `evaluateScenario` accepts it. `src/planner-baseline/index.ts` exports exactly the names of
      § Public API and § Public API of the second part, and the module imports only what `src/planner-baseline/CLAUDE.md` allows.

### Invariants of the second part

- `readBaselineData` never writes to the store and never rejects. The same stored data and config always give the same result.
- A result holds all accounts, loans and cards of the config; with any failure there is no result.
- No card balance is in `accounts`, in `loans` or in a debt.
- `baselineDebts` is pure: no clock, no store. Each loan is in exactly one of its lists, both in the order of the loans, so `buildBaseline` accepts the result for the same config.
- The balance of a debt is an entered balance dated on or before `today`, unchanged and above 0. It never comes from `principal_ore`.
- For every debt in the result, the schedule that the planner builds from it succeeds.
- One loan never changes the result of another.

### Synthetic examples of the second part

All values are invented, and amounts are in øre. The examples were worked out by hand, and the tests of T173 run them.

**E4 Cards.** Card `acc-003` with `balance_type` `ITAV`:

| Stored balances (number, day, type, amount) | `sign` | Result |
|---|---|---|
| 1, 2026-04-01, ITAV, -100000 / 2, 2026-05-09, ITAV, -250000 | `owed_negative` | day 2026-05-09, `owed` 250000 |
| the same with +250000 as number 2 | `owed_positive` | day 2026-05-09, `owed` 250000 |
| 1, 2026-05-09, ITAV, 3000 | `owed_negative` | day 2026-05-09, `owed` -3000 |
| 1, 2026-05-09, ITAV, 0 | `owed_negative` | day 2026-05-09, `owed` 0 |
| 1, 2026-05-08, ITAV, -250000 / 2, 2026-05-09, OTHR, -90000 | `owed_negative` | day 2026-05-08, `owed` 250000 |
| 3, 2026-05-08, ITAV, -250000 / 2, 2026-05-09, ITAV, -100000 | `owed_negative` | day 2026-05-08, `owed` 250000: the highest number counts, not the latest day |
| the first row, with `balance_check_from` 2026-06-01 | `owed_negative` | as the first row |
| 1, 2026-05-09, OTHR, -250000 | `owed_negative` | `unknown`, `no-balance` |
| none | `owed_negative` | `unknown`, `no-balance` |
| any, profile without `balance_check` | – | `unknown`, `not-configured` |
| any, `includes_pending` true | – | `unknown`, `balance-includes-pending` |

**E5 Debts**, `today` 2026-05-10. `loan-001` is an annuity with `monthly_payment_ore` 250000, rate `"6"` from the config and no fee. `loan-002` is serial, with `term_months` 12, `start_date` 2026-01-01,
`payment_day` 20, rate `"6"` from the config and `fees_per_payment_ore` 5000. All other options have their defaults.

| Loan | Entered balance | Result |
|---|---|---|
| `loan-001` | 2026-04-30: 12000000 | balance 12000000, term payment 250000, fee 0, `balanceDay` 2026-04-30. The planner's next payment: interest 60000, principal 190000, cost 250000 |
| `loan-002` | 2026-03-31: 900000 | balance 900000, term 9 months (January to March were paid), fee 5000. The planner's next payment: interest 4500, principal 100000, cost 109500 |
| `loan-002` with `term_months` 4 | 2026-03-31: 100000 | absent, `term-ended`: the last payment day was 2026-04-20 |
| `loan-002` with a full holiday 2026-02-01 to 2026-02-28 and `extend` | 2026-03-31: 900000 | term 10 months (February does not count) |
| the same with `keep-end` | 2026-03-31: 900000 | term 9 months |
| `loan-002` with `term_months` 4 and that holiday, `extend` | 2026-03-31: 100000 | term 2 months: on `today` one month remains, so the term has not ended |
| `loan-002` with an extra payment of 100000 on 2026-06-20 and a full holiday 2026-07-01 to 2026-08-31 | 2026-03-31: 900000 | as `loan-002` |
| `loan-002` with `max_schedule_rows` 6 | 2026-03-31: 900000 | as `loan-002` |
| `loan-002` with `max_schedule_rows` 2000 and `term_months` 1203 | 2026-03-31: 900000 | term 1200 months |
| the same with `term_months` 1204 | 2026-03-31: 900000 | absent, `no-schedule`: 1201 months remain |
| `loan-002` as an annuity, with `term_months` 4 and `start_date` 2026-02-01 | 2026-04-30: `Number.MAX_SAFE_INTEGER` | absent, `no-schedule`: one month remains, and its payment is outside the safe range |
| `loan-001` with `monthly_payment_ore` 50000 | 2026-04-30: 12000000 | absent, `no-schedule`: the first month's interest is 60000 |
| `loan-001` | 2026-04-30: 0 | absent, `paid-off` |
| `loan-001` | only 2026-05-11: 12000000 | absent, `no-balance` |
| `loan-001` | 2026-04-30: 12000000, and 2026-05-11: 11000000 | as the first row |
| `loan-001` | 2026-04-30: 12000000, and 2026-05-10: 11000000 | balance 11000000, `balanceDay` 2026-05-10 |

**E6 Rates from facts.** `loan-001` with the rate from a series, the balance 12000000 of 2030-06-15, and the invented facts of `fixtures/loans/facts-fx.json`:

| Series | `today` | Result |
|---|---|---|
| `example.loan_rate`: 4 % to 2030-06-30 [V], then 5 % to 2030-12-31 [L] | 2030-08-10 | 5 %, fact `example.loan_rate.p2`, label `L`, although the balance is of a day with 4 % |
| the same | 2030-06-20 | 4 %, fact `example.loan_rate.p1`, label `V` |
| the same | 2031-01-10 | absent, `no-rate`: no period covers the day |
| `example.open_rate` (value unknown), `example.flat_rate` (another unit), `example.neg_rate` (below 0), `example.none` (no such series) | 2030-08-10 | absent, `no-rate`, for each |

**E7 The whole.** The config is that of E2, in which `loan-001` has the nickname `example loan`, `monthly_payment_ore` 250000 and the rate `"6"`. The store holds, for both accounts, the imported day
2026-05-09 and the records of E2, and for `loan-001` two documents: 13000000 of 2026-04-30, and then 12000000 of the same day, which replaces it. There is no card.

- `readBaselineData` calls `state` and `records` of `acc-001`, `state` and `records` of `acc-002`, and `list` of `loan-001`. `cards` is empty, and `loans` has one balance, 12000000 of 2026-04-30.
- `baselineDebts` with `today` 2026-05-10 gives the `debts` of E2, and `buildBaseline` with the entries by hand of E2 gives its whole result.
- With `acc-002` as a card (`credit_card`) whose profile has rules, `balances` and `state` of `acc-002` follow after `list`, and `cards` has one entry. The baseline is the same.

### Config fields of the second part

No new field. These exist and are read here, some of them through other modules: `accounts[]` (`id`, `kind`, `bank`), `banks[].profile`, `profiles.<id>.balance_type`, `profiles.<id>.balance_check` and `loans[]`.

### Approved tests that change

With the code of this part, all in `src/planner-baseline/planner-baseline.imports.test.ts`:

| Test | Why it is wrong then | Amendment |
|---|---|---|
| "every import is one of its own files or the index of core, config, …" | the module also imports `facts` and `store` | both are added |
| "from src/loans it loads only findLoanPayments, and from src/reconcile only matchTransfers; …" | it loads more functions | the lists of `src/planner-baseline/CLAUDE.md` § Imports |
| "src/ingest and src/planner give it only types" | `ingest` gives two functions | `src/planner`, `src/facts` and `src/store` give only types; `src/ingest` gives `storedImportedTo` and `storedRecords` and types |
| "the only export at run time is the function buildBaseline" | two functions are added | the three functions |
| "the exported types are the sixteen of the SPEC" | three types are added | the nineteen |

The test that no source file uses a clock, randomness, the process or the console holds unchanged, and so do PB1 to PB12 and all their other tests.

### Text of other modules that changes

The three SPEC texts are amended in the spec phase of T173, and the comment in its implement phase. No behaviour, signature, criterion or test of these modules changes:

| Text | Why it is wrong then | Amendment |
|---|---|---|
| `src/reconcile/SPEC.md` § Rules from the config: "No other module reads the sign of a stored balance today." | `readBaselineData` applies `rules.sign` to the balance of a card (§ Reading, RD6) | it names this module as the one other reader, with the reason |
| `src/reconcile/SPEC.md` § Balance in Actual: only the push command is named as a caller of `readStoredBalances` | `readBaselineData` calls it too (§ Reading, step 3) | a line that names this module, and that it compares nothing |
| `src/push-command/SPEC.md` § Balance in Actual, the comment of `readStoredBalances`: "Called before its records are read." | step 3 calls it after the records of the same card were read in step 1 (RD2) | the order holds "when the two are compared"; "Reading and checking" says why, and names this module |
| `src/reconcile/check-actual.ts`, the same comment above `readStoredBalances` | the same | the comment of the amended SPEC, word for word; no other line of the file changes |

Unchanged, because they are about the push command, which compares: its steps 7 and 12, BA6 and BA8, and `src/push-command/CLAUDE.md`. The order of `checkBalances` (`src/reconcile/SPEC.md`
§ Reading the stored data) stays for the same reason.

`src/core/SPEC.md` § Adapter output types, "Sign of a balance", stays: a reader that needs the sign uses the setting, and this module does so, through `readStoredBalances`.

### Open questions of the second part

- [U] Whether a balance that a bank gives for a card is right as it is shown, with the sign that the profile says. Not blocking: it is never in the plan. It is checked with the user's own data, outside this
  repository, before first use of the task that shows the cards.
- [U] How long the whole read takes with some years of records. Not blocking: `src/planner-web/SPEC.md` § Open questions measures it in its code task.
- [U] Whether a debt after an extra payment under `keep-payment` needs a mark of its own in the result. Not blocking: it is a known limit above, and a debt by hand corrects it.
