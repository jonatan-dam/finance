# Loans: specification

Status: Amortisation approved at the T012 spec gate (PR #36) and implemented in T017 (PR #45);
T017 amendment (early row bound, thrown errors: A17, A18, X16–X18) approved and merged. Payment
detection and Year-end check: not specified.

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
- [ ] A16 `src/loans/index.ts` exports the Amortisation names above (and, until the other sections are specified, nothing else); the module imports only `src/core/index.ts` for this section; no `Date`, no `Math.random`, no floating point on money, no rate literal.

Amended in T017 (approved at the T017 spec gate and merged, PR #45):

- [ ] A17 Early row bound: `scheduleFromPayment` with `ceil(balance ÷ payment) > maxRows` gives `payment-too-low` and returns without iterating (X16: a test with `maxRows` 10⁹ finishes); with `ceil(balance ÷ payment) = maxRows` it does not short-circuit (X8 with `maxRows` 4 succeeds, with `maxRows` 3 gives `payment-too-low`).
- [ ] A18 Thrown errors: an `annualRate` not built by core makes both functions throw `TypeError`, not return `invalid-terms` (X18); an annuity whose payment would exceed `Number.MAX_SAFE_INTEGER` throws `RangeError` (X17); the error union has exactly the two kinds `invalid-terms` and `payment-too-low`.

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

## Config options

Owner values live in the private instance config; the values below are synthetic. The instance-config
schema (`src/config`) already has `loans[].amortisation`, `rate`, `principal_ore`, `term_months`,
`monthly_payment_ore` and `fees_per_payment_ore`. The two options below are new; a follow-up config task
adds them to the schema, and the caller maps them to `LoanConventions`.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `loans[].interest_rounding` | `"half-away-from-zero"` \| `"half-even"` \| `"floor"` \| `"ceil"` \| `"toward-zero"` | `"half-away-from-zero"` | How this loan's monthly interest is rounded to whole øre; set it to match the lender's statements | `"floor"` |
| `loans[].max_schedule_rows` | integer ≥ 1 | `1200` | Longest schedule computed for this loan; a fixed payment that would take longer is reported as too low | `600` |

## Out of scope

Amortisation (T012). The first four items are wanted later; each needs its own follow-up task:
- Rate changes within a schedule (a new rate from row k). Today the caller rebuilds the schedule from
  the current balance; a follow-up task adds a schedule with rate periods.
- Extra or one-off principal payments and payment holidays within a schedule (follow-up task).
- Dates on rows (due date from a start date and payment day) and daily interest by day count, e.g.
  actual/365 between payment dates. Both need core calendar dates (core § Dates, not specified yet);
  follow-up task after that.
- Mapping a configured loan (`loans[]` in the instance config, with its start date, the manual balance
  and the rate fact) to `LoanTerms`, including the remaining months: follow-up task, together with the
  config schema for the options above.
- Rounding the payment up to whole kroner or another step; a lender's own payment formula (closed form
  rounded) when it differs from the smallest clearing payment by an øre.
- Variable fees, fees that change over time, and fees added to the balance.
- Interest-only periods, bullet loans and negative rates.
- Freezing returned schedules at runtime, and a memory or time cap for very long valid schedules (a
  caller that sets a large `maxRows` gets that many rows) (T017).
- Payment detection and the year-end check (their own SPEC sections and tasks).

## Open questions

Amortisation (T012):
- Which rounding mode a given lender uses for monthly interest [?]: per-loan instance config
  (`loans[].interest_rounding`), found by comparing a statement with the schedule. Not a public fact.
- Whether lenders bill an annuity at the smallest clearing payment, or at the closed-form payment
  rounded (which can differ by 1 øre or more, with the difference absorbed in the last row) [U]. The
  forecast is checked against the manual balance, so a small drift is accepted.
- Whether lenders that accrue interest daily (e.g. fact `lanekassen.interest.daily_accrual` [L]) differ
  from the ÷ 12 basis by more than a planning tolerance [?]; answered by the day-count follow-up task.

- Day-count convention for daily interest accrual [L for one lender, ? otherwise].
- How to handle rate changes in the middle of a payment period [?].
- Format of the year-end figures from the pre-filled tax return [?].
