# Alerts: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Alerts for consent expiry, balance mismatch and tax-card interest gap. The delivery channel is a config option.

## Public API (TypeScript signatures)

All exports go through `src/alerts/index.ts`.

### Consent expiry

TBD (spec phase)

### Balance mismatch

TBD (spec phase)

### Tax-card gap

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- Alert text carries no balances, amounts or account details; it names the condition and where to look.
- Thresholds (warning days, tax-card gap) come from config.
- Each alert is sent once per condition and period, not on every run.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- Which channels besides email [?].
