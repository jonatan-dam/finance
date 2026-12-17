# Loans: specification

Status: Amortisation approved at the T012 spec gate (PR #36) and implemented in T017 (PR #45);
T017 amendment (early row bound, thrown errors: A17, A18, X16–X18) approved and merged.
Schedule input from config (T033: `scheduleInputFromConfig`, M1–M14): draft, awaiting spec gate.
Schedule from config (T034: `resolveLoanRate`, `loanScheduleFromConfig`, N1–N11): draft, awaiting spec gate.
Payment detection and Year-end check: not specified.

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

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
full term remains.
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
   starts within the schedule.

#### Composition rules (`loanScheduleFromConfig`)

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

### Payment detection

TBD (spec phase)

### Year-end check

TBD (spec phase)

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
- [ ] N7 Pass-through: Z6 gives `term-ended`, Z14 gives `invalid-terms` `termMonths` and Z13 gives
      `payment-too-low`, each equal to the error that the called function returns.
- [ ] N8 One rate per schedule: Z15 uses p1's 4 % on every row, also on rows after p2 starts.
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

## Invariants

- Rates come from config (fixed) or facts (e.g. a published floating rate), never from code literals.
- A manual balance entry is the source of truth; the model is a forecast and a check.
- Interest + principal of a split payment equals the payment exactly, in øre.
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
- Moving `asOf` to any day from a payment day up to the day before the next one changes nothing.
- The result does not depend on `principal_ore`, `rate`, `id`, `nickname`, `kind` or `detection`.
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
| Z15 | Loan F, balance 600 000, as of 2030-06-25 | `ok`: p1, 4 %; `termMonths` 6; every row's interest is `monthlyInterest(opening balance, 4 %, …)`: 2 000, 1 667, 1 333, 1 000, 667, 333, although the six payments (2030-07-20 to 2030-12-20) fall in p2's period |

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

## Out of scope

Amortisation (T012). The first three items are wanted later; each needs its own follow-up task:
- Rate changes within a schedule (a new rate from row k). Today the caller rebuilds the schedule from
  the current balance; a follow-up task adds a schedule with rate periods.
- Extra or one-off principal payments and payment holidays within a schedule (follow-up task).
- Dates on rows (due date from a start date and payment day) and daily interest by day count, e.g.
  actual/365 between payment dates. Both need core calendar dates (core § Dates, not specified yet);
  follow-up task after that.
- Rounding the payment up to whole kroner or another step; a lender's own payment formula (closed form
  rounded) when it differs from the smallest clearing payment by an øre.
- Variable fees, fees that change over time, and fees added to the balance.
- Interest-only periods, bullet loans and negative rates.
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
- Rate changes within a schedule: a later period of the series is not applied to later rows (follow-up
  task, see Amortisation).
- A lender rate made of a published reference rate plus a margin, or a choice between several series.
- Flagging a fact whose `next_check` has passed: loans reads no clock; `pnpm facts:due` covers it.
- Refusing a fact because of its label; the label is passed through for the caller to show.
- Extra payments, payment holidays, row dates and day-count interest (follow-up tasks, see Amortisation).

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
  mapping keeps the term, so the remaining instalments get smaller.

Schedule from config (T034):
- Whether lenders that follow a published floating rate apply a new rate from the fact's
  `applies_from`, or from the first payment period that starts on or after it [?]. The rate is taken on
  the balance date; a new balance entry rebuilds the schedule, so a one-period lag is accepted.
- How far a rate picked on the balance date differs from the rate in force over row 1's period when a
  new period starts between the two [U]; expected to be within a planning tolerance, checked against
  the next manual balance.

Not yet assigned to a section:
- Day-count convention for daily interest accrual [L for one lender, ? otherwise].
- How to handle rate changes in the middle of a payment period [?].
- Format of the year-end figures from the pre-filled tax return [?].
