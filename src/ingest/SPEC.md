# Ingest: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Scheduled fetch (at most 4 a day), raw response store, deduplication, and turning pending transactions into booked ones.

## Public API (TypeScript signatures)

All exports go through `src/ingest/index.ts`.

### Dedup

TBD (spec phase)

### Pending to booked

TBD (spec phase)

### Schedule

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- Every raw response is stored (encrypted, via store) before it is parsed.
- Re-running an import never creates duplicates (idempotent).
- A pending transaction becomes booked exactly once; a vanished pending item is flagged, not deleted silently.
- Fetch frequency never exceeds the configured limit; the default limit comes from facts.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- Dedup key when a bank gives no stable id for pending items [?] (T004).
- How long raw responses are kept [?].
- Where the composition root (scheduler wiring modules together) lives [?].
