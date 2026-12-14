---
id: T024
title: "Ingest: reused pending key and amountDiff range"
module: ingest
type: feature
risk: money
spec: src/ingest/SPEC.md#dedup
allow_deps: false
paths: []
created: 2026-12-14
---
## Goal
Decide in the SPEC what happens when a bank reuses a pending key, and the allowed amountDiff range
for matching pending to booked; then tests and implementation.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Owner brief (2026-12-14): feature, module ingest, risk money, no new dependencies [V].
- Background: the two open SPEC-QUESTIONs in `docs/tasks/T019-ingest-dedup-pending-booked.md`
  (Progress section) [V]:
  - A pending key freed by a step 3.2 re-key and delivered again in a later batch currently fails
    with `plan-mismatch`; the SPEC should state the expected result (for example, step 3.1 also
    matching by `id`), followed by a regression test.
  - On the step 2.2 stable-id path, an amount difference outside the safe-integer range makes
    `subtract` throw a RangeError; either add an `IngestError` kind or state in the SPEC that
    adapter amounts are bounded.
- Synthetic fixtures only, each with `"_synthetic": true`. Money is integer øre.
