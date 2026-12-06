# Facts: specification

Status: draft, not approved

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Loads `data/facts.json` and `data/tax/<year>.json`, validates them with a zod schema in `src/facts/schema.ts`, offers lookup by fact id, and lists facts that are due for a re-check (`pnpm facts:due`).

## Public API (TypeScript signatures)

All exports go through `src/facts/index.ts`.

### Fact schema

TBD (spec phase)

### Lookup

TBD (spec phase)

### facts:due

TBD (spec phase)

## Acceptance criteria

- [ ] TBD (spec phase)

## Invariants

- Every fact has: id, value, unit, applies_from, applies_to, status, label, source{title,url,publisher,published}, checked_on, next_check, trigger, notes.
- Values are strings in data/ and are parsed by unit; money and rates never become floats.
- Lookup by an unknown id is an error, never a default value.
- Labels are read as stored; code never upgrades a label.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

TBD (spec phase). Every example and fixture carries `"_synthetic": true`.

## Config options

TBD (spec phase). Options are documented generically; owner values live in the private instance config.

## Out of scope

TBD (spec phase)

## Open questions

- How to pick the fact valid on a given date when periods overlap [?].
- Schema for `data/tax/<year>.json` beside the fact schema [?].
