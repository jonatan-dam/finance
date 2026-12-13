---
id: T019
title: Ingest dedup and pending-to-booked tests and implementation
module: ingest
type: feature
risk: normal
spec: src/ingest/SPEC.md#dedup
allow_deps: false
paths: []
created: 2026-12-13
---
## Goal
Implement the dedup and pending-to-booked behaviour specified in `src/ingest/SPEC.md` (§Dedup,
§Pending to booked), approved at the T004 spec gate (`docs/tasks/T004-dedup-pending-booked.md`).
Tests first from the SPEC's acceptance criteria D1–D19 and synthetic examples, then the
implementation, through the normal tests, plan and implement gates. In the plan phase, either accept
ADR 0009 (deterministic dedup keys, still proposed) as written or propose a revision, and say which
with reasons; never change it silently.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Owner brief (2026-12-13): feature, module ingest, risk normal, no new dependencies.
- Criteria D1–D19 come from the SPEC section approved under T004 (2026-12-10) [V].
- Fact `enable_banking.pending_id_stable_on_booking` is [V]; the dedup rules may rely on it as the
  SPEC allows.
- The two pending-related facts listed under T004 in `docs/STATUS.md` (pending date range, and
  pending transactions on the bank-client route): use their current labels. While either is [?],
  the behaviour that depends on it handles "unknown" as the SPEC says and assumes no value.
- ADR 0009: accept or propose a revision in the plan phase, with reasons.
- Synthetic fixtures only, each with `"_synthetic": true`. Money is integer øre.
- The config fields the SPEC needs (`ingest`, `profiles.<id>.pending_match`,
  `profiles.<id>.stable_id_field`) are expected from T010 [L]; check before the tests phase.
- Out of scope: tests for the config server URL/key (separate follow-up task).
