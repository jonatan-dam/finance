# ADR 0002: Money is integer øre

- Status: accepted (representation decided in the T001 spec phase, 2026-12-07; binding once the
  T001 spec gate approves)
- Date: 2026-12-06, updated 2026-12-07

## Context

Floating-point numbers cannot represent most decimal amounts exactly, so sums drift by fractions of an
øre and reconciliation fails. Banks report amounts as decimal strings or numbers; Actual Budget stores
amounts as integers in the currency's minor unit [L]. Tax rules are stated in whole NOK and percent,
loan interest accrues on balances with rates given to several decimals.

## Decision

- All money in the app is an integer number of øre (1 NOK = 100 øre), wrapped in a `Money` type in
  `src/core`.
- `Money` is a **branded safe-integer `number`** (`number & { __brand: "Money" }`), never -0. Any
  result outside |x| ≤ 2^53 − 1 [V] throws `RangeError`.
- Rates are decimal strings, parsed into an exact scaled-integer form (`bigint` numerator, power-of-ten
  scale); never a float. Rate arithmetic (`multiply`, `addPercent`, `removePercent`, `percentOf`)
  runs in `bigint` and rounds once.
- Rounding is explicit, named and tested at each place it happens; there is no default mode.

## Comparison: `bigint` versus safe-integer `number`

| Criterion | `bigint` | safe-integer `number` (chosen) |
|---|---|---|
| Range | unbounded | 2^53 − 1 øre, about 90 × 10^12 NOK [V]; far above personal-finance amounts |
| Ergonomics | literals need `n`; cannot mix with `number`; `Math.*` does not work | plain literals; brand stops accidental mixing at the type level |
| JSON | `JSON.stringify` throws on `bigint` [V]; needs custom encoding | native; config and data files already hold øre as JSON numbers |
| SQLite (`node:sqlite`) | needs the read-bigints option on every statement [L] | INTEGER columns read back as `number` by default [L] |
| `@actual-app/api` | conversion needed at the boundary | identity, if the API takes integer minor units as `number` [L] (primary-source check pending, fact `actual.api.amount_integer_minor_unit` [?]) |
| zod / config validation | custom schema | `z.number().int()` plus safe-range check |
| Exactness of products | exact | exact, because products are computed in `bigint` internally |
| Performance | slower allocations [L]; irrelevant at a few thousand transactions a day | fastest [L]; also irrelevant at this scale |

The deciding factors are JSON and config round-trips and boundary simplicity; the range limit is
checked at every operation, so it cannot fail silently.

## Consequences

- Parsing at every boundary (adapters, config, facts) converts decimal strings to øre exactly or fails.
- Lint rules and property tests guard against `number` arithmetic on money; only `src/core` does
  arithmetic on the underlying integer.
- Display formatting is a separate concern from storage.
- If a future need exceeds the safe range, switching to `bigint` is a breaking change to `Money`'s
  representation but not to its function API.

## Sources

- ECMAScript specification, `Number.MAX_SAFE_INTEGER` = 2^53 − 1 and `JSON.stringify` throwing a
  `TypeError` on `bigint` [V] (language specification; well-known).
- Node.js `node:sqlite` documentation on integer reading [L] (not re-checked in the spec session).
- Actual Budget API documentation on integer amounts [L] (research 2026-12-05); primary-source re-check
  pending under fact `actual.api.amount_integer_minor_unit` [?].
