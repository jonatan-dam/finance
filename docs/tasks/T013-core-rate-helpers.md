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

Needed by the planner (T006, `src/planner/SPEC.md` § Needed from other modules). Starts after the
T006 spec gate.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Exact decimal arithmetic, no floating point, as for the existing `Rate` (T001).
- Names and signatures are decided in this task's spec phase [U].
