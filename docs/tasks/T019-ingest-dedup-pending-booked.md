---
id: T019
title: Ingest dedup and pending-to-booked tests and implementation
module: ingest
type: feature
risk: money
spec: src/ingest/SPEC.md#dedup
allow_deps: false
paths: []
created: 2026-12-13
---
## Goal
Implement the pure dedup and pending-to-booked logic specified by T004 in `src/ingest/SPEC.md`
(§Dedup, §Pending to booked): `planImport` builds a deterministic import plan from a batch and the
stored records, and `applyPlan` applies it, with no I/O. Write the tests for acceptance criteria
D1–D19 and the SPEC's synthetic examples first, then the implementation. Accept or revise ADR 0009
(deterministic dedup keys) as part of this task.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Criteria D1–D19 come from the SPEC section approved under T004 (2026-12-10) [V].
- Risk is money: the logic compares øre amounts against a tolerance and records amount
  differences [L].
- The config fields the SPEC needs (`ingest`, `profiles.<id>.pending_match`,
  `profiles.<id>.stable_id_field`) were delivered by T010 [L]; check before the tests phase.
- The two pending-related facts listed under T004 in `docs/STATUS.md` stay [?]; the logic must not
  depend on their values.
