---
id: T033
title: "Config: map loans to loan terms and add the schedule options"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#config-options
allow_deps: false
paths: []
created: 2026-12-16
---
## Goal

Add the two per-loan schedule options that `src/loans/SPEC.md` (§ Config options, T012) defines to the
`src/config` SPEC, schema, types and `config/example.json` (synthetic values):
`loans[].interest_rounding` (default `"half-away-from-zero"`) and `loans[].max_schedule_rows` (integer
≥ 1, default 1200).

Add a pure function in `src/loans` that maps one configured loan to what the schedule functions need:
`LoanTerms` and `LoanConventions`, or the fixed payment for a loan configured with
`monthly_payment_ore`. The caller passes the current balance, the resolved yearly rate and an "as of"
date; the remaining months follow from `term_months`, `start_date` and that date. The spec phase covers
both `src/config/SPEC.md` and `src/loans/SPEC.md` (the mapping is listed there as out of scope today).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The mapping lives in `src/loans`; `src/config` stays schema and loading only [U: decision, task
  interview 2026-12-16].
- Remaining months = `term_months` minus the whole months from `start_date` to the "as of" date. The
  date is an argument; no clock is read [U: decision, task interview].
- The caller passes the current balance and the resolved rate. The mapping reads no facts and does not
  look up `rate.fact_prefix` [U: decision, task interview].
- Option names, types and defaults come from the loans SPEC § Config options [V: `src/loans/SPEC.md`].
- Risk is `money`: the mapping carries amounts and rates into the schedule [U].
- Open for the spec phase [?]:
  - Boundary rules for the remaining months: whether `start_date` is the payout or the first payment,
    an "as of" date on the payment day or before `start_date`, a `payment_day` of 29–31, and a term
    that has already ended while a balance remains.
  - How whole months are counted: core calendar dates are not specified yet.
  - Which form wins when a loan has both `monthly_payment_ore` and the principal, term and start date.
    The config SPEC allows both.
  - Whether `principal_ore` has any use in the mapping when the caller passes the current balance.
- Out of scope: rate changes within a schedule, extra payments and payment holidays, row dates and
  day-count interest, and wiring the mapping into a caller [U].
