# Tax: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Withholding (Skatteetaten's trekktabell logic; the published tables are fetched for tests, never committed), a yearly tax projection, and the tax-card interest gap alert (threshold from config).

## Public API (TypeScript signatures)

All exports go through `src/tax/index.ts`.

### Withholding

TBD (spec phase)

### Projection

TBD (spec phase)

### Tax-card gap

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- Every rate, threshold and allowance is read from `data/tax/<year>.json` or facts by id.
- Never copy Skatteetaten's trekktabell Java code (no licence file [V]); implement from published rules.
- The projection is a forecast and a check, never a source of budget money.
- Golden tests use synthetic or illustrative profiles only, never real income.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- Reuse terms of the text-format withholding tables [?].
- Rounding rules per step of the withholding calculation [?].
- 2027 values are a proposal [V] with budget-deal changes [L]; trekktabell 2027 not yet published [V].
