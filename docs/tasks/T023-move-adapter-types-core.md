---
id: T023
title: Move shared bank adapter types to core
module: core
type: feature
risk: security
spec: src/core/SPEC.md
allow_deps: false
paths: []
created: 2026-12-13
---
## Goal
Move the adapter types that all bank adapters share from the enable-banking adapter into core.
Also settle the open T021 SPEC questions: blank strings, field contents, balance error index, shape
checks, other HTTP statuses.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Owner brief (2026-12-13): feature, module core, risk security, no new dependencies.
- The spec writer chooses the `src/core/SPEC.md` anchor (likely a new section next to §Dates and
  §Result) and fills in `spec:` at the spec phase [L].
- Candidate shared types, as named in T005 and T021: `FetchedTransaction`, `FetchBatch`,
  `AccountBalance`, `IsoDate` [L]. Today `FetchedTransaction` and `FetchBatch` are defined in both
  `src/adapters/enable-banking/types.ts` and `src/ingest/types.ts`; `IsoDate` comes from
  `src/config` [V, source files 2026-12-13]. The spec phase decides the final list.
- `src/ingest/SPEC.md` says ingest re-exports `FetchedTransaction` once it is in core; the
  enable-banking and ingest SPECs need matching changes [L].
- The T021 SPEC-QUESTIONs are answered in the code as [L]/[U] implementation decisions (see
  `docs/tasks/T021-enable-banking-adapter-implementation.md`); the spec phase writes them into
  `src/adapters/enable-banking/SPEC.md`, and the HTTP-status mapping stays [U] until checked [L].
- Behaviour must not change: existing approved tests keep passing; only import paths move [L].
