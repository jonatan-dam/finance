---
id: T037
title: "Loans: extra payments and payment holidays"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#extra-payments-and-payment-holidays
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal

Let a loan schedule include planned extra (one-off) principal payments and payment holidays. An extra
payment reduces the balance on a given row; a payment holiday skips the principal part (or the whole
payment) for given rows while interest still accrues. The spec phase writes the new section in
`src/loans/SPEC.md`, decides what an annuity and a serial loan keep after an extra payment (term or
payment) and how interest during a holiday is handled, and moves "extra payments and payment holidays"
out of the out-of-scope lists.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Module `loans`, type feature, risk money: the task changes amounts in a schedule. Inferred from the
  title and the SPEC out-of-scope list, not asked [U].
- No new dependency (`allow_deps: false`) [U].
- The SPEC anchor `#extra-payments-and-payment-holidays` is new; the spec phase creates the section [U].
- Whether a lender keeps the term or the payment after an extra payment is an open question in the SPEC
  (Schedule input from config, T033) [?]; the spec phase picks a default and keeps it open.
- Whether interest during a payment holiday is paid, added to the balance, or deferred is unknown [?];
  the spec phase states the choice and lists it under Open questions.
- Row dates and day-count interest stay out of scope (separate follow-up after core dates) [L].
