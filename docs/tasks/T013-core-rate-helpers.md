---
id: T013
title: Core Rate addition, maximum and canonical string
module: core
type: feature
risk: money
spec: src/core/SPEC.md#money
allow_deps: false
paths: []
created: 2026-12-11
---
## Goal

Add three exact operations on the opaque `Rate` type to `src/core` (SPEC, tests, code):

- the sum of two rates (the planner's stressed rate is rate + a percentage-point addition);
- the larger of two rates, or a comparison (stressed rate = the larger of that sum and a minimum);
- a canonical decimal string for a rate that `parseRate` reads back to the same rate (the planner's
  scenario document stores rates as percent strings, so a percent form is also needed).

- `multiplyDivide(m: Money, rate: Rate, divisor: number, mode: RoundingMode): Money`: the exact
  rational `m × rate ÷ divisor`, rounded once (`divisor` an integer ≥ 1, otherwise `RangeError`).
  Loans needs it for a month's interest, balance × annual rate ÷ 12, because rate ÷ 12 is not an exact
  decimal and rounding twice is not allowed (`src/loans/SPEC.md` § Amortisation, T012).
- the rate comparison above must also let loans check that a rate is ≥ 0 (compare with
  `parseRate("0")`, or a sign function).

Needed by the planner (T006, `src/planner/SPEC.md` § Needed from other modules) and by loans (T012).
Starts after the T006 spec gate.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Exact decimal arithmetic, no floating point, as for the existing `Rate` (T001).
- Names and signatures are decided in this task's spec phase [U].
