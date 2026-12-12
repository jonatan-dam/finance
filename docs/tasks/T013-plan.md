# Plan: T013 Core Rate addition, maximum and canonical string

Spec: `src/core/SPEC.md` § Public API › Money › "Rate helpers (T013)" (signatures and Rules),
§ Acceptance criteria › Rate helpers (T013) (R1–R13), § Invariants (T013 property invariants),
§ Synthetic examples (Rate helpers and `multiplyDivide` tables). Approved tests:
`src/core/rate-helpers.arithmetic.test.ts`, `src/core/rate-helpers.strings.test.ts`,
`src/core/rate-helpers.multiply-divide.test.ts`, `src/core/rate-helpers.exports.test.ts`, with the
shared helpers in `tests/helpers/rate.ts` and `tests/helpers/money.ts`. All are frozen.

Design:
- **D1 Placement.** All ten functions go in `src/core/rate.ts`, because they need its private
  `ExactRate` class, `makeRate` and `rateParts` (the `instanceof ExactRate` check is what gives the
  `TypeError` for R12). No new file, no change to `exact.ts` except reuse of `roundDiv` and
  `moneyFromBig`. `index.ts` keeps only re-exports, as before the tests phase.
- **D2 Representation stays as it is.** A Rate is `num / den` with `den = 10^k`, `k ≤ 20` [V:
  `src/core/rate.ts`, `parseExact`]. `addRates`/`subtractRates` bring both to the larger `den`
  (`num × (den / partDen)`, exact because both are powers of ten) and return `makeRate(sum, den)`.
  They never multiply the two denominators, so `den` stays ≤ 10^20 (SPEC rule "Decimal size").
- **D3 Comparison by cross-multiplication**: `a.num × b.den` against `b.num × a.den` (both `den`
  positive), in `bigint`. `rateSign` is the sign of `num`. `rateEquals` is `compareRates === 0`.
- **D4 Strings via one fixed scale.** A private helper scales a Rate to the maximum scale,
  `n = num × (10^MAX / den)`, where `MAX = RATE_DECIMALS + PERCENT_DIGITS` (18 + 2 = 20, both
  named constants; `PERCENT_DIGITS = 2` beside the existing `PERCENT = 100n`). The factor string is
  `canonical(formatScaled(n, MAX))` and the percent string is `canonical(formatScaled(n, MAX −
  PERCENT_DIGITS))`, where `canonical` strips trailing zeros of the fraction and then a trailing
  `.`. `formatScaled` already gives no leading zeros, at least one integer digit and never `"-0"`
  (bigint has no -0) [V: `src/core/rate.ts`]. Write powers of ten as `10n ** BigInt(...)`, never
  as long digit literals (the public-repo guard flags long digit runs).
- **D5 `maxRate`/`minRate`.** Check `first === undefined` first and throw `RangeError` (the tests
  call `maxRate()` with no arguments). Then validate every argument with `rateParts` before any
  comparison, so a foreign Rate in any position throws `TypeError`, including `maxRate(bad)` and
  `maxRate(good, good, bad)`. Keep the current best and replace it only on a strict `>` (`<` for
  min), so ties return the earliest argument as the same object (`===`).
- **D6 `multiplyDivide`.** `rateParts(rate)` first (TypeError), then `divisor` must satisfy
  `Number.isSafeInteger(divisor) && divisor >= 1`, otherwise `RangeError` (this rejects 0, -0,
  negatives, fractions, NaN, ±Infinity and 2 ** 53). Result:
  `moneyFromBig(roundDiv(BigInt(m) * num, den * BigInt(divisor), mode))`: one rounding, intermediate
  products unbounded, only the rounded result checked for the safe range (R9). With `divisor = 1`
  this is the same expression as `multiply` (R9). The divisor check is an argument check, the only
  `number` operation allowed (R13).

## Steps (at most 7)

1. Private helpers in `src/core/rate.ts`: the constants `PERCENT_DIGITS` and `MAX_RATE_DECIMALS`
   (derived, D4), a helper that brings a Rate's numerator to a given power-of-ten denominator, the
   fixed-scale helper and `canonical` (D4). Done when `pnpm typecheck` passes.
2. `addRates`, `subtractRates`, `compareRates`, `rateEquals`, `rateSign` in `src/core/rate.ts`
   (D2, D3). Done when the R1 and R2 tests in `rate-helpers.arithmetic.test.ts` pass (after
   step 6, see the note below).
3. `maxRate`, `minRate` in `src/core/rate.ts` (D5). Done when the R3 tests pass.
4. `rateToDecimalString`, `rateToPercentString` in `src/core/rate.ts` (D4). Done when R4–R7 in
   `rate-helpers.strings.test.ts` pass.
5. `multiplyDivide` in `src/core/rate.ts` (D6). Done when R8–R11 and the R13 examples in
   `rate-helpers.multiply-divide.test.ts` pass.
6. `src/core/index.ts`: delete the stub block (the ten stub functions, the `import type { Money,
   Rate, RoundingMode }` line it added, and the `eslint-disable`/`eslint-enable` comments); add the
   ten names to the `./rate.js` re-export block, keeping the section comment "Rate helpers (T013)".
   Done when `pnpm test -- src/core` passes in full (all 197 new tests, R12 TypeError and R13
   export tests included, and every T001 test unchanged).
7. Full check and hand-off: `pnpm check` green; update the task's Progress and `docs/STATUS.md`.
   Done when `pnpm check` passes and `/end-session T013` has printed its marker.

Note: the tests import from `index.ts`, which still holds the stubs until step 6, so steps 2–5
show green only after step 6. To test each step as it goes, the implementer may move each stub's
re-export into the `./rate.js` block as soon as its function exists in `rate.ts` (deleting that
stub); the end state is the same.

## Files to touch

- `src/core/rate.ts`: the ten functions and their private helpers (D1–D6).
- `src/core/index.ts`: remove the stubs and the eslint-disable block; re-export the ten functions
  from `./rate.js`.
- `docs/tasks/T013-core-rate-helpers.md` (Progress), `docs/STATUS.md`: hand-off.

Not touched: the four `src/core/rate-helpers.*.test.ts`, `tests/helpers/rate.ts` (approved,
frozen), `src/core/SPEC.md`, `exact.ts`, `types.ts` (no new type; `Rate` stays opaque).

## Acceptance criteria

- [ ] R1 exact `addRates`/`subtractRates`, every example incl. `0.1 + 0.2 = "0.3"`: steps 2, 6;
  `src/core/rate-helpers.arithmetic.test.ts` (describe "R1").
- [ ] R2 `compareRates`/`rateEquals`/`rateSign` by exact value, `R("-0")` sign 0: steps 2, 6;
  `rate-helpers.arithmetic.test.ts` ("R2").
- [ ] R3 `maxRate`/`minRate` extremes, earliest on ties (`===`), no arguments → `RangeError`:
  steps 3, 6; `rate-helpers.arithmetic.test.ts` ("R3").
- [ ] R4 canonical strings, every string example: steps 1, 4, 6; `rate-helpers.strings.test.ts` ("R4").
- [ ] R5 percent round trip for every Rate: steps 4, 6; `rate-helpers.strings.test.ts` ("R5").
- [ ] R6 factor round trip up to 18 decimals, `too-many-decimals` beyond: steps 4, 6;
  `rate-helpers.strings.test.ts` ("R6").
- [ ] R7 canonical input strings unchanged: steps 4, 6; `rate-helpers.strings.test.ts` ("R7").
- [ ] R8 `multiplyDivide` exact and rounded once, five modes, bigint reference: steps 5, 6;
  `rate-helpers.multiply-divide.test.ts` ("R8").
- [ ] R9 `d = 1` equals `multiply`; only the rounded result is range-checked: steps 5, 6;
  `rate-helpers.multiply-divide.test.ts` ("R9").
- [ ] R10 invalid divisors throw `RangeError`: steps 5, 6; `rate-helpers.multiply-divide.test.ts` ("R10").
- [ ] R11 omitting the mode is a type error: step 5 (the signature keeps `mode` required);
  `pnpm typecheck` over `rate-helpers.multiply-divide.test.ts` (an unused `@ts-expect-error` fails).
- [ ] R12 `TypeError` for a foreign Rate in every position: steps 2–5 (every function goes through
  `rateParts`; D5 validates all `maxRate`/`minRate` arguments), 6; `rate-helpers.exports.test.ts` ("R12").
- [ ] R13 ten exports, no floating point on rates or amounts: step 6 and D1–D6 (only `bigint`
  arithmetic; `number` only in the divisor check and `BigInt(m)`); `rate-helpers.exports.test.ts`
  ("R13"), the 18-/20-decimal and near-safe-limit tests in `rate-helpers.multiply-divide.test.ts`,
  and review.

## Risks

- Representation leaks into results (e.g. `"0.50"` or `"-0"`): avoided by comparing by
  cross-multiplication (D3) and by building strings from one fixed scale and trimming (D4); the
  property tests compare against the exact value [V: approved tests].
- Denominator growth in repeated `addRates`: avoided by using the larger denominator, not the
  product (D2); otherwise strings would exceed 20 decimals and break R4/R5.
- `maxRate(bad)` with a single argument, or a foreign Rate in a position that would not change the
  result, must still throw `TypeError`: D5 validates every argument before comparing.
- `maxRate()` with no arguments: `first` is `undefined`; the `RangeError` check must come before
  `rateParts`, which would otherwise throw `TypeError`.
- `-0` as a divisor: `-0 >= 1` is false, so it throws `RangeError` as the test expects [L: tests
  phase decision, SPEC "a safe integer ≥ 1"].
- Literal rule: `20`, `18`, `2` are representation sizes, not rates or limits; they are derived
  from the existing `RATE_DECIMALS` and a new named `PERCENT_DIGITS`, not written as bare numbers
  in expressions. Divisor 12 belongs to loans, never to core.
- Public-repo guard: no long digit runs in code or comments; write powers of ten with `**`.
- Spec status line: the top of `src/core/SPEC.md` still calls the Rate helpers section a draft,
  although the spec gate passed. The implementer may not edit the SPEC; leave it for a spec or
  mechanic session and note it in the hand-off.
- No dependency, no fact, no config: nothing from `data/` is read (SPEC § Config options).

## Check commands

- `pnpm test -- src/core` after each step once step 6 is done; `pnpm check:fast` after each step.
- `pnpm check` before `/end-session`.
