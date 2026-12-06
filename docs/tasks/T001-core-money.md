---
id: T001
title: Money as integer øre
module: core
type: feature
risk: money
spec: src/core/SPEC.md#money
effort: high
allow_deps: false
paths: []
created: 2026-12-06
---
## Goal

Add a `Money` type in `src/core` that holds an integer number of øre, with exact parsing from decimal
strings, addition, subtraction, multiplication by a decimal-string rate with explicit rounding, and
comparison. Decide `bigint` or safe integer `number`, record the comparison, and update ADR 0002 from
proposed to accepted.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Money is integer øre (ADR 0002, proposed).
- `Number.MAX_SAFE_INTEGER` is 2^53 − 1 [V]; whether that is enough headroom for every use [?].
- Actual Budget uses integer amounts in the minor unit [L]; check before deciding.
