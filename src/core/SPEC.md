# Core: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Shared value types: Money (integer øre), calendar dates without time zones, and Result types for expected failures.

## Public API (TypeScript signatures)

All exports go through `src/core/index.ts`.

### Money

TBD (spec phase)

### Dates

TBD (spec phase)

### Result

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- Money is an integer number of øre; T001 decides `bigint` or safe integer (ADR 0002).
- Arithmetic never silently loses øre: rounding is explicit and named at the call site.
- Dates are plain calendar dates (YYYY-MM-DD) unless a timestamp is really needed.
- Pure functions only; no dependency on any other module.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- `bigint` or safe integer for Money [?] (T001, updates ADR 0002).
- Rounding modes needed by tax and loans (half-up, half-even, floor) [?].
- Date library or hand-written date helpers [?].
