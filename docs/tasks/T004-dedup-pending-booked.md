---
id: T004
title: Dedup and pending-to-booked (spec)
module: ingest
type: spec-only
risk: normal
spec: src/ingest/SPEC.md#dedup
allow_deps: false
paths: []
created: 2026-12-06
---
## Goal

Write the `src/ingest/SPEC.md` sections for deduplication and the pending-to-booked transition:
dedup keys per route and per bank profile, idempotent re-imports, pending items that change or vanish,
and synthetic examples for each case. No code.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Transaction fields vary by bank behind the same aggregator [V]; dedup rules must be profile-driven
  (ADR 0003).
- Stable ids for pending transactions [?] per bank.
