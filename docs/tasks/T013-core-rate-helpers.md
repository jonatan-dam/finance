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

TEST-DISPUTE: src/core/rate-helpers.arithmetic.test.ts > R2 … > compareRates is antisymmetric, equals the sign of the difference, and rateEquals ⇔ compareRates = 0 (property): line 191 checks `expect(compareRates(rb, ra)).toBe(-ab)`. When the rates are equal, `ab` is `0`, so `-ab` is `-0`, and `toBe` compares with `Object.is`, where `0` and `-0` differ. No implementation that follows the SPEC (`-1 | 0 | 1`) can pass: the reflexive case `compareRates(x, x)` would have to equal its own negation under `Object.is`. Counterexample from fast-check (seed 4242): `parseRate("0")` vs `parseRate("0.0")`. Suggested fix: compare `compareRates(rb, ra) === -ab` or normalise with `-ab || 0`. Every other core test (2223) passes with the implementation in commit "T013: Rate helpers in rate.ts, re-exported from index.ts".

Test fix for the dispute (reopened tests gate): the assertion now normalises with `-ab || 0`, so
`-0` reads as `0`; `pnpm test -- src/core` passes 2224 of 2224. Waiting for the owner to approve the tests gate.

- **Phase and state:** implement, **blocked by the TEST-DISPUTE above**; the runner sends the task
  back to the tests gate. No other open questions.
- **Done (implement phase):** plan steps 1–6: all ten functions and their private helpers in
  `src/core/rate.ts` (plan D1–D6, no deviation); the stubs in `src/core/index.ts` replaced by
  re-exports from `./rate.js`. Commit: "T013: Rate helpers in rate.ts, re-exported from index.ts".
- **Earlier phases:** spec, tests and plan approved. Frozen tests: `src/core/rate-helpers.*.test.ts`;
  helpers in `tests/helpers/rate.ts`.
- **Next step:** the tests gate fixes the disputed assertion (line 191 of
  `src/core/rate-helpers.arithmetic.test.ts`); then an implement session runs `pnpm test -- src/core`
  and `pnpm check` (plan step 7) and hands off. No code change is expected.
- **Failing checks:** `pnpm test -- src/core`: 1 of 2224 fails, the disputed property test
  (expects `-0` from `compareRates` for equal rates). `pnpm typecheck` and `pnpm lint` pass;
  `pnpm check` not run because of the known failure.
- **Files changed:** `src/core/rate.ts`, `src/core/index.ts`, `docs/tasks/T013-core-rate-helpers.md`,
  `docs/STATUS.md`.
- Open: the TEST-DISPUTE above. Note: the status line at the top of `src/core/SPEC.md` still calls
  the Rate helpers section a draft; a spec or mechanic session can update it.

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
- Plan phase: the 20-decimal string scale is derived as `RATE_DECIMALS + PERCENT_DIGITS` (18 + 2),
  representation sizes rather than rate or limit values, so the no-literal rule is respected [L].
- Tests phase: large synthetic values are built with `"0".repeat(n)`, because the public-repo guard
  flags long digit runs.
