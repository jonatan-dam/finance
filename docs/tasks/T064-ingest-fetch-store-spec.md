---
id: T064
title: "Ingest: scheduled fetch and storing records and import plans (spec)"
module: ingest
type: spec-only
risk: security
spec: src/ingest/SPEC.md#schedule
allow_deps: false
paths: []
created: 2026-12-22
---
## Goal
Write the spec for the part of ingest that runs an import: decide when an account may be fetched and for which dates,
fetch through the adapter, store the raw response encrypted before it is parsed, run `planImport`, and store the plan
and its records in one step. Replace the "TBD" in `src/ingest/SPEC.md` § Schedule with testable criteria, and specify
in `src/store/SPEC.md` what the store must offer for this. Stored records then replace the synthetic records file as
the source of the push command. No code.

Not in this task:
- Code: follow-up implementation tasks, probably one for the store and one or more for ingest.
- Changes to the approved dedup and pending-to-booked rules (T004, T019, T024).
- The daily balance check (reconcile) and sending events anywhere (alerts).
- New adapter behaviour, and the SB1 adapter's own spec.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers access tokens, bank connections and stored bank data. It also stores amounts,
  which must stay unchanged as integer øre. [U]
- `allow_deps: false`: this task writes no code, and nothing found so far needs a new dependency. [U]
- The spec anchor is ingest's § Schedule. The store part goes in `src/store/SPEC.md`, because only the store touches
  the database. [L]
- `planImport`, `applyPlan`, their types and ADR 0009 are the starting point and are not reopened. [U]

Already fixed by approved specs, to keep:
- Every raw response is stored, encrypted, before it is parsed (`src/ingest/SPEC.md` § Invariants).
- Ingest, not the adapter, enforces the fetch limit. It also owns the choice of window, the overlap and the depth of
  the first fetch (`src/adapters/enable-banking/SPEC.md` § Out of scope).
- The default limit comes from the fact `enable_banking.background_fetches_per_day`, never from a literal.

Open questions for the interview:
- What counts as one fetch against the daily limit: a request, a page, an endpoint per account or an account. The fact
  `enable_banking.access_limit_unit` is [?]; until it is known, the spec needs a safe choice.
- What starts a run: a timer inside a long-running process, or a command started by an outside scheduler. Where the
  composition root lives is also open. [?]
- How attempts are counted so that a restart, a crash or two runs at once cannot exceed the limit. [?]
- How a run handles a rate limit, an expired consent, a partial fetch and a crash between storing the raw response and
  storing the plan. [?]
- How long raw responses are kept, and whether a stored one can be parsed again. [?]
- Whether events of a plan are stored for later review and alerts, and in what form. [?]
- Whether the synthetic records file of the push command stays as a test input. [U]
- Whether the task should be split, for example into store and schedule, if the criteria become too many. [U]
