---
id: T017
title: Loan amortisation (tests and implementation)
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#amortisation
allow_deps: false
paths: []
created: 2026-12-12
---
## Goal
Implement the Amortisation section of `src/loans/SPEC.md` (approved in T012): payment schedules for
annuity and serial loans in integer øre, with `amortisationSchedule(terms, conventions?)`,
`scheduleFromPayment(...)`, `monthlyInterest`, validation and `DEFAULT_LOAN_CONVENTIONS`. Tests
first, covering criteria A1–A16, the invariants and examples X1–X15, then the implementation, using
only `src/core/index.ts` (including T013's rate helpers).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Module, type, risk and spec anchor inferred from T012 and `src/loans/SPEC.md` § Amortisation [L].
- No new dependency: property tests use fast-check, an existing dev dependency (SPEC A15) [L].
- Depends on T013 (core `multiplyDivide`, rate helpers), merged [V: docs/STATUS.md].
- Out of scope, separate follow-ups: rate changes within a schedule, extra payments and payment
  holidays, row dates and day-count interest, `loans[]` config mapping [V: T012 decisions].
