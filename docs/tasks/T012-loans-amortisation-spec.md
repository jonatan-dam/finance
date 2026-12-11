---
id: T012
title: Loan amortisation (spec)
module: loans
type: spec-only
risk: money
spec: src/loans/SPEC.md#amortisation
allow_deps: false
paths: []
created: 2026-12-11
---
## Goal

Write the Amortisation section of `src/loans/SPEC.md`: payment schedules for annuity and serial
loans in integer øre. The planner (T006, `src/planner/SPEC.md` § Needed from other modules) needs at
least `Amortisation`, `LoanTerms`, `ScheduleRow`, `LoanTermsError`, `amortisationSchedule(terms)` and
`scheduleFromPayment(balance, annualRate, payment, feePerPayment)` with the meanings stated there. If
this spec changes a name or meaning, amend the planner SPEC at this gate. No code.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Decide the monthly-rate convention (annual rate ÷ 12, or a day count) and the rounding of interest
  and of the annuity payment [?]; lenders may differ, so it may be a per-loan config option. The
  planner examples E14 and E18 assume annual ÷ 12 on the opening balance [U].
- Interest + principal of each row equals the payment exactly, in øre; the last row clears the
  balance (`src/loans/CLAUDE.md`).
- A fixed payment that does not cover the interest gives `payment-too-low`, never an endless schedule.
- Rates come from config or facts, never literals. Synthetic examples only.
- Depends on T001 (Money). Needed before the planner implementation task.
