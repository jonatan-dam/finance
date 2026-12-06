# Store: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Encrypted SQLite store for raw responses, transactions, balances, tokens and loan entries. The only module that touches disk.

## Public API (TypeScript signatures)

All exports go through `src/store/index.ts`.

### Schema

TBD (spec phase)

### Encryption

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- Data at rest is encrypted; the key comes from the production machine, never the repo.
- No financial data in logs or error messages (ids and counts only).
- Migrations are forward-only and tested on synthetic data.
- Tests use temporary databases with synthetic data only.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- Encryption approach (SQLCipher-style page encryption or field encryption) [?].
- Backup format and key handling [?].
- Read-only file access for config and facts loaders [?].
