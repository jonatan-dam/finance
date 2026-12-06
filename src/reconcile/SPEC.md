# Reconcile: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Daily balance checks (computed balance against the bank's balance) and matching transfers between the user's own accounts.

## Public API (TypeScript signatures)

All exports go through `src/reconcile/index.ts`.

### Balance check

TBD (spec phase)

### Transfer matching

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- A mismatch is reported with the difference in øre; it is never auto-corrected.
- A transfer is matched only between accounts listed in the instance config.
- Matching is deterministic: same input, same pairs.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- Matching window in days and tolerance rules [?].
- Handling of card accounts whose balance sign differs by bank (profile) [?].
