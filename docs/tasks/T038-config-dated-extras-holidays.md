---
id: T038
title: "Config: dated extra payments and payment holidays for loans"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#dated-extra-payments-and-payment-holidays
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal

Let each entry in `loans[]` carry planned extra (one-off) principal payments and payment holidays by
date, and the per-loan options `afterExtra` and `afterHoliday`, so the user of the app can state them in
instance config instead of by row number in code. The config loader validates the new fields and returns
them in `LoanConfig`. The spec phase decides how a date maps to a schedule row (for example the row
whose due month contains the date, relative to the balance date `asOf`), what happens to entries before
`asOf` or past the schedule, and whether `loanScheduleFromConfig` builds the T037 `SchedulePlan` in this
task or in a follow-up.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Module `config`, type feature, risk money: the task adds amounts that change a loan schedule. Inferred
  from the title and the follow-up line in `docs/STATUS.md` ("dated extras and holidays in `loans[]`
  config (after T037)"), not asked [U].
- No new dependency (`allow_deps: false`) [U].
- The SPEC anchor `#dated-extra-payments-and-payment-holidays` is new; the spec phase creates the
  section [U].
- T037 decided that dated entries in `loans[]` and their use in `loanScheduleFromConfig` are a follow-up;
  this is that follow-up [V, `src/loans/SPEC.md` and the T037 task file].
- Amounts are integer øre (`amount_ore`), dates are ISO `YYYY-MM-DD` as other config dates [L].
- Lender practice for keeping the term or the payment, and for interest during a holiday, stays unknown
  [?]; the T037 per-call options and defaults (`keep-term`, `extend`) apply.
- Row dates and day-count interest stay out of scope (separate follow-up after core dates) [L].
