---
id: T035
title: "Loans: rate changes within a schedule"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#rate-changes-within-a-schedule
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal

Let a loan schedule use more than one yearly rate: when the loan's rate comes from a dated fact series
(`rate.fact_prefix`), later periods of that series apply to the rows they cover, instead of the one rate
picked on the balance date (T034). A config rate (`rate.value`) stays one rate for the whole schedule.
On an annuity loan the term is kept and the payment is recomputed from the remaining balance and the
remaining rows at each rate change; a serial loan keeps its instalment and only the interest changes.
The spec phase writes the new section in `src/loans/SPEC.md` and moves "rate changes within a schedule"
out of the Amortisation and T034 out-of-scope lists.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Later rates come only from the periods of the loan's dated fact series; no new config option for
  planned rate changes [U: decision, task interview 2026-12-17].
- Annuity loans keep the term after a rate change and get a new payment [U: decision, task interview
  2026-12-17].
- How a rate period that starts in the middle of a payment period maps to rows (rows have no dates yet)
  is decided in the spec phase and recorded with a label [U: decision, task interview 2026-12-17].
- Risk is `money`: the schedule's interest and payments change with the rate [U].
- Out of scope (unless the spec phase says otherwise): row dates and day-count interest, extra payments
  and payment holidays, reference rate plus margin, splitting one payment period across two rates [U].
