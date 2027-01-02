# Loans: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.
Year-end check: specified by T153, built by T165.
Planned payment days: specified by T210, moved to this file by T212, which also builds them.

## Purpose

Off-budget loan accounts: amortisation (annuity or serial, a config option), payment detection from config rules (e.g. payee account + KID), interest/principal split, monthly manual balance entry, and a year-end check against the pre-filled tax return.

## Public API (TypeScript signatures)

All exports go through `src/loans/index.ts`.

### Amortisation

Specified in T012. A schedule is a forecast from "now": row 1 is the next payment, rows are numbered
1…n and carry no dates. The manual balance entry stays the source of truth; a caller rebuilds the
schedule from the current balance and the remaining term whenever either changes.

```ts
import type { Money, Rate, RoundingMode, MoneyResult } from "../core/index.js";

/** How the principal is repaid: equal total payments (annuity) or equal principal parts (serial). */
export type Amortisation = "annuity" | "serial";

/** Terms of a loan from now on. `annualRate` is a factor (6 % is the Rate 0.06), never negative. */
export type LoanTerms = {
  readonly principal: Money;      // balance to repay, ≥ 0
  readonly annualRate: Rate;      // nominal yearly rate as a factor, ≥ 0
  readonly termMonths: number;    // integer ≥ 1, ≤ conventions.maxRows
  readonly amortisation: Amortisation;
  readonly feePerPayment: Money;  // charged on every row, ≥ 0; does not reduce the balance
};

/** One payment; `payment` = interest + principal (fee excluded). `index` is 1-based. */
export type ScheduleRow = {
  readonly index: number;
  readonly payment: Money;
  readonly interest: Money;
  readonly principal: Money;
  readonly fee: Money;
  readonly balanceAfter: Money;
};

/** Per-loan calculation conventions; lenders may differ, so they come from config. */
export type LoanConventions = {
  readonly interestRounding: RoundingMode; // rounding of each row's interest to whole øre
  readonly maxRows: number;                // integer ≥ 1: longest schedule produced
};

/** Conventions used when a caller passes none: `{ interestRounding: "half-away-from-zero", maxRows: 1200 }`. */
export const DEFAULT_LOAN_CONVENTIONS: LoanConventions;

/** Why no schedule could be built. `field` names the first invalid input (see Rules). */
export type LoanTermsError =
  | { readonly kind: "invalid-terms"; readonly field: string }
  | { readonly kind: "payment-too-low" };

/** One month's interest on an opening balance: balance × annualRate ÷ 12, rounded once with `rounding`. */
export function monthlyInterest(balance: Money, annualRate: Rate, rounding: RoundingMode): Money;

/** Payment schedule until the balance is 0 (at most `termMonths` rows). */
export function amortisationSchedule(
  terms: LoanTerms,
  conventions?: LoanConventions,
): MoneyResult<readonly ScheduleRow[], LoanTermsError>;

/** Annuity schedule for a fixed payment (interest + principal) until the balance is 0; the last payment may be smaller. */
export function scheduleFromPayment(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  feePerPayment: Money,
  conventions?: LoanConventions,
): MoneyResult<readonly ScheduleRow[], LoanTermsError>;
```

#### Rules

Amounts are øre. `conventions` omitted means `DEFAULT_LOAN_CONVENTIONS`.

**Interest** (both kinds): row i's interest is `monthlyInterest(b, annualRate, interestRounding)`,
where `b` is the balance before row i (row 1: the principal or balance passed in). The exact rational
value `b × annualRate ÷ 12` is computed first and rounded once (core `multiplyDivide`, added by T013).
The 12 is months per year, not a rate. No day count: every month is one twelfth of a year.

**Row**: given the balance `b > 0` before row i, its interest `I` and its principal part `p_i`:
`payment = I + p_i`, `fee = feePerPayment`, `balanceAfter = b − p_i`. Rows stop at the first row whose
`balanceAfter` is 0; there is never a row with an opening balance of 0.

**Serial** (`amortisationSchedule`, `amortisation: "serial"`): the principal parts are
`allocate(principal, termMonths)` from core, in order (the extra øre go to the first rows). The
schedule has `min(termMonths, principal in øre)` rows (when the principal is under `termMonths` øre, the
zero parts are never reached).

**Fixed payment** (`scheduleFromPayment`, payment `P`): `p_i = min(P − I, b)`. The last row therefore
pays `b + I ≤ P`. If the balance would not reach 0 within `maxRows` rows, the result is
`payment-too-low`. In particular `P ≤` row 1's interest always gives `payment-too-low` (the balance
never falls); an implementation detects that without iterating.

**Early row bound** (T017): every row's principal part is at most `P` (interest is never negative), so
a schedule has at least `ceil(b ÷ P)` rows. If `ceil(b ÷ P) > maxRows`, the result is
`payment-too-low` without iterating. This gives the same result as the row loop; it only bounds the
work when `maxRows` is large. When `ceil(b ÷ P) ≤ maxRows` the rows are built as above.

**Annuity** (`amortisationSchedule`, `amortisation: "annuity"`): the payment `P` is the smallest whole-øre
amount for which the fixed-payment rule above, with the same interest rule, brings the balance to 0
within `termMonths` rows. The schedule is then exactly `scheduleFromPayment(principal, annualRate, P,
feePerPayment, conventions)`. (The final balance after k rows does not increase as `P` grows, so a
search over integers finds `P`; no exponent and no floating point is needed.)

**Zero balance**: `principal` (or `balance`) 0 with otherwise valid input gives `ok` with no rows.

**Validation**, first failure returned as `invalid-terms` with `field`:

| Order | `amortisationSchedule` | `scheduleFromPayment` | Rule |
|---|---|---|---|
| 1 | `principal` | `balance` | a Money (core `isMoney`) and ≥ 0 |
| 2 | `annualRate` | `annualRate` | ≥ 0 |
| 3 | `termMonths` | `payment` | integer ≥ 1 / a Money > 0 |
| 4 | `amortisation` | `feePerPayment` | `"annuity"` or `"serial"` / a Money ≥ 0 |
| 5 | `feePerPayment` | `conventions.interestRounding` | a Money ≥ 0 / one of the five core modes |
| 6 | `conventions.interestRounding` | `conventions.maxRows` | one of the five core modes / integer ≥ 1 |
| 7 | `conventions.maxRows` | | integer ≥ 1 |
| 8 | `termMonths` | | ≤ `conventions.maxRows` |

Validation runs before the zero-balance rule, so invalid terms with a zero principal still fail.
`payment-too-low` is checked after validation. `monthlyInterest` validates nothing (it is a pure
formula; core throws `RangeError` outside the safe range).

**Thrown errors** (T017): data-dependent failures are results; programmer errors and out-of-range
amounts throw, as in core.
- An `annualRate` that was not built by core (`parseRate`, `parsePercent` or the rate helpers) makes
  core throw `TypeError`; loans lets it propagate and does not turn it into `invalid-terms`. A valid
  Rate below 0 is `invalid-terms` `annualRate` (row 2 of the table).
- An amount that would leave the safe-integer range (for example an annuity payment of principal plus
  interest above `Number.MAX_SAFE_INTEGER`) throws `RangeError`, from core or from loans; never a
  wrong or unsafe number in a row. `LoanTermsError` gets no new kind.
- Returned arrays and rows are `readonly` in the types only; they are not frozen at runtime.

<a id="schedule-input-from-config"></a>

### Schedule input from config

Specified in T033. Maps one configured loan (`loans[]` in the instance config) to the arguments of
`amortisationSchedule` or `scheduleFromPayment`. It builds no schedule itself.

```ts
import type { IsoDate, Money, MoneyResult, Rate } from "../core/index.js";
import type { LoanConfig } from "../config/index.js";

/** What to pass to the schedule functions: `term` → `amortisationSchedule`, `payment` → `scheduleFromPayment`. */
export type ScheduleInput =
  | { readonly kind: "term"; readonly terms: LoanTerms; readonly conventions: LoanConventions }
  | {
      readonly kind: "payment";
      readonly balance: Money;
      readonly annualRate: Rate;
      readonly payment: Money;        // interest + principal, fee excluded
      readonly feePerPayment: Money;
      readonly conventions: LoanConventions;
    };

/** Why a loan could not be mapped. `term-ended`: every planned payment day has passed, but a balance remains. */
export type ScheduleInputError =
  | { readonly kind: "invalid-input"; readonly field: "balance" | "annualRate" | "asOf" }
  | { readonly kind: "term-ended" };

/** Map a validated loan, its balance on `asOf` and its resolved yearly rate (a factor) to a ScheduleInput. */
export function scheduleInputFromConfig(
  loan: LoanConfig,
  balance: Money,
  annualRate: Rate,
  asOf: IsoDate,
): MoneyResult<ScheduleInput, ScheduleInputError>;
```

#### Mapping rules

`asOf` is the date of the balance. It is an argument; no clock is read. `loan` is a `LoanConfig` that
`src/config` has validated.

**Validation**, first failure returned as `invalid-input` with `field`, for both kinds of result:

| Order | `field` | Rule |
|---|---|---|
| 1 | `balance` | a Money (core `isMoney`) and ≥ 0 |
| 2 | `annualRate` | ≥ 0 |
| 3 | `asOf` | a string `YYYY-MM-DD` that is a valid calendar date (Gregorian leap years) |

**Which form** is used:

| `amortisation` | `monthly_payment_ore` | Result |
|---|---|---|
| `"annuity"` | present | `payment`; `principal_ore`, `term_months` and `start_date` are ignored when present |
| `"annuity"` | absent | `term` |
| `"serial"` | present or absent | `term`; `monthly_payment_ore` is ignored |

**Fields** of the result:
- `balance` (or `terms.principal`) is the `balance` argument and `annualRate` is the `annualRate`
  argument. `principal_ore` is never used: the manual balance is the source of truth.
- `payment` is `monthly_payment_ore` unchanged. It is interest plus principal; the fee comes on top.
- `feePerPayment` is `fees_per_payment_ore`, and `terms.amortisation` is `amortisation`.
- `conventions` is `{ interestRounding: interest_rounding, maxRows: max_schedule_rows }`.
- `loan.rate` is not read. The caller resolves a fact or a config rate and passes the factor.

**Payment days**: the payment day of a calendar month is `payment_day`, or the month's last day when the
month is shorter (31 is 28 or 29 February, 30 April, and so on). The *first payment* is the first payment
day on or after `start_date`. There is one planned payment in every month from then on. When a lender
skips a month after the payout, the user sets `start_date` to the date of the first payment.

**Remaining months** (`term` only): `passed` is the number of payment days from the first payment up to
and including `asOf`; a payment on `asOf` itself counts as made. `remaining = term_months − passed`,
never below 0. When `asOf` is before the first payment, also before `start_date`, `passed` is 0 and the
full term remains. *Amended by T040:* under `after_payment_holiday: "extend"`, payment days inside a
configured payment holiday are not counted in `passed` (§ Dated plan in the schedule from config).
- `remaining ≥ 1`: `terms.termMonths = remaining`.
- `remaining = 0` and `balance > 0`: the error `term-ended`.
- `remaining = 0` and `balance = 0`: `ok` with `termMonths` 1, so the schedule is empty (a paid-off loan).

A `payment` result never gives `term-ended`, whatever `term_months` and `start_date` say.

The mapping does not compare `termMonths` with `maxRows`. `amortisationSchedule` reports that as
`invalid-terms` `termMonths`.

**Thrown errors**: as in Amortisation, programmer errors throw.
- An `annualRate` that was not built by core makes core throw `TypeError`, which propagates.
- A `loan` that config would have rejected because the chosen form lacks a field (`term` without
  `term_months` or `start_date`) throws `TypeError`. Its message contains no value from the loan.

<a id="schedule-from-config"></a>

### Schedule from config

Specified in T034. Builds the schedule of one configured loan in one call: it resolves the loan's yearly
rate, maps the loan with `scheduleInputFromConfig`, and calls `amortisationSchedule` or
`scheduleFromPayment` according to the result's `kind`. The caller passes the balance, its date and the
loaded facts; nothing is read from disk, the store or a clock.

```ts
import type { IsoDate, Money, MoneyResult, Rate } from "../core/index.js";
import type { LoanConfig, LoanRate } from "../config/index.js";
import type { FactIndex, Label } from "../facts/index.js";

/** A yearly rate (a factor) and where it came from. `label` is the fact's label as stored. */
export type ResolvedRate =
  | { readonly source: "config"; readonly annualRate: Rate }
  | { readonly source: "fact"; readonly annualRate: Rate; readonly factId: string; readonly label: Label };

/** Why no rate could be resolved. `prefix` is `rate.fact_prefix`; `factId` is the fact that was found. */
export type LoanRateError =
  | { readonly kind: "invalid-input"; readonly field: "asOf" }
  | { readonly kind: "rate-unavailable"; readonly reason: "unknown-series" | "no-period"; readonly prefix: string }
  | {
      readonly kind: "rate-unavailable";
      readonly reason: "unknown-value" | "unit-mismatch";
      readonly prefix: string;
      readonly factId: string;
    };

/** A loan's schedule, with the rate and the mapped input it was built from. */
export type LoanSchedule = {
  readonly rate: ResolvedRate;
  readonly input: ScheduleInput;
  readonly rows: readonly ScheduleRow[];
};

/** Every way `loanScheduleFromConfig` can fail without throwing. */
export type LoanScheduleError = LoanRateError | ScheduleInputError | LoanTermsError;

/** The loan's yearly rate on `asOf`: `rate.value`, or the fact of series `rate.fact_prefix` that covers `asOf`. */
export function resolveLoanRate(
  rate: LoanRate,
  asOf: IsoDate,
  facts: FactIndex,
): MoneyResult<ResolvedRate, LoanRateError>;

/** Resolve the rate, map the loan and build its schedule from `balance` on `asOf`. */
export function loanScheduleFromConfig(
  loan: LoanConfig,
  balance: Money,
  asOf: IsoDate,
  facts: FactIndex,
): MoneyResult<LoanSchedule, LoanScheduleError>;
```

T035 adds the field `rateSteps` to `LoanSchedule` (§ Rate changes within a schedule). T040 makes `rows`
`readonly PlannedScheduleRow[]` (§ Dated plan in the schedule from config).

#### Rate rules (`resolveLoanRate`)

1. `asOf` is checked first, with the rule of the Mapping rules table (row 3), for both sources. An
   invalid `asOf` gives `invalid-input` `asOf`.
2. `rate.source: "config"`: the result is `{ source: "config", annualRate: rate.value }`. `facts` is
   not read, so an index with no facts works.
3. `rate.source: "fact"`: the series is `rate.fact_prefix`, as in facts `factOn`: the facts with id
   `<prefix>.<segment>` (one more segment) and a non-null `applies_from`. Checked in this order:
   1. No such series: `rate-unavailable` `unknown-series`. `UnknownFactError` from `src/facts` never
      escapes `resolveLoanRate`.
   2. No period of the series covers `asOf` (both end dates included; `applies_to: null` is open):
      `rate-unavailable` `no-period`.
   3. The covering fact's value is `"unknown"`: `rate-unavailable` `unknown-value`, with its `factId`.
   4. Its unit is not `percent_per_year` (`percent` included): `rate-unavailable` `unit-mismatch`, with
      its `factId`.
   5. Otherwise `{ source: "fact", annualRate: asRate(fact), factId: fact.id, label: fact.label }`.
4. The fact's label is copied as stored. A fact labelled `L` or `U` is used, not refused. A negative
   fact value is returned as it is (core `parsePercent` accepts it); the mapping then rejects it.
5. One rate is resolved, on `asOf`, and used for every row, also when a later period of the series
   starts within the schedule. *Amended by T035:* `resolveLoanRate` still resolves one rate, on `asOf`;
   it is row 1's rate. Later rows of a fact-rate loan follow § Rate changes within a schedule.

#### Composition rules (`loanScheduleFromConfig`)

*Amended by T035:* step 4 below is replaced by steps 4–6 of § Rate changes within a schedule, and the
result gains `rateSteps`. Steps 1–3 and their order are unchanged.

Checked in this order; the first failure is the result, unchanged:

| Step | Check or call | Failure |
|---|---|---|
| 1 | `balance` is a Money (core `isMoney`) and ≥ 0 | `invalid-input` `balance` |
| 2 | `resolveLoanRate(loan.rate, asOf, facts)` (checks `asOf` first) | `invalid-input` `asOf`, `rate-unavailable` |
| 3 | `scheduleInputFromConfig(loan, balance, rate.annualRate, asOf)` | `invalid-input` `annualRate` (a negative fact), `term-ended` |
| 4 | `kind: "term"`: `amortisationSchedule(input.terms, input.conventions)`; `kind: "payment"`: `scheduleFromPayment(input.balance, input.annualRate, input.payment, input.feePerPayment, input.conventions)` | `invalid-terms`, `payment-too-low` |

On success the result is `{ rate, input, rows }`, where `rate` is step 2's value, `input` step 3's value
and `rows` step 4's value.

Steps 1 and 2 come before the rate lookup's data: an invalid balance or date is reported even when the
rate cannot be resolved. A missing rate is reported before `term-ended`.

**Thrown errors**: as in Amortisation and Schedule input from config, programmer errors throw and
propagate unchanged: the `TypeError` for a loan that config would have rejected, a `TypeError` for a
rate not built by core, and a `RangeError` from core or the schedule functions. `UnknownFactError` is
never thrown (rule 3.1).

<a id="rate-changes-within-a-schedule"></a>

### Rate changes within a schedule

Specified in T035. A schedule can use more than one yearly rate. Two schedule functions in Amortisation
take the rate changes by row number (no dates, no facts). `loanScheduleFromConfig` derives those changes
from the periods of the loan's dated fact series and reports which rate each row used. A config rate
(`rate.value`) stays one rate for the whole schedule.

```ts
import type { Money, MoneyResult, Rate } from "../core/index.js";

/** A yearly rate (a factor, ≥ 0) that applies from row `fromRow` (1-based, ≥ 2) until the next change. */
export type RateChange = { readonly fromRow: number; readonly annualRate: Rate };

/** As `amortisationSchedule`, with the rate changing at the given rows: an annuity gets a new payment at each change, a serial loan keeps its principal parts. */
export function amortisationScheduleWithRateChanges(
  terms: LoanTerms,
  changes: readonly RateChange[],
  conventions?: LoanConventions,
): MoneyResult<readonly ScheduleRow[], LoanTermsError>;

/** As `scheduleFromPayment`, with the rate changing at the given rows; every row but the last still pays `payment`. */
export function scheduleFromPaymentWithRateChanges(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  feePerPayment: Money,
  changes: readonly RateChange[],
  conventions?: LoanConventions,
): MoneyResult<readonly ScheduleRow[], LoanTermsError>;

/** Why a row kept the previous row's rate: no period covers its rate date, or the covering fact is not usable. */
export type CarriedRate =
  | { readonly reason: "no-period" }
  | { readonly reason: "unknown-value" | "unit-mismatch" | "negative-value"; readonly factId: string };

/** The rate used from row `fromRow` until the next step. `carried` is null when the rate was found for these rows. */
export type RateStep = {
  readonly fromRow: number;
  readonly rate: ResolvedRate;
  readonly carried: CarriedRate | null;
};

/** (T034, amended by T035) A loan's schedule, with row 1's rate, the mapped input, the rate steps and the rows. */
export type LoanSchedule = {
  readonly rate: ResolvedRate;              // row 1's rate, as in T034
  readonly input: ScheduleInput;            // as in T034: built with row 1's rate
  readonly rateSteps: readonly RateStep[];  // new in T035
  readonly rows: readonly ScheduleRow[];
};
```

`resolveLoanRate`, `loanScheduleFromConfig`'s signature and `LoanScheduleError` are unchanged.

#### Rate-change rules (Amortisation)

Amounts are øre; `conventions` omitted means `DEFAULT_LOAN_CONVENTIONS`. Everything in § Amortisation
Rules holds unless stated here.

**Rate of a row**: row i uses the `annualRate` of the last change with `fromRow ≤ i`; with no such change
it uses `terms.annualRate` (or `annualRate`). Row i's interest is
`monthlyInterest(b, rate of row i, interestRounding)` on its opening balance `b`. A change whose
`fromRow` is beyond the last row has no effect; the row count is not known in advance, so this is not an
error.

**Serial**: the principal parts are `allocate(principal, termMonths)` in order, as in T012, whatever the
changes. Only the interest, and so the payment, changes. The row count is the same as for
`amortisationSchedule`.

**Annuity with a term** (`amortisationScheduleWithRateChanges`, `amortisation: "annuity"`, term `n`):
row 1's payment is the T012 annuity payment for `(principal, rate of row 1, n)`. At row i ≥ 2, with
opening balance `b > 0`:
- if the rate of row i is not equal to the rate of row i − 1 (core `rateEquals` is false), the payment
  from row i on is the T012 annuity payment for `(b, rate of row i, n − i + 1)`: the smallest whole-øre
  payment that brings `b` to 0 within the remaining rows at that rate;
- otherwise the payment stays the previous row's payment. A change to the same value therefore has no
  effect: the payment is not recomputed and cannot drift by an øre.

Each row then follows the fixed-payment rule `p_i = min(P − I, b)` with that payment `P` and the row's
interest `I`. The schedule always ends within `n` rows and never gives `payment-too-low`.

**Fixed payment** (`scheduleFromPaymentWithRateChanges`, payment `P`): `P` never changes;
`p_i = min(P − I_i, b)` with row i's interest `I_i`. If any row has `P ≤ I_i`, the result is
`payment-too-low`, also when a later change would lower the rate (no row may add interest to the
balance). As in T012 and T017, `payment-too-low` also when the balance does not reach 0 within `maxRows`
rows. The early checks of T012 and T017 still apply: `P ≤` row 1's interest, or `ceil(b ÷ P) > maxRows`,
give `payment-too-low` without iterating.

**No changes**: with `changes` empty (or only changes to the value already in force), each function
gives exactly the result of `amortisationSchedule` or `scheduleFromPayment` for the same other arguments.

**Validation**: first the whole table of § Amortisation Rules, in its order, for the matching function.
Then each change in list order, first `changes[i].fromRow`, then `changes[i].annualRate`. The first
failure is returned as `invalid-terms` with that `field` (for example `changes[0].fromRow`):

| Field | Rule |
|---|---|
| `changes[i].fromRow` | a safe integer ≥ 2, and greater than `changes[i − 1].fromRow` for i ≥ 1 |
| `changes[i].annualRate` | ≥ 0 |

Validation runs before the zero-balance rule, so invalid changes with a zero principal still fail.
`changes` that is not an array throws `TypeError` (a programmer error). A change `annualRate` not built
by core makes core throw `TypeError`; an amount outside the safe range throws `RangeError`, as in T017.

#### Row rate rules (`loanScheduleFromConfig`)

**Payment day of a row**: row k's payment day is the k-th planned payment day after `asOf` (§ Mapping
rules, Payment days). For a `term` input the planned payment days start at the first payment; for a
`payment` input every calendar month has one. A payment on `asOf` counts as made, so row 1's payment day
is after `asOf`.

**Rate of a row**:
- Config rate (`rate.source: "config"`): every row uses `rate.value`. No fact is read.
- Fact rate, row 1: the rate resolved on `asOf` (Composition step 2), as in T034.
- Fact rate, row k ≥ 2: the *rate date* of row k is the day after row k − 1's payment day (the first day
  of row k's interest period). The rate is looked up as in facts `factOn(facts, rate.fact_prefix, rate
  date)`:

| Lookup result for the rate date | Rate of row k | `carried` |
|---|---|---|
| a fact with a known value ≥ 0 and unit `percent_per_year` | that fact: `{ source: "fact", annualRate: asRate(fact), factId, label }` | null |
| no period covers the date, or the date is after 9999-12-31 | row k − 1's rate | `{ reason: "no-period" }` |
| the covering fact's value is `"unknown"` | row k − 1's rate | `{ reason: "unknown-value", factId }` |
| its unit is not `percent_per_year` | row k − 1's rate | `{ reason: "unit-mismatch", factId }` |
| its value is below 0 | row k − 1's rate | `{ reason: "negative-value", factId }` |

The checks run in this order: a covering period, then `"unknown"`, then the unit (as in T034), then the
sign; the first that fails decides `carried`. "Row k − 1's rate" is that row's whole `ResolvedRate`, so a run of carried rows keeps the fact
that was last found, with its id and label. Labels are copied as stored; a fact labelled `L` or `U` is
used.

So a new rate applies from the first row whose interest period starts on or after the period's
`applies_from`. One payment period is never split between two rates; a row whose payment day is the
first day of a new period still uses the old rate.

#### Composition rules, T035 (`loanScheduleFromConfig`)

*Amended by T040:* steps 5 and 6 below are replaced by steps 5–7 of § Dated plan in the schedule from
config, and `rows` are planned rows. Without dated entries the amounts and `rateSteps` are the same.

| Step | Check or call | Failure |
|---|---|---|
| 1–3 | as in T034: `balance`, `resolveLoanRate` on `asOf`, `scheduleInputFromConfig` with row 1's rate | as in T034 |
| 4 | the rate of each row (Row rate rules); `changes` is `{ fromRow: k, annualRate }` for every row k ≥ 2 whose `annualRate` is not `rateEquals` to row k − 1's, in increasing k. A carried row never makes a change. A config rate gives no changes | never fails |
| 5 | `kind: "term"`: `amortisationScheduleWithRateChanges(input.terms, changes, input.conventions)`; `kind: "payment"`: `scheduleFromPaymentWithRateChanges(input.balance, input.annualRate, input.payment, input.feePerPayment, changes, input.conventions)` | `invalid-terms`, `payment-too-low` |
| 6 | `rateSteps` from the rows built | never fails |

On success the result is `{ rate, input, rateSteps, rows }`. `rate` and `input` are as in T034, and
`rows` is step 5's value.

**`rateSteps`**: step 1 is `{ fromRow: 1, rate, carried: null }`. For k from 2 to the number of rows, a
new step `{ fromRow: k, rate, carried }` starts when row k's rate or `carried` is not deep-equal to row
k − 1's. Rows that are not built make no step. An empty schedule (zero balance) has only step 1. A
config rate always has one step.

**Lookups**: changes at rows that the schedule does not reach have no effect (Rate-change rules), so an
implementation may pass any change list that agrees with the row rates up to the last row built. It
need not look up every row: it may, for example, map the series' period boundaries to row numbers. Its
work must not grow with `max_schedule_rows` when the schedule ends early (K15).

Step 5 never returns a `changes[…]` field from `loanScheduleFromConfig`: steps 1–4 only produce changes
with `fromRow ≥ 2`, increasing, and rates ≥ 0. A negative fact on row 1 is still `invalid-input`
`annualRate` (step 3, T034). Thrown errors are as in T034.

#### Required `rateSteps` (T036)

Specified in T036 (type `bug`). The `LoanSchedule` type above already makes `rateSteps` required. T035
left it optional in `src/loans/types.ts` because the approved tests read it with `?.` and `??`, which
lint (`@typescript-eslint/no-unnecessary-condition`) rejects on a required field. T036 makes the code
type match the SPEC type. The public API and behaviour do not change: `loanScheduleFromConfig` already
sets the field on every `ok` result.

```ts
/** (T034, amended by T035; T036: `rateSteps` required in code, as above) A loan's schedule. */
export type LoanSchedule = {
  readonly rate: ResolvedRate;
  readonly input: ScheduleInput;
  readonly rateSteps: readonly RateStep[];  // required, not `rateSteps?:`
  readonly rows: readonly ScheduleRow[];
};
```

**Test amendments (tests phase).** Only the approved loans tests below change, and only as stated.
Line numbers refer to commit `d02d501`; the expressions decide.

| File | Now | After T036 |
|---|---|---|
| `schedule-from-config.rate-changes.test.ts`, `expectInterestFromSteps` (line 59) | `result.rateSteps ?? []` | `result.rateSteps` |
| same file, K10 test "rateSteps are exactly the stated steps" (line 188) | `result.rateSteps?.[0]` | `result.rateSteps[0]` |
| same file, V9 test in K11 (line 243) | `result.rateSteps?.[1]` | `result.rateSteps[1]` |
| `schedule-from-config.rate-changes.properties.test.ts`, `stepsOf` (line 301) | `return value.rateSteps ?? [];` | `return value.rateSteps;` (the `Array.isArray` check before it stays) |
| `schedule-from-config.exports.test.ts`, "LoanSchedule has the rate, the input, the rows and (T035) rateSteps" (line 76) | `Equal<NonNullable<LoanSchedule["rateSteps"]>, readonly RateStep[]>` | `Equal<Pick<LoanSchedule, "rateSteps">, { readonly rateSteps: readonly RateStep[] }>`; the `Omit<LoanSchedule, "rateSteps">` check is unchanged |

Comments in those files that describe the field as optional, or the check as accepting both forms (for
example the T035 comment above the exports test), are updated to say the field is required. The runtime
checks that the field is an array stay: the K14 test "every ok result has rateSteps as an array" and the
`Array.isArray` check in `stepsOf`. `tests/helpers/` builds `rateSteps` but never reads it with `?.` or
`??`, so no helper changes.

**Implementation (implement phase).** `src/loans/types.ts` declares `readonly rateSteps: readonly
RateStep[]` and drops the comment that explains why it was optional. No other source file changes;
`src/loans/index.ts` exports stay as in K17.

<a id="extra-payments-and-payment-holidays"></a>

### Extra payments and payment holidays

Specified in T037. Two new schedule functions take a *plan*: the rate changes of T035, planned extra
principal payments and payment holidays, each by row number (no dates, no facts, no config). A caller
such as the planner passes the plan. Existing functions, `ScheduleRow` and `LoanSchedule` do not change in
T037. Dated entries in `loans[]` are specified in T038 (`src/config/SPEC.md`), and their use in
`loanScheduleFromConfig` in T040 (§ Dated plan in the schedule from config).

```ts
import type { Money, MoneyResult, Rate } from "../core/index.js";

/** An extra principal payment of `amount` (> 0) on row `row` (1-based), paid after that row's regular payment. */
export type ExtraPayment = { readonly row: number; readonly amount: Money };

/** `principal`: interest and fee are paid, no principal. `full`: only the fee is paid; the interest is added to the balance. */
export type HolidayKind = "principal" | "full";

/** A payment holiday of kind `kind` on rows `fromRow` to `toRow`, both included (1-based). */
export type PaymentHoliday = { readonly fromRow: number; readonly toRow: number; readonly kind: HolidayKind };

/** What a loan with a term keeps after an extra payment: its remaining term (lower payment) or its payment (shorter term). */
export type AfterExtra = "keep-term" | "keep-payment";

/** Whether holiday rows extend a loan with a term (`extend`) or the loan keeps its last row (`keep-end`). */
export type AfterHoliday = "extend" | "keep-end";

/** Rate changes, extras and holidays by row number, and the two term rules. */
export type SchedulePlan = {
  readonly changes: readonly RateChange[];       // as in T035
  readonly extras: readonly ExtraPayment[];
  readonly holidays: readonly PaymentHoliday[];
  readonly afterExtra: AfterExtra;               // loans with a term only; validated, unused by the fixed payment
  readonly afterHoliday: AfterHoliday;           // as afterExtra
};

/** The empty plan, frozen: `{ changes: [], extras: [], holidays: [], afterExtra: "keep-term", afterHoliday: "extend" }`. */
export const DEFAULT_SCHEDULE_PLAN: SchedulePlan;

/** A row of a planned schedule. `interest` is the interest paid on this row; `payment` = interest + principal as before. */
export type PlannedScheduleRow = ScheduleRow & {
  readonly extra: Money;                // extra principal paid after the regular payment, ≥ 0
  readonly capitalised: Money;          // interest added to the balance (full holiday), else 0
  readonly holiday: HolidayKind | null; // null on a regular row
};

/** As `amortisationScheduleWithRateChanges`, with the plan's extras and holidays applied. */
export function plannedAmortisationSchedule(
  terms: LoanTerms,
  plan: SchedulePlan,
  conventions?: LoanConventions,
): MoneyResult<readonly PlannedScheduleRow[], LoanTermsError>;

/** As `scheduleFromPaymentWithRateChanges`, with the plan's extras and holidays; the payment never changes. */
export function plannedScheduleFromPayment(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  feePerPayment: Money,
  plan: SchedulePlan,
  conventions?: LoanConventions,
): MoneyResult<readonly PlannedScheduleRow[], LoanTermsError>;
```

`LoanTermsError` gets no new kind.

#### Plan rules

Amounts are øre; `conventions` omitted means `DEFAULT_LOAN_CONVENTIONS`. Everything in § Amortisation
Rules and § Rate-change rules holds unless stated here. The *rate of a row* is as in T035 (the last
change with `fromRow ≤ i`, else the base rate). A row is a *holiday row* of kind k when a holiday of kind
k covers its index; otherwise it is a *regular row*.

**Each row** i has an opening balance `b > 0` (row 1: `principal` or `balance`; row i + 1: row i's
`balanceAfter`). Its *accrued interest* is `A = monthlyInterest(b, rate of row i, interestRounding)`.

| Row | `principal` | `interest` | `capitalised` |
|---|---|---|---|
| regular | by the function's rule below, > 0 | `A` | 0 |
| holiday `principal` | 0 | `A` | 0 |
| holiday `full` | 0 | 0 | `A` |

On every row: `payment = interest + principal`, `fee = feePerPayment` (holiday rows included),
`rest = b − principal + capitalised`, `extra = min(amount of the extra planned for row i, or 0; rest)`,
`balanceAfter = rest − extra`. Rows stop at the first row whose `balanceAfter` is 0; there is never a row
with an opening balance of 0. Interest added on a full holiday bears interest on later rows. An extra
larger than `rest` is capped, so that row ends the schedule; this is not an error. Extras and holidays
on rows that the schedule does not reach have no effect.

**Fixed payment** (`plannedScheduleFromPayment`, payment `P`): `P` never changes. A regular row has
`principal = min(P − A, b)`; if `P ≤ A` on any regular row, the result is `payment-too-low` (holiday rows
are not checked against `P`). If the balance is not 0 after `maxRows` rows, the result is
`payment-too-low`. `afterExtra` and `afterHoliday` are validated but have no effect: an extra shortens the
schedule, and a holiday lengthens it.

**Loan with a term** (`plannedAmortisationSchedule`, term `n`). The function keeps `left`, the number of
rows of the term the loan has left, starting at `n` (under `extend` only regular rows count, under
`keep-end` every row), and a *repayment plan*: for an annuity a payment `P` and
the rate it was computed at, for a serial loan a list of principal parts. There is no repayment plan
before the first regular row. Row by row:

1. **Recompute** at a regular row i when there is no repayment plan yet, when the recompute flag is set,
   or (annuity only) when the rate of row i is not `rateEquals` to the plan's rate. Recomputing sets
   `left = max(left, 1)`, then: annuity `P` = the T012 annuity payment for `(b, rate of row i, left)` (the
   smallest whole-øre payment that clears `b` within `left` rows at that rate), serial parts =
   `allocate(b, left)`. It clears the flag.
2. A regular row's principal is `min(P − A, b)` (annuity) or `min(next unused part, b)` (serial).
3. A holiday row sets the recompute flag when it is `full`, or when `afterHoliday` is `keep-end`.
4. After the row: a regular row lowers `left` by 1. A holiday row lowers it by 1 under `keep-end`
   and leaves it unchanged under `extend`.
5. After a row with `extra > 0` and `balanceAfter > 0`:
   - `keep-term`: the recompute flag is set, so the next regular row gets a new, lower payment (annuity)
     or new, smaller parts (serial) over the same `left` rows.
   - `keep-payment`: with a repayment plan, `left` becomes the number of rows the plan still needs for
     `balanceAfter`, counted up to `left` at most (so `left` never grows). For an annuity, that is the row
     count of the fixed-payment rule with payment `P` at the plan's rate, from `balanceAfter`. For a serial
     loan, it is the smallest k such that the next k unused parts sum to at least `balanceAfter`. The
     payment or the parts do not change; the schedule ends sooner. Without a repayment plan yet (an extra
     on a holiday row before the first regular row), nothing changes.
6. If row `maxRows` is built and its `balanceAfter` is above 0, the result is `invalid-terms` with field
   `termMonths` (the term, lengthened by holidays, exceeds the row cap). It is never `payment-too-low`.

Consequences, stated for tests:
- With an empty plan, or `changes` only, rule 1 recomputes exactly where T035 does (row 1, and at each
  change of value). The rows are T035's rows, with `extra` 0, `capitalised` 0 and `holiday` null.
- A `principal` holiday under `extend` does not recompute: the balance and `left` are unchanged, so the
  payment stays and cannot drift by an øre.
- `extend`: the loan has at most `n` regular rows and ends at most one row later per holiday row.
- `keep-end`: every row counts toward the term, so the loan ends by row `n`. A holiday that covers row `n`
  or later leaves `left` at 0. The first regular row after it then recomputes with `left` 1 and pays the
  whole balance (H13).
- A repayment plan computed after a holiday uses the rate of the regular row where it is computed (H12).

**Validation**: first the whole table of § Amortisation Rules for the matching function, in its order.
Then `changes` as in T035 (fields `changes[i].fromRow`, `changes[i].annualRate`). Then each extra in
list order, then each holiday in list order, then `afterExtra`, then `afterHoliday`. The first failure is
returned as `invalid-terms` with that `field`:

| Field | Rule |
|---|---|
| `extras[i].row` | a safe integer ≥ 1, and greater than `extras[i − 1].row` for i ≥ 1 |
| `extras[i].amount` | a Money (core `isMoney`) > 0 |
| `holidays[i].fromRow` | a safe integer ≥ 1, and greater than `holidays[i − 1].toRow` for i ≥ 1 |
| `holidays[i].toRow` | a safe integer ≥ `holidays[i].fromRow` |
| `holidays[i].kind` | `"principal"` or `"full"` |
| `afterExtra` | `"keep-term"` or `"keep-payment"` |
| `afterHoliday` | `"extend"` or `"keep-end"` |

So extras are on distinct rows in increasing order, and holidays do not overlap and are in increasing
order. An extra on a holiday row is allowed (H15). There is no rule between holidays and `termMonths` or
`maxRows`. Validation runs before the zero-balance rule, so an invalid plan with a zero balance still
fails.

**Thrown errors**, as in T017 and T035: `plan` that is not an object, or `changes`, `extras` or
`holidays` that is not an array, throws `TypeError` (a programmer error). A change `annualRate` not built
by core makes core throw `TypeError`. An amount outside the safe range (for example a balance grown by
long full holidays) throws `RangeError`.

**Bounded work**: the result is that of the row-by-row rules. An implementation may stop as soon as the
result is decided. The work must not grow with the length of a holiday beyond the last row built, or with
`maxRows` when the schedule ends early. When `extras` is empty, the T017 early bound still decides the
fixed payment: every regular row repays at most `P`, holiday rows repay nothing and the total repaid is at
least `balance`. So `ceil(balance ÷ P) > maxRows` gives `payment-too-low` without iterating (B14).

<a id="dated-plan-in-the-schedule-from-config"></a>

### Dated plan in the schedule from config

Specified in T040. `loanScheduleFromConfig` applies the dated extra payments and payment holidays of the
configured loan (`src/config/SPEC.md` § Dated extra payments and payment holidays, T038). It maps each
entry to schedule rows through the loan's payment days, builds a `SchedulePlan` (T037) together with the
rate changes of T035, and calls the planned schedule function. `scheduleInputFromConfig` counts past
payment holidays so that an extended loan keeps its extension.

```ts
import type { IsoDate, Money, MoneyResult, Rate } from "../core/index.js";
import type { LoanConfig } from "../config/index.js";
import type { FactIndex } from "../facts/index.js";

/** (T034, T035, T036; T040: planned rows) A loan's schedule, with row 1's rate, the mapped input, the rate steps and the rows. */
export type LoanSchedule = {
  readonly rate: ResolvedRate;
  readonly input: ScheduleInput;
  readonly rateSteps: readonly RateStep[];
  readonly rows: readonly PlannedScheduleRow[]; // T040: was readonly ScheduleRow[]
};

/** (T034; signature unchanged) Resolve the rate, map the loan and build its schedule, with the loan's dated extras and holidays applied. */
export function loanScheduleFromConfig(
  loan: LoanConfig,
  balance: Money,
  asOf: IsoDate,
  facts: FactIndex,
): MoneyResult<LoanSchedule, LoanScheduleError>;

/** (T033; signature unchanged) Map a loan to a ScheduleInput; under "extend", past payment days in a configured holiday do not use up the term. */
export function scheduleInputFromConfig(
  loan: LoanConfig,
  balance: Money,
  annualRate: Rate,
  asOf: IsoDate,
): MoneyResult<ScheduleInput, ScheduleInputError>;
```

No name is added to or removed from `src/loans/index.ts`. `LoanScheduleError` and `ScheduleInputError`
get no new kind. Every loan gives planned rows; for a loan without dated entries the three extra fields
are 0, 0 and null.

#### Remaining months with past holidays (`scheduleInputFromConfig`)

Amends § Mapping rules, Remaining months, for the `term` form. A payment day `d` is *inside a holiday*
when some entry of `payment_holidays` has `from ≤ d ≤ to` (both included), whatever its `kind`.

| `after_payment_holiday` | `passed` |
|---|---|
| `"extend"` | the payment days from the first payment up to and including `asOf` that are **not** inside a holiday |
| `"keep-end"` | all payment days from the first payment up to and including `asOf`, as in T033 |

`remaining = term_months − passed`, never below 0, and the three outcomes that follow from it are as in
T033. So a loan without holidays, and every loan under `"keep-end"`, gives the T033 result. Future
holidays do not change `remaining`: they become holiday rows. The `payment` form reads neither option nor
list. `extra_payments` and `after_extra_payment` never affect the mapping.

The user of the app therefore keeps past holidays in config for as long as the loan runs. Removing a past
holiday removes the extension.

#### Date rules (`loanScheduleFromConfig`)

Row k's *payment day* is as in § Row rate rules: the k-th planned payment day after `asOf`, for k ≥ 1. A
holiday row is a row and has a payment day like any other. Dates are compared as calendar days.

- **Extra**: an entry with `date ≤ asOf` is skipped (the balance already includes it). Any other entry
  goes with the smallest k whose payment day is on or after `date`. An extra dated on a payment day goes
  with that payment. An extra dated after `asOf` and before a later first payment goes with row 1.
- **Several extras on one row** become one `ExtraPayment` with their sum. When the exact sum is above
  `Number.MAX_SAFE_INTEGER`, the amount is `Number.MAX_SAFE_INTEGER`. The rows are the same as for the
  exact sum, because an extra is capped at the remaining balance. The sum never throws.
- **Holiday**: an entry covers every row k ≥ 1 whose payment day `d` has `from ≤ d ≤ to`. These rows are
  consecutive and become one `PaymentHoliday` `{ fromRow, toRow, kind }`. An entry that covers no row is
  dropped: it ended on or before `asOf`, or no payment day falls in its range. An entry that began on or
  before `asOf` covers only its later payment days.
- **Unreached rows**: an entry on rows beyond the last row built has no effect (T037).

**Entries without effect are not reported.** The result has no list of skipped, dropped or unreached
entries and does not contain the plan. The rows show what was applied (`extra`, `capitalised`,
`holiday`).

#### Composition rules, T040 (`loanScheduleFromConfig`)

| Step | Check or call | Failure |
|---|---|---|
| 1–3 | as in T034: `balance`, `resolveLoanRate` on `asOf`, `scheduleInputFromConfig` (with the amended remaining months) | as in T034 |
| 4 | `changes`, as in step 4 of T035, for every row that is built, also rows past `termMonths` that holidays add | never fails |
| 5 | `plan = { changes, extras, holidays, afterExtra: loan.after_extra_payment, afterHoliday: loan.after_payment_holiday }`, with `extras` and `holidays` by the Date rules, in increasing row order | never fails |
| 6 | `kind: "term"`: `plannedAmortisationSchedule(input.terms, plan, input.conventions)`; `kind: "payment"`: `plannedScheduleFromPayment(input.balance, input.annualRate, input.payment, input.feePerPayment, plan, input.conventions)` | `invalid-terms`, `payment-too-low` |
| 7 | `rateSteps` from the rows built, as in T035 | never fails |

On success the result is `{ rate, input, rateSteps, rows }`.

- `input.terms.termMonths` is the remaining months before future holidays. A schedule under `"extend"` can
  have more rows than that, up to `max_schedule_rows`; above it the result is `invalid-terms`
  `termMonths` (T037 rule 6).
- Rates and `rateSteps` follow the Row rate rules on every row, holiday rows included. A step can start on
  a row past `termMonths` (E11, E12).
- A `payment` input ignores both options, as in T037: an extra shortens the schedule, a holiday lengthens
  it.
- Step 6 never returns a field that starts with `changes`, `extras` or `holidays`, nor `afterExtra` or
  `afterHoliday`: steps 4 and 5 only build valid plans.
- **Thrown errors** are as in T034. Also, long full holidays that grow the balance above the safe range
  throw `RangeError` (T037).
- **Bounded work**: when the schedule ends early, the work does not grow with `max_schedule_rows`, with
  the length of a holiday's date range or with how far in the future an entry is dated (D13).

#### Known limits

- After a past extra under `"keep-payment"`, config does not hold the payment that was kept. The next
  balance entry spreads the balance over the full remaining term, so the payment becomes lower and the
  term longer than the lender's. The user of the app can set `monthly_payment_ore` (annuity) or lower
  `term_months`.
- Under `"keep-end"`, when holidays cover the last payment days of the term, the planned schedule has one
  more row that pays the whole balance (T037, H13). Once the last payment day of the term has passed, the
  mapping gives `term-ended`, as in T033.
- An extra counts after the payment of its row, so interest saved between its date and that payment day is
  not counted. This overstates interest slightly, most when row 1 is long after `asOf`.
- A configured past holiday that was never taken still extends the term under `"extend"`. The user of the
  app removes it from config.

<a id="monthly-balances"></a>

### Monthly balances

Specified in T127, built by T143. The user of the app enters the balance of each loan once a month. Five pure functions make
the document that is stored, read the stored documents back, pick a balance for a day or for the end of a year,
and compare each balance with the forecast from the balance before it. The entered balance is the truth and the
forecast is a check: no function changes, corrects or fills in a balance.

```ts
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import type { LoanConfig } from "../config/index.js";
import type { FactIndex } from "../facts/index.js";

/** What is stored for one entry. `balance` is the debt on `day`, ≥ 0; null withdraws what was entered for `day`. */
export type LoanBalanceDocument = {
  readonly version: 1;
  readonly loanId: string;
  readonly day: IsoDate;
  readonly balance: Money | null;
};

/** The balance that counts for one loan on one day; ≥ 0, and 0 is a loan that is paid off. */
export type LoanBalance = { readonly loanId: string; readonly day: IsoDate; readonly balance: Money };

/** Why an entry is refused. It holds no value that was entered. */
export type LoanBalanceInputError =
  | { readonly kind: "invalid-input"; readonly field: "balance" | "day" }
  | { readonly kind: "day-in-future" };

/** One balance next to the forecast from the balance before it (`from`). */
export type LoanBalanceComparison =
  | { readonly kind: "first"; readonly balance: LoanBalance }
  | {
      readonly kind: "no-forecast";
      readonly balance: LoanBalance;
      readonly from: LoanBalance;
      readonly error: LoanScheduleError;       // unchanged from loanScheduleFromConfig
    }
  | {
      readonly kind: "compared";
      readonly balance: LoanBalance;
      readonly from: LoanBalance;
      readonly rows: number;                   // schedule rows counted, ≥ 0
      readonly expected: Money;                // what the forecast gives on balance.day, ≥ 0
      readonly difference: Money;              // entered − expected; above 0: more debt than forecast
      readonly large: boolean;                 // |difference| is above the loan's tolerance
      readonly rateSteps: readonly RateStep[]; // the rate steps of the counted rows
    };

/** Check one entry and make the document to store. `today` is the current day in the user's time zone. */
export function createLoanBalance(
  loan: LoanConfig,
  day: IsoDate,
  balance: Money | null,
  today: IsoDate,
): MoneyResult<LoanBalanceDocument, LoanBalanceInputError>;

/** Check the stored documents of one loan, in the order in which they were added, and return the balance that counts for each day, ascending by day. */
export function readLoanBalances(
  loan: LoanConfig,
  documents: readonly unknown[],
): MoneyResult<readonly LoanBalance[], { readonly kind: "stored-invalid" }>;

/** The newest balance on or before `day`, or null when there is none. */
export function latestLoanBalance(balances: readonly LoanBalance[], day: IsoDate): LoanBalance | null;

/** The balance that counts for 31 December of `year`, or null when none does. */
export function yearEndLoanBalance(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  year: number,
): LoanBalance | null;

/** Compare every balance with the forecast from the one before it; one result per balance, in the same order. */
export function compareLoanBalances(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  facts: FactIndex,
): readonly LoanBalanceComparison[];
```

`balances` is always the list that `readLoanBalances` returned for the same loan.

#### Entry rules (`createLoanBalance`)

An entry is one balance of one configured loan on one day. A debt is a positive number of øre, whatever sign the
lender shows. The balance is the debt after the payments up to and including `day`, as § Mapping rules reads a
balance on `asOf`. Checked in this order; the first failure is returned:

| Order | Rule | Failure |
|---|---|---|
| 1 | `balance` is null, or a Money (core `isMoney`) and ≥ 0 | `invalid-input` `balance` |
| 2 | `day` is a valid calendar date `YYYY-MM-DD` | `invalid-input` `day` |
| 3 | `day` is not after `today` | `day-in-future` |

- `today` is allowed as `day`, and so is any earlier day, also one before `start_date`: `start_date` can be the date
  of the first payment (§ Mapping rules, Payment days). There is no lower limit.
- No clock is read. The caller passes `today` as the calendar day in `sync.timezone`.
- 0 is a valid balance: the loan is paid off. A lender that owes the user money is entered as 0.
- `balance: null` **withdraws** the day: afterwards no balance counts for it, until a later entry gives one. It is for
  a balance that was entered for the wrong day or the wrong loan, which a second balance cannot put right. To
  withdraw a day without a balance is allowed and changes nothing.
- The function does not see the stored entries, so it does not refuse a day that already has one.
- A rate is not part of an entry (§ What the runbook leaves open).

On success the value is a new object with exactly the four keys of `LoanBalanceDocument`; `loanId` is `loan.id`.

#### Stored documents (`readLoanBalances`)

The store keeps each document sealed and does not look inside it. It only ever adds one, and returns the
documents of a loan **in the order in which they were added** (T128). The order decides, and not a time in the
document, because a clock can be set back.

A document is valid when all of this holds: it is an object (not null, not an array) with exactly the keys
`version`, `loanId`, `day` and `balance`; `version` is 1; `loanId` is `loan.id`; `day` is a valid calendar date;
and `balance` is null or a Money ≥ 0. One document that is not valid gives `stored-invalid` for the whole call, also
when a later document for the same day would count instead. Nothing is skipped or repaired, and the error carries
nothing but its kind. No clock is read, so a day in the future is not an error here.

**Which one counts**: for each day, the document that was added last. If its `balance` is null, no balance counts for
that day. The older ones stay in the store and have no effect. Two different days both count, also in one
month. An entry for an earlier day than the newest is put in its place by day, so it becomes the balance before the
next one. Each element of the result is a new object with exactly the keys `loanId`, `day` and `balance`.

#### Picking a balance

- `latestLoanBalance(balances, day)` returns the balance with the latest day that is not after `day`. With today's
  date it is the loan's newest balance, and the caller shows its `day` next to it.
- `yearEndLoanBalance(loan, balances, year)` takes `e = latestLoanBalance(balances, 31 December of year)`. It returns
  `e` when `e.balance` is 0. It also returns `e` when `e.day` is on or after the payment day in December of `year` and
  no entry of `extra_payments` has a date after `e.day` and up to 31 December. In every other case it returns null:
  a payment lies between the balance and the end of the year, or there is no balance.
  - December has 31 days, so its payment day is `payment_day` itself. `start_date`, `term_months` and
    `payment_holidays` are not read: a month with a holiday can still change the balance.
  - Null means that the debt at the end of the year is unknown. The user of the app enters the balance of
    31 December; an entry for an earlier day is always possible. A balance dated in January is never used.

#### Comparison rules (`compareLoanBalances`)

The result has one element per balance. The first balance gives `first`. Each other balance `b` is compared with
`from`, the element before it in `balances`. A comparison depends on these two balances, the loan and the facts
only, so one that fails does not affect the next.

1. `from.balance` is 0: `compared` with `rows` 0, `expected` 0 and `rateSteps` `[]`. No schedule is built, so a rate that
   is missing does not matter here.
2. Otherwise `loanScheduleFromConfig(loan, from.balance, from.day, facts)`. A failure gives `no-forecast` with its error
   unchanged: among others `rate-unavailable` (a loan without a rate on `from.day`), `term-ended` and
   `payment-too-low`. It is never reported as equal, and never as a difference.
3. `rows` is the number of schedule rows whose payment day (§ Row rate rules) is on or before `b.day`. Row 1's payment
   day is after `from.day`. So a payment on `b.day` counts as made, and a payment on `from.day` is already in
   `from.balance`. In a shorter month the payment day is the month's last day.
4. The balance before late extras is `balanceAfter` of row number `rows`, or `from.balance` when `rows` is 0. When the
   schedule ends before `b.day`, its last row has `balanceAfter` 0.
5. **Late extras**: an entry of `extra_payments` that is dated after the last payment day counted (after `from.day` when
   `rows` is 0) and on or before `b.day` belongs to a schedule row after `b.day` (§ Date rules), but the lender has
   already received it. Its amount is subtracted, and `expected` is never below 0. Several late extras are
   subtracted one at a time, stopping at 0, so their sum never throws, however large the amounts are. Without this
   rule no comparison would ever count it, because the next forecast skips an extra dated on or before its start.
6. `difference = b.balance − expected`. `large` is true when `|difference|` is above `loan.balance_tolerance_ore`
   (§ Config options). A difference that equals the tolerance is not large (core `withinTolerance`).
7. `rateSteps` are the steps of the schedule with `fromRow ≤ rows`, unchanged. The caller can then show which rate and
   label the forecast used, and whether a rate was carried on because a period is missing (`carried`).

Holidays and the extras on counted rows are in the rows already (§ Dated plan in the schedule from config). The fee is
not part of a balance.

**Results are computed again each time and never stored.** A correction, a late entry, a new fact or a changed
config therefore also changes older comparisons.

**Thrown errors** are programmer errors, as elsewhere in this module. `TypeError`, with a message that holds no value:
`today` or the `day` of `latestLoanBalance` is not a valid calendar date; `year` is not an integer from 1 to 9999;
`documents` or `balances` is not an array; in `yearEndLoanBalance` and `compareLoanBalances`, a balance whose `loanId` is
not `loan.id`; in all three functions that take `balances`, a `day` that is not a valid calendar date, or days that do
not rise strictly. These checks come before everything else: an invalid `today` throws also when the entry would be
refused, and one wrong balance throws for the whole list, wherever it stands. The amounts in `balances` are not checked
again, because `readLoanBalances` did that. What `loanScheduleFromConfig` throws propagates unchanged, among it
`RangeError` for amounts near the end of the safe range.

#### What the runbook leaves open

`docs/runbooks/monthly-loan-balances.md` named three things that had no field. Since T151 it follows these rules:
- **The tolerance** is the config field `loans[].balance_tolerance_ore` (§ Config options; added by T142).
- **The rate that the lender shows** is not entered with a balance. The rate has one source, `loans[].rate`: the user
  changes `rate.value` in the config, or has the fact checked when the loan follows a published series. A second
  rate next to it could contradict the config, and the schedule would have to choose.
- **The day of the month** is not a config option, and nothing reminds the user. The command shows the day of each
  loan's newest balance, with its option for amounts (`src/loan-command/SPEC.md` § Show).

#### Known limits of the comparison

- The forecast takes one twelfth of the yearly rate for each month, while a lender may count interest by day [L] (fact
  `lanekassen.interest.daily_accrual`). A small difference is expected; the tolerance is there for it.
- A loan with `rate.value` has one rate. After the user changes it, older comparisons use the new rate too, and so does
  the whole time since the balance before, also when the lender changed the rate in the middle of it.
- A payment that is booked a day or more after its payment day is missing in a balance dated in between. The difference
  is then about one instalment. The user can date the balance to the day before the payment day.
- The limits of § Dated plan in the schedule from config hold here too, for example for the payment kept after a past
  extra payment.
- A loan that is replaced by another needs a new id in the config; else the new balance is compared with the old loan.

<a id="payment-detection"></a>

### Payment detection

Specified in T129, built by T147. Four pure functions find the payments on the configured loans in the stored records, divide each
payment into fee, interest and principal, name the payment days without a payment, and add up the payments of a range of
days. The bank's record says only how much was paid and when. **The division is an estimate** from the entered balance and
the rate, and the lender may have divided the payment differently. No function changes a record or an entered balance.

```ts
import type { IsoDate, Money } from "../core/index.js";
import type { LoanConfig } from "../config/index.js";
import type { FactIndex } from "../facts/index.js";

/** What detection reads of a stored record. An `IngestRecord` (src/ingest) can be passed as it is. */
export type LoanPaymentRecord = {
  readonly accountId: string;
  readonly id: string;
  readonly status: "pending" | "booked" | "vanished";
  readonly bookingDate: IsoDate | null;
  /** Signed øre; negative is money out of the account. */
  readonly amount: Money;
  readonly description: string;
  readonly fields: Readonly<Record<string, string | null>>;
};

/** Money that went to the lender (`payment`) or came back from it (`return`). */
export type LoanPaymentKind = "payment" | "return";

/** One record that fits the rules of exactly one loan. */
export type LoanPayment = {
  readonly loanId: string;
  readonly accountId: string;
  readonly recordId: string;
  readonly kind: LoanPaymentKind;
  readonly day: IsoDate;    // the booking date
  readonly dueDay: IsoDate; // the planned payment day that `day` is nearest to
  readonly amount: Money;   // > 0 for both kinds
};

/** The rules that `loans[].detection` can hold. */
export type LoanMatcher = "payee_account" | "kid" | "payee_name_contains";

/** One record that may belong to a loan. `notFound` lists the loan's rules that the record holds nothing for; it is empty for every candidate when several loans fit completely. */
export type UnclearLoanRecord = {
  readonly accountId: string;
  readonly recordId: string;
  readonly kind: LoanPaymentKind;
  readonly day: IsoDate;
  readonly amount: Money; // > 0 for both kinds
  readonly candidates: readonly { readonly loanId: string; readonly notFound: readonly LoanMatcher[] }[];
};

/** The result of detection. A record that is in neither list has nothing to do with a loan. */
export type LoanPaymentMatches = {
  readonly payments: readonly LoanPayment[];
  readonly unclear: readonly UnclearLoanRecord[];
};

/** One payment with its estimated parts, or why it has none. */
export type LoanPaymentDivision =
  | {
      readonly kind: "estimated";
      readonly payment: LoanPayment;
      readonly from: LoanBalance;    // the entered balance that the estimate starts from
      readonly fee: Money;           // each part ≥ 0; the three add up to payment.amount
      readonly interest: Money;
      readonly principal: Money;
      readonly balanceAfter: Money;  // estimated, ≥ 0
    }
  | {
      readonly kind: "not-divided";
      readonly payment: LoanPayment;
      readonly reason: "no-balance" | "no-rate" | "after-return" | "above-balance";
    }
  | { readonly kind: "return"; readonly payment: LoanPayment };

/** A range of days, both included. */
export type LoanDays = { readonly from: IsoDate; readonly to: IsoDate };

/** The payments of one loan in a range of days. `paid` = fee + interest + principal + undivided. */
export type LoanPaymentTotals = {
  readonly paid: Money;
  readonly fee: Money;
  readonly interest: Money;
  readonly principal: Money;
  readonly undivided: Money; // payments without an estimate
  readonly returned: Money;  // money that came back; not subtracted from anything
  readonly unclear: number;  // records that may belong to this loan; not in any amount
};

/** Find the payments on `loans` among stored records. */
export function findLoanPayments(
  loans: readonly LoanConfig[],
  records: readonly LoanPaymentRecord[],
): LoanPaymentMatches;

/** Estimate the parts of every payment on `loan`; one result per payment or return, in the order of `payments`. */
export function divideLoanPayments(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  payments: readonly LoanPayment[],
  facts: FactIndex,
): readonly LoanPaymentDivision[];

/** The planned payment days of `loan` without a payment, as far as `days` can tell; ascending. */
export function missingLoanPayments(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  payments: readonly LoanPayment[],
  days: LoanDays,
): readonly IsoDate[];

/** Add up the payments, returns and unclear records of `loan` that are dated in `days`. */
export function totalLoanPayments(
  loan: LoanConfig,
  divisions: readonly LoanPaymentDivision[],
  unclear: readonly UnclearLoanRecord[],
  days: LoanDays,
): LoanPaymentTotals;
```

`balances` is the list that `readLoanBalances` returned for the same loan. `payments` and `unclear` are the whole lists of
one `findLoanPayments` result: what belongs to other loans is ignored. `divisions` is the result of `divideLoanPayments` for
the same loan; a division of another loan's payment is ignored too.

#### Which records are read (`findLoanPayments`)

For a loan, a record is read when its `accountId` is `detection.from_account`, its `status` is `booked` and its `amount` is
not 0. A pending record is not used until it is booked, because its amount and date can still change, and a vanished one is
never used. A negative amount is a `payment` and a positive one a `return`.

The other party of a payment is the creditor, and that of a return is the debtor. The values are read from these places, by
the names that a route gives its fields (`src/adapters/enable-banking/SPEC.md` § Parsing, `ENABLE_BANKING_FIELDS`):

| Matcher | Compared with, for a payment | For a return |
|---|---|---|
| `payee_account` | `fields.creditor_account` | `fields.debtor_account` |
| `kid` | `description` | `description` |
| `payee_name_contains` | `fields.creditor_name`; when it has no value, `description` | `fields.debtor_name`; when it has no value, `description` |

A field has no value when its name is not an own key of `fields`, when it is null, or when it is empty after the
rewriting below. No bank and no route is named in the code. A route that delivers other field names gives records on which
these matchers find nothing.

#### How a matcher compares

Each matcher gives one of three answers: it **fits**, it **differs**, or it is **not found**, which means that the record does
not hold what is needed to tell.

- **`payee_account`**: from both values, every white-space character, `.` and `-` is removed and the rest is put in
  upper case. A value that is then `NO` and 13 digits is a Norwegian IBAN, and is replaced by its last 11 digits, the
  national account number (fact `payments.norway.iban_format`, [?] until it is checked). Equal values fit, others differ. A
  field without a value is not found. Check digits are not checked. If the fact turns out otherwise, a number written in the other form
  differs, the payment is not recognised and its payment day is reported as missing; the user of the app then writes the
  number in the config as the bank delivers it.
- **`kid`**: every white-space character is removed from the config value. It fits when the description holds that value at one
  place at least, both in lower case (never by locale), where the characters just before and after it are not letters or digits
  (Unicode categories L and N). So it is never found inside a longer number. Otherwise it is **not found**, and never "differs": no field says that a text
  is a KID, so a text without this KID does not show that there was another. A KID that the bank writes in groups
  with spaces is not found.
- **`payee_name_contains`**: both texts are put in Unicode form NFC and in lower case (never by locale), each run of
  white space becomes one space, and spaces at the ends are removed. It fits when the text holds the config value anywhere.
  When it does not, the answer is "differs" if the name field has a value, and "not found" if the description was read.
- A config value that is empty after this rewriting is always not found.

**All matchers of a loan together.** A record *fits completely* when every matcher that the loan has fits. It *fits in part*
when at least one fits, none differs and at least one is not found. Otherwise it has nothing to do with the loan: a second
matcher makes a rule stricter and never wider.

| Loans | Result |
|---|---|
| exactly one fits completely | a `LoanPayment` of that loan, whatever fits in part |
| two or more fit completely | one unclear record; the candidates are these loans, each with `notFound` `[]` |
| none fits completely, one or more fit in part | one unclear record; the candidates are these loans, each with its matchers that were not found, in the order `payee_account`, `kid`, `payee_name_contains` |
| none of these | in neither list |

An unclear record is never given to a loan, also when only one loan is a candidate. There is no rule by which a loan with more
matchers wins. Two loans at one lender are told apart when each has its own `kid`, if the bank delivers it.

**Order.** `payments` and `unclear` are sorted by `day`, then `payment` before `return`, then `accountId`, then `recordId`;
candidates by `loanId`. Texts are compared by UTF-16 code unit. The order of the loans and of the records has no effect.

#### Due day

The *planned payment days* are those of § Row rate rules: for a loan that maps to a `term` (§ Mapping rules, "Which form"),
one in every month from the first payment on; for one that maps to a `payment`, one in every calendar month. They go on
without an end, also after `term_months`, and a holiday does not remove one. A payment day that `IsoDate` cannot hold does not exist.
A loan whose first payment would be after 9999-12-31 has no planned payment day at all: no record is read for it, so it has no payment
and is no candidate, and none of its payments is missing.

`dueDay` is the planned payment day with the fewest calendar days to `day`, before or after it. Of two that are equally near it
is the earlier one, because a payment is more often late than early. So there is no option for how late a payment may be:

- A payment that is late over a weekend, or a few days early, keeps its own payment day.
- Two payments in one month, or an extra payment, can have the same due day.
- A payment that is more than about half a month late counts for the next payment day, and its own one is missing.

The entries of `extra_payments` are not compared with the records.

#### Division rules (`divideLoanPayments`)

**From which balance.** `from` is the newest balance with a day *before* `payment.day`: a balance already includes the payments of its
own day (§ Entry rules). Without one the result is `not-divided` with `no-balance`. All payments and returns with the same `from`
are one group. Each group is estimated on its own, so every entered balance starts the estimate afresh.

**Periods.** Each planned payment day `D` closes one period. A group's first period is that of the first planned payment day after
`from.day`, or that of the `dueDay` of the group's first payment when that is earlier (a late payment after the balance was
entered). From there the periods follow one by one, also those without a payment. The estimate keeps a balance `b`, first
`from.balance`, and the interest that is owed `u`, first 0. In each period:

1. **Owed.** The period's fee owed is `fees_per_payment_ore`, and `u` grows by
   `monthlyInterest(b, rate, interest_rounding)`. When `b` is 0 the interest is 0 and no rate is looked up. When a payment on
   this loan with this `dueDay` is dated on or before `from.day`, the period is already paid: nothing is added for it, neither fee
   nor interest, and no rate is looked up. A return does not make a period paid. When `D` is inside a payment holiday of kind `full`, all of `u` is then added to `b`
   and `u` becomes 0, before any payment of the period, as `capitalised` in § Plan rules.
2. **Rate.** The rate is `resolveLoanRate` on `from.day` for the group's first period, and on the day after the payment day
   before it for each later one, as in § Row rate rules. Unlike the forecast, no rate is carried on: when none is found, or it
   is below 0, no payment from this period on is divided (`no-rate`).
3. **Each payment** with this `dueDay`, in the order of `payments`: `fee` = the smaller of the fee still owed and the amount;
   `interest` = the smaller of `u` and what is left; `principal` = the rest. The fee owed, `u` and `b` go down by these
   parts, and `balanceAfter` is the new `b`. When the principal would be above `b`, the payment is not divided (`above-balance`).
4. **End of the period.** A fee that is still owed is dropped. Interest that is still owed stays in `u`, without interest on it.

**When the balance is no longer known.** After a payment with `no-rate` or `above-balance`, every later payment of the group gets the
same reason. After a return, every later payment of the group gets `after-return`, because nobody knows which parts the lender
gave back. The first such event of the group decides the reason. The events are compared by their place in `payments`, and a rate that
is not found has the place of the first payment that it stops. So a payment after a return gets `after-return` also when its own
period has no rate, unless an earlier payment of the group already got `no-rate` or `above-balance` (PS20). The next entered balance starts a new group. A return itself always gives
`return`.

So the first payment of a period carries the fee and the interest, and any other one is principal. A missing payment leaves its
interest to the next one. In a period with a `full` holiday no interest is owed: a payment is the fee first, and the rest is
principal. An unclear record has no part in the estimate.

#### Missing payments (`missingLoanPayments`)

A planned payment day `D` is in the list when all of this holds:

1. Every day whose due day is `D` lies in `days`, so a late payment could have been seen. For the first planned payment of a
   `term` loan, the days before `D` do not count here.
2. No `payment` of the loan has the `dueDay` `D`. A return does not count as one, and an unclear record does not either.
3. `D` is not inside a payment holiday of kind `full`.
4. The newest balance dated on or before `D` is not 0. Without a balance this holds.

Late payments are not in the list: a caller sees them by comparing `day` with `dueDay`. Before all days of `D` have passed, the
payment is not missing yet.

#### Totals (`totalLoanPayments`)

A payment, return or unclear record counts when its `day` lies in `days`; its `dueDay` has no effect. `unclear` counts the
records with this loan among their candidates.

- **Between two balance entries**: `from` is the day after the first entry and `to` is the day of the second, the same days
  as in § Comparison rules.
- **A calendar year**: 1 January to 31 December. For the year-end check, `interest` is an estimate of all interest paid
  in the year only when `undivided`, `returned` and `unclear` are 0 and `missingLoanPayments` gives no day of that year. The
  caller shows whichever of these is not so next to the amount. § Year-end check also looks at the payment days between the balance
  that the estimate starts from and the year.

#### How the stored records reach these functions

`src/loans` does not import `src/ingest`. The caller reads each account that a loan names in `from_account` once, with
`storedRecords` (`src/ingest/SPEC.md` § Stored records), and passes the records of all of them in one list. Records of other
accounts have no effect. An account that cannot be read makes the payments of the loans that name it **unknown**: the caller
leaves those loans out and says so, and never shows them as loans without a payment. Other loans are not affected, because a
record belongs only to loans that name its account.

For `missingLoanPayments`, `days` starts at the earliest booking date among the account's booked records and ends at its
imported day (`storedImportedTo`). Without either, the caller does not call it. After a first import that was not complete, the first of these
days can lack records (T182, `src/ingest/SPEC.md` § Incomplete answer, What it means for the readers). A payment that was made then can be in the list, because
rule 1 of § Missing payments holds for its day although nobody could see it. The caller cannot tell: a known limit.

**Nothing is stored.** The results are computed again from the records each time. A changed rule, a late record or a new balance
entry therefore changes older results too, and no stored data needs a repair.

#### Thrown errors of payment detection

Records that `storedRecords` accepted and a config that `src/config` accepted never cause these. They are programmer errors, as
elsewhere in this module: `TypeError`, with a message that holds no value, when a list argument is not an array; when two
records have the same `accountId` and `id`, whether they are read or not; when a record that is read (above) has a `bookingDate` that is
null or not a valid calendar date; when `days.from` or `days.to` is not a valid date or `from` is after `to`; and for `balances` as in
§ Comparison rules. These checks come before everything else, so one wrong element throws for the whole list. The elements of `payments`,
`divisions` and `unclear`, and their order, are not checked, because the functions of this section made them. A sum outside the safe
range throws core's `RangeError`.

#### Privacy of payment detection

The functions log nothing. The results are financial data: a `recordId` can contain amounts, dates and text from the bank
(`src/ingest/SPEC.md` § Keys), so it is never shown or logged. The results hold no account number, KID, name or description, and neither
does an error. A caller may show a loan's id, the number of payments, unclear records and missing days, and the names of
matchers in `notFound`. Amounts and dates are shown only at a terminal and on request, as for the transfers
(`src/reconcile/SPEC.md` § What shows the pairs).

#### Known limits of payment detection

- The limits of § Known limits of the comparison hold for the interest too: one twelfth of the yearly rate, and one rate for a
  loan with `rate.value`.
- The last payment of a loan is often a little more than the balance and one month's interest. It is then `above-balance`, and
  its amount is in `undivided`.
- When a payment was too small to cover a period and a balance is entered after it, the rest of that period's interest is forgotten: the
  entered balance is taken as it is.
- A payment through another party, for example a payment service, has that party's account and name.
- Interest that a missing payment left owed becomes part of the balance at the next `full` holiday. A payment after that counts it
  as principal, so the estimate of the interest paid is then too low.
- A fee that is not paid during a `full` holiday is not reported as a missing payment.

<a id="year-end-check"></a>

### Year-end check

Specified in T153, built by T165. One pure function compares two amounts that the app has with the two figures that the user of the
app reads in the pre-filled tax return: the debt at the end of a year, and the interest of that year. The app's debt is the entered
balance. Its interest is **an estimate** (§ Payment detection). The check is for information: it changes no balance, no record and
no config value, and it does not say which side is right.

```ts
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import type { LoanConfig } from "../config/index.js";
import type { FactIndex } from "../facts/index.js";

/** What the tax return shows for the checked loans together; each ≥ 0, or null when the user does not have it. */
export type LoanYearFigures = { readonly debt: Money | null; readonly interest: Money | null };

/** What the stored records say about one loan, or why they say nothing. */
export type LoanYearPayments =
  | {
      readonly kind: "read";
      readonly divisions: readonly LoanPaymentDivision[]; // all of divideLoanPayments, of every year
      readonly unclear: readonly UnclearLoanRecord[];
      readonly days: LoanDays | null; // the days that the records cover; null when there are none
    }
  | { readonly kind: "unknown"; readonly reason: "not-imported" | "not-readable" };

/** One of the loans that the figures are for. */
export type LoanYearInput = {
  readonly loan: LoanConfig;
  readonly balances: readonly LoanBalance[];
  readonly payments: LoanYearPayments;
};

/** Why the figures are refused. It holds no value that was entered. */
export type LoanYearInputError = { readonly kind: "invalid-input"; readonly field: "debt" | "interest" };

/** One reason why the estimated interest of a loan can be wrong by more than the estimate itself. */
export type LoanYearGap =
  | { readonly kind: "not-covered"; readonly days: LoanDays | null; readonly needed: LoanDays }
  | { readonly kind: "missing"; readonly days: readonly IsoDate[] } // payment days without a payment
  | { readonly kind: "unclear"; readonly records: number }          // > 0
  | { readonly kind: "undivided"; readonly amount: Money }          // > 0
  | { readonly kind: "returned"; readonly amount: Money };          // > 0

/** The debt of one loan on 31 December. */
export type LoanYearDebt =
  | {
      readonly kind: "entered";
      readonly loanId: string;
      readonly balance: LoanBalance;         // its `day` can be before 31 December
      readonly recordsAfter: number | null;  // records after that day in the year; null when payments are unknown
    }
  | { readonly kind: "unknown"; readonly loanId: string; readonly reason: "no-balance" }
  | {
      readonly kind: "unknown";
      readonly loanId: string;
      readonly reason: "payment-after";
      readonly newest: LoanBalance;          // the balance that does not count
    };

/** The interest that was paid on one loan in the year. */
export type LoanYearInterest =
  | {
      readonly kind: "estimated";
      readonly loanId: string;
      readonly interest: Money;
      readonly fee: Money;                      // the fees in the same payments; not in `interest`
      readonly gaps: readonly LoanYearGap[];    // empty: no known reason for doubt
      readonly rates: readonly ResolvedRate[];  // the rates behind the estimate, with their labels
    }
  | { readonly kind: "unknown"; readonly loanId: string; readonly reason: "not-imported" | "not-readable" }
  | {
      readonly kind: "unknown";
      readonly loanId: string;
      readonly reason: "no-estimate";
      readonly gaps: readonly LoanYearGap[];    // at least one
    };

/** The app's amounts next to the figures. Every difference is app − tax return. */
export type LoanYearCheck = {
  readonly year: number;
  readonly amountsOf: "whole-loans"; // no share of a loan is known: a figure can be for only a part of it
  readonly debt: {
    readonly loans: readonly LoanYearDebt[];
    readonly total: Money | null;
    readonly figure: Money | null;
    readonly difference: Money | null;
  };
  readonly interest: {
    readonly loans: readonly LoanYearInterest[];
    readonly estimate: Money | null;
    readonly complete: boolean;      // every loan is estimated, without a gap; still an estimate
    readonly figure: Money | null;
    readonly difference: Money | null;
  };
};

/** Compare the debt at the end of `year` and the interest of `year` on `loans` together with one pair of figures. */
export function checkLoanYear(
  year: number,
  loans: readonly LoanYearInput[],
  figures: LoanYearFigures,
  facts: FactIndex,
): MoneyResult<LoanYearCheck, LoanYearInputError>;
```

`balances` is the list that `readLoanBalances` returned for the loan. `divisions` is the whole result of `divideLoanPayments` for
the same loan and balances. `unclear` is the whole list of one `findLoanPayments` result. `days` are the covered days of § How the
stored records reach these functions. The caller reads all of it. A loan whose stored balances cannot be read has no valid
input, so the caller makes no check of a group with such a loan, and says so.

#### The figures

- **Which ones**: the debt at the end of the year, and the interest of the year. A figure is a Money ≥ 0; a debt is a positive
  number whatever sign is shown. A figure in whole kroner is passed as that amount in øre: the function does not round, and
  does not know that a figure was rounded.
- **Only one, or none**: the other one is null. The app's own amount is in the result all the same, with `figure` and
  `difference` null. A figure that is not there is never 0.
- **Refused**: a `debt` that is neither null nor a Money ≥ 0 gives `invalid-input` `debt`; then the same for `interest`.
- **Typed at each check and not stored.** The tax return stays the place where the figures are kept. A stored copy would need a table
  and a migration, and would be out of date when the tax return is corrected.
- What each figure holds and how it is rounded is not known (facts `tax.return.loan_figures`, `tax.return.loan_interest_basis` and
  `tax.return.joint_loans`, all [?]). No rule of this section depends on them.

#### One figure for several loans

The tax return shows the figures for each lender [L], and the config has loans. `loans` is the group of loans that one pair of figures is for,
and **the caller names the group**. The amounts of its loans are added up and compared once. With two loans at one lender the group has both; with one loan it has
one. The config has no field for the lender, and the code never guesses a group from a name, an account or a rule. A wrong group
shows as a large difference, about the size of the loan that is missing or too many.

The lists `debt.loans` and `interest.loans` have one element per loan, in the order of `loans`. When the amount of one loan is unknown, the sum is null, and
so is the difference: a sum without that loan would look like a real difference.

#### The debt

For each loan, `yearEndLoanBalance(loan, balances, year)`:

- A balance: `entered`. `recordsAfter` is the number of payments and returns of the loan and of unclear records with the loan among their
  candidates, dated after `balance.day` and up to 31 December. `yearEndLoanBalance` knows only the planned payments, so a number
  above 0 says that the debt may have changed after the balance was entered. The balance counts all the same.
- Null: `unknown`. The reason is `no-balance` when no balance is dated on or before 31 December, and else `payment-after`: a planned
  payment or extra payment lies between the newest balance and the end of the year.

The debt is never taken from the forecast, from `balanceAfter` of a division, or from a balance dated in January. The user of the app
enters the balance of 31 December, which is possible at any later time.

#### The interest

For a loan with `read` payments, `interest` and `fee` are those of `totalLoanPayments` for 1 January to 31 December. **The day of the payment
decides the year**, not its due day. The gaps are in this order, and each kind is there at most once:

| Gap | When |
|---|---|
| `not-covered` | `days` is null or does not hold all of the needed days (below) |
| `missing` | `missingLoanPayments` for `days` gives a needed payment day (below); its `days` are all of those. With `days` null it is not called |
| `unclear` | `unclear` of the totals is above 0 |
| `undivided` | `undivided` of the totals is above 0 |
| `returned` | `returned` of the totals is above 0 |

**Needed payment days.** The estimate of a payment in January can start from a balance of the autumn before. A December payment that no record
shows then leaves its interest to January, and the year gets a month too much. So these planned payment days (§ Due day) are needed:

1. those in the year;
2. those before the year and after the earliest `from.day` of the loan's `estimated` divisions that are dated in the year.

The **needed days** are the shortest range that holds 1 January of the year, 1 January of the next year, and every day whose due day is a needed payment day. For the
first planned payment of a `term` loan the days before that payment day do not count, as in § Missing payments. On the last imported day itself
more records can still come, so 31 December alone is not enough. A day after 9999-12-31 is left out.

**Unknown instead of incomplete.** The interest is `unknown`:

- with `not-imported` or `not-readable`, passed on from the input;
- with `no-estimate`, when none of the loan's divisions dated in the year is `estimated` and there is at least one gap. The sum would be 0, and that 0 would
  say nothing.

In every other case it is `estimated`, with its gaps. So 0 is given only for a year whose records are complete and hold no payment, for example after
the loan was paid off, or when a payment was estimated and held no interest.

`complete` is true when every loan is `estimated` with no gap. A difference is given for an incomplete estimate too, and the caller shows the gaps next to
it. `complete` never means that the interest is exact.

**Rates.** `rates` are the yearly rates behind the estimate, each as `resolveLoanRate` gives it, so a rate from a fact has its id and label. For each `from` that an
`estimated` division dated in the year has, the periods run from the first one of that group (§ Division rules, "Periods") to that of the last such division. Each period's rate day is that of
§ Division rules, "Rate". The list holds the rates found on these days, by `from.day` and then by period, and each fact once, at its first place; a loan with a config rate has one element. A day
without a rate, or with one below 0, is skipped: its period was already paid or had a balance of 0, else the payment would not be estimated. For the same reason the list can hold
a rate that added nothing, and it never lacks one that did. Without an `estimated` division in the year it is empty.

#### The differences

`difference` is **app − tax return**: `total − figure` for the debt, and `estimate − figure` for the interest. Above 0: the app has more than the tax return. This is the
sign of § Comparison rules, where the entered balance also comes first. It is null when either side is null.

**No difference is called large.** `balance_tolerance_ore` is for one balance against a forecast of about a month, and nothing says how large a normal
difference over a year is. A limit would be a guess, so the caller shows the amount and calls it neither large nor fine.

What is not known about the tax return, and how it would show. The section claims none of these:

| If the tax return | the difference is |
|---|---|
| counts interest for the period that it is for, and not by the day of payment [?] | for the interest: what had run at the start of the year since the payment before, minus the same at the end of the year. Up to about one month's interest; below 0 in a loan's first year, and mostly small and above 0 when the debt falls |
| counts fees as interest [?] | for the interest: lower by the fees, which `fee` gives for each loan |
| counts interest that was added to the debt in a `full` holiday [?] | for the interest: lower by that interest, because the app counts only what was paid |
| counts interest that has run and is not paid as debt [?] | for the debt: lower by up to about one month's interest |
| shows whole kroner [?] | off by less than one krone for each figure that was rounded |
| shows only the user's part of a shared loan [?] | above 0 by about the same share of the debt and of the interest |

Several rows can hold at once, and a row can hold only in part, for example for some fees only, or only for interest that is not yet due [?]. The difference is then the sum of these parts.

Interest by day at the lender [L] gives a small difference of either sign (§ Known limits of the comparison).

#### A shared loan

The year-end check uses no share: how the tax return divides a shared loan is not known [?], so a computed part would claim a rule. The config field `loans[].own_interest_percent`
(T207, `src/config/SPEC.md` § Tax projection) is for the tax projection only, and the check does not read it. The app's amounts are always those of the whole loans as they were
entered and paid from the account. Every result says this with `amountsOf`, and the caller always shows it, also when the difference is 0.

#### Thrown errors of the year-end check

`TypeError`, with a message that holds no value: `year` is not an integer from 1 to 9999; `loans` is not an array or is empty; two of the loans have the same id;
`balances` as in § Comparison rules; `divisions` or `unclear` is not an array, or `days` is not valid, as in § Thrown errors of payment detection. These checks come before
everything else, for all loans, so they throw also when a figure would be refused. A division of another loan is ignored. A sum outside the safe range throws core's `RangeError`.

No clock is read, so a year that is not over is no error: it has a `not-covered` gap. The caller, which has a clock, refuses it before it asks for figures.

#### Privacy of the year-end check

The function logs nothing and stores nothing; the result is computed again each time. The result and the figures are financial data. Amounts and days are shown only at a terminal and on request. The figures
are typed at a question and never put in an argument, a file or a log. A loan's id, the kinds and reasons, and the numbers of records and days may be shown without that. Neither a result nor an
error holds a record id, an account, a text of a record or a detection rule.

#### Known limits of the year-end check

- The limits of § Known limits of payment detection hold for the interest. The last payment of a loan is often `undivided`, so the year in which a loan ends often has that gap.
- An unclear record or a return before the year adds no gap of its own. An unclear payment then leaves its payment day missing, which is a gap when that day is needed. After a return the payments
  of the year are `undivided` until the next entered balance.
- A payment day without a payment is a gap also when it was really not paid. The estimate is then right.
- The covered days start at the first booked record (§ How the stored records reach these functions), so the year in which an account was first imported often has a `not-covered` gap.
  When that import was not complete, this gap can be absent although records of the first days are missing (T182, the same section). A planned payment is then in the gap `missing`, but a missing
  extra payment or return gives no gap, so `complete` can be true.
- A loan that was not in the config, or whose id was changed in the year, has only the part that the config of today finds.

<a id="planned-payment-days"></a>

### Planned payment days

Specified in T210, built by T212. One more function; it changes no result of an existing one.

```ts
import type { IsoDate } from "../core/index.js";
import type { LoanConfig } from "../config/index.js";

/** The planned payment days of `loan` that lie in `days`, both ends included; ascending. */
export function loanPaymentDays(loan: LoanConfig, days: LoanDays): readonly IsoDate[];
```

`LoanDays` is the type of § Payment detection.

- The days are the *planned payment days* of § Due day: for a loan that maps to a `term`, one in every month from the first payment on; for one that maps to a `payment`, one in every calendar month. In a shorter month it is
  the month's last day.
- They go on after `term_months`. A payment holiday, an extra payment and a balance remove none.
- A day after 9999-12-31 does not exist. A loan whose first payment would be later has none. Without a day in the range the result is `[]`.
- `days` that are not valid throw `TypeError`, as in § Thrown errors of payment detection.
- **Rows of a schedule:** row `k` of `loanScheduleFromConfig(loan, balance, asOf, facts)` has the `k`-th of these days after `asOf` (§ Row rate rules).

**Why an addition.** A schedule row has no day, and the interest of an income year needs one for each row (`src/loan-interest/SPEC.md`). Without this function that module would have to copy the rules for a short month and for the first
payment, or misuse another function. `missingLoanPayments` leaves out the days in a `full` holiday, and a schedule has a row for each of them. Nothing else of this module has to change: `checkLoanYear` gives the interest, the gaps and the
rates, and `missingLoanPayments` the payment days without a payment.

## Acceptance criteria

### Amortisation (T012)

- [ ] A1 `monthlyInterest` equals the exact `balance × annualRate ÷ 12` rounded once with the given mode, for all five modes (example X5, including a tie and a non-terminating value).
- [ ] A2 `amortisationSchedule` serial: principal parts equal core `allocate(principal, termMonths)` in order; interest per row follows A1 on the opening balance; examples X1 and X2.
- [ ] A3 `amortisationSchedule` annuity: every row but the last pays the same `payment`; the last pays the remaining balance plus its interest and is ≤ that payment; examples X3 and X4.
- [ ] A4 Annuity minimality: for the annuity payment `P` of a schedule, `scheduleFromPayment` with `P − 1` (when `P > 1`) does not reach 0 within `termMonths` rows (`payment-too-low` with `maxRows = termMonths`), and with `P` it gives the same rows as `amortisationSchedule`.
- [ ] A5 The interest rounding convention changes the result as in X4 (`ceil` gives a payment 1 øre higher than the other modes).
- [ ] A6 `scheduleFromPayment` with a payment above row 1's interest gives rows with principal `min(payment − interest, balance)`; example X6 (rate 12 %) and X8 (rate 0).
- [ ] A7 `scheduleFromPayment` with a payment ≤ row 1's interest gives `payment-too-low` (X7, payment equal to the interest), and returns without iterating up to `maxRows` (a test with `maxRows` 10⁹ finishes).
- [ ] A8 A schedule that would need more than `maxRows` rows gives `payment-too-low` (X7 with `maxRows` 2; X8 with `maxRows` 3); with exactly `maxRows` rows it succeeds (X8 with `maxRows` 4).
- [ ] A9 `feePerPayment` appears as `fee` on every row, including the last, and never changes `payment`, `principal` or `balanceAfter` (X1).
- [ ] A10 A zero principal or balance with valid other input gives `ok` with an empty list, for both functions and both kinds.
- [ ] A11 Validation returns `invalid-terms` with the field named in the Rules table, in that order: one test per row of the table, plus a test with two invalid fields that expects the earlier one, and a zero principal with an invalid `termMonths` that expects `termMonths`.
- [ ] A12 `termMonths` greater than `maxRows` gives `invalid-terms` field `termMonths`; equal to `maxRows` is accepted.
- [ ] A13 Omitting `conventions` gives the same result as passing `DEFAULT_LOAN_CONVENTIONS`, which is `{ interestRounding: "half-away-from-zero", maxRows: 1200 }`.
- [ ] A14 The planner's expectations hold: serial 12 000 000 øre at 8 % over 120 months has row 1 interest 80 000 and payment 180 000; serial 12 000 000 øre at 6 % over 120 months has row 1 interest 60 000 and first-12-row interest 687 000 (planner E14, E18).
- [ ] A15 Property tests (fast-check, an existing dev dependency) check every invariant below over generated terms: principal 0–10¹⁰ øre, rate 0–30 % in steps of 0.01 %, `termMonths` 1–600, every rounding mode, fee 0–10⁵ øre.
- [ ] A16 (exports and imports amended by M13, T033) `src/loans/index.ts` exports the Amortisation names above (and, until the other sections are specified, nothing else); the module imports only `src/core/index.ts` for this section; no `Date`, no `Math.random`, no floating point on money, no rate literal.

Amended in T017 (approved at the T017 spec gate and merged, PR #45):

- [ ] A17 Early row bound: `scheduleFromPayment` with `ceil(balance ÷ payment) > maxRows` gives `payment-too-low` and returns without iterating (X16: a test with `maxRows` 10⁹ finishes); with `ceil(balance ÷ payment) = maxRows` it does not short-circuit (X8 with `maxRows` 4 succeeds, with `maxRows` 3 gives `payment-too-low`).
- [ ] A18 Thrown errors: an `annualRate` not built by core makes both functions throw `TypeError`, not return `invalid-terms` (X18); an annuity whose payment would exceed `Number.MAX_SAFE_INTEGER` throws `RangeError` (X17); the error union has exactly the two kinds `invalid-terms` and `payment-too-low`.

### Schedule input from config (T033)

- [ ] M1 Form: an annuity with `monthly_payment_ore` gives `payment`, with or without `principal_ore`,
      `term_months` and `start_date`; an annuity without it gives `term`; a serial loan gives `term`,
      with or without `monthly_payment_ore` (Y1–Y4).
- [ ] M2 Fields: every field of both results comes from the source named in the Mapping rules. The fee is
      not added to or subtracted from `payment` (Y1, Y2).
- [ ] M3 `principal_ore` has no effect: changing it, also to less than `balance`, gives an equal result.
- [ ] M4 Conventions: `interest_rounding: "floor"` with `max_schedule_rows: 600` gives
      `{ interestRounding: "floor", maxRows: 600 }`, for both kinds. A loan parsed by `parseConfig`
      without the two options gives conventions equal to `DEFAULT_LOAN_CONVENTIONS`.
- [ ] M5 Remaining months: every row of table R below gives the stated result, with `balance` 100 000.
- [ ] M6 A payment on `asOf` counts as made: the day before a payment day gives one month more than the
      payment day itself (R2 and R3, R5 and R6).
- [ ] M7 `payment_day` 29–31 falls on the last day of a shorter month, leap years included (R11–R17).
- [ ] M8 `asOf` before `start_date`, and between `start_date` and the first payment, gives `termMonths`
      equal to `term_months` (R1, R2, R9).
- [ ] M9 Every payment day has passed (R8): `balance` 100 000 gives `term-ended`. `balance` 0 gives `ok`
      with `termMonths` 1, and `amortisationSchedule` on that result gives `ok` with no rows. The same
      `asOf` and dates on an annuity with `monthly_payment_ore` give `ok` with kind `payment`.
- [ ] M10 Validation: `balance` −1 and 1.5 (cast), an `annualRate` of `parsePercent("-1")`, and `asOf` as
      `""`, `"2026-02-30"`, `"2027-02-29"`, `"2026-13-01"`, `"2026-00-10"`, `"2026-1-5"`,
      `"2026-01-05T00:00:00Z"` and `" 2026-01-05"` each give `invalid-input` with the right `field`, for
      a `term` loan and for a `payment` loan. With all three invalid the field is `balance`; with the
      last two invalid it is `annualRate`. Invalid input is reported before `term-ended`.
- [ ] M11 Thrown errors: an `annualRate` of `{}` cast to `Rate` throws `TypeError`. A serial loan and an
      annuity without `monthly_payment_ore`, each without `term_months` or without `start_date`, throw
      `TypeError`, and the message contains neither the loan's `id` nor its `nickname`.
- [ ] M12 No cap check: remaining months above `max_schedule_rows` still give `ok`, and
      `amortisationSchedule` on that result gives `invalid-terms` `termMonths` (Y5).
- [ ] M13 `src/loans/index.ts` exports `scheduleInputFromConfig` and the types `ScheduleInput` and
      `ScheduleInputError` besides the Amortisation names of A16, and nothing else. The module imports
      only `src/core/index.ts` and, as types only, `src/config/index.ts`. The rest of A16 (no `Date`, no
      `Math.random`, no floating point on money, no rate literal) holds for the mapping too. The tests
      phase changes the two approved A16 tests (runtime exports, allowed imports) to match, and no other
      approved loans test.
- [ ] M14 Property tests (fast-check) check every T033 invariant below over generated loans:
      `start_date` and `asOf` in 2000–2060, `payment_day` 1–31, `term_months` 1–600, balance 0–10¹⁰ øre,
      rate 0–30 % in steps of 0.01 %, both kinds of loan, with and without `monthly_payment_ore`.

### Schedule from config (T034)

- [ ] N1 Config rate: `resolveLoanRate` with `rate.source: "config"` gives `{ source: "config",
      annualRate: rate.value }`, also with an index that has no facts (Z12). `loanScheduleFromConfig`
      gives the same result for index FX and for an index with no facts.
- [ ] N2 Fact rate on `asOf`: Z1, Z2 and Z3 give the stated `annualRate`, `factId` and `label` (`V` for
      p1, `L` for p2, copied as stored). The first and last day of a period select that period (Z1 with
      `asOf` 2030-01-01, Z2, Z3). The undated fact `example.loan_rate.note` never changes the result.
- [ ] N3 Rate errors: Z4 and Z5 give `no-period`; Z7 gives `unknown-series` for both prefixes, as a
      result, without any exception; Z8 gives `unit-mismatch`; Z9 gives `unknown-value`. Each error has
      `prefix` equal to `rate.fact_prefix`; the last two also have the stated `factId`. A covering fact
      that is both `"unknown"` and of unit `percent` gives `unknown-value` (`example.open_flat`).
- [ ] N4 `resolveLoanRate` checks `asOf` first: each invalid `asOf` string of M10 gives `invalid-input`
      `asOf` for a config rate and for a fact rate, also with the prefix `example.missing`.
- [ ] N5 Order in `loanScheduleFromConfig`: Z11 (an invalid `balance` or `asOf` is reported before
      `unknown-series`; with both invalid the field is `balance`); Z5 (`no-period` before
      `term-ended`); Z10 (a negative fact rate resolves, then gives `invalid-input` `annualRate`).
- [ ] N6 Success: for Z1, Z2, Z3, Z12 and Z15, `input` deep-equals `scheduleInputFromConfig(loan,
      balance, rate.annualRate, asOf)` and `rows` deep-equals the result of the schedule function that
      `input.kind` names, called with `input`'s fields. Z1 and Z12 also give the stated rows.
      *Amended by T035 (K16):* `rows` deep-equals the result of the rate-change function that
      `input.kind` names, called with `input`'s fields and the changes of Composition step 4 (T035).
- [ ] N7 Pass-through: Z6 gives `term-ended`, Z14 gives `invalid-terms` `termMonths` and Z13 gives
      `payment-too-low`, each equal to the error that the called function returns.
- [ ] N8 One rate per schedule: Z15 uses p1's 4 % on every row, also on rows after p2 starts.
      *Superseded by T035 (K9, V1):* Z15's rows after p2 starts use 5 %.
- [ ] N9 Thrown errors propagate: a serial loan without `term_months` (cast) throws `TypeError`, and a
      config `rate.value` of `{}` cast to `Rate` throws `TypeError`, from `loanScheduleFromConfig`. No
      call with index FX throws `UnknownFactError` (N3, N4, N5).
- [ ] N10 `src/loans/index.ts` exports `resolveLoanRate`, `loanScheduleFromConfig` and the types
      `ResolvedRate`, `LoanRateError`, `LoanSchedule` and `LoanScheduleError` besides the names of A16
      and M13, and nothing else. The module imports only `src/core/index.ts`, `src/facts/index.ts`
      (at runtime: lookup functions only, no file read) and, as types only, `src/config/index.ts`. The
      rest of A16 (no `Date`, no `Math.random`, no floating point on money, no rate literal) holds for
      the new code. The tests phase changes the two approved A16/M13 tests (runtime exports, allowed
      imports) to match, and no other approved loans test.
- [ ] N11 Property tests (fast-check) check every T034 invariant below over generated facts and loans:
      a series of 1–5 adjacent periods in 2000–2060 (the last one open or closed), rates 0–30 % in steps
      of 0.01 %, `asOf` in 2000–2060, both rate sources, and the loans and balances of M14.

### Rate changes within a schedule (T035)

- [ ] K1 No changes: both rate-change functions with `changes` empty give exactly the result of
      `amortisationSchedule` or `scheduleFromPayment` for the same arguments (W1 and the property test),
      for both kinds of loan and every result, failures included.
- [ ] K2 Rate of a row: each row's interest is `monthlyInterest(opening balance, rate of that row,
      interestRounding)`, where the rate is that of the last change with `fromRow` ≤ the row (W5, W6).
- [ ] K3 Annuity with a term: at a change to a different value, the payment from that row on is the
      smallest whole-øre payment that clears the opening balance within the remaining rows at the new
      rate (W2, W3). The rows from a change row up to the row before the next change equal the first rows
      of `amortisationSchedule` for (opening balance, new rate, remaining rows). The schedule has at most
      `termMonths` rows and never gives `payment-too-low`.
- [ ] K4 Only on change: an annuity change to the value already in force changes nothing (W4: X3's
      rows; a recomputed payment would be 333).
- [ ] K5 Serial: the principal parts are `allocate(principal, termMonths)` in order, and the row count
      equals `amortisationSchedule`'s, whatever the changes (W5).
- [ ] K6 Fixed payment: every row but the last pays `payment` (W6). A row whose interest reaches the
      payment gives `payment-too-low` (W7). A change beyond the last row has no effect (W8; W1 with
      `fromRow` 4).
- [ ] K7 Validation: every case of W9 gives `invalid-terms` with the stated field. The Amortisation
      table is checked before any change; changes are checked in list order, `fromRow` before
      `annualRate`; a zero balance with an invalid change still fails.
- [ ] K8 Thrown errors: a change `annualRate` of `{}` cast to `Rate`, and `changes` of `null` cast, throw
      `TypeError` from both functions (W10). An annuity whose recomputed payment would exceed
      `Number.MAX_SAFE_INTEGER` throws `RangeError`.
- [ ] K9 Row rates from the series: V1, V2, V3 and V4 give the stated rates per row and the stated
      interest. A new period applies from the first row whose interest period starts on or after its
      `applies_from` (V4); a row whose payment day is the period's first day keeps the old rate (V3).
- [ ] K10 `rateSteps`: V1–V12 give exactly the stated steps. The first step is `{ fromRow: 1, rate,
      carried: null }` with `rate` equal to the result's `rate`. A config rate has one step (V11). An
      empty schedule has one step (V12).
- [ ] K11 Carried rates: V5 (no period after the series ends), V6 (`"unknown"` value) and V9 (negative
      value) keep the previous row's rate for the carried rows, with the stated `carried`, and their
      interest uses that rate.
- [ ] K12 Annuity with a term from config: V7 (same value in a new period: rows equal the single-rate
      schedule, no new payment) and V8 (new payment 102 434 from row 8; rows 8–12 equal
      `amortisationSchedule` for the balance after row 7 at 5 % over 5 rows).
- [ ] K13 Fixed payment from config: V10 gives the stated rows, with payment 250 000 kept after the
      change at row 3.
- [ ] K14 Composition: for V1–V12, `rate` and `input` deep-equal what T034 gives for the same call
      (`resolveLoanRate` and `scheduleInputFromConfig` with row 1's rate), and `rows` deep-equals the
      rate-change function that `input.kind` names, called with the changes of step 4. Failures are as in
      T034 (Z4–Z11, Z13, Z14 unchanged); no result has an `invalid-terms` field starting with `changes`.
- [ ] K15 Bounded work: V10 with `max_schedule_rows` 1 000 000 000 gives the same result and finishes
      within the default test timeout. With prefix `example.missing` it still gives `unknown-series`
      without throwing.
- [ ] K16 Approved tests: the tests phase changes only these approved loans tests, and only as stated.
      In `schedule-from-config.compose.test.ts`: the N6 rows check (amended N6), the Z12 whole-result
      check (adds `rateSteps`, V11) and the N8 test (replaced by V1). In
      `schedule-from-config.properties.test.ts` and its helper `composeReference`: the N11 composition
      property follows the T035 composition. In the exports tests: the runtime export list (K17). If any
      other approved test fails, the tests phase stops and reports it.
- [ ] K17 `src/loans/index.ts` exports `amortisationScheduleWithRateChanges`,
      `scheduleFromPaymentWithRateChanges` and the types `RateChange`, `CarriedRate` and `RateStep`
      besides the names of A16, M13 and N10, and nothing else. Imports stay as in N10 (`src/facts` at
      runtime: lookup functions only, no file read). The rest of A16 (no `Date`, no `Math.random`, no
      floating point on money, no rate literal) holds for the new code.
- [ ] K18 Property tests (fast-check) check every T035 invariant below. Amortisation: the terms of A15
      with 0–5 changes, `fromRow` 2 to `termMonths` + 2, rates 0–30 % in steps of 0.01 %, some changes to
      the value in force. Config: the series, loans and dates of N11, with series that have gaps, an
      `"unknown"` period and a closed last period.

### Required `rateSteps` (T036)

- [ ] R1 Required type: the exports type test checks `Equal<Pick<LoanSchedule, "rateSteps">,
      { readonly rateSteps: readonly RateStep[] }>` and the unchanged `Omit<LoanSchedule, "rateSteps">`
      check. Both hold; the first fails to compile if the field is optional, writable or of another type.
      The `NonNullable` check is gone.
- [ ] R2 No optional reads: no test file under `src/loans/` and no file in `tests/helpers/` reads
      `rateSteps` with `?.` or `??`. The five amendments in the table of § Required `rateSteps` are made
      as stated.
- [ ] R3 Behaviour unchanged: every T012, T017, T033, T034 and T035 test passes. The tests changed by R2
      assert the same values as before, and V1–V12 give the same rows and steps.
- [ ] R4 Runtime checks kept: the K14 test "every ok result has rateSteps as an array" and the
      `Array.isArray` check in `stepsOf` are still present and pass.
- [ ] R5 Approved tests: the tests phase changes only the expressions in the R2 table and the comments
      that describe the field as optional. If any other approved test fails, the tests phase stops and
      reports it.
- [ ] R6 Checks: `pnpm check` passes with the field required (type check, lint including
      `@typescript-eslint/no-unnecessary-condition`, all tests). No `eslint-disable` comment and no type
      cast on `rateSteps` is added.
- [ ] R7 Code: `src/loans/types.ts` declares `readonly rateSteps: readonly RateStep[]` without `?`, and
      no other file under `src/` changes. K17's export list still passes unchanged.

### Extra payments and payment holidays (T037)

- [ ] B1 Empty plan: with `DEFAULT_SCHEDULE_PLAN`, under either `afterExtra` and either `afterHoliday`,
      both planned functions give the result of `amortisationSchedule` or `scheduleFromPayment` for the
      same other arguments. Each row has `extra` 0, `capitalised` 0 and `holiday` null, and is otherwise
      deep-equal; failures are equal. With `changes` only, they give the T035 functions' result in the
      same way (H1 and the property test).
- [ ] B2 Row identities: on every row of H2–H15, `payment = interest + principal`,
      `interest + capitalised = monthlyInterest(opening balance, rate of the row, interestRounding)`,
      `balanceAfter = opening balance − principal − extra + capitalised`, and `fee = feePerPayment`,
      holiday rows included (H9).
- [ ] B3 Extra, `keep-term`: H2 (annuity: new payment 200 from row 2) and H5 (serial: parts 50 000 over
      rows 7–12) give the stated rows.
- [ ] B4 Extra, `keep-payment`: H3 (annuity ends at row 2) and H6 (serial ends at row 9) give the stated
      rows. A fixed payment ignores the option: H11 gives the same rows under both options.
- [ ] B5 Extra cap and unreached rows: H4 caps the extra at the remaining balance and ends at row 2. An
      extra on row 4 of the same loan, which ends at row 3, has no effect.
- [ ] B6 Principal holiday: H7 (`extend`: 3 rows, payment 50 751 computed at row 2 over 2 rows) and H8 (`keep-end`:
      2 rows, payment 101 000) give the stated rows; holiday rows pay the interest and no principal.
- [ ] B7 Full holiday: H9 (serial, fee charged on holiday rows, interest added and charged interest on
      later rows) and H10 (fixed payment) give the stated rows.
- [ ] B8 Rates and holidays: H12 computes the annuity payment at the first regular row with that row's
      rate (50 000 at 0 %, not X4's 50 751).
- [ ] B9 `keep-end` over the last term row: H13 gives 4 rows, with all of the balance paid on row 4. Under
      `extend` the same plan gives 5 rows.
- [ ] B10 Row cap: H14 gives `invalid-terms` `termMonths` with `maxRows` 3 and the stated 4 rows with
      `maxRows` 4. A fixed payment whose holidays push it past `maxRows` gives `payment-too-low` (X8 with
      holiday `{2, 2, "principal"}` and `maxRows` 4).
- [ ] B11 Extra on a holiday row: H15 gives the stated rows.
- [ ] B12 Validation: every case of H16 gives `invalid-terms` with the stated field, in the stated order
      (the Amortisation table, then `changes`, extras, holidays, `afterExtra`, `afterHoliday`). A zero
      balance with an invalid plan still fails.
- [ ] B13 Thrown errors: every case of H17 throws `TypeError` from both planned functions.
- [ ] B14 Bounded work: X16 with holidays `[{5, 6, "principal"}]` and `maxRows` 1 000 000 000 gives
      `payment-too-low` within the default test timeout. X8 with holiday
      `{fromRow: 10, toRow: Number.MAX_SAFE_INTEGER, kind: "full"}` gives X8's rows (with the three new
      fields) within the timeout. The same holiday from row 4 on X3's terms gives X3's rows.
- [ ] B15 `DEFAULT_SCHEDULE_PLAN` deep-equals `{ changes: [], extras: [], holidays: [], afterExtra:
      "keep-term", afterHoliday: "extend" }`. The object and its three arrays are frozen
      (`Object.isFrozen`). The planned functions do not mutate `terms`, the plan or its arrays.
- [ ] B16 `src/loans/index.ts` exports `plannedAmortisationSchedule`, `plannedScheduleFromPayment`,
      `DEFAULT_SCHEDULE_PLAN` and the types `ExtraPayment`, `HolidayKind`, `PaymentHoliday`,
      `AfterExtra`, `AfterHoliday`, `SchedulePlan` and `PlannedScheduleRow`, besides the names of A16,
      M13, N10 and K17, and nothing else. Imports stay as in N10. The rest of A16 (no `Date`, no
      `Math.random`, no floating point on money, no rate literal) holds for the new code. The tests phase
      changes only the approved runtime export list test to match. If any other approved test fails, it
      stops and reports it.
- [ ] B17 Property tests (fast-check) check every T037 invariant below over the terms of A15 and the
      fixed payments of the T012 properties, with plans of 0–3 changes, 0–3 extras (rows 1 to
      `termMonths` + 2, amounts 1 to 2 × principal + 1) and 0–3 holidays (1–6 rows each, from rows 1 to
      `termMonths` + 2, both kinds), under all four option pairs, with `maxRows` up to 1 200.

### Dated plan in the schedule from config (T040)

- [ ] D1 No dated entries: for V1–V12 and Z1, Z2, Z3, Z12, `loanScheduleFromConfig` gives the same `rate`,
      `input`, `rateSteps` and rows as before T040, each row with `extra` 0, `capitalised` 0 and `holiday`
      null. The result is the same under all four pairs of `after_extra_payment` and
      `after_payment_holiday`. Failures Z4–Z11, Z13 and Z14 are unchanged.
- [ ] D2 Extra to row: E1 gives the stated rows for each of its three lists: an extra on a payment day,
      one the day after the previous payment day, and two that are added together. An extra dated
      2030-06-21 in the same loan is on row 7 and on no other row.
- [ ] D3 `after_extra_payment` is passed on: E1 and E2 (serial), E3 (annuity), both values.
- [ ] D4 Skipped extras: E4 gives the rows without the entries dated before and on `asOf`. An extra dated
      the day after `asOf` is on row 1. E5: an extra between `asOf` and a later first payment is on row 1.
- [ ] D5 Sum above the safe range: E6 gives the stated rows and throws nothing.
- [ ] D6 Holiday to rows: E7 gives the stated rows with `from` and `to` on payment days (both included).
      The range 2030-01-21 to 2030-02-19, which contains no payment day, gives the rows without a holiday.
- [ ] D7 `after_payment_holiday` is passed on: E8 gives the stated rows for both values. An extra whose row
      is a holiday row is applied there (E9, E13).
- [ ] D8 Short months: E10, with `payment_day` 31, puts the holiday on row 2 (2030-02-28) and the extra on
      row 4 (2030-04-30).
- [ ] D9 Rates past the original term: E11 and E12 give the stated interest and `rateSteps`, with a step on
      a row after `termMonths`.
- [ ] D10 Fixed payment: E13 gives the stated rows under all four option pairs.
- [ ] D11 Past holidays: every row of table P gives the stated `termMonths` or `term-ended` from
      `scheduleInputFromConfig`, for both kinds of holiday, and E14–E16 give the stated rows from
      `loanScheduleFromConfig`. Under `"keep-end"`, and for the `payment` form, `scheduleInputFromConfig`
      gives the same result with and without `payment_holidays`.
- [ ] D12 Row cap and fixed payment that is too low: E17 gives the stated errors.
- [ ] D13 Bounded work: E18 gives the stated rows within the default test timeout, with
      `max_schedule_rows` 1 000 000 000.
- [ ] D14 Type and composition: `LoanSchedule["rows"]` is exactly `readonly PlannedScheduleRow[]`. For
      E1–E16, `rows` deep-equals the planned function that `input.kind` names, called with the plan of step
      5. The result has exactly the keys `rate`, `input`, `rateSteps` and `rows`.
- [ ] D15 Defaults: a loan parsed by `parseConfig` without the four T038 fields has `after_extra_payment`
      equal to `DEFAULT_SCHEDULE_PLAN.afterExtra` and `after_payment_holiday` equal to
      `DEFAULT_SCHEDULE_PLAN.afterHoliday`.
- [ ] D16 Exports and imports: the runtime and type export lists of B16 and the import rules of N10 pass
      unchanged. The rest of A16 (no `Date`, no `Math.random`, no floating point on money, no rate literal)
      holds for the new code. `loanScheduleFromConfig` and `scheduleInputFromConfig` do not mutate the loan
      or its lists, and accept the frozen lists that config returns.
- [ ] D17 Approved tests: the tests phase changes only the approved tests in the table below, and only as
      stated. If any other approved test fails, the tests phase stops and reports it.
- [ ] D18 Property tests (fast-check) check every T040 invariant below over the loans, series and dates of
      K18, with 0–4 extras and 0–4 holidays per loan that config accepts (dates from 24 months before
      `asOf` to 24 months after the last payment day of the term, or after `asOf` for the `payment` form;
      ranges of 1 day to 8 months, both kinds; amounts from 1 to 2 × balance + 1), under all four option
      pairs.

Approved tests to amend (D17). "Planned" means the expected `ScheduleRow` with `extra` 0, `capitalised` 0
and `holiday` null added, for example with the helper `planned` in `tests/helpers/planned.ts`. No expected
amount changes.

| File | Test | Change |
|---|---|---|
| `schedule-from-config.exports.test.ts` | "LoanSchedule has the rate, the input, the rows and (T035) rateSteps" | `rows` is `readonly PlannedScheduleRow[]` in the `Omit` check; the `rateSteps` check is unchanged |
| `schedule-from-config.compose.test.ts` | N6 rows check; Z1, Z2 and Z3 first-row checks; Z12 whole-result check | expected rows planned |
| `schedule-from-config.rate-changes.test.ts` | whole-row checks of V1, V2, V5, V6, V7, V8, V9 and V10; the K14 rows check; V11 whole-result check | expected rows planned |
| `schedule-from-config.rate-changes.properties.test.ts` | the expected result built from `singleRateScheduleOf` | expected rows planned |
| `tests/helpers/schedule-from-config.ts` | `composeReference`, used by the N11 and K18 properties | follows the T040 composition; its row bound covers the rows that holidays add |

Titles and comments of those tests that name the rate-change function may be updated to match.

### Monthly balances (T127)

T127 wrote no code. T143 builds the functions and meets these criteria.

- [ ] MB1 Exports and imports: `src/loans/index.ts` exports the five functions and four types of § Monthly balances with
      exactly those signatures, besides the names of B16, and nothing else. Imports stay as in N10. The rest of A16
      (no `Date`, no `Math.random`, no floating point on money, no rate literal) holds for the new code. The tests
      phase changes only the approved list of runtime exports to match.
- [ ] MB2 New entry: MN1 to MN4 give the stated documents, each with exactly four keys. `today` is accepted as `day`, 0 as
      a balance, null as a withdrawal, and a day before `start_date`.
- [ ] MB3 Refusals: MN5 to MN9 give the stated error, in the order of the table. An error has no key but `kind` and
      `field`, and holds nothing that was entered.
- [ ] MB4 Which entry counts: MR1 to MR6 give the stated lists: the last one added for a day, both of two days in one
      month, an earlier day put in its place, a withdrawn day, and a day entered again after that.
- [ ] MB5 Stored documents that are not valid: each case of MR7 gives exactly `{ kind: "stored-invalid" }`, also when a
      valid document for the same day was added later. No documents give an empty list.
- [ ] MB6 `latestLoanBalance`: ML1 to ML4 give the stated balance or null.
- [ ] MB7 `yearEndLoanBalance`: MY1 to MY8 give the stated balance or null.
- [ ] MB8 Payment days: MC1 to MC8 give the stated `rows`, `expected` and `difference`, with a payment day between two
      balances, on the day of either one, the day before, and in a shorter month.
- [ ] MB9 Interest, rates and holidays: MC9 to MC13 give the stated results. `rateSteps` holds only the steps of the
      counted rows, a carried one included.
- [ ] MB10 Extras: MC14 to MC19 give the stated `expected`. An extra dated on or before `b.day` and after `from.day` is
      counted once, before and after the next payment day.
- [ ] MB11 First, no forecast, ended and tolerance: MC20 to MC28 give the stated results. The error of `no-forecast`
      deep-equals the one of `loanScheduleFromConfig`. A list with a `no-forecast` in it goes on with the next balance.
- [ ] MB12 Wrong arguments and properties: each `TypeError` of "Thrown errors" is thrown, with a message that holds none
      of the values, also for an invalid `today` with an entry that would be refused. No function changes an argument,
      and all accept frozen ones. Property tests (fast-check) check every T127 invariant below over the loans, series
      and dates of D18, with 1 to 6 balances from 0 to 10¹² øre and tolerances from 0 to 10⁹ øre.

### Payment detection (T129)

T129 wrote no code. T147 builds the functions and meets these criteria.

- [ ] LP1 Exports and imports (adds to the list of MB1): `src/loans/index.ts` also exports the four functions and nine types of
      § Payment detection with exactly those signatures, and nothing else. `LoanPaymentRecord` has exactly its seven
      keys, each with the type that `IngestRecord` gives it. Imports stay as in N10, and the rest of A16 (no `Date`, no `Math.random`, no floating
      point on money, no rate literal) holds for the new code. The tests phase changes two approved
      tests, only as stated in "Approved tests that change" below.
- [ ] LP2 Matchers: PF1 to PF6 give the stated lists: the ways to write an account number, a KID alone and inside a longer
      number, a name in the name field and in the description, and fields that are null or absent.
- [ ] LP3 Not certain: PF7 to PF9 give one unclear record with the stated candidates and `notFound`, and no payment.
- [ ] LP4 Which records: PF10 to PF12 give the stated results for money that comes back, for pending and vanished records, amount 0
      and another account, and for the order of the lists.
- [ ] LP5 Due day: PD1 to PD7 give the stated `dueDay`, with a tie, a shorter month, a day before the first payment and a loan without
      a planned payment day.
- [ ] LP6 Division: PS1 to PS6 give the stated parts: on time, late, early, on the day of a balance, twice in one period and
      after a missing payment.
- [ ] LP7 Fee, rates and holidays: PS7 to PS11, PS18 and PS19 give the stated parts.
- [ ] LP8 Not divided: PS12 to PS17 and PS20 give the stated reasons, and the next balance starts the estimate afresh.
- [ ] LP9 Missing payments: PM1 to PM9 give the stated days.
- [ ] LP10 Totals: PT1 to PT6 give the stated amounts and numbers, by `day` and with both ends of `days` included.
- [ ] LP11 Wrong arguments and privacy: each `TypeError` of "Thrown errors of payment detection" is thrown. With distinctive markers
      in `description`, in every value of `fields` and in the three matchers, no marker is in a message or in a result.
- [ ] LP12 Properties: no function changes an argument, and all accept frozen ones. Property tests (fast-check) check every T129
      invariant below over the loans, series, dates and holidays of D18, with 1 to 3 loans, 0 to 20 records and 0 to 4 balances.

**Approved tests that change (LP1).** MB1 says that the module exports nothing but the names of B16 and § Monthly balances. LP1 adds to
that list, so two approved tests are wrong once the new names exist. The tests phase changes only these two, and only as stated. If any other
approved test fails, it stops and reports it.

| Approved test | Change |
|---|---|
| `src/loans/amortisation.exports.test.ts`, "the runtime exports are exactly the six functions and DEFAULT_LOAN_CONVENTIONS" | its list `SPEC_FUNCTIONS` also holds `findLoanPayments`, `divideLoanPayments`, `missingLoanPayments` and `totalLoanPayments` |
| `src/loans/monthly-balances.exports.test.ts`, "exports exactly the 17 runtime names and the 25 types" | the expected names also hold these four functions and the nine types `LoanPaymentRecord`, `LoanPaymentKind`, `LoanPayment`, `LoanMatcher`, `UnclearLoanRecord`, `LoanPaymentMatches`, `LoanPaymentDivision`, `LoanDays` and `LoanPaymentTotals`: 21 runtime names and 34 types |

The titles of these two tests and of their `describe` blocks, and comments in the two files, may change to match. The import and source checks of
A16 stay as they are. They read no test file, so a test may import the type `IngestRecord` from `src/ingest/index.ts` to check `LoanPaymentRecord`.

### Year-end check (T153)

T153 wrote no code; T165 builds the function and meets these criteria. YE1 to YE28 are in § Synthetic examples. In the examples the divisions come from
`divideLoanPayments`, and not from hand-made objects.

- [ ] YC1 Exports and imports (adds to the list of LP1): `src/loans/index.ts` also exports `checkLoanYear` and the eight types of § Year-end check with exactly those
      signatures, and nothing else. Imports stay as in N10, and the rest of A16 (no `Date`, no `Math.random`, no floating point on money, no rate literal) holds for the new code. The
      tests phase changes two approved tests, only as stated in "Approved tests that change (T153)" below.
- [ ] YC2 Comparison: YE1 to YE4 give the stated amounts and differences, app − tax return, with both figures, one and none. The whole result of YE1 deep-equals the stated object.
- [ ] YC3 Figures that are refused: YE5 gives the stated errors, `debt` before `interest`. An error has no key but `kind` and `field`.
- [ ] YC4 Several loans: YE6 and YE7 give the stated sums and lists in the order of `loans`. One loan with an unknown amount makes that sum and its difference null, and
      leaves the other amount and the elements of the other loans as they are.
- [ ] YC5 Debt: YE8 to YE11 give the stated debt: no balance, only one in January, a payment after the newest balance, and a record after the balance that counts.
- [ ] YC6 Gaps: YE12 to YE16 give the stated interest and gaps, in the order of the table, and `complete` false.
- [ ] YC7 Needed days: YE17 to YE22 give the stated `not-covered` and `missing` gaps or none: the last and the first needed day, `days` null, and a payment day before the year.
- [ ] YC8 Unknown and 0: YE23 to YE26 give the stated reasons, or an interest of 0 without a gap.
- [ ] YC9 The day of the payment decides: YE27 gives the stated interest for both years.
- [ ] YC10 Fee and rates: YE28 gives the stated `fee`, and `rates` with ids and labels in that order. A loan with a config rate has one element (YE1), and a loan with no `estimated` division in the
      year has none (YE26).
- [ ] YC11 Wrong arguments and privacy: each `TypeError` of "Thrown errors of the year-end check" is thrown, with a message that holds none of the values, also with a figure that would be refused. With
      distinctive markers in the record ids, the account ids, the nicknames and the three matchers, no marker is in a message or in a result.
- [ ] YC12 Properties: the function changes no argument and accepts frozen ones. Property tests (fast-check) check every T153 invariant below over the generated loans, records and balances of LP12, with 1 to 3 loans in
      the group, years before, in and after the records, and figures that are null or from 0 to 10¹² øre.

**Approved tests that change (T153).** The tests phase of T165 changes only these two, and only as stated. If any other approved test fails, it stops and reports it.

| Approved test | Change |
|---|---|
| `src/loans/amortisation.exports.test.ts`, "the runtime exports are exactly the six functions and DEFAULT_LOAN_CONVENTIONS" | its list `SPEC_FUNCTIONS` also holds `checkLoanYear` |
| `src/loans/monthly-balances.exports.test.ts`, "exports exactly the 21 runtime names and the 34 types" | the expected names also hold `checkLoanYear` and the eight types `LoanYearFigures`, `LoanYearPayments`, `LoanYearInput`, `LoanYearInputError`, `LoanYearGap`, `LoanYearDebt`, `LoanYearInterest` and `LoanYearCheck`: 22 runtime names and 42 types |

The titles of these two tests and of their `describe` blocks, and comments in the two files, may change to match.

### Planned payment days (T212)

T210 wrote these criteria, and T212 builds the function. PL1 to PL9 are in § Synthetic examples.

- [ ] DL1 `src/loans/index.ts` also exports the function `loanPaymentDays` with the signature of § Planned payment days, and no other new name (adds to the list of YC1). The imports and the source checks of `src/loans` stay as they are. Two
      approved tests change, only as stated in "Approved tests that change (DL1)" below.
- [ ] DL2 PL1 to PL8 give the stated days: a short month and a leap year, both ends of the range, before the first payment, after the term, in a holiday, an empty range and a loan without a payment day.
- [ ] DL3 Rows: for the loans of PL1 to PL6 and balances above 0, the number of days after `asOf` and up to a day `d` equals `rows` of `compareLoanBalances` for a balance on `asOf` and one on `d`, as long as the schedule has not ended. For a loan
      with a rate from a fact series, the first row with a new rate is the one that follows the first of these days after `asOf` that is on or after the day before the new period (PL9).
- [ ] DL4 Payments: the `dueDay` of every payment that `findLoanPayments` gives for the loan is among the days of a range that holds it. Without payments, balances and `full` holidays, every day that `missingLoanPayments` gives for a range is among them.
- [ ] DL5 Each `days` that is not valid throws `TypeError` with a message that holds no value: a `from` or `to` that is not a calendar date, and a `from` after `to`.
- [ ] DL6 Property tests (fast-check) over generated loans and ranges: the days rise strictly, lie in the range and have exactly one in each calendar month that lies wholly in the range; for a loan that maps to a `term`, this holds for the months
      after that of the first payment. The result for a range is that for its two parts joined. The function changes no argument and accepts frozen ones.

**Approved tests that change (DL1).** The tests phase changes only these two, and only as stated. If any other approved test fails, it stops and reports it.

| Approved test | Change |
|---|---|
| `src/loans/amortisation.exports.test.ts`, "the runtime exports are exactly the six functions and DEFAULT_LOAN_CONVENTIONS" | its list `SPEC_FUNCTIONS` also holds `loanPaymentDays` |
| `src/loans/monthly-balances.exports.test.ts`, "exports exactly the 22 runtime names and the 42 types" | the expected names also hold `loanPaymentDays`: 23 runtime names and 42 types |

The titles of these two tests and of their `describe` blocks, and comments in the two files, may change to match.

## Invariants

- Rates come from config (fixed) or facts (e.g. a published floating rate), never from code literals.
- A manual balance entry is the source of truth; the model is a forecast and a check.
- Interest + principal of a split payment equals the payment exactly, in øre. *T129:* for a payment in the bank's records, which
  includes the fee, fee + interest + principal equals the payment exactly.
- Detection rules come only from config; no payee account or KID in code.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

Amortisation (T012), for every successful schedule of a principal (or balance) `B > 0`:
- `index` runs 1, 2, …, n without gaps.
- `payment = interest + principal` on every row, exactly.
- Every row has `principal > 0`, `interest ≥ 0` and `fee = feePerPayment`.
- `balanceAfter` of row i = opening balance of row i − `principal`; it falls strictly, every value is
  ≥ 0 and only the last is 0.
- The sum of `principal` over all rows is `B`.
- `interest` of row i = `monthlyInterest(opening balance of row i, annualRate, interestRounding)`;
  with rate 0 every `interest` is 0.
- Row count: `amortisationSchedule` ≤ `termMonths`; `scheduleFromPayment` ≤ `maxRows`.
- Annuity and fixed payment: every row but the last has the same `payment`; the last is ≤ it; the
  interest never rises from one row to the next.
- Serial: the principal parts are `allocate(B, termMonths)` in order, so they differ by at most 1 øre.
- Pure and deterministic: the same input gives the same rows; inputs are not mutated; no I/O, clock
  or randomness.

Schedule input from config (T033), for every loan that config accepts and every valid argument:
- The result is `ok` or `term-ended`. It is `term-ended` only for the `term` form with `balance` > 0.
- Every `ok` `term` result has `termMonths` from 1 to `term_months`.
- For `balance` > 0, a later `asOf` never gives more remaining months (`term-ended` counts as 0). Moving
  `asOf` from one payment day to the next, from the first payment on, gives exactly one month less until
  0 is reached.
- *Amended by T040:* under `"extend"`, moving to a payment day inside a configured holiday changes nothing.
- Moving `asOf` to any day from a payment day up to the day before the next one changes nothing.
- The result does not depend on `principal_ore`, `rate`, `id`, `nickname`, `kind` or `detection`, nor on
  `extra_payments` or `after_extra_payment` (T040).
- For an `ok` `term` result with `termMonths` ≤ `maxRows`, `amortisationSchedule` gives `ok`. For a
  `payment` result, `scheduleFromPayment` gives `ok` or `payment-too-low`, never `invalid-terms`.
- Pure and deterministic, and the inputs are not mutated.

Schedule from config (T034), for every loan that config accepts, every facts index that facts accepts
and every argument:
- Composition: an `ok` result equals `{ rate, input, rows }` built by calling `resolveLoanRate`,
  `scheduleInputFromConfig` and the schedule function by `kind`, in that order, with the same arguments.
- A failure is exactly the first failure of the steps in the Composition rules table. The error's
  `kind` is one of `invalid-input`, `rate-unavailable`, `term-ended`, `invalid-terms` and
  `payment-too-low`.
- A config rate gives a result that does not depend on `facts`.
- A fact rate that resolves names the fact `factOn(facts, prefix, asOf)` returns: `factId` is its id,
  `label` its stored label, and `annualRate` equals `asRate` of it. Two dates in the same period give
  the same rate.
- `UnknownFactError` is never thrown. No label is changed.
- Pure and deterministic; the loan, the balance and the facts index are not mutated.

Rate changes within a schedule (T035). For the rate-change functions, every valid input:
- With no changes, or only changes to the value in force, the result equals `amortisationSchedule` or
  `scheduleFromPayment` for the same other arguments. Changes beyond the last row change nothing.
- Every T012 row invariant holds except the equal payment: `index` without gaps, `payment = interest +
  principal`, `principal > 0`, `interest ≥ 0`, `fee = feePerPayment`, `balanceAfter` falls strictly to 0
  at the last row only, and the principal parts sum to the balance.
- Row i's interest is `monthlyInterest(opening balance, rate of row i, interestRounding)`.
- Serial: the principal parts are `allocate(B, termMonths)` in order; the row count does not depend on
  the changes.
- Annuity with a term: at most `termMonths` rows, never `payment-too-low`; the payment is equal on every
  row of a run without a change of value, except the schedule's last row, which is ≤ it.
- Fixed payment: every row but the last pays `payment`; the last is ≤ it; at most `maxRows` rows.
- Pure and deterministic; the changes and the other inputs are not mutated.

For `loanScheduleFromConfig`, every loan that config accepts, every facts index that facts accepts and
every argument:
- `rate` and `input` are what T034 gives; a failure is what T034 gives, or a failure of step 5.
- `rateSteps` starts with `{ fromRow: 1, rate, carried: null }`; `fromRow` rises strictly and is at
  most the row count (or 1); two adjacent steps differ in `rate` or `carried`.
- Each row's interest uses the `annualRate` of the step that covers it, and that rate follows the Row
  rate rules (a reference that calls `factOn` for every row's rate date gives the same rows and steps).
- A config rate, or a series whose covering period also covers every later rate date, gives the
  single-rate rows of T034 and one step.
- A carried step has the same `rate` as the step before it.
- No `invalid-terms` field starts with `changes`; `UnknownFactError` is never thrown; no label is changed.
- Pure and deterministic; the loan, the balance and the facts index are not mutated.

Required `rateSteps` (T036): every `ok` result of `loanScheduleFromConfig` has `rateSteps` as a
non-empty array, by type and at run time. T036 adds no new property; the T035 properties hold unchanged.

Extra payments and payment holidays (T037), for the planned functions and every valid input:
- An empty plan gives the T012 result, and `changes` alone the T035 result, with the three new fields at
  0, 0 and null (B1). Extras and holidays on rows beyond the last row change nothing.
- `index` runs 1…n without gaps. On every row: `payment = interest + principal`;
  `interest + capitalised = monthlyInterest(opening balance, rate of the row, interestRounding)`;
  `balanceAfter = opening balance − principal − extra + capitalised`; `fee = feePerPayment`; the next
  row's opening balance is this row's `balanceAfter`.
- A regular row has `principal > 0`, `capitalised` 0 and `holiday` null. A `principal` holiday row has
  `principal` 0 and `capitalised` 0. A `full` holiday row has `principal` 0, `interest` 0 and
  `payment` 0.
- `extra` is 0 on a row with no planned extra; otherwise it equals the planned amount, unless the row's
  `balanceAfter` is 0, where it is at most the planned amount.
- Only the last row has `balanceAfter` 0; every other is > 0. The sum of `principal + extra −
  capitalised` over all rows is the starting balance.
- Fixed payment: every regular row but the last pays `payment`; the last regular row pays at most
  `payment`; at most `maxRows` rows.
- Loan with a term: at most `maxRows` rows, never `payment-too-low`; at most `termMonths` regular rows.
  Under `extend`, at most `termMonths` plus the number of holiday rows in the schedule. Under `keep-end`,
  when no holiday covers row `termMonths` or later, at most `termMonths` rows.
- Annuity with a term: between two recomputes (rule 1), every regular row but the schedule's last has the
  same payment.
- Serial: with no extras and no full holidays under `extend`, the regular rows' principal parts are
  `allocate(B, termMonths)` in order.
- Fixed payment: adding an extra payment to a plan whose result is `ok` gives `ok` with at most as many
  rows, and every row's opening balance is at most the one without the extra. (Not for a loan with a
  term under `keep-term`: annuity 6 øre at 0 % over 4 months pays 2 on 3 rows, while an extra of 1 on
  row 1 recomputes the payment to 1 over the 3 rows left, giving 4 rows.)
- Pure and deterministic; the plan, its arrays and the other inputs are not mutated.

Dated plan in the schedule from config (T040), for every loan that config accepts, every facts index that
facts accepts and every argument:
- Composition: an `ok` result equals `{ rate, input, rateSteps, rows }` built by the steps of Composition
  rules T040, with a reference that lists the rows' payment days one by one. A failure is exactly the first
  failure of those steps.
- Every T037 row invariant holds for `rows`, and each row's accrued interest (`interest + capitalised`)
  uses the rate of the `rateSteps` step that covers it.
- A row has `holiday` not null exactly when its payment day is inside a configured holiday, and then
  `holiday` is that entry's `kind`. A row has `extra > 0` only when some extra goes with it.
- Removing every extra dated on or before `asOf` changes nothing. So does removing every holiday without a
  payment day in its range. Under `"keep-end"`, and for the `payment` form, so does removing every holiday
  that ended on or before `asOf`.
- Without dated entries, the rows are the T035 rows with the three new fields at 0, 0 and null, whatever
  the two options are.
- Remaining months (`term` form): `termMonths` is from 1 to `term_months`. For `balance` > 0, a later `asOf`
  never gives more remaining months. Moving `asOf` from one payment day to the next, from the first payment
  on, gives one month less until 0 is reached, or the same number when the next payment day is inside a
  holiday under `"extend"`. This amends the T033 invariant; without holidays they are the same.
- Rolling forward: for a serial loan with a config rate, `"keep-term"` and `"extend"`, take any row k of an
  `ok` schedule except the last. The schedule from that row's `balanceAfter`, with `asOf` on row k's payment
  day, has exactly the rows after row k, with `index` counted from 1.
- No `invalid-terms` field starts with `changes`, `extras` or `holidays`, and none is `afterExtra` or
  `afterHoliday`.
- Pure and deterministic; the loan, its lists, the balance and the facts index are not mutated.

Monthly balances (T127), for every loan that config accepts and every valid argument:
- Every document from `createLoanBalance` is accepted by `readLoanBalances` for the same loan, also after
  `JSON.stringify` and `JSON.parse`.
- `readLoanBalances` gives at most one balance per day, with days that rise strictly. Adding a document for a day
  changes the result for that day only. Changing the order of documents of different days, while those of each day
  keep theirs, changes nothing.
- `latestLoanBalance` gives null or an element of the list; no other element has a later day that is on or before
  `day`. `yearEndLoanBalance` gives null or what `latestLoanBalance` gives for 31 December of the year.
- `compareLoanBalances` gives as many elements as there are balances, in the same order. Element 1 is `first` and no other
  element is. Element i depends only on balances i − 1 and i, the loan and the facts.
- For a `compared` element: `expected` ≥ 0; `difference` = entered − `expected`, exactly; `large` is
  `|difference| > tolerance`. A higher tolerance never makes a difference large that was not.
- With `rows` 0 and no extra dated after `from.day` and up to `b.day`, `expected` is `from.balance`.
- When a balance is replaced by its `expected`, its `difference` is 0.
- For a `compared` element of a loan in the `payment` form with rate 0 and no holidays, `expected` is the larger of 0 and
  `from.balance − n × monthly_payment_ore − s`, where n is the number of payment days after `from.day` up to
  `b.day` and s the sum of the extras dated in the same days. So each extra counts exactly once over a list of balances.
- Pure and deterministic: no clock, no I/O, and no argument is mutated.

Payment detection (T129), for every loan that config accepts and every valid argument:
- Each record is at most once in `payments` and `unclear` together. The order of the loans and of the records changes nothing.
- A `LoanPayment` belongs to a loan that names the record's account, and `amount` is the record's amount without its sign.
- Adding a matcher to a loan never adds a payment to that loan.
- No planned payment day is nearer to `day` than `dueDay`. A later `day` never has an earlier `dueDay`.
- `divideLoanPayments` gives one element per payment or return of the loan, in the same order. For an `estimated` one the three
  parts are ≥ 0 and add up to `payment.amount` exactly, and `balanceAfter` is ≥ 0.
- A group's results do not depend on any balance but its `from`. Without a `full` holiday, `balanceAfter` never rises
  within a group.
- **It agrees with the forecast**: take a schedule of `loanScheduleFromConfig` for a balance, without a carried rate, and make one
  payment on each row's payment day of `payment + extra + fee` (none when that is 0). When that balance is the only one, every
  payment is `estimated`, with the row's `interest`, `fee` and `balanceAfter`, and with `principal` equal to the row's
  `principal + extra`. This holds on holiday rows of both kinds too, with a fee and with an extra payment (PS18, PS19).
- `missingLoanPayments` gives planned payment days inside `days` that rise strictly, and none is the `dueDay` of a payment.
- `paid` = `fee + interest + principal + undivided`. The totals of two ranges that follow each other add up to those of the
  whole range.
- Pure and deterministic: no clock, no I/O, and no argument is mutated.

Year-end check (T153), for every group of loans that config accepts and every valid argument:
- Both lists have one element per loan, in the order of `loans`. Another order of `loans` gives the same elements in that order, and the same sums and differences.
- `total` is null exactly when a loan's debt is `unknown`, and else the sum of the balances. `estimate` is null exactly when a loan's interest is `unknown`, and else the sum of the loans' `interest`.
- A `difference` is null exactly when its sum or its figure is null; else sum − figure, exactly. The figures change nothing in the result but `figure` and `difference`.
- An `entered` balance is what `yearEndLoanBalance` gives. A balance dated after 31 December of the year changes nothing in the result.
- The `interest` and `fee` of an `estimated` loan are those of `totalLoanPayments` for the year. The estimates of all years add up to the total of the whole time, for a loan that is `estimated` in each of them.
- `complete` is true exactly when no loan is `unknown` and no loan has a gap. A loan without an `estimated` division in the year is `estimated`, with 0, only without a gap.
- Each kind of gap is there at most once, in the order of the table. Every day of a `missing` gap is a planned payment day without a payment, on or before 31 December.
- `needed` holds 1 January of the year. Making `days` longer at either end never adds a `not-covered` gap.
- `amountsOf` is always `"whole-loans"`.
- Pure and deterministic: no clock, no I/O, and no argument is mutated.

Planned payment days (T210), for every loan that config accepts and every valid argument:
- `loanPaymentDays` is pure and deterministic, and its days rise strictly and lie in the range (DL6).

## Synthetic examples

Every example and fixture carries `"_synthetic": true`. Amounts are øre. "12 %" means
`annualRate = parsePercent("12")`, so a month's interest is exactly 1 % of the opening balance.
Default conventions unless stated.

| # | Call | Expected |
|---|---|---|
| X1 | serial, principal 1 200 000, 12 %, 12 months, fee 5 000 | 12 rows; principal 100 000 each; interest 12 000, 11 000, …, 1 000; row 1 payment 112 000, balanceAfter 1 100 000; row 12 payment 101 000, balanceAfter 0; fee 5 000 on every row; total interest 78 000 |
| X2 | serial, principal 1 000, rate 0, 3 months, fee 0 | principal 334, 333, 333; balanceAfter 666, 333, 0; interest 0 |
| X3 | annuity, principal 1 000, rate 0, 3 months, fee 0 | payment 334, 334, 332; balanceAfter 666, 332, 0 (333 would leave 1 after 3 rows) |
| X4 | annuity, principal 100 000, 12 %, 2 months, fee 0 | half-away-from-zero, half-even, floor, toward-zero: payment 50 751 (row 1 interest 1 000, principal 49 751, balance 50 249; row 2 interest 502, principal 50 249, payment 50 751). With 50 750 the row 2 interest on 50 250 is 502.5, and 50 250 + 502 or + 503 is above 50 750. ceil: payment 50 752 (row 1 balance 50 248; row 2 interest 503, payment 50 751) |
| X4b | annuity, principal 100 000, 12 %, 1 month, fee 0 | one row: interest 1 000, principal 100 000, payment 101 000 |
| X5 | `monthlyInterest` | 250 at 12 % (exact 2.5): half-away 3, half-even 2, floor 2, ceil 3, toward-zero 2. 100 000 at 5 % (exact 416.666…): half-away 417, half-even 417, floor 416, ceil 417, toward-zero 416 |
| X6 | `scheduleFromPayment(100 000, 12 %, 30 000, 0)` | interest 1 000, 710, 417, 121; principal 29 000, 29 290, 29 583, 12 127; balanceAfter 71 000, 41 710, 12 127, 0; last payment 12 248 |
| X7 | `scheduleFromPayment(100 000, 12 %, 1 000, 0)` | `payment-too-low` (payment equals row 1's interest). Payment 1 001 with `maxRows` 2: `payment-too-low` |
| X8 | `scheduleFromPayment(1 000, rate 0, 300, 0)` | payment 300, 300, 300, 100; balanceAfter 700, 400, 100, 0 |
| X9 | principal 0, any valid terms; `scheduleFromPayment(0, …)` | `ok`, no rows |
| X10 | principal −1 | `invalid-terms` `principal` |
| X11 | `termMonths` 0, then 1.5 | `invalid-terms` `termMonths` |
| X12 | `annualRate = parsePercent("-1")` | `invalid-terms` `annualRate` |
| X13 | `termMonths` 1 201, default conventions | `invalid-terms` `termMonths`; 1 200 is accepted |
| X14 | conventions `{ interestRounding: "half-away-from-zero", maxRows: 0 }` | `invalid-terms` `conventions.maxRows` |
| X15 | `scheduleFromPayment(100 000, 12 %, 0, 0)` | `invalid-terms` `payment` |
| X16 | `scheduleFromPayment(10 000 000 000, rate 0, 1, 0)`, `maxRows` 1 000 000 000 | `payment-too-low` (at least 10¹⁰ rows needed); returns at once |
| X17 | annuity, principal `Number.MAX_SAFE_INTEGER` øre, 12 %, 1 month, fee 0 | throws `RangeError` (the one payment, principal + interest, is above the safe range) |
| X18 | `annualRate` a plain object `{}` cast to `Rate`, otherwise valid terms; same for `scheduleFromPayment` | throws `TypeError` |

Schedule input from config (T033). Loan S: serial, `principal_ore` 10 000 000, `term_months` 120,
`start_date` 2026-01-01, `payment_day` 20, no fee, default options. Loan P: annuity,
`monthly_payment_ore` 250 000, `fees_per_payment_ore` 5 000, `payment_day` 15, default options.

| # | Call | Expected |
|---|---|---|
| Y1 | loan S, balance 5 400 000, 12 %, as of 2026-12-31 | `term`: principal 5 400 000, `termMonths` 108 (12 payment days passed), serial, fee 0. Its schedule has 108 rows; row 1 has principal 50 000, interest 54 000, payment 104 000 |
| Y2 | loan P, balance 1 000 000, rate 0, as of 2026-12-31 | `payment`: balance 1 000 000, payment 250 000, fee 5 000. Its schedule has 4 rows with payment 250 000 and fee 5 000 each |
| Y3 | loan S with `monthly_payment_ore` 250 000, otherwise as Y1 | same result as Y1 |
| Y4 | loan P with `principal_ore` 2 000 000, `term_months` 12, `start_date` 2020-01-01, otherwise as Y2 | same result as Y2; not `term-ended` |
| Y5 | loan S with `max_schedule_rows` 100, otherwise as Y1 | `ok` with `termMonths` 108; `amortisationSchedule` then gives `invalid-terms` `termMonths` |

Table R: `term` loans with `term_months` 12.

| # | `start_date` | `payment_day` | `asOf` | Remaining |
|---|---|---|---|---|
| R1 | 2026-01-01 | 20 | 2025-06-01 | 12 |
| R2 | 2026-01-01 | 20 | 2026-01-19 | 12 |
| R3 | 2026-01-01 | 20 | 2026-01-20 | 11 |
| R4 | 2026-01-01 | 20 | 2026-01-25 | 11 |
| R5 | 2026-01-01 | 20 | 2026-02-19 | 11 |
| R6 | 2026-01-01 | 20 | 2026-02-20 | 10 |
| R7 | 2026-01-01 | 20 | 2026-12-19 | 1 |
| R8 | 2026-01-01 | 20 | 2026-12-20, and 2030-01-01 | 0: `term-ended` |
| R9 | 2026-01-21 | 20 | 2026-02-19 | 12 (first payment 2026-02-20) |
| R10 | 2026-12-21 | 20 | 2027-01-20 | 11 (first payment 2027-01-20) |
| R11 | 2026-01-31 | 31 | 2026-02-27 | 11 |
| R12 | 2026-01-31 | 31 | 2026-02-28 | 10 |
| R13 | 2026-01-31 | 31 | 2026-04-29 | 9 |
| R14 | 2026-01-31 | 31 | 2026-04-30 | 8 |
| R15 | 2028-01-31 | 31 | 2028-02-28 | 11 (leap year) |
| R16 | 2028-01-31 | 31 | 2028-02-29 | 10 |
| R17 | 2026-02-28 | 30 | 2026-02-28 | 11 (first payment 2026-02-28) |

Schedule from config (T034). Synthetic facts index FX (every fact otherwise valid under the facts
schema; label `V` unless stated):

| id | value | unit | applies_from | applies_to |
|---|---|---|---|---|
| `example.loan_rate.p1` | `"4.0"` | `percent_per_year` | 2030-01-01 | 2030-06-30 |
| `example.loan_rate.p2` | `"5.0"` (label `L`) | `percent_per_year` | 2030-07-01 | 2030-12-31 |
| `example.loan_rate.note` | `"how the rate is set"` | `text` | null | null |
| `example.flat_rate.p1` | `"4.0"` | `percent` | 2030-01-01 | null |
| `example.open_rate.p1` | `"unknown"` (label `?`, status `unknown`) | `percent_per_year` | 2030-01-01 | null |
| `example.open_flat.p1` | `"unknown"` (label `?`, status `unknown`) | `percent` | 2030-01-01 | null |
| `example.neg_rate.p1` | `"-1.0"` | `percent_per_year` | 2030-01-01 | null |
| `example.undated_rate.only` | `"4.0"` | `percent_per_year` | null | null |

Loan F: serial, `principal_ore` 1 200 000, `term_months` 12, `start_date` 2030-01-01, `payment_day` 20,
no fee, default options, `rate: { source: "fact", fact_prefix: "example.loan_rate" }`. Loan Q: annuity,
`monthly_payment_ore` 250 000, `fees_per_payment_ore` 5 000, `payment_day` 15, default options,
`rate: { source: "config", value: parsePercent("0") }`. "Loan F with prefix X" means Loan F with
`fact_prefix` X. Facts are FX unless stated.

| # | Call | Expected |
|---|---|---|
| Z1 | Loan F, balance 1 200 000, as of 2030-01-10 | `ok`: rate `{ source: "fact", annualRate: parsePercent("4.0"), factId: "example.loan_rate.p1", label: "V" }`; input `term` with `termMonths` 12; 12 rows; row 1 interest 4 000, principal 100 000, payment 104 000 |
| Z2 | Loan F, balance 600 000, as of 2030-06-30 | `ok`: p1 (last day of its period), 4 %; `termMonths` 6 (6 payment days passed); row 1 interest 2 000, principal 100 000, payment 102 000 |
| Z3 | Loan F, balance 600 000, as of 2030-07-01 | `ok`: rate `parsePercent("5.0")`, `factId` `example.loan_rate.p2`, `label` `L`; `termMonths` 6; row 1 interest 2 500, payment 102 500 |
| Z4 | Loan F, balance 1 200 000, as of 2029-12-31 | `rate-unavailable` `no-period`, `prefix` `example.loan_rate` |
| Z5 | Loan F, balance 100 000, as of 2031-01-01 | `rate-unavailable` `no-period` (not `term-ended`, although every payment day has passed) |
| Z6 | Loan F, balance 100 000, as of 2030-12-20 | `term-ended` (p2 covers the date; 12 payment days passed) |
| Z7 | Loan F with prefix `example.missing`, and with prefix `example.undated_rate`, balance 1 200 000, as of 2030-01-10 | `rate-unavailable` `unknown-series` with that prefix; nothing thrown |
| Z8 | Loan F with prefix `example.flat_rate`, as Z1 | `rate-unavailable` `unit-mismatch`, `factId` `example.flat_rate.p1` |
| Z9 | Loan F with prefix `example.open_rate`, as Z1 | `rate-unavailable` `unknown-value`, `factId` `example.open_rate.p1` |
| Z10 | Loan F with prefix `example.neg_rate`, as Z1 | `resolveLoanRate`: `ok`, `annualRate` `parsePercent("-1.0")`. `loanScheduleFromConfig`: `invalid-input` `annualRate` |
| Z11 | Loan F with prefix `example.missing`: balance −1 as of 2030-01-10; balance 1 200 000 as of `"2030-02-30"`; balance −1 as of `"2030-02-30"` | `invalid-input` `balance`; `invalid-input` `asOf`; `invalid-input` `balance` |
| Z12 | Loan Q, balance 1 000 000, as of 2026-12-31, an index with no facts | `ok`: rate `{ source: "config", annualRate: parsePercent("0") }`; input `payment` (as Y2); 4 rows with payment 250 000 and fee 5 000 each |
| Z13 | Loan Q with `rate.value` `parsePercent("12")`, balance 100 000 000, as of 2026-12-31 | `payment-too-low` (row 1 interest 1 000 000 is above the payment) |
| Z14 | Loan F with `max_schedule_rows` 6, as Z1 | `invalid-terms` `termMonths` |
| Z15 | Loan F, balance 600 000, as of 2030-06-25 | `ok`: p1, 4 %; `termMonths` 6; every row's interest is `monthlyInterest(opening balance, 4 %, …)`: 2 000, 1 667, 1 333, 1 000, 667, 333, although the six payments (2030-07-20 to 2030-12-20) fall in p2's period. *Superseded by T035:* see V1 |

Rate changes within a schedule (T035), rate-change functions. Default conventions, fee 0 unless stated.

| # | Call | Expected |
|---|---|---|
| W1 | `amortisationScheduleWithRateChanges`, annuity, principal 1 000, rate 0, 3 months, `changes` `[]`; and with `[{ fromRow: 4, annualRate: 12 % }]` | both: X3's rows (payment 334, 334, 332) |
| W2 | annuity, principal 100 000, 12 %, 2 months, `[{ fromRow: 2, annualRate: 0 }]` | row 1 as X4: payment 50 751, interest 1 000, principal 49 751, balanceAfter 50 249. Row 2: interest 0, principal 50 249, payment 50 249, balanceAfter 0 |
| W3 | annuity, principal 1 200, rate 0, 3 months, `[{ fromRow: 2, annualRate: 12 % }]` | row 1: payment 400, interest 0, balanceAfter 800. New payment 406: row 2 interest 8, principal 398, balanceAfter 402; row 3 interest 4, principal 402, payment 406, balanceAfter 0 (405 leaves 403, and 403 + 4 > 405) |
| W4 | annuity, principal 1 000, rate 0, 3 months, `[{ fromRow: 2, annualRate: 0 }]` | X3's rows (334, 334, 332): no new payment (recomputing would give 333, 333) |
| W5 | serial, principal 1 200 000, 12 %, 12 months, fee 5 000, `[{ fromRow: 7, annualRate: 0 }]` | principal 100 000 on every row; interest 12 000, 11 000, 10 000, 9 000, 8 000, 7 000, then 0 on rows 7–12 (payment 100 000); fee 5 000 on every row; total interest 57 000 |
| W6 | `scheduleFromPaymentWithRateChanges(1 000, rate 0, 300, 0, [{ fromRow: 2, annualRate: 12 % }])` | interest 0, 7, 4, 1; principal 300, 293, 296, 111; balanceAfter 700, 407, 111, 0; payment 300, 300, 300, 112 |
| W7 | `scheduleFromPaymentWithRateChanges(100 000, rate 0, 1 000, 0, [{ fromRow: 2, annualRate: 24 % }])` | `payment-too-low` (row 2 interest on 99 000 is 1 980 ≥ 1 000) |
| W8 | `scheduleFromPaymentWithRateChanges(1 000, rate 0, 300, 0, [{ fromRow: 5, annualRate: 12 % }])` | X8's rows (the schedule ends at row 4) |
| W9 | annuity, principal 1 000, rate 0, 3 months, with `changes`: `[{1, 0}]`; `[{2.5, 0}]`; `[{3, 0}, {3, 0}]`; `[{3, 0}, {2, 0}]`; `[{2, −1 %}]`; `[{2, −1 %}, {1, 0}]`; principal 0 with `[{1, 0}]`; `termMonths` 0 with `[{1, 0}]`; and `scheduleFromPaymentWithRateChanges(1 000, 0, 0, 0, [{1, 0}])` | `invalid-terms` with field `changes[0].fromRow`; `changes[0].fromRow`; `changes[1].fromRow`; `changes[1].fromRow`; `changes[0].annualRate`; `changes[0].annualRate`; `changes[0].fromRow`; `termMonths`; `payment` |
| W10 | a change `annualRate` of `{}` cast to `Rate`; `changes` `null` cast, for both functions | throws `TypeError` |

(`{2, 0}` is short for `{ fromRow: 2, annualRate: parsePercent("0") }`; "−1 %" is `parsePercent("-1")`.)

Facts index FY: index FX plus these facts (label `V` unless stated, unit `percent_per_year`):

| id | value | applies_from | applies_to |
|---|---|---|---|
| `example.step_rate.p1` | `"4.0"` | 2030-01-01 | 2030-03-31 |
| `example.step_rate.p2` | `"unknown"` (label `?`, status `unknown`) | 2030-04-01 | 2030-06-30 |
| `example.step_rate.p3` | `"6.0"` | 2030-07-01 | null |
| `example.same_rate.p1` | `"4.0"` | 2030-01-01 | 2030-06-30 |
| `example.same_rate.p2` | `"4.0"` | 2030-07-01 | null |
| `example.neg_later.p1` | `"4.0"` | 2030-01-01 | 2030-06-30 |
| `example.neg_later.p2` | `"-1.0"` | 2030-07-01 | null |

Loan G: Loan F with `start_date` 2030-07-01. Loan A: annuity, `principal_ore` 1 200 000, `term_months` 12,
`start_date` 2030-01-01, `payment_day` 20, no `monthly_payment_ore`, no fee, default options, prefix
`example.loan_rate`. "p1", "p2" are the `ResolvedRate`s of `example.loan_rate.p1` (4 %, `V`) and `.p2`
(5 %, `L`); "sp1", "sp3", "same.p1", "same.p2", "neg.p1" those of the FY facts. Steps are written
`{fromRow, rate, carried}`, with `-` for null. Index FY unless stated.

| # | Call | Expected |
|---|---|---|
| V1 | Loan F, balance 600 000, as of 2030-06-25 (as Z15) | payment days 2030-07-20 … 2030-12-20; row 1 4 %, rows 2–6 5 % (rate dates from 2030-07-21). Interest 2 000, 2 083, 1 667, 1 250, 833, 417; payment 102 000, 102 083, 101 667, 101 250, 100 833, 100 417. Steps `{1, p1, -}`, `{2, p2, -}` |
| V2 | Loan F, balance 1 200 000, as of 2030-01-10 (as Z1) | rows 1–7 4 % (rate dates up to 2030-06-21), rows 8–12 5 %. Interest 4 000, 3 667, 3 333, 3 000, 2 667, 2 333, 2 000, 2 083, 1 667, 1 250, 833, 417. Steps `{1, p1, -}`, `{8, p2, -}` |
| V3 | Loan F with `payment_day` 1, balance 1 200 000, as of 2030-01-10 | `termMonths` 11; payment days 2030-02-01 … 2030-12-01. Row 6 (payment day 2030-07-01, rate date 2030-06-02) 4 %; row 7 (rate date 2030-07-02) 5 %. Steps `{1, p1, -}`, `{7, p2, -}` |
| V4 | Loan F with `payment_day` 30, balance 1 200 000, as of 2030-01-10 | `termMonths` 12; row 6's payment day 2030-06-30; row 7's rate date 2030-07-01 (p2's `applies_from`) gives 5 %. Steps `{1, p1, -}`, `{7, p2, -}` |
| V5 | Loan G, balance 1 200 000, as of 2030-06-15 | `termMonths` 12; payment days 2030-07-20 … 2031-06-20. Row 1 4 %; rows 2–7 5 %; rows 8–12 carried 5 % (rate dates from 2031-01-21 have no period). Interest 4 000, 4 583, 4 167, 3 750, 3 333, 2 917, 2 500, 2 083, 1 667, 1 250, 833, 417 (total 31 500). Steps `{1, p1, -}`, `{2, p2, -}`, `{8, p2, { reason: "no-period" }}` |
| V6 | Loan F with prefix `example.step_rate`, balance 1 200 000, as of 2030-01-10 | rows 1–4 4 %; rows 5–7 carried 4 % (rate dates 2030-04-21 to 2030-06-21 fall in p2, `"unknown"`); rows 8–12 6 %. Interest 4 000, 3 667, 3 333, 3 000, 2 667, 2 333, 2 000, 2 500, 2 000, 1 500, 1 000, 500. Steps `{1, sp1, -}`, `{5, sp1, { reason: "unknown-value", factId: "example.step_rate.p2" }}`, `{8, sp3, -}` |
| V7 | Loan A with prefix `example.same_rate`, balance 1 200 000, as of 2030-01-10 | rows deep-equal `amortisationSchedule` (annuity 1 200 000, 4 %, 12 months): payment 102 180 on every row but the last, no new payment at row 8. Steps `{1, same.p1, -}`, `{8, same.p2, -}` |
| V8 | Loan A, balance 1 200 000, as of 2030-01-10 | rows 1–7 equal the first 7 rows of `amortisationSchedule` (annuity 1 200 000, 4 %, 12 months), payment 102 180, balanceAfter row 7 505 829. Rows 8–12 equal `amortisationSchedule` (annuity 505 829, 5 %, 5 months) with `index` 8–12: payment 102 434, row 8 interest 2 108, row 12 interest 425, principal 102 009, balanceAfter 0. Steps `{1, p1, -}`, `{8, p2, -}` |
| V9 | Loan F with prefix `example.neg_later`, balance 1 200 000, as of 2030-01-10 | `ok`; rows 8–12 carried 4 %, so the rows equal the single-rate rows at 4 % (as T034 gave for Z1). Steps `{1, neg.p1, -}`, `{8, neg.p1, { reason: "negative-value", factId: "example.neg_later.p2" }}` |
| V10 | Loan Q with `rate: { source: "fact", fact_prefix: "example.loan_rate" }`, balance 1 000 000, as of 2030-05-31 | payment days 2030-06-15 …; rows 1–2 4 %, rows 3–5 5 % (rate date 2030-07-16 on). Interest 3 333, 2 511, 2 108, 1 075, 38; principal 246 667, 247 489, 247 892, 248 925, 9 027; balanceAfter 753 333, 505 844, 257 952, 9 027, 0; payment 250 000 four times, then 9 065; fee 5 000 on every row. Steps `{1, p1, -}`, `{3, p2, -}` |
| V11 | Loan Q, balance 1 000 000, as of 2026-12-31, an index with no facts (as Z12) | Z12's rate, input and rows; steps `{1, { source: "config", annualRate: parsePercent("0") }, -}` |
| V12 | Loan F, balance 0, as of 2030-01-10 | `ok`, no rows; steps `{1, p1, -}` |

Required `rateSteps` (T036). No new values: V1–V12 give the same results as in T035. At type level:

| # | Input | Expected |
|---|---|---|
| T1 | `Equal<Pick<LoanSchedule, "rateSteps">, { readonly rateSteps: readonly RateStep[] }>` | `true` (compiles) |
| T2 | the same check against the T035 form `{ readonly rateSteps?: readonly RateStep[] }` | does not compile |
| T3 | V12 (loan F, balance 0): `result.rateSteps[0]` | `{ fromRow: 1, rate: p1, carried: null }`, read without `?.` |

Extra payments and payment holidays (T037). Default conventions and fee 0 unless stated. A plan is
written as the fields that differ from `DEFAULT_SCHEDULE_PLAN`. `{1, 400}` is the extra
`{ row: 1, amount: 400 }`, and `{2, 3, full}` is the holiday `{ fromRow: 2, toRow: 3, kind: "full" }`.
Rows list `payment / principal / extra / balanceAfter` (interest is `payment − principal`). Rows not
otherwise marked have `extra` 0, `capitalised` 0 and `holiday` null. "A" is `plannedAmortisationSchedule`,
and "F" is `plannedScheduleFromPayment`.

| # | Call | Expected |
|---|---|---|
| H1 | A: annuity, principal 1 000, rate 0, 3 months, `DEFAULT_SCHEDULE_PLAN`. A: W2's terms with `changes` `[{ fromRow: 2, annualRate: 0 }]` | X3's rows (334, 334, 332), and W2's rows, each with `extra` 0, `capitalised` 0 and `holiday` null |
| H2 | A: annuity, principal 1 200, rate 0, 3 months, extras `[{1, 400}]` (`keep-term`) | 400 / 400 / 400 / 400; then new payment 200: 200 / 200 / 0 / 200; 200 / 200 / 0 / 0. 3 rows |
| H3 | as H2 with `afterExtra: "keep-payment"` | 400 / 400 / 400 / 400; 400 / 400 / 0 / 0. 2 rows |
| H4 | A: annuity, principal 1 200, rate 0, 3 months, extras `[{2, 5 000}]` | 400 / 400 / 0 / 800; 400 / 400 / 400 / 0 (extra capped at 400). 2 rows. With extras `[{4, 100}]`: 400, 400, 400, no extra on any row |
| H5 | A: serial, principal 1 200 000, 12 %, 12 months, extras `[{6, 300 000}]` (`keep-term`) | rows 1–6 as X1 without fee (principal 100 000, interest 12 000 … 7 000); row 6 extra 300 000, balanceAfter 300 000. Rows 7–12: principal 50 000 each, interest 3 000, 2 500, 2 000, 1 500, 1 000, 500; balanceAfter 250 000 … 0. Total interest 67 500 |
| H6 | as H5 with `afterExtra: "keep-payment"` | rows 1–6 as H5. Rows 7–9: principal 100 000 each, interest 3 000, 2 000, 1 000; payment 103 000, 102 000, 101 000; balanceAfter 200 000, 100 000, 0. 9 rows, total interest 63 000 |
| H7 | A: annuity, principal 100 000, 12 %, 2 months, holidays `[{1, 1, principal}]` (`extend`) | row 1 (`holiday` principal): 1 000 / 0 / 0 / 100 000. Then X4's rows with `index` 2–3: 50 751 / 49 751 / 0 / 50 249; 50 751 / 50 249 / 0 / 0 (row 3 interest 502). 3 rows |
| H8 | as H7 with `afterHoliday: "keep-end"` | row 1 as H7; row 2: payment 101 000, interest 1 000, principal 100 000, balanceAfter 0 (as X4b). 2 rows |
| H9 | A: serial, principal 1 200 000, 12 %, 12 months, fee 5 000, holidays `[{1, 2, full}]` (`extend`) | row 1 (`holiday` full): payment 0, interest 0, capitalised 12 000, fee 5 000, balanceAfter 1 212 000. Row 2 (full): capitalised 12 120, fee 5 000, balanceAfter 1 224 120. Rows 3–14: principal 102 010 each (`allocate(1 224 120, 12)`), fee 5 000. Row 3 interest 12 241, payment 114 251, balanceAfter 1 122 110. Row 14 interest 1 020, payment 103 030, balanceAfter 0. 14 rows; total interest 79 568, total capitalised 24 120 |
| H10 | F: `(100 000, 12 %, 30 000, 0)` with holidays `[{2, 2, full}]` | row 1: 30 000 / 29 000 / 0 / 71 000 (interest 1 000). Row 2 (full): payment 0, capitalised 710, balanceAfter 71 710. Row 3: interest 717, principal 29 283, balanceAfter 42 427. Row 4: interest 424, principal 29 576, balanceAfter 12 851. Row 5: interest 129, principal 12 851, payment 12 980, balanceAfter 0. 5 rows |
| H11 | F: `(100 000, 12 %, 30 000, 0)` with extras `[{1, 20 000}]`, under `keep-term` and under `keep-payment` | both: row 1: 30 000 / 29 000 / 20 000 / 51 000. Row 2: interest 510, principal 29 490, balanceAfter 21 510. Row 3: interest 215, principal 21 510, payment 21 725, balanceAfter 0. 3 rows |
| H12 | A: annuity, principal 100 000, 12 %, 2 months, `changes` `[{ fromRow: 2, annualRate: 0 }]`, holidays `[{1, 1, principal}]` | row 1 (principal holiday, 12 %): 1 000 / 0 / 0 / 100 000. Rows 2–3 at 0 %: 50 000 / 50 000 / 0 / 50 000; 50 000 / 50 000 / 0 / 0 |
| H13 | A: annuity, principal 1 200, rate 0, 3 months, holidays `[{2, 3, principal}]`, `afterHoliday: "keep-end"` | 400 / 400 / 0 / 800; rows 2–3 (principal holiday): 0 / 0 / 0 / 800; row 4: 800 / 800 / 0 / 0. 4 rows. Under `extend`: 400, holiday, holiday, 400, 400; balanceAfter 800, 800, 800, 400, 0. 5 rows |
| H14 | A: annuity, principal 1 200, rate 0, 3 months, holidays `[{1, 1, principal}]`, conventions `maxRows` 3; then `maxRows` 4 | `invalid-terms` `termMonths`; with `maxRows` 4: row 1 holiday 0 / 0 / 0 / 1 200, then 400 / 400 / 0 / 800, 400 / 400 / 0 / 400, 400 / 400 / 0 / 0 |
| H15 | A: annuity, principal 1 200, rate 0, 3 months, holidays `[{1, 1, full}]`, extras `[{1, 600}]` | row 1 (full holiday): payment 0, capitalised 0, extra 600, balanceAfter 600. First regular row 2: payment 200 (600 over 3 rows). Rows 2–4: 200 / 200 / 0 / 400, 200, 0. 4 rows |

H16, validation. Terms: annuity, principal 1 000, rate 0, 3 months. Each plan is `DEFAULT_SCHEDULE_PLAN`
with the stated fields:

| Plan | `invalid-terms` field |
|---|---|
| extras `[{0, 100}]`; `[{1.5, 100}]` | `extras[0].row` |
| extras `[{1, 0}]`; `[{1, −5}]`; `[{1, 1.5}]` (cast) | `extras[0].amount` |
| extras `[{2, 100}, {2, 100}]`; `[{3, 100}, {2, 100}]` | `extras[1].row` |
| holidays `[{0, 1, principal}]` | `holidays[0].fromRow` |
| holidays `[{3, 2, principal}]`; `[{1, 2⁵³, principal}]` | `holidays[0].toRow` |
| holidays `[{1, 2, principal}, {2, 3, full}]` | `holidays[1].fromRow` |
| holidays `[{1, 1, "interest"}]` (cast) | `holidays[0].kind` |
| `afterExtra: "keep-both"` (cast) | `afterExtra` |
| `afterHoliday: "skip"` (cast) | `afterHoliday` |
| `changes` `[{ fromRow: 1, annualRate: 0 }]` with extras `[{0, 100}]` | `changes[0].fromRow` |
| extras `[{0, 100}]` with holidays `[{0, 1, full}]` | `extras[0].row` |
| holidays `[{0, 1, full}]` with `afterExtra: "keep-both"` | `holidays[0].fromRow` |
| principal 0 with extras `[{0, 100}]` | `extras[0].row` |
| `termMonths` 0 with extras `[{0, 100}]` | `termMonths` |
| F `(1 000, 0, 0, 0)` with extras `[{0, 100}]` | `payment` |

Accepted (no error): holidays `[{1, 1, full}]` (one row); `[{4, Number.MAX_SAFE_INTEGER, full}]`;
`[{1, 1, principal}, {2, 2, full}]` (adjacent); extras on a holiday row (H15).

H17, thrown `TypeError`, for both planned functions with otherwise valid input: `plan` `null` (cast);
`extras` `null` (cast); `holidays` `"x"` (cast); `changes` `null` (cast); a change `annualRate` of `{}`
cast to `Rate`.

Dated plan in the schedule from config (T040). Loan C: Loan F with the config rate 12 % (serial,
`term_months` 12, `start_date` 2030-01-01, `payment_day` 20, no fee), so its payment days are 2030-01-20
to 2030-12-20. Loan AC(r, n): Loan A with config rate r and `term_months` n. Unless stated: balance
1 200 000, `asOf` 2030-01-10 (row 1 is 2030-01-20, row 6 is 2030-06-20), options `"keep-term"` and
`"extend"`, index FY. An extra is written `date: amount`, a holiday `from..to kind`. Rows are listed as in
H1–H15.

| # | Call | Expected |
|---|---|---|
| E1 | Loan C with extras `[2030-06-20: 300 000]`; `[2030-05-21: 300 000]`; `[2030-05-21: 100 000, 2030-06-20: 200 000]` | each: H5's rows (extra 300 000 on row 6; rows 7–12 principal 50 000) |
| E2 | E1 with `after_extra_payment: "keep-payment"` | H6's rows (9 rows) |
| E3 | Loan AC(0 %, 3), balance 1 200, extras `[2030-01-20: 400]`; then with `"keep-payment"` | H2's rows; H3's rows |
| E4 | Loan C with extras `[2029-12-01: 100 000, 2030-01-10: 100 000]` and holiday `2029-11-01..2030-01-10 full`; then with extras `[2030-01-11: 300 000]` only | Loan C's rows without entries (12 rows, principal 100 000, interest 12 000 … 1 000); then row 1: 112 000 / 100 000 / 300 000 / 800 000 |
| E5 | Loan C, as of 2029-06-15, extras `[2029-08-01: 300 000]`, `"keep-payment"` | `termMonths` 12; row 1 (2030-01-20): 112 000 / 100 000 / 300 000 / 800 000; rows 2–9 principal 100 000 each, interest 8 000, 7 000, …, 1 000. 9 rows |
| E6 | Loan C, extras `[2030-05-25: 9007199254740991, 2030-06-10: 9007199254740991]` | rows 1–5 as Loan C without entries; row 6: 107 000 / 100 000 / 600 000 / 0. 6 rows, nothing thrown |
| E7 | Loan C with fee 5 000, holiday `2030-01-20..2030-02-20 full` | H9's rows (14 rows) |
| E8 | Loan AC(12 %, 2), balance 100 000, holiday `2030-01-01..2030-01-31 principal`; then with `"keep-end"` | H7's rows (3 rows); H8's rows (2 rows) |
| E9 | Loan AC(0 %, 3), balance 1 200, holiday `2030-01-01..2030-01-31 full`, extras `[2030-01-15: 600]` | H15's rows (4 rows) |
| E10 | Loan C with `payment_day` 31, holiday `2030-02-28..2030-02-28 principal`, extras `[2030-04-30: 300 000]`, `"keep-payment"` | row 1: 112 000 / 100 000 / 0 / 1 100 000. Row 2 (holiday principal): 11 000 / 0 / 0 / 1 100 000. Row 3: 111 000 / 100 000 / 0 / 1 000 000. Row 4: 110 000 / 100 000 / 300 000 / 600 000. Rows 5–10: principal 100 000, interest 6 000 … 1 000. 10 rows |
| E11 | Loan F, holiday `2030-01-20..2030-03-20 principal` | `termMonths` 12; 15 rows. Rows 1–3 holiday, interest 4 000 each. Rows 4–15 principal 100 000, interest 4 000, 3 667, 3 333, 3 000, 3 333, 2 917, 2 500, 2 083, 1 667, 1 250, 833, 417. Steps `{1, p1, -}`, `{8, p2, -}`, `{14, p2, { reason: "no-period" }}` |
| E12 | Loan F with prefix `example.step_rate` and `term_months` 4, holiday `2030-01-20..2030-06-20 principal` | `termMonths` 4; 10 rows. Rows 1–6 holiday, interest 4 000 each. Rows 7–10 principal 300 000, interest 4 000, 4 500, 3 000, 1 500. Steps `{1, sp1, -}`, `{5, sp1, { reason: "unknown-value", factId: "example.step_rate.p2" }}`, `{8, sp3, -}` |
| E13 | Loan Q with config rate 12 %, balance 1 000 000, as of 2030-05-31, holiday `2030-07-01..2030-07-31 full`, extras `[2030-07-01: 100 000]` | row 1 (2030-06-15): 250 000 / 240 000 / 0 / 760 000. Row 2 (holiday full): payment 0, capitalised 7 600, extra 100 000, balanceAfter 667 600. Row 3: interest 6 676, principal 243 324, balanceAfter 424 276. Row 4: interest 4 243, principal 245 757, balanceAfter 178 519. Row 5: interest 1 785, principal 178 519, payment 180 304, balanceAfter 0. Fee 5 000 on all 5 rows. The same under all four option pairs |

Past holidays. Loan CH: Loan C with holiday `2030-03-01..2030-05-31 principal`. Started on 2030-01-10, its
schedule has 15 rows: 1–2 regular, 3–5 holiday, 6–15 regular.

| # | Call | Expected under `"extend"` | Expected under `"keep-end"` |
|---|---|---|---|
| E14 | Loan CH, balance 1 000 000, as of 2030-06-01 | 10 rows; principal 100 000 each; interest 10 000, 9 000, …, 1 000 | 7 rows; principal 142 858, then 142 857 six times; row 1 interest 10 000, payment 152 858 |
| E15 | Loan CH, balance 1 000 000, as of 2030-04-10 (inside the holiday) | `termMonths` 10; rows 1–2 holiday, interest 10 000 each; rows 3–12 principal 100 000, interest 10 000 … 1 000. 12 rows | `termMonths` 9; rows 1–2 as under `"extend"`; rows 3–9 principal 142 858, then 142 857 six times. 9 rows |
| E16 | Loan CH, balance 300 000, as of 2031-01-10 | 3 rows; principal 100 000 each; interest 3 000, 2 000, 1 000 | `term-ended` |

Table P: `scheduleInputFromConfig` for Loan CH, balance 100 000.

| # | `asOf` | Payment days passed | Of these inside the holiday | Remaining, `"extend"` | Remaining, `"keep-end"` |
|---|---|---|---|---|---|
| P1 | 2030-01-10 | 0 | 0 | 12 | 12 |
| P2 | 2030-03-19 | 2 | 0 | 10 | 10 |
| P3 | 2030-03-20 | 3 | 1 | 10 | 9 |
| P4 | 2030-05-20 | 5 | 3 | 10 | 7 |
| P5 | 2030-06-20 | 6 | 3 | 9 | 6 |
| P6 | 2030-12-20 | 12 | 3 | 3 | 0: `term-ended` |
| P7 | 2031-03-19 | 14 | 3 | 1 | 0: `term-ended` |
| P8 | 2031-03-20 | 15 | 3 | 0: `term-ended` | 0: `term-ended` |

| # | Call | Expected |
|---|---|---|
| E17 | Loan C with `max_schedule_rows` 12 and holiday `2030-03-01..2030-03-31 principal`; then with `max_schedule_rows` 13. E13 with `max_schedule_rows` 4 | `invalid-terms` `termMonths`; `ok` with 13 rows; `payment-too-low` |
| E18 | Loan C with `max_schedule_rows` 1 000 000 000, holiday `2031-01-01..9999-12-31 full` and extras `[9999-12-31: 100 000]` | Loan C's rows without entries (12 rows), within the default test timeout |

Monthly balances (T127). Loan C is as above (serial, 12 %, 12 months from 2030-01-01, payment day 20, 100 000 a month
from a balance of 1 200 000), here with id `loan-c` and `balance_tolerance_ore` 5 000. Loan C31 is Loan C with
`payment_day` 31. Every other loan has the default tolerance 0. A stored document or a balance is written `day: balance`; a withdrawal is `day: null`.

`createLoanBalance` for Loan C, `today` 2030-02-10:

| # | `day`, `balance` | Expected |
|---|---|---|
| MN1 | 2030-01-31, 1 100 000 | `{ version: 1, loanId: "loan-c", day: "2030-01-31", balance: 1100000 }` |
| MN2 | 2030-02-10 (today), 0 | the document with `balance` 0 |
| MN3 | 2030-01-31, null | the document with `balance` null |
| MN4 | 2029-12-15 (before `start_date`), 1 200 000 | the document |
| MN5 | 2030-01-31, −1; 0.5 (cast); −0 (cast); `"1100000"` (cast); `undefined` (cast) | each: `invalid-input` `balance` |
| MN6 | `"2030-02-30"`; `"2030-1-31"`; `""`, each with 1 100 000 | each: `invalid-input` `day` |
| MN7 | 2030-02-11, 1 100 000; the same day with null | each: `day-in-future` |
| MN8 | `"2030-02-30"`, −1 | `invalid-input` `balance` |
| MN9 | 2030-02-11, −1 | `invalid-input` `balance` |

`readLoanBalances` for Loan C, documents in the order in which they were added:

| # | Documents | Expected |
|---|---|---|
| MR1 | none | `[]` |
| MR2 | 2030-01-31: 1 100 000; 2030-02-28: 1 000 000 | both, in this order |
| MR3 | 2030-01-31: 110 000; 2030-01-31: 1 100 000 (the first one was wrong) | 2030-01-31: 1 100 000 |
| MR4 | 2030-02-28: 1 000 000; 2030-01-31: 1 100 000; 2030-02-10: 1 100 000 | 2030-01-31, 2030-02-10 and 2030-02-28 |
| MR5 | 2030-01-31: 1 100 000; 2030-02-05: 1 000 000; 2030-02-05: null; 2030-02-28: 1 000 000 | 2030-01-31 and 2030-02-28 |
| MR6 | 2030-01-31: 1 100 000; 2030-01-31: null; 2030-01-31: 1 090 000; 2030-03-31: null | 2030-01-31: 1 090 000 |
| MR7 | One of these, followed by a valid 2030-01-31: 1 100 000. Not an object: null, `[]`, `"x"`. Otherwise the document of MN1 with one change: `version` 2; no `version`; no `balance`; an extra key `rate`; `loanId` `"loan-x"`; `day` `"2030-02-30"`; `balance` −1, 0.5 or `"1100000"` | each: `stored-invalid` |

`latestLoanBalance` for the balances 2030-01-31: 1 100 000 and 2030-02-28: 1 000 000:

| # | `day` | Expected |
|---|---|---|
| ML1 | 2030-03-15 | 2030-02-28: 1 000 000 |
| ML2 | 2030-02-28 | 2030-02-28: 1 000 000 |
| ML3 | 2030-02-27 | 2030-01-31: 1 100 000 |
| ML4 | 2030-01-30; and any day with no balances | null |

`yearEndLoanBalance` for Loan C, year 2030:

| # | Balances | Expected |
|---|---|---|
| MY1 | 2030-11-30: 200 000; 2030-12-31: 100 000 | 2030-12-31 |
| MY2 | 2030-12-20: 100 000 (on the payment day) | 2030-12-20 |
| MY3 | 2030-12-19: 200 000 | null (the payment of 2030-12-20 is not in it) |
| MY4 | 2030-11-30: 200 000; 2031-01-05: 100 000 | null |
| MY5 | 2030-06-30: 0 | 2030-06-30: 0 (paid off) |
| MY6 | 2030-12-22: 100 000, with an extra dated 2030-12-28; then with the extra dated 2030-12-22; then 2031-01-02 | null; 2030-12-22; 2030-12-22 |
| MY7 | Loan C31: 2030-12-30: 200 000; then 2030-12-31: 100 000 | null; 2030-12-31 |
| MY8 | none | null |

`compareLoanBalances`. Each row has two balances, `from` and `b`, and shows the second element of the result. Index FY.
Loan C unless stated; its `rateSteps` are `[]` for `rows` 0, else the one step with the config rate. "Then" and ";" in
the column `b` start another call with the same `from`. Where a row does not state `difference` or `large`, they follow
from comparison rule 6.

| # | Loan, `from` | `b` | Expected |
|---|---|---|---|
| MC1 | 2030-01-10: 1 200 000 | 2030-01-31: 1 100 000 (payment day between) | `rows` 1, `expected` 1 100 000, `difference` 0, not large |
| MC2 | as MC1 | 2030-01-20: 1 100 000 (on the payment day) | `rows` 1, `expected` 1 100 000, `difference` 0 |
| MC3 | as MC1 | 2030-01-19: 1 200 000 (the day before) | `rows` 0, `expected` 1 200 000, `difference` 0, `rateSteps` `[]` |
| MC4 | 2030-01-20: 1 100 000 (`from` on the payment day) | 2030-02-19: 1 100 000; then 2030-02-20: 1 000 000 | `rows` 0, `expected` 1 100 000; `rows` 1, `expected` 1 000 000 |
| MC5 | Loan C31, 2030-01-31: 1 100 000 | 2030-02-27: 1 100 000; then 2030-02-28: 1 000 000 (shorter month) | `rows` 0, `expected` 1 100 000; `rows` 1, `expected` 1 000 000 |
| MC6 | as MC5 | 2030-04-29: 900 000; then 2030-04-30: 800 000 | `rows` 2, `expected` 900 000; `rows` 3, `expected` 800 000 |
| MC7 | as MC1 | 2030-04-25: 815 000 (several months) | `rows` 4, `expected` 800 000, `difference` 15 000, large |
| MC8 | 2029-06-15: 1 200 000 (before the first payment) | 2029-12-31: 1 200 000 | `rows` 0, `expected` 1 200 000, `difference` 0 |
| MC9 | Loan Q with config rate 12 %, 2030-05-31: 1 000 000 | 2030-07-15: 517 600 | `rows` 2, `expected` 517 600 (interest 10 000 and 7 600; the fee has no effect), `difference` 0 |
| MC10 | V10's loan, 2030-05-31: 1 000 000 | 2030-07-31: 506 000; then 2030-08-15: 257 952 | `rows` 2, `expected` 505 844, `difference` 156, steps `{1, p1, -}`; `rows` 3, `expected` 257 952, steps `{1, p1, -}`, `{3, p2, -}` |
| MC11 | Loan G, 2030-06-15: 1 200 000 | 2031-02-28: 400 000 | `rows` 8, `expected` 400 000, steps `{1, p1, -}`, `{2, p2, -}`, `{8, p2, { reason: "no-period" }}` |
| MC12 | Loan C with holiday `2030-02-01..2030-02-28 full`, 2030-01-31: 1 100 000 | 2030-02-28: 1 100 000 | `rows` 1, `expected` 1 111 000 (interest added), `difference` −11 000 |
| MC13 | as MC12 with kind `principal` | as MC12 | `rows` 1, `expected` 1 100 000, `difference` 0 |

Loan CX is Loan C with extras `[2030-03-25: 200 000]`.

| # | Loan, `from` | `b` | Expected |
|---|---|---|---|
| MC14 | Loan CX, 2030-02-28: 1 000 000 | 2030-03-24: 900 000 (before the extra) | `rows` 1, `expected` 900 000 |
| MC15 | as MC14 | 2030-03-25; 2030-03-31; 2030-04-19: each 700 000 | each: `rows` 1, `expected` 700 000 (a late extra) |
| MC16 | as MC14 | 2030-04-20: 600 000 | `rows` 2, `expected` 600 000 (the extra is on row 2) |
| MC17 | Loan CX, 2030-03-31: 700 000 | 2030-04-20: 622 222 | `rows` 1, `expected` 622 222 (700 000 over 9 months; the extra is not counted again) |
| MC18 | Loan C with extras `[2030-03-20: 200 000]` (on the payment day), 2030-02-28: 1 000 000 | 2030-03-20: 700 000 | `rows` 1, `expected` 700 000 |
| MC19 | Loan C with extras `[2030-03-25: 5 000 000]`, 2030-02-28: 1 000 000 | 2030-03-31: 0 | `rows` 1, `expected` 0, `difference` 0 |

First, no forecast, ended and tolerance:

| # | Loan and balances | Expected |
|---|---|---|
| MC20 | Loan C, one balance 2030-01-10: 1 200 000; then no balances | one element `{ kind: "first", balance }`; `[]` |
| MC21 | Loan F with prefix `example.missing`, 2030-01-10: 1 200 000; 2030-01-31: 1 100 000 | `first`; `no-forecast` with error `rate-unavailable`, `unknown-series`, `prefix` `example.missing` |
| MC22 | Loan F, 2029-12-31: 1 200 000; 2030-01-10: 1 200 000; 2030-01-31: 1 100 000 | `first`; `no-forecast` with `rate-unavailable` `no-period`; `compared`, `rows` 1, `expected` 1 100 000 |
| MC23 | Loan C, 2030-12-20: 100 000; 2031-01-31: 100 000 | second element `no-forecast` with `term-ended` |
| MC24 | Loan C, 2030-11-25: 100 000; 2031-01-31: 3 000 (the term ends in between) | `compared`, `rows` 1, `expected` 0, `difference` 3 000, not large |
| MC25 | Loan F with prefix `example.missing`, 2030-06-30: 0; 2030-07-31: 0; 2030-08-31: 50 000 | `first`; `compared`, `rows` 0, `expected` 0, `difference` 0, `rateSteps` `[]`; `compared`, `expected` 0, `difference` 50 000, large |
| MC26 | Loan Q with config rate 12 %, 2030-05-31: 100 000 000; 2030-06-30: 100 000 000 | second element `no-forecast` with `payment-too-low` |
| MC27 | Loan C, 2030-01-10: 1 200 000, then on 2030-04-25: 805 000; 795 000; 805 001; 794 999 | `expected` 800 000; `difference` 5 000 and −5 000 are not large; 5 001 and −5 001 are large |
| MC28 | Loan C with `balance_tolerance_ore` 0, 2030-01-10: 1 200 000, then on 2030-01-31: 1 100 000; 1 100 001 | `difference` 0 is not large; 1 is large |

Payment detection (T129). The account numbers are invented, and their check digits are wrong. Loan LA is Loan C with id `loan-a` and
detection `{ from_account: "acc-001", payee_account: "0000.00.00001", kid: "000 111" }`. Loan LB is the same with id `loan-b` and kid
`"000222"`. Loan LN is Loan C with id `loan-n` and detection `{ from_account: "acc-001", payee_name_contains: "Example  Lender" }`.

Record R: `accountId` `acc-001`, `id` `r1`, `booked`, 2030-01-20, amount −112 000, description `"KID 000111"`, `fields`
`{ creditor_account: "NO0000000000001", creditor_name: null, debtor_account: null, debtor_name: null }`. Each row changes only
what it names. "Payment of X" is one element in `payments` with `kind` `payment`, `day` and `dueDay` 2030-01-20 and `amount` 112 000, and nothing in
`unclear`. "Neither" is two empty lists.

`findLoanPayments`, loans LA and LB unless stated:

| # | Record | Expected |
|---|---|---|
| PF1 | R | payment of `loan-a` (LB fits in part, which has no effect) |
| PF2 | `creditor_account` `"00000000001"`; `"0000 00 00001"`; `"no00 0000 0000 001"`; then R with LA's `payee_account` `"NO00 0000 0000 001"` in the config | each: payment of `loan-a` |
| PF3 | `creditor_account` `"0000.00.00002"` | neither |
| PF4 | description `"kid:000111."`; `"Loan 000111 January"`; `"9000111 000111"` (alone at the second place) | each: payment of `loan-a` |
| PF5 | loan LN; name in `creditor_name` with description `""`: `"EXAMPLE LENDER AS"`; `"Another shop"`. Then `creditor_name` null with description `"to example   LENDER"`; `"GROCERY 1"`. Then `creditor_name` `"Another shop"` with description `"Example Lender"` | payment of `loan-n`; neither; payment of `loan-n`; neither; neither |
| PF6 | `fields` `{}` and description `"GROCERY 1"`; then loan LN with `payee_name_contains` `"L\u00c5N"` and `creditor_name` `"la\u030an 1"` | neither; payment of `loan-n` |
| PF7 | description `"9000111"`; `"0001112"`; `"000 111"`; `""`; then R with LA's `kid` `" "` | each: unclear, candidates `loan-a` and `loan-b`, each with `notFound` `["kid"]` |
| PF8 | `creditor_account` null; then `fields` `{}` | each: unclear, candidate `loan-a` with `notFound` `["payee_account"]` |
| PF9 | R, with LB's `kid` also `"000111"` | unclear, candidates `loan-a` and `loan-b`, each with `notFound` `[]` |
| PF10 | amount 112 000, `creditor_account` null and `debtor_account` `"00000000001"`; then amount 112 000 with R's fields | one element of `loan-a` with `kind` `return` and `amount` 112 000; unclear with `kind` `return`, candidate `loan-a` with `notFound` `["payee_account"]` |
| PF11 | `status` `pending` with `bookingDate` null; `status` `vanished`; amount 0; `accountId` `acc-002` | each: neither |
| PF12 | three records like R: `r2` and `r1` on 2030-01-20, `r3` on 2030-01-15; then no records; then no loans | payments in the order `r3`, `r1`, `r2`; neither; neither |

Due days. Loan C31 and Loan Q are as above; Loan Q has payment day 15 and maps to a `payment`.

| # | Loan | `day` | `dueDay` |
|---|---|---|---|
| PD1 | C | 2030-01-20; 2030-02-04 | 2030-01-20 (0 and 15 days; the next is 16 days away) |
| PD2 | C | 2030-02-05 | 2030-02-20 (15 days; the one before is 16 days away) |
| PD3 | C | 2030-03-06; 2030-03-07 | 2030-02-20 (14 days to both, the earlier one); 2030-03-20 |
| PD4 | C31 | 2030-03-01; 2030-03-15; 2030-03-16 | 2030-02-28; 2030-02-28; 2030-03-31 |
| PD5 | C | 2029-12-01 | 2030-01-20 (the first payment) |
| PD6 | Q | 2029-12-20 | 2029-12-15 |
| PD7 | C with `start_date` 9999-12-25 | 9999-12-28 | none: the record is in neither list |

`divideLoanPayments`. A balance is written `day: balance`, a payment `day: amount`, and a result `fee / interest / principal → balanceAfter`.
Loan C (12 %, so 1 % a month, no fee) unless stated. Q12 is Loan Q with config rate 12 % and its fee of 5 000. Index FY.

| # | Loan, balances | Payments | Expected |
|---|---|---|---|
| PS1 | 2030-01-10: 1 200 000 | 2030-01-20: 112 000; 2030-02-20: 111 000 | 0 / 12 000 / 100 000 → 1 100 000; 0 / 11 000 / 100 000 → 1 000 000 |
| PS2 | 2030-01-21: 1 200 000 | 2030-01-22: 112 000 (late, after the balance); 2030-02-20: 111 000 | as PS1 |
| PS3 | 2030-01-31: 1 100 000; 2030-02-19: 1 000 000 | 2030-02-18: 111 000 (early); 2030-03-20: 110 000 | 0 / 11 000 / 100 000 → 1 000 000; 0 / 10 000 / 100 000 → 900 000 (the period of 2030-02-20 is already paid) |
| PS4 | 2030-01-10: 1 200 000; 2030-01-20: 1 100 000 | 2030-01-20: 112 000 (on the day of a balance); 2030-01-28: 50 000 (extra); 2030-02-20: 110 500 | `from` 2030-01-10: 0 / 12 000 / 100 000 → 1 100 000; `from` 2030-01-20: 0 / 0 / 50 000 → 1 050 000; 0 / 10 500 / 100 000 → 950 000 |
| PS5 | 2030-01-10: 1 200 000 | 2030-01-12: 8 000; 2030-01-20: 104 000; 2030-01-31: 50 000 (one period) | 0 / 8 000 / 0 → 1 200 000; 0 / 4 000 / 100 000 → 1 100 000; 0 / 0 / 50 000 → 1 050 000 |
| PS6 | 2030-01-31: 1 100 000 | 2030-03-20: 122 000 (none in February) | 0 / 22 000 / 100 000 → 1 000 000 |
| PS7 | Q12, 2030-05-31: 1 000 000 | 2030-06-15: 255 000; 2030-07-15: 255 000 | 5 000 / 10 000 / 240 000 → 760 000; 5 000 / 7 600 / 242 400 → 517 600 (as MC9) |
| PS8 | Q12, 2030-05-31: 1 000 000 | 2030-06-15: 3 000; 2030-06-20: 9 000; 2030-07-15: 255 000 | 3 000 / 0 / 0 → 1 000 000; 2 000 / 7 000 / 0 → 1 000 000; 5 000 / 13 000 / 237 000 → 763 000 |
| PS9 | V10's loan, 2030-05-31: 1 000 000 | 2030-06-15, 2030-07-15 and 2030-08-15: each 255 000 | 5 000 / 3 333 / 246 667 → 753 333; 5 000 / 2 511 / 247 489 → 505 844; 5 000 / 2 108 / 247 892 → 257 952 (5 % from the third) |
| PS10 | Loan C with holiday `2030-02-01..2030-02-28 full`, 2030-01-31: 1 100 000 | 2030-03-20: 111 110 | 0 / 11 110 / 100 000 → 1 011 000 (11 000 was added to the balance) |
| PS11 | as PS10 with kind `principal` | 2030-02-20: 11 000 | 0 / 11 000 / 0 → 1 100 000 |
| PS12 | 2030-01-20: 1 100 000 | 2030-01-20: 112 000; 2030-02-20: 111 000 | `no-balance`; 0 / 11 000 / 100 000 → 1 000 000 |
| PS13 | Loan F, 2029-12-31: 1 200 000; 2030-02-25: 1 000 000 | 2030-01-20: 104 000; 2030-02-20: 104 000; 2030-03-20: 103 333 | `no-rate`; `no-rate`; 0 / 3 333 / 100 000 → 900 000 |
| PS14 | Loan G, 2030-12-31: 700 000 | 2031-01-20: 102 917; 2031-02-20: 102 500 | 0 / 2 917 / 100 000 → 600 000; `no-rate` (no period covers 2031-01-21) |
| PS15 | 2030-01-10: 1 200 000; 2030-02-28: 1 088 000 | 2030-01-20: 112 000; 2030-01-25: return of 112 000; 2030-02-20: 111 000; 2030-03-20: 110 880 | 0 / 12 000 / 100 000 → 1 100 000; `return`; `after-return`; 0 / 10 880 / 100 000 → 988 000 |
| PS16 | 2030-11-25: 100 000 | 2030-12-20: 101 000; 2031-01-20: 5 000 | 0 / 1 000 / 100 000 → 0; `above-balance` |
| PS17 | 2030-11-25: 100 000 | 2030-12-20: 101 001 | `above-balance` |
| PS18 | as PS10 with a fee of 5 000 | 2030-02-20: 5 000 (only the fee); 2030-03-20: 117 110 | 5 000 / 0 / 0 → 1 111 000; 5 000 / 11 110 / 101 000 → 1 010 000 (as the forecast) |
| PS19 | as PS18 with extras `[2030-02-20: 50 000]` | 2030-02-20: 55 000; 2030-03-20: 112 065 | 5 000 / 0 / 50 000 → 1 061 000; 5 000 / 10 610 / 96 455 → 964 545 (as the forecast) |
| PS20 | as PS14 | 2031-01-20: 102 917; 2031-02-18: return of 102 917; 2031-02-20: 102 500. Then 2031-01-20: 102 917; 2031-02-20: 102 500; 2031-02-25: return of 102 500; 2031-03-20: 102 083 | 0 / 2 917 / 100 000 → 600 000; `return`; `after-return`. Then 0 / 2 917 / 100 000 → 600 000; `no-rate`; `return`; `no-rate` |

`missingLoanPayments` for Loan C, with payments on 2030-01-20 and 2030-03-22, no balances and `days` 2030-01-01 to 2030-04-30
unless stated. The due day is 2030-02-20 for the days 2030-02-05 to 2030-03-06, and 2030-04-20 for those from 2030-04-05 to 2030-05-05.

| # | Change | Expected |
|---|---|---|
| PM1 | none | 2030-02-20 (April is not over yet) |
| PM2 | `days.to` 2030-03-05; then 2030-03-06 | none; 2030-02-20 |
| PM3 | `days.from` 2030-02-06; then 2030-02-05 | none; 2030-02-20 |
| PM4 | holiday `2030-02-01..2030-02-28 full`; then kind `principal` | none; 2030-02-20 |
| PM5 | no payments, balance 2030-02-10: 0 | 2030-01-20 |
| PM6 | also a return on 2030-02-20 | 2030-02-20 |
| PM7 | no payments, `days.to` 2030-05-05 | 2030-01-20, 2030-02-20, 2030-03-20, 2030-04-20 |
| PM8 | no payments, `days` 2030-01-20 to 2030-02-04; then from 2030-01-21 | 2030-01-20 (the first payment); none |
| PM9 | a payment on 2030-02-10 instead of the one on 2030-01-20 | 2030-01-20 |

`totalLoanPayments`:

| # | Divisions, `unclear`, `days` | Expected |
|---|---|---|
| PT1 | PS15; none; the year 2030 | `paid` 333 880, `fee` 0, `interest` 22 880, `principal` 200 000, `undivided` 111 000, `returned` 112 000, `unclear` 0 |
| PT2 | PS7; none; 2030-06-01 to 2030-07-15 (between two balances) | `paid` 510 000, `fee` 10 000, `interest` 17 600, `principal` 482 400, the others 0 |
| PT3 | PS1; none; 2030-01-20 to 2030-02-19; then 2030-01-21 to 2030-02-20 | `paid` 112 000 and `interest` 12 000; `paid` 111 000 and `interest` 11 000 |
| PT4 | PS1; three records: one in the year with candidates `loan-c` and `loan-b`, one in the year with candidate `loan-b`, one on 2031-01-01 with candidate `loan-c`; the year 2030 | `unclear` 1, `paid` 223 000 |
| PT5 | none; none; the year 2030 | every amount and `unclear` 0 |
| PT6 | PS1, and the same two divisions with `loanId` `loan-b` in `payment` and `from`; none; the year 2030 | as PS1 alone: `paid` 223 000, `interest` 23 000, `principal` 200 000, the others 0 |

Year-end check (T153). **Loan Y** is Loan C with id `loan-y`, `principal_ore` 2 400 000 and `term_months` 24, so each planned payment has 100 000 principal. Its rate is 12 %, 1 % a month.
Its balances are 2030-01-10: 2 400 000, 2030-07-31: 1 700 000 and 2030-12-31: 1 200 000. Its payments are on the 20th of each month of 2030: 124 000, 123 000, 122 000 and so on, down to 113 000
in December. The interest in them is 24 000, 23 000, …, 13 000, together 222 000. `unclear` is empty, `days` is 2030-01-01 to 2031-01-04, and `year` is 2030. The day 2031-01-04 is the last one whose due day is 2030-12-20.
Each row changes only what it names. A figure pair is written `debt / interest`, with `-` for null. "Gaps none" means `[]`.

Comparison:

| # | Loans, figures | Expected |
|---|---|---|
| YE1 | Loan Y; 1 200 000 / 222 000 | the object below: both differences 0 |
| YE2 | Loan Y; 1 195 000 / 225 000 | debt `difference` 5 000; interest `difference` −3 000 |
| YE3 | Loan Y; 1 200 000 / -; then - / 222 000 | debt 0, and interest `estimate` 222 000 with `figure` and `difference` null; then debt `total` 1 200 000 with `figure` and `difference` null, and interest 0 |
| YE4 | Loan Y; - / -; then 0 / 0 | both sums as in YE1, every `figure` and `difference` null; then differences 1 200 000 and 222 000 |
| YE5 | Loan Y; −1 / 0; 0 / −1; −1 / −1; 0.5 / 0; 0 / NaN | `invalid-input` with `debt`; `interest`; `debt`; `debt`; `interest` |

```ts
// YE1, the value of the `ok` result
{
  year: 2030,
  amountsOf: "whole-loans",
  debt: {
    loans: [{ kind: "entered", loanId: "loan-y",
              balance: { loanId: "loan-y", day: "2030-12-31", balance: 1200000 }, recordsAfter: 0 }],
    total: 1200000, figure: 1200000, difference: 0,
  },
  interest: {
    loans: [{ kind: "estimated", loanId: "loan-y", interest: 222000, fee: 0, gaps: [],
              rates: [{ source: "config", annualRate: parsePercent("12") }] }],
    estimate: 222000, complete: true, figure: 222000, difference: 0,
  },
}
```

Several loans. Loan C has id `loan-c`, balances 2030-01-10: 1 200 000 and 2030-12-31: 3 000, and payments on the 20th of each month of 2030: 112 000, 111 000, …, 101 000 (interest 12 000, …, 1 000, together 78 000).

| # | Loans, figures | Expected |
|---|---|---|
| YE6 | Loan Y and Loan C; 1 203 000 / 300 000; then the same in the other order | `total` 1 203 000, `estimate` 300 000, both differences 0, `complete` true; the lists in the order of `loans` |
| YE7 | as YE6, Loan C with payments `unknown` `not-readable`; then as YE6, Loan C without the balance of 2030-12-31 | debt as in YE6 with `recordsAfter` null for `loan-c`; `estimate` and its `difference` null, `complete` false, the element of `loan-y` as in YE1. Then `loan-c` is `unknown` `payment-after` with `newest` 2030-01-10; `total` and its `difference` null; interest as in YE6 |

Debt of Loan Y (the divisions are made again from the changed balances):

| # | Balances | Expected element |
|---|---|---|
| YE8 | none; then only 2031-01-02: 1 200 000 | each: `unknown`, `no-balance` |
| YE9 | the last one on 2030-12-19: 1 300 000 | `unknown`, `payment-after`, `newest` that balance |
| YE10 | the last one on 2030-12-20: 1 200 000; the December payment is on 2030-12-22 | `entered` with that balance, `recordsAfter` 1 |
| YE11 | the last one on 2030-12-20: 1 200 000; also a return of 5 000 on 2030-12-28, and unclear records with the candidate `loan-y` on 2030-12-31 and 2031-01-01 | `entered`, `recordsAfter` 2 |

Gaps of Loan Y, interest figure 222 000:

| # | Change | `interest` | Gaps | `difference` |
|---|---|---|---|---|
| YE12 | no payment in June (July then has 38 000 interest) | 223 000 | `missing` [2030-06-20] | 1 000 |
| YE13 | as YE12, and unclear records with the candidate `loan-y` on 2030-06-20 and 2029-12-31 | 223 000 | `missing` [2030-06-20]; `unclear` 1 | 1 000 |
| YE14 | without the balance of 2030-01-10 | 75 000 | `undivided` 847 000 | −147 000 |
| YE15 | also a return of 113 000 on 2030-12-28 | 222 000 | `returned` 113 000 | 0 |
| YE16 | YE13, YE14 and YE15 together, with `days` from 2030-01-02 | 75 000 | `not-covered`; `missing` [2030-06-20]; `unclear` 1; `undivided` 728 000; `returned` 113 000 | −147 000 |

Needed days. In YE21 and YE22 the year is 2031, and Loan Y has only the balances 2030-11-30: 100 000 and 2031-01-31: 0. Its needed days are 2030-12-06 to 2032-01-04, because the due day of 2030-12-06 is
2030-12-20 and that of the day before is 2030-11-20.

| # | Change | Expected |
|---|---|---|
| YE17 | `days.to` 2031-01-03; then `days.from` 2030-01-02; then `days` null | each: `interest` 222 000 with one gap, `not-covered` with these `days` and `needed` 2030-01-01 to 2031-01-04 |
| YE18 | no payment in December, `days.to` 2031-01-03 | 209 000; `not-covered` only |
| YE19 | no payment in December, `days.to` 2031-01-04 | 209 000; `missing` [2030-12-20] only |
| YE20 | `days` 2029-06-01 to 2032-06-30 | as YE1, gaps none |
| YE21 | one payment, 2031-01-20: 102 000; `days` 2030-12-07 to 2032-01-04; then from 2030-12-06 | `interest` 2 000 (two months); `not-covered` only; then `missing` [2030-12-20] only |
| YE22 | payments 2030-12-20: 11 000 and 2031-01-20: 90 900; `days` 2030-12-06 to 2032-01-04 | `interest` 900, gaps none |

Unknown, and 0:

| # | Change | Expected |
|---|---|---|
| YE23 | payments `unknown` with `not-imported`; with `not-readable` | `unknown` with that reason; `estimate` null; the debt as in YE1 with `recordsAfter` null |
| YE24 | no payments | `unknown`, `no-estimate`, gaps `missing` with the 12 payment days of 2030 |
| YE25 | only the balance of 2030-12-31 | `unknown`, `no-estimate`, gaps `undivided` 1 422 000 |
| YE26 | only the balance 2029-12-31: 0, and no payments | `estimated`, `interest` 0, `fee` 0, gaps none, `rates` `[]`; debt 0 from the balance of 2029-12-31, `recordsAfter` 0 |

The day of the payment, the fee and the rates:

| # | Input | Expected |
|---|---|---|
| YE27 | Loan Y with the December payment on 2031-01-02 and the last balance 2030-12-31: 1 300 000; then the year 2031 with `days` 2030-01-01 to 2032-01-04 and also the balance 2031-01-10: 0 | 2030: `interest` 209 000, gaps none. 2031: `interest` 13 000, gaps none |
| YE28 | V10's loan with the payments of PS9 and the balances 2030-05-31: 1 000 000 and 2030-08-31: 0; `days` 2029-12-31 to 2031-01-01; then from 2030-01-01 | `interest` 7 952, `fee` 15 000, `rates` p1 (4 %, `V`) and p2 (5 %, `L`); gaps `missing` with the 15th of January to May. Then also `not-covered` with `needed` 2029-12-31 to 2031-01-01, and `missing` with February to May |

Planned payment days (T210, where these examples were W1 to W9 and Loan T was loan A). **Loan T**: serial, `principal_ore` 2 400 000, `term_months` 24, `start_date` 2029-01-01, `payment_day` 15, no fee, rate `"12"` from the config, so 1 % for
each month, `detection` with `from_account` `acc-001` and `payee_account` `"SYNTHETIC-PAYEE"`. All other options have their defaults. Loan Q and Loan F are as above; the rate of Loan F is 4 % to 2030-06-30 and then 5 % to 2030-12-31.

| # | Loan | `days` | Result |
|---|---|---|---|
| PL1 | Loan Q with `payment_day` 31 | 2030-01-15 to 2030-04-30 | 2030-01-31, 2030-02-28, 2030-03-31, 2030-04-30 |
| PL2 | Loan Q with `payment_day` 30 | 2028-02-01 to 2028-02-29 | 2028-02-29 |
| PL3 | Loan T | 2028-12-01 to 2029-02-15 | 2029-01-15, 2029-02-15 |
| PL4 | Loan T | 2030-12-01 to 2031-02-28 | 2030-12-15, 2031-01-15, 2031-02-15: also after the term |
| PL5 | Loan T with a `full` holiday 2030-07-01 to 2030-08-31 | 2030-07-01 to 2030-08-31 | 2030-07-15, 2030-08-15 |
| PL6 | Loan T | 2030-01-15 to 2030-01-15 | 2030-01-15 |
| PL7 | Loan T | 2030-01-16 to 2030-02-14 | `[]` |
| PL8 | Loan T with `start_date` 9999-12-20 | 9999-01-01 to 9999-12-31 | `[]` |
| PL9 | Loan F, schedule from 1 200 000 on 2030-01-01 | 2030-01-02 to 2030-12-31 | the 20th of each month; the step to 5 % is at row 8, the row after 2030-07-20 |

## Config options

Owner values live in the private instance config; the values below are synthetic. The instance-config
schema (`src/config`) already has `loans[].amortisation`, `rate`, `principal_ore`, `term_months`,
`monthly_payment_ore` and `fees_per_payment_ore`. T033 adds the two options below to the schema
(`src/config/SPEC.md` § Loan schedule options); `scheduleInputFromConfig` maps them to `LoanConventions`.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `loans[].interest_rounding` | `"half-away-from-zero"` \| `"half-even"` \| `"floor"` \| `"ceil"` \| `"toward-zero"` | `"half-away-from-zero"` | How this loan's monthly interest is rounded to whole øre; set it to match the lender's statements | `"floor"` |
| `loans[].max_schedule_rows` | integer ≥ 1 | `1200` | Longest schedule computed for this loan; a fixed payment that would take longer is reported as too low | `600` |

T034 adds no config option. It reads the existing `loans[].rate` (`src/config/SPEC.md`, `LoanRate`):
`{ "source": "config", "value": "4.5" }` is used as it is; `{ "source": "fact", "fact_prefix":
"example.loan_rate" }` names a dated series in `data/facts.json` whose facts have unit
`percent_per_year`, and the fact that covers the balance date is used. Which loan follows which series
is instance config; the public repository holds only synthetic prefixes.

T036 adds no config option.

T035 adds no config option. Later rates come only from the periods of the series named by
`rate.fact_prefix`; a loan with `{ "source": "config", ... }` keeps one rate. The timing rule (a new rate
from the first payment period that starts on or after `applies_from`) and the annuity rule (keep the
term, new payment) are fixed, not per loan (task decisions, labels in the task file).

T037 adds no config option. `afterExtra` and `afterHoliday` are per call: the caller chooses them for
each schedule, defaulting to `keep-term` and `extend` (`DEFAULT_SCHEDULE_PLAN`). Lenders differ, so the
config follow-up task is expected to add per-loan options with these names and defaults. Planned extras
and holidays would then be dated entries; an example with synthetic values:
`"after_extra_payment": "keep-payment"`, `"after_payment_holiday": "extend"`,
`"extra_payments": [{ "date": "2030-03-20", "amount_ore": 500000 }]`,
`"payment_holidays": [{ "from": "2030-06-01", "to": "2030-08-31", "kind": "principal" }]`. These are not
part of the schema until that task is specified.
*T038 (draft):* these four fields are specified with these names and defaults in `src/config/SPEC.md`
§ Dated extra payments and payment holidays, which also states how a date maps to a payment.

T040 adds no config option. `loanScheduleFromConfig` reads the four T038 fields (§ Dated plan in the
schedule from config):

| Name | Type | Default | Use in T040 | Example |
|---|---|---|---|---|
| `loans[].after_extra_payment` | `"keep-term"` \| `"keep-payment"` | `"keep-term"` | the plan's `afterExtra` | `"keep-payment"` |
| `loans[].after_payment_holiday` | `"extend"` \| `"keep-end"` | `"extend"` | the plan's `afterHoliday`; under `"extend"`, past holidays do not use up the term | `"extend"` |
| `loans[].extra_payments` | list of `{date, amount_ore}` | `[]` | the plan's `extras`; entries on or before the balance date are skipped | `[{ "date": "2030-03-20", "amount_ore": 500000 }]` |
| `loans[].payment_holidays` | list of `{from, to, kind}` | `[]` | the plan's `holidays`, and the count of remaining months; past holidays stay in the list | `[{ "from": "2030-06-01", "to": "2030-08-31", "kind": "principal" }]` |

T127 names one option, which T142 added (`src/config/SPEC.md` § Loan balance tolerance). T143 adds none. It is optional,
so an instance config without it still loads, and config fills in the default. It is per loan, because the difference
between monthly and daily interest grows with the balance. With the default 0, every difference is large until the
user of the app sets a value; the difference itself is always shown.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `loans[].balance_tolerance_ore` | Money ≥ 0 | `0` | The largest difference between an entered balance and the forecast that is not called large | `20000` |

`compareLoanBalances` also reads the options that `loanScheduleFromConfig` reads. `balance_entry` keeps its only value,
`"monthly_manual"`, and no function reads it.

T129 adds no config option. Payment detection reads the existing `loans[].detection` (`src/config/SPEC.md`, `LoanDetection`), which has
at least one of the three matchers, and the options for the balance, the rate, the fee, the payment day and the holidays:

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `loans[].detection.from_account` | account id | required | The account that the loan is paid from | `"acc-001"` |
| `loans[].detection.payee_account` | text | absent | The lender's account number, in either form | `"SYNTHETIC-PAYEE-ACCOUNT"` |
| `loans[].detection.kid` | text | absent | The payment reference of the loan, looked for in the bank's text | `"SYNTHETIC-KID"` |
| `loans[].detection.payee_name_contains` | text | absent | A part of the lender's name | `"EXAMPLE LENDER"` |

T153 adds no config option, and none for a lender or a share (§ One figure for several loans, § A shared loan). `checkLoanYear` reads the options that `yearEndLoanBalance`, `missingLoanPayments` and
`resolveLoanRate` read. The figures of the tax return are arguments, for example `{ debt: 1200000, interest: 222000 }`, and never config.

T212 adds no config option. `loanPaymentDays` reads `amortisation`, `monthly_payment_ore`, `start_date` and `payment_day` of the loan (§ Mapping rules).

## Out of scope

Amortisation (T012). The first two items are wanted later; each needs its own follow-up task
(rate changes within a schedule, formerly listed here, are specified by T035):
- Extra or one-off principal payments and payment holidays within a schedule. *T037:* specified by row
  number in § Extra payments and payment holidays; dated entries in config: T038 and T040.
- Dates on rows (due date from a start date and payment day) and daily interest by day count, e.g.
  actual/365 between payment dates. Both need core calendar dates (core § Dates, not specified yet);
  follow-up task after that.
- Rounding the payment up to whole kroner or another step; a lender's own payment formula (closed form
  rounded) when it differs from the smallest clearing payment by an øre.
- Variable fees, fees that change over time, and fees added to the balance.
- Interest-only periods, bullet loans and negative rates. (A `principal` payment holiday of T037 is an
  interest-only period by row number; interest-only loan terms and bullet loans stay out of scope.)
- Freezing returned schedules at runtime, and a memory or time cap for very long valid schedules (a
  caller that sets a large `maxRows` gets that many rows) (T017).
- Payment detection and the year-end check (their own SPEC sections and tasks).

Schedule input from config (T033):
- Reading the manual balance and its date from the store. (Wiring the mapping into a caller and
  resolving the rate, `rate.fact_prefix` or `rate.value`, moved to T034, § Schedule from config.)
- Building the schedule in the same call as the mapping; `scheduleInputFromConfig` stays a mapping only.
  (`loanScheduleFromConfig`, T034, builds the schedule and picks the function by `kind`.)
- Moving a payment day that falls on a weekend or holiday to a banking day, and payments that are late,
  skipped or extra. The count uses planned payment days only.
- Comparing the balance with `principal_ore`, or a fixed payment with the term.
- General date functions: the few month rules above stay internal to `src/loans` until core § Dates exists.

Schedule from config (T034):
- Planner, planner-web or any other caller using `loanScheduleFromConfig`, and loading the facts index
  (the caller passes it).
- Reading the manual balance and its date from the store (arguments here).
- (Rate changes within a schedule moved to T035, § Rate changes within a schedule.)
- A lender rate made of a published reference rate plus a margin, or a choice between several series.
- Flagging a fact whose `next_check` has passed: loans reads no clock; `pnpm facts:due` covers it.
- Refusing a fact because of its label; the label is passed through for the caller to show.
- Extra payments, payment holidays, row dates and day-count interest (follow-up tasks, see Amortisation;
  extras and holidays by row number: T037, used by `loanScheduleFromConfig` since T040).

Rate changes within a schedule (T035):
- Splitting one payment period between two rates (pro rata by days); each row uses one rate. Needs row
  dates and day-count interest (follow-up task, see Amortisation).
- Dates on the returned rows. Payment days are derived internally for the rate lookup only.
- Planned rate changes in config (a list of future rates per loan); later rates come only from facts.
- Rate changes for a config rate (`rate.value`).
- A per-loan choice of timing (rate on the payment day instead of the period start) or of the annuity
  rule (keep the payment and change the term). A fixed payment (`monthly_payment_ore`) is already kept.
- Notice periods for rate changes: the fact's `applies_from` is taken as the date the rate applies.
- Negative rates, and interest that exceeds a fixed payment (`payment-too-low`, no negative
  amortisation).
- Reference rate plus margin, extra payments and payment holidays (as above; the last two by row
  number: T037).

Required `rateSteps` (T036):
- Any change to how rows, rate changes or `rateSteps` are computed.
- Any other field of `LoanSchedule`, and the other T035 types.
- Removing the runtime checks that `rateSteps` is an array (kept by decision).
- Tests outside the R2 table and their comments, and changes to `tests/helpers/`.

Extra payments and payment holidays (T037):
- Dated extras and holidays in `loans[]` config, mapping dates to rows through payment days, and their
  use in `loanScheduleFromConfig` and `LoanSchedule` (specified later in T038 and T040).
- Per-loan `afterExtra` and `afterHoliday` options in config (T038).
- Interest that is deferred during a holiday and tracked apart from the balance (paid later, without
  interest on it). A `full` holiday always adds the interest to the balance.
- A fee waived or changed on holiday rows; fees stay as in T012.
- Extra payments that reduce interest only, or that are applied before the row's interest; an extra is
  always principal, paid after the row's regular payment.
- Rounding a recomputed payment to whole kroner; lender rules for the smallest extra amount; fees for an
  extra payment.
- Past extras and holidays: the manual balance already reflects them; a plan describes future rows only.
- Negative amortisation on regular rows of a fixed payment (`payment-too-low`, as in T035).

Dated plan in the schedule from config (T040):
- Reporting entries that were skipped, dropped or not reached, and returning the plan (decided against at
  the T040 interview).
- A config field for the payment kept after a past extra under `"keep-payment"` (§ Known limits).
- Checking that a past holiday was taken or a past extra was paid; the manual balance covers the past.
- Dates on the returned rows, and interest by day count between an extra's date and its payment day.
- Planner, planner-web or any other caller using the planned rows, and reading the balance from the store.
- Any change to the planned schedule functions (T037), the config schema (T038) or `rateSteps`.

Monthly balances (T127). Later pieces, in the order in which they must be built:
- Done in T128: Store: keep the entered loan balances. It adds a document and returns all documents of one loan
  in the order in which they were added; it has no call that deletes or replaces one.
- Done in T142: Config: tolerance for the difference between a loan's balance and its forecast
  (`loans[].balance_tolerance_ore`, § Config options).
- Done in T143: Loans: read, pick and compare the entered balances (the five functions, MB1 to MB12).
- Done in T144 (spec only): Loan command: enter and show loan balances (`src/loan-command/SPEC.md`, LC1 to LC12).
- The parts of that command, in the order of its § Out of scope: the function (T146), the entry file and the script (T150), and the
  chore that brings `docs/runbooks/monthly-loan-balances.md` in line with § What the runbook leaves open: done by T151.
- Loans: recognise loan payments in the stored records: specified by T129, built by T147 (§ Payment detection).
- Specified by T153, built by T165: Loans: year-end check against the pre-filled tax return (§ Year-end check). Its later pieces are in the list of T153 below.

Not planned:
- Deleting or rewriting a stored entry, and entries of a loan that is no longer in the config.
- Saying why a difference is large. A recognised payment (T129) can explain one, and never changes an entry.
- A forecast between two entries, for example for 31 December, and a balance from January for the year before.
- A rate, a note or the time of entry in a document, a reminder to enter a balance, and an alert for a large difference.
- Interest by day count, and interest that has run since the last payment.
- The planner's baseline from the entered balances (roadmap G9).

Payment detection (T129). Later pieces, in the order in which they must be built:
- Built by T147: Loans: find, divide and add up the payments on a loan (the four functions, LP1 to LP12).
- Specified by T152, built by T164: Loan command: show the payments, what is unclear and what is missing
  (`src/loan-command/SPEC.md` § Payments, LY1 to LY12). It reads the records as in § How the stored records reach these functions.
- Follow-up task: Enable Banking adapter: deliver the payment reference in a field of its own, and compare `kid` with it. Only
  if the aggregator has such a field (fact `enable_banking.api.transaction_payment_reference`) and a bank fills it.

The spec of the adapter `sb1` (`src/adapters/sb1/SPEC.md` § Parsing, T179) gives the other party's name and account under the field names that § Which records
are read uses.

Not planned:
- Any change to a record, to the budget in Actual, or to how transfers are matched, and finding loans that are not in the config.
- Letting the user of the app give an unclear record to a loan by hand. A stricter or simpler rule in the config settles it.
- Comparing amounts with the planned payment or with `extra_payments`, and an option for how late a payment may be.
- Payments on one loan from several accounts, or a rule that changed at some date.
- An alert for a missing payment.

Year-end check (T153). Later pieces, in the order in which they must be built:
- Built by T165: Loans: compare a year's debt and interest with the pre-filled tax return (the function `checkLoanYear`, YC1 to YC12).
- Specified by T166, built by T167: Loan command: ask for the figures of the tax return and show the year-end check (`src/loan-command/SPEC.md` § Year-end check, LR1 to LR12). The step in the runbook was done by T169.

Loan interest for the tax projection (T210, `src/loan-interest/SPEC.md`):
- Specified by T210, built by T212: Loans: the planned payment days in a range (`loanPaymentDays`, § Planned payment days, DL1 to DL6).
- The interest of an income year, and the reading of the stored data for it, are in that module. Its § Out of scope has the later tasks.

Not planned (planned payment days):
- A day on the rows of a schedule, and moving a payment day that falls on a weekend or holiday to a banking day.
- Leaving out the days after the term, in a holiday or after a balance of 0. The caller knows which of them it needs.

Not planned (year-end check):
- Storing the figures or the result, and reading the tax return from a file or from Skatteetaten. Filing or correcting a tax return.
- A config field for the lender, and the use of a share of a loan in this check. The field `loans[].own_interest_percent` (T207) is for the tax projection only. The check can use a share
  once the fact `tax.return.joint_loans` is known and the user of the app needs it.
- A limit above which a difference is called large, and saying which side is right or why they differ.
- Interest by period instead of by day of payment, as long as the fact `tax.return.loan_interest_basis` is unknown.
- A forecast of the debt on 31 December, and a balance from January for the year before.
- The tax effect of the interest and the projection of the year's tax (roadmap G11).

## Open questions

Amortisation (T012):
- Which rounding mode a given lender uses for monthly interest [?]: per-loan instance config
  (`loans[].interest_rounding`), found by comparing a statement with the schedule. Not a public fact.
- Whether lenders bill an annuity at the smallest clearing payment, or at the closed-form payment
  rounded (which can differ by 1 øre or more, with the difference absorbed in the last row) [U]. The
  forecast is checked against the manual balance, so a small drift is accepted.
- Whether lenders that accrue interest daily (e.g. fact `lanekassen.interest.daily_accrual` [L]) differ
  from the ÷ 12 basis by more than a planning tolerance [?]; answered by the day-count follow-up task.

Schedule input from config (T033):
- Whether a balance entered on a payment day already reflects that day's payment, for example when the
  payment is booked the next banking day [?]. The mapping assumes it does; the user can date the balance
  a day earlier.
- Whether a lender keeps the term or the instalment after an extra payment on a serial loan [?]. The
  mapping keeps the term, so the remaining instalments get smaller. (T037 makes this a per-call choice,
  `afterExtra`, default `keep-term`.)

Schedule from config (T034):
- Whether lenders that follow a published floating rate apply a new rate from the fact's
  `applies_from`, or from the first payment period that starts on or after it [?]. The rate is taken on
  the balance date; a new balance entry rebuilds the schedule, so a one-period lag is accepted.
  (T035 uses the first payment period that starts on or after it for rows 2 onwards; still [?].)
- How far a rate picked on the balance date differs from the rate in force over row 1's period when a
  new period starts between the two [U]; expected to be within a planning tolerance, checked against
  the next manual balance.

Rate changes within a schedule (T035):
- Whether lenders bill the whole period in which a rate changes at the old rate (as T035 does), or split
  it pro rata by days [?]. A split moves at most one period's interest difference; checked against the
  next manual balance.
- Whether lenders keep the term and change the payment of an annuity loan when the rate changes (as
  T035 does for a loan with a term), or keep the payment and change the term [?]. A loan configured with
  `monthly_payment_ore` keeps its payment.
- Whether a lender rounds a recomputed annuity payment the same way as a new loan's (smallest clearing
  payment in whole øre) [U]; the T012 open question on closed-form payments applies to each new payment.
- Whether a row's rate should come from the period start (T035) or from the rate in force on the
  balance date for row 1 too, when a period starts between the last payment and the balance date [U].
  Row 1 keeps T034's rate on the balance date.

Required `rateSteps` (T036):
- None open. Whether `Array.isArray(...)` on a required field trips
  `@typescript-eslint/no-unnecessary-condition` is expected not to (the rule checks conditions such as
  `?.`, `??` and `if`, not call arguments) [L]; R6 settles it in `pnpm check`. If it does, the tests
  phase stops and reports it rather than dropping the R4 checks.

Extra payments and payment holidays (T037):
- Whether lenders keep the term (lower payment) or the payment (shorter term) after an extra payment,
  and whether the borrower may choose [?]. Per-call option `afterExtra`, default `keep-term`, consistent
  with T035's rule for rate changes.
- Whether a payment holiday lengthens the loan or keeps its end date [?]. Per-call option `afterHoliday`,
  default `extend`.
- Whether lenders add interest to the balance during a full holiday (as T037 does) or defer it apart
  from the balance [?]. Deferral is out of scope.
- Whether lenders charge the per-payment fee on holiday rows [?]. T037 charges it on every row.
- Whether a lender recomputes the annuity payment from the next payment after an extra (as T037 does)
  or later, for example from the next interest adjustment [?]. A difference shows in the next manual
  balance.
- Whether an extra paid between two payment days is credited on the day it is paid, which saves
  interest for part of a period, or with the next payment [?]. T037 has no dates; an extra counts after
  its row's payment.

Dated plan in the schedule from config (T040):
- Whether a lender counts an agreed holiday month out of the term, as `"extend"` does for past and future
  holidays [?]. Per-loan option; the user of the app sets it to match the lender.
- Whether a page should warn about a dated entry that has no effect, for example a mistyped date [?]. Not
  reported today; a later task can add it when a page shows the schedule.
- How much the known limit for past extras under `"keep-payment"` moves the forecast in practice [?]. If it
  matters, a follow-up task adds a config field for the kept payment.

Monthly balances (T127), none of them blocking:
- Whether the balance that a lender shows includes the interest that has run since the last payment [?]. The comparison
  assumes that it does not. If a lender shows both, the user of the app enters the one without it; if it only shows
  the sum, the difference is up to about one month's interest.
- How large the difference between monthly and daily interest is for a given loan [?]. The user of the app sees it after
  a few months and sets the tolerance. Until then the default 0 calls every difference large.
- Whether a balance that a lender shows on the payment day already includes that payment [?] (as for T033).

Payment detection (T129), none of them blocking:
- Whether a bank delivers the KID of a payment, and where [?]. Detection looks for it in the description. If it is not there, a loan
  that also has `payee_account` or `payee_name_contains` gets unclear records with `notFound` `["kid"]`, and the user of the
  app can remove `kid` from the config. A loan with only `kid` gets no payments, and its payment days are reported as missing. The user
  finds out by a check with their own data, outside this repository.
- Whether the aggregator's API has a field for the payment reference (fact `enable_banking.api.transaction_payment_reference` [?]).
  While it is unknown, nothing changes: only the description is read.
- The form of a Norwegian IBAN (fact `payments.norway.iban_format` [?]); § How a matcher compares says what happens if it is otherwise.
- Which banks fill in the creditor's account and name for a payment [?]. A matcher without a value is not found, and never fits.
- In which order a lender takes fee, interest and principal from a payment that is too small, and whether unpaid interest bears
  interest [?]. The estimate takes the fee first and adds no interest; the next entered balance puts it right.
- Whether the year's interest in the pre-filled tax return follows the day of payment or the period that the interest is for [?]. The
  totals use the booking date, and so does the year-end check (§ The differences says how the other answer would show).

Year-end check (T153), none of them blocking. The first three are for `pnpm task facts <id>`:
- What the pre-filled tax return shows for a loan [?] (fact `tax.return.loan_figures`): one pair of figures for each lender or for each loan, whole kroner or øre, and whether the debt
  includes interest that has run and is not paid. That it shows both figures for each lender is [L] (`docs/research/public-summary.md` § 3).
- Whether its interest follows the day of payment or the period, and whether it holds fees and interest that was added to the debt [?] (fact `tax.return.loan_interest_basis`).
- How it divides a loan that two people share [?] (fact `tax.return.joint_loans`).
- How large a normal difference is after a full year [?]. The user of the app sees it, outside this repository. If a limit is wanted later, it is a config option.
- Whether the gap for days before the year is shown too often in the first year after an account was linked [U]. It is kept, because without it a month too much interest would look complete.

Planned payment days (T210): none open. They do not depend on how the tax counts interest.

Not yet assigned to a section:
- Day-count convention for daily interest accrual [L for one lender, ? otherwise].
- How to handle rate changes in the middle of a payment period [?]. (T035: the whole period uses the
  rate at its start; see the T035 open questions.)
