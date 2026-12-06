# Actual sync: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Pushes clean transactions and balances to a self-hosted Actual Budget through `@actual-app/api`, using an API key scoped to one budget.

## Public API (TypeScript signatures)

All exports go through `src/actual-sync/index.ts`.

### Push

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- Idempotent: re-pushing the same transactions never duplicates them in Actual.
- The API key is scoped to one budget [V] and never logged.
- Loan accounts are off-budget; transfers to them need a category [L].
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- Mapping of amounts to Actual (integer cents) [L].
- Behaviour across Actual releases (roughly monthly [V]) [?].
