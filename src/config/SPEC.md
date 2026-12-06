# Config: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Instance-config schema (zod) and loader. Owner-specific values (which banks, accounts, loan terms, tax inputs, alert channel, sync times) live only in a private instance config outside this repository. `config/example.json` is the synthetic example.

## Public API (TypeScript signatures)

All exports go through `src/config/index.ts`.

### Instance config

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- No owner-specific value is ever committed; the repo holds only `config/example.json`.
- The loader validates with zod and fails closed with a clear message; no partial config.
- Secrets are referenced (e.g. environment variable names or file paths), never stored inline.
- Money amounts in config are integer øre; rates are decimal strings.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- Config file format: JSON only, or also JSONC [?].
- How bank quirk profiles are versioned and validated [?] (ADR 0003).
