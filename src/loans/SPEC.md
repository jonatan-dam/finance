# Loans: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Off-budget loan accounts: amortisation (annuity or serial, a config option), payment detection from config rules (e.g. payee account + KID), interest/principal split, monthly manual balance entry, and a year-end check against the pre-filled tax return.

## Public API (TypeScript signatures)

All exports go through `src/loans/index.ts`.

### Amortisation

TBD (spec phase)

### Payment detection

TBD (spec phase)

### Year-end check

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- Rates come from config (fixed) or facts (e.g. a published floating rate), never from code literals.
- A manual balance entry is the source of truth; the model is a forecast and a check.
- Interest + principal of a split payment equals the payment exactly, in øre.
- Detection rules come only from config; no payee account or KID in code.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- Day-count convention for daily interest accrual [L for one lender, ? otherwise].
- How to handle rate changes in the middle of a payment period [?].
- Format of the year-end figures from the pre-filled tax return [?].
