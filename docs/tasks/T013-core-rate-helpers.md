---
id: T013
title: Core Rate addition, maximum and canonical string
module: core
type: feature
risk: money
spec: src/core/SPEC.md#money
allow_deps: false
paths: []
created: 2026-12-11
---
## Goal

Add three exact operations on the opaque `Rate` type to `src/core` (SPEC, tests, code):

- the sum of two rates (the planner's stressed rate is rate + a percentage-point addition);
- the larger of two rates, or a comparison (stressed rate = the larger of that sum and a minimum);
- a canonical decimal string for a rate that `parseRate` reads back to the same rate (the planner's
  scenario document stores rates as percent strings, so a percent form is also needed).

- `multiplyDivide(m: Money, rate: Rate, divisor: number, mode: RoundingMode): Money`: the exact
  rational `m × rate ÷ divisor`, rounded once (`divisor` an integer ≥ 1, otherwise `RangeError`).
  Loans needs it for a month's interest, balance × annual rate ÷ 12, because rate ÷ 12 is not an exact
  decimal and rounding twice is not allowed (`src/loans/SPEC.md` § Amortisation, T012).
- the rate comparison above must also let loans check that a rate is ≥ 0 (compare with
  `parseRate("0")`, or a sign function).

Needed by the planner (T006, `src/planner/SPEC.md` § Needed from other modules) and by loans (T012).
Starts after the T006 spec gate.

## Acceptance criteria (copied from the approved SPEC section)

From `src/core/SPEC.md` § Acceptance criteria › Rate helpers (T013); draft until the spec gate.

- [ ] R1 `addRates` and `subtractRates` return the exact sum and difference (every example in "Rate helpers (T013)" under Synthetic examples passes, including `0.1 + 0.2` giving `"0.3"`), for rates from `parseRate`, `parsePercent` and earlier `addRates`/`subtractRates` results.
- [ ] R2 `compareRates`, `rateEquals` and `rateSign` agree with the exact value, independent of representation: `parseRate("0.5")`, `parseRate("0.50")` and `parsePercent("50")` are all equal; `parseRate("-0")` has sign 0.
- [ ] R3 `maxRate`/`minRate` return the argument with the largest/smallest value; with ties, the earliest such argument (checked with `===`); calling either with no arguments throws `RangeError`.
- [ ] R4 `rateToDecimalString` and `rateToPercentString` return the canonical form (optional `-`, no leading zeros, no trailing zeros, no trailing `.`, `"0"` for zero, never `"-0"`, no exponent); every string example passes.
- [ ] R5 `parsePercent(rateToPercentString(r))` is ok and `rateEquals` r for every Rate (property test over rates from `parseRate`, `parsePercent`, `addRates`, `subtractRates`).
- [ ] R6 `parseRate(rateToDecimalString(r))` is ok and `rateEquals` r whenever the string has at most 18 fractional digits, and returns `too-many-decimals` otherwise (example: `parsePercent("0.000000000000000001")`).
- [ ] R7 For a canonical string s (already in the canonical form), `rateToDecimalString(unwrap(parseRate(s))) === s` and `rateToPercentString(unwrap(parsePercent(s))) === s`.
- [ ] R8 `multiplyDivide(m, r, d, mode)` equals the exact `m × r ÷ d` rounded once with each of the five modes (examples, including a tie at ÷ 12 and the case where rounding twice would give a different result), and equals a `bigint` reference computed in the test from the rate's decimal string (property test).
- [ ] R9 `multiplyDivide` with `d = 1` equals `multiply` for every mode; a rounded result outside the safe range throws `RangeError`, while an intermediate product above the safe range with a safe result does not (example with `Number.MAX_SAFE_INTEGER`).
- [ ] R10 `multiplyDivide` throws `RangeError` for a divisor of 0, -12, 1.5, `NaN`, `Infinity` and `2 ** 53`.
- [ ] R11 Omitting the mode of `multiplyDivide` is a type error (`// @ts-expect-error`).
- [ ] R12 Each new function throws `TypeError` for a Rate argument that core did not create (e.g. `{} as Rate`).
- [ ] R13 The ten functions are exported from `src/core/index.ts`; no floating-point arithmetic on rates or amounts (rate code uses `bigint`; checked by review and by property tests with 18- and 20-decimal rates and amounts near the safe limit).

## Progress / hand-off (written by /end-session)

- **Phase and state:** tests written; awaiting the tests gate (`pnpm task approve T013 tests`).
- **Done (tests phase):** interface stubs for the ten functions in `src/core/index.ts` (each body
  `throw new Error("not implemented")`, inside an `eslint-disable no-unused-vars` block that the
  implement phase removes once it moves them into the implementation files). Test files, which map to
  the criteria by their `describe` names:
  - `src/core/rate-helpers.arithmetic.test.ts`: R1 (every addRates/subtractRates example, including
    0.1 + 0.2 = "0.3", 20-decimal and 7 × 10^29 sums, properties against the exact sum, commutative,
    associative, zero, add-back), R2 (0.5 = 0.50 = 50 %, P("8") < R("0.09"), rateSign table including
    `R("-0")`, 20th-decimal comparison, properties: exact comparison/sign, antisymmetric, total order,
    rateEquals ⇔ equal strings), R3 (the SPEC's maxRate/minRate examples, ties return the earliest
    argument by `===`, single argument, no arguments throw RangeError, property against the first
    extreme index). Fails: "not implemented"; the no-arguments test fails because the stub throws
    a plain Error, not RangeError.
  - `src/core/rate-helpers.strings.test.ts`: R4 (every string example, zero in six forms gives "0",
    properties: equals the canonical form of the exact value, parseRate grammar, ≤ 18 percent
    decimals), R5 (percent round trip, 20-decimal example and property), R6 (20- and 19-decimal factor
    strings give `too-many-decimals` with the input, an 18-decimal string reads back, property), R7
    (canonical strings unchanged, examples and property). Fails: "not implemented".
  - `src/core/rate-helpers.multiply-divide.test.ts`: R8 (the SPEC table × five modes, including the
    tie at ÷ 12 and the double-rounding case; property against a `bigint` reference built from the
    recipe's input strings; zero and negation properties), R9 (d = 1 equals `multiply` for every mode
    as a property; MAX × 2 ÷ 2 is MAX; MAX × 2 ÷ 1 and MAX × 1.000000000000000001 rounded up throw
    RangeError), R10 (divisors 0, -0, -12, -1, 1.5, 0.5, NaN, ±Infinity, 2 ** 53 throw RangeError for
    every mode; divisors 1 and MAX are accepted), R11 (`// @ts-expect-error` without a mode), R13
    (18-/20-decimal rates and amounts near the safe limit, examples and property). Fails: "not
    implemented"; the RangeError tests fail because the stub throws a plain Error.
  - `src/core/rate-helpers.exports.test.ts`: R12 (TypeError for `{}`, a Rate-shaped object and a
    null-prototype object in every Rate argument position of all ten functions; fails: the stub
    throws a plain Error, not TypeError) and R13 exports (the ten names are exported functions; these
    10 tests **pass** already, because the stubs are exported; they guard against removal).
  - `tests/helpers/rate.ts`: shared oracle and arbitraries (rate recipes over parseRate,
    parsePercent, addRates and subtractRates; exact values in `bigint` from the input strings; the
    canonical string; equal-value pairs in different representations). Checked once against the
    existing `multiply` with a temporary test, then deleted: the oracle agrees, about half of the pairs
    are equal values, and about 16 % of the rates have 19–20 decimals.
- **Next step:** tests gate (`pnpm task approve T013 tests`); then the implement phase (move the
  stubs from `index.ts` into `rate.ts`, re-export them, remove the eslint-disable block).
- **Failing checks:** `pnpm test -- src/core/rate-helpers`: 187 new tests fail as intended (not
  implemented); 10 export tests pass; all other test files pass. `pnpm typecheck`, eslint and biome
  on the new files, and `pnpm fixtures:check` pass (no new fixtures; examples are inline tables
  from the SPEC).
- **Files changed:** `src/core/index.ts`, the four `src/core/rate-helpers.*.test.ts`,
  `tests/helpers/rate.ts`, this file, `docs/STATUS.md`.
- No facts needed; no open TEST-DISPUTE, SPEC-QUESTION or SCOPE lines. Note: the status line at the
  top of `src/core/SPEC.md` still says the Rate helpers section is a draft awaiting the spec gate; the
  runner started the tests phase, so the gate has passed. A later spec or mechanic session can update
  that line (the test-writer may not edit the SPEC).

## Decisions and assumptions (with labels)

- Exact decimal arithmetic, no floating point, as for the existing `Rate` (T001).
- Names decided in the spec phase (owner's choice, 2026-12-12): `addRates`, `subtractRates`,
  `compareRates`, `rateEquals`, `maxRate`, `minRate`, `rateSign`, `rateToDecimalString`,
  `rateToPercentString`, `multiplyDivide`. `formatPercent` is left to planner-web's display function.
- `subtractRates`, `minRate`, `rateEquals` are added now at the owner's request, beyond what the
  planner and loans need.
- Both strings are kept; the canonical form is the shortest exact decimal. The `parseRate` grammar
  stays at 18 decimals, so the factor string round-trips only up to 18 decimals; the percent string
  always round-trips (every Rate has at most 20 decimals) [V: follows from the T001 grammar].
- `maxRate`/`minRate` ties return the earliest argument (`===`), for deterministic results.
- `multiplyDivide` divisor: a safe integer ≥ 1, otherwise `RangeError`; only the rounded result must
  be in the safe range.
- A non-core Rate throws `TypeError`, matching the existing Rate functions [V: `src/core/rate.ts`].
- No ADR: this extends ADR 0002 (exact `bigint` rate arithmetic) without changing it.
- Tests phase: the R8 property reference is computed from the recipe's input strings, not from
  `rateToDecimalString`, so it does not depend on the code under test [L: reading of "from the
  rate's decimal string"].
- Tests phase: divisor `-0` counts as 0 and must throw `RangeError` [L: SPEC "a safe integer ≥ 1"].
- Tests phase: large synthetic values are built with `"0".repeat(n)`, because the public-repo guard
  flags long digit runs.
