# Adapter: SpareBank 1 Personlig klient: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Reads accounts, balances and transactions through SpareBank 1's Personlig klient API. OAuth with BankID is done by the human in a browser; the adapter then uses access tokens (10 minutes [V]) and refresh tokens (30 days [V]). Read-only.

## Public API (TypeScript signatures)

All exports go through `src/adapters/sb1/index.ts`.

### Adapter interface

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- Read-only: never calls a transfer or payment endpoint, even though one is documented [V].
- Never sees BankID credentials; the browser login is done by the human.
- Tokens are never logged; responses are returned raw plus normalised.
- Output uses the shared adapter types from `core`; no SB1-specific type leaks out.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- Sandbox [?]; developer terms, rate limits and history depth [?].
- Whether refresh tokens roll forward indefinitely [?] (an older page said 6 months [U]).
- Loan endpoints [?].
