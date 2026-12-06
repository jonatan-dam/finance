# Adapter: Enable Banking: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Reads accounts, balances and transactions through the Enable Banking PSD2 aggregator in restricted mode. The app key belongs to the user of the app and lives only on the production machine. Bank quirks are instance-config "profiles", not code.

## Public API (TypeScript signatures)

All exports go through `src/adapters/enable-banking/index.ts`.

### Adapter interface

TBD (spec phase)

### Profiles

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- Bank-agnostic: no bank name or bank-specific branch in code; differences come from profiles (ADR 0003).
- Read-only account information; no payment initiation.
- The private key and JWTs are never logged and never leave the production machine.
- At most the configured fetches per day; default from facts (`enable_banking.background_fetches_per_day`).
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- Consent length per bank [?]; coverage per bank [?].
- Mock ASPSP exists [V] but needs an account: can CI use it [?].
- Which transaction fields are stable enough for dedup per bank [?] (fields vary by bank [V]).
