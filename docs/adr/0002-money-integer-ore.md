# ADR 0002: Money is integer øre

- Status: proposed (T001 decides `bigint` or safe integer)
- Date: 2026-12-06

## Context

Floating-point numbers cannot represent most decimal amounts exactly, so sums drift by fractions of an
øre and reconciliation fails. Banks report amounts as decimal strings or numbers; Actual Budget stores
amounts as integers in the currency's minor unit [L]. Tax rules are stated in whole NOK and percent,
loan interest accrues on balances with rates given to several decimals.

## Decision

- All money in the app is an integer number of øre (1 NOK = 100 øre), wrapped in a `Money` type in
  `src/core`.
- Rates are decimal strings, parsed into exact rational or scaled-integer form; never a float.
- Rounding is explicit, named and tested at each place it happens.
- Open: represent `Money` as `bigint` or as a safe integer `number` (|x| ≤ 2^53 − 1 [V]). T001 compares
  ergonomics, JSON and SQLite round-trips, `@actual-app/api` interop and performance, then updates this
  ADR to accepted.

## Consequences

- Parsing at every boundary (adapters, config, facts) converts decimal strings to øre exactly or fails.
- Lint rules and property tests guard against `number` arithmetic on money.
- Display formatting is a separate concern from storage.

## Sources

- ECMAScript specification, `Number.MAX_SAFE_INTEGER` = 2^53 − 1 [V] (well-known; re-check in T001).
- Actual Budget API documentation on integer amounts [L] (to be checked in T001).
