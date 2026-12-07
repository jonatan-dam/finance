---
id: T001
title: Money as integer øre
module: core
type: feature
risk: money
spec: src/core/SPEC.md#money
effort: high
allow_deps: false
paths: []
created: 2026-12-06
---
## Goal

Add a `Money` type in `src/core` that holds an integer number of øre, with exact parsing from decimal
strings, addition, subtraction, multiplication by a decimal-string rate with explicit rounding, and
comparison. Decide `bigint` or safe integer `number`, record the comparison, and update ADR 0002 from
proposed to accepted.

## Acceptance criteria (copied from the approved SPEC section)

Copied from `src/core/SPEC.md` § Acceptance criteria › Money (T001), draft awaiting the spec gate.

- [ ] `ore(n)` returns n for every safe integer n and throws `RangeError` for non-integers, `NaN`, `±Infinity` and |n| > `Number.MAX_SAFE_INTEGER`; `ore(-0)` is `0` (`Object.is(x, -0)` is false).
- [ ] `kroner(n)` returns n × 100 øre; throws `RangeError` for non-integers and when n × 100 is not a safe integer.
- [ ] `isMoney` is true for safe integers other than -0 and false for floats, `NaN`, `Infinity`, `-0`, bigint, strings and non-numbers.
- [ ] `parseMoney` accepts exactly `-?[0-9]+(\.[0-9]{1,2})?` and returns the exact øre value (every example in "Synthetic examples" passes).
- [ ] `parseMoney` returns `empty` for `""`, `syntax` for whitespace, `+`, comma, separators, exponents, `.5`, `5.`, `NaN`, `Infinity`; `too-many-decimals` for 3+ fractional digits; `out-of-range` beyond the safe range; the error carries the input.
- [ ] `toDecimalString` gives an optional `-`, at least one integer digit, `.` and exactly two decimals, with no separators; `parseMoney(toDecimalString(m))` returns `m` for every Money.
- [ ] `add`, `subtract`, `sum`, `negate`, `reverse`, `abs` are exact and throw `RangeError` when the result is outside the safe range; `sum([])` is `ZERO`.
- [ ] `compare`, `equals`, `lessThan`, `greaterThan`, `min`, `max`, `isZero`, `isNegative`, `isPositive`, `sign` agree with integer ordering; `min()`/`max()` with no arguments throw `RangeError`.
- [ ] `withinTolerance(a, b, t)` is true exactly when |a − b| ≤ t; a negative tolerance throws `RangeError`.
- [ ] `parseRate` and `parsePercent` accept exactly `-?[0-9]+(\.[0-9]{1,18})?`; `parsePercent(s)` equals `parseRate` of s divided by 100 exactly; errors as for `parseMoney` (no `out-of-range`).
- [ ] `multiply`, `addPercent`, `removePercent`, `percentOf` and `roundTo` compute the exact rational result and round it once with the named mode; each of the five modes gives the results in the rounding table (Synthetic examples) for positive and negative ties and non-ties.
- [ ] No function that rounds has a default mode: omitting the mode is a type error (checked with `// @ts-expect-error`).
- [ ] `removePercent` with 1 + pct = 0 throws `RangeError`; `percentOf` with `whole = 0` returns `zero-whole`; `percentOf` with `decimals` outside 0–10 or non-integer throws `RangeError`.
- [ ] `roundTo` returns a multiple of `step`; a `step` that is not a positive safe integer throws `RangeError`.
- [ ] `allocate(m, n)` returns n parts summing to m, differing by at most 1 øre, larger magnitudes first, all with the sign of m or zero; n not a positive safe integer throws `RangeError`.
- [ ] `allocateByWeights` returns one part per weight, summing to m, zero for a zero weight, using largest remainder with ties to the lower index; an empty list, a negative, non-integer or unsafe weight, or an all-zero list throws `RangeError`.
- [ ] `applyCredit(o, c)` returns `o − c` when `0 ≤ c ≤ o`; `over-credit` with `excess = c − o` when `c > o`; `negative-amount` when either input is negative.
- [ ] `toDebitCredit(m)` gives `{debit: -m, credit: 0}` for m < 0, `{debit: 0, credit: m}` for m > 0 and both `ZERO` for 0; `fromDebitCredit` returns `credit − debit` and `negative-amount` if either column is negative; the two are inverse for every Money.
- [ ] `runningBalance(o, ds)` has `ds.length` elements and element i equals `o + ds[0] + … + ds[i]`.
- [ ] No module function returns `-0` or a non-safe-integer Money (property test over all functions).
- [ ] Money code uses no floating-point arithmetic on amounts: rate arithmetic goes through `bigint` (checked by review and by the property tests on large values near the safe limit).
- [ ] Everything above is exported from `src/core/index.ts` and nothing else from `src/core` is imported by other modules.
- [ ] ADR 0002 is updated to accepted with the `bigint`/`number` comparison.

## Progress / hand-off (written by /end-session)

- **Phase and state:** spec phase done; waiting on the owner's spec gate (`pnpm task approve T001 spec`
  or `pnpm task reject T001 spec "<reason>"`).
- **Done:** two interview rounds; Money section of `src/core/SPEC.md` written (API, acceptance
  criteria, invariants, synthetic examples, config, out of scope, open questions); criteria copied
  above; ADR 0002 updated to accepted with the `bigint`/`number` comparison; placeholder fact
  `actual.api.amount_integer_minor_unit` added, reverify attempted (unreachable, stays [?]).
  Commit: "T001: hand-off spec".
- **Next step:** after spec approval, the tests phase: the test-writer turns the acceptance criteria,
  invariants and synthetic examples into vitest + fast-check tests under `src/core`.
- **Failing checks:** none (`pnpm public:check` PASS).
- **Files changed:** `src/core/SPEC.md`, `src/core/CLAUDE.md`, `docs/adr/0002-money-integer-ore.md`,
  `docs/tasks/T001-core-money.md`, `data/facts.json`, `docs/facts-log.md`, `docs/STATUS.md`.
- SPEC-QUESTION: `@actual-app/api` amount representation [?]; re-run
  `/reverify-facts actual.api.amount_integer_minor_unit` in a session with web access. Does not block
  T001.

## Decisions and assumptions (with labels)

- Money is integer øre (ADR 0002).
- Representation: branded safe-integer `number`, with `bigint` only inside rate arithmetic (decided
  with the owner in the spec phase, 2026-12-07; ADR 0002 updated). Reasons: config and JSON already
  hold øre as plain numbers, `JSON.stringify` cannot serialise `bigint`, and the headroom of
  2^53 − 1 øre (about 90 × 10^12 NOK) is far above any personal-finance amount.
- `Number.MAX_SAFE_INTEGER` is 2^53 − 1 [V] (ECMAScript specification); every result outside that
  range throws `RangeError`.
- Actual Budget uses integer amounts in the minor unit [L] (research); the primary-source check of
  fact `actual.api.amount_integer_minor_unit` is still [?] (no web access in the spec session). The
  decision does not depend on it: any conversion would live in `actual-sync`.
- Parsing is strict (`-?digits(.dd)?`); adapters normalise bank formats first.
- Five rounding modes, no default; tax/loan rules pick their mode per rule from primary sources.
- Data-dependent failures return `MoneyResult`; programmer errors and overflow throw `RangeError`.
- Credit notes: `applyCredit` on non-negative magnitudes, over-credit is an error (owner choice).
  Matching credit notes to originals is out of scope (reconcile/ingest).
- Signed Money: negative = money out (debit). Bank sign conventions are normalised in adapters.
- `MoneyResult` is local to Money; the general Result type (later task) may replace it if it keeps
  the same shape.
