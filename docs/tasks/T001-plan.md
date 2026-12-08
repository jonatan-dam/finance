# Plan: T001 Money as integer øre

Inputs: `src/core/SPEC.md` § Money (approved 2026-12-07), `src/core/CLAUDE.md`, ADR 0002 (accepted),
the approved tests `src/core/money.*.test.ts` (8 files, 450 tests), `tests/helpers/money.ts` and
`fixtures/core/money-rounding-table.json`. Type `feature`, risk `money`, `allow_deps: false`.

Approach: replace the interface stubs in `src/core/index.ts` with the implementation, split over a few
internal files inside `src/core`. `index.ts` becomes a list of re-exports; `types.ts` stays as it is.
Each step moves one group of functions out of the stubs and re-exports it from `index.ts`, so the test
files go green one by one. No new dependency. No change to tests, fixtures, SPEC or ADR.

## Steps (at most 7)

1. **Internal exact-arithmetic helpers**: `src/core/exact.ts` (new, not exported from `index.ts`).
   - `MAX_SAFE_BIG = BigInt(Number.MAX_SAFE_INTEGER)`.
   - `moneyFromBig(n: bigint): Money`: throws `RangeError` if |n| > `MAX_SAFE_BIG`, else
     `Number(n) as Money` (a `bigint` has no -0, so the result is never -0).
   - `roundDiv(num: bigint, den: bigint, mode: RoundingMode): bigint`: exact `num ÷ den` rounded once
     (normalise den > 0; truncated quotient, floor, ceil; the half modes compare `2 × remainder` with
     `den`; half-even picks the even neighbour). Exhaustive `switch` over the five modes with a
     `never` check, no default mode.
   - `parseDecimal(s, maxDecimals)`: the shared strict grammar `^(-?)([0-9]+)(?:\.([0-9]+))?$`.
     Order of checks: `""` → `empty`; no grammar match → `syntax`; more than `maxDecimals` fractional
     digits → `too-many-decimals`. Returns sign, integer digits and fraction digits as strings.
   Done when `pnpm typecheck` passes (the helpers are covered through the public functions in steps 2–5).

2. **Construction, parsing and formatting**: `src/core/money.ts` (new), `src/core/index.ts`.
   - `ZERO`, `ore` (`Number.isSafeInteger` else `RangeError`; `n === 0 ? 0 : n` drops -0),
     `kroner` (`Number.isInteger(n)` and `Number.isSafeInteger(n * ORE_PER_KRONE)` else `RangeError`;
     -0 normalised), `isMoney` (`typeof x === "number" && Number.isSafeInteger(x) && !Object.is(x, -0)`),
     `toOre`.
   - `parseMoney`: `parseDecimal(s, 2)`, then value = `BigInt(int + frac.padEnd(2, "0"))` with sign,
     then `out-of-range` if |value| > `MAX_SAFE_BIG`. Every error carries `input: s`.
   - `toDecimalString`: string arithmetic only: `String(abs)` padded to 3 digits, split before the last
     two; prefix `-` for negative values. No division on the amount.
   Done when `pnpm test -- src/core/money.construction.test.ts src/core/money.parse.test.ts` passes.

3. **Arithmetic and comparison**: `src/core/money.ts`, `src/core/index.ts`.
   - `add`/`subtract`: compute in `number`, then `Number.isSafeInteger(result)` else `RangeError`
     (sound: inputs are safe integers, and a true result beyond ±(2^53 − 1) rounds to at least
     ±2^53, which is not safe). Normalise -0 at every return through one internal `norm()`.
   - `negate`/`reverse` (`0 - m`, normalised), `abs`; `sum` = left fold of `add` from `ZERO`
     (decision D3 below).
   - `compare`, `equals`, `lessThan`, `greaterThan`, `isZero`, `isNegative`, `isPositive`, `sign`.
   - `min`/`max`: throw `RangeError` when called with no arguments at runtime (`first === undefined`
     via a rest-parameter check), even though the types require one.
   - `withinTolerance`: `RangeError` if `tolerance < 0`; compare |a − b| in `bigint`, because the
     difference can exceed the safe range (tests expect a boolean there, not a throw).
   Done when `pnpm test -- src/core/money.arithmetic.test.ts` passes.

4. **Rates and rounding**: `src/core/rate.ts` (new), `src/core/index.ts`.
   - Rate representation: a module-private class with `readonly num: bigint` and `readonly den: bigint`
     (den = 10^scale), returned as the opaque `Rate`; an internal `rateParts(r)` throws `TypeError` for
     anything not built by this module. Scale goes up to 20 (an 18-decimal percent ÷ 100), so the
     scale is not fixed at 18.
   - `parseRate`: `parseDecimal(s, 18)`; no `out-of-range` (huge integer parts are fine in `bigint`).
     `parsePercent`: same parse, den × 100 (exact).
   - `multiply`: `moneyFromBig(roundDiv(m × num, den, mode))`. `addPercent`: `m × (den + num) / den`.
     `removePercent`: `RangeError` if `den + num === 0n`, else `m × den / (den + num)`.
   - `percentOf`: `RangeError` unless `decimals` is an integer in 0–10; `whole === 0` → `zero-whole`;
     else `roundDiv(part × 100 × 10^decimals, whole, mode)` formatted with exactly `decimals`
     fractional digits (no `.` for 0). A rounded `0n` formats as `"0"`/`"0.00"`, never `"-0"`
     (decision D1).
   - `roundTo`: `RangeError` unless `step` is a positive safe integer; `moneyFromBig(roundDiv(m, step,
     mode) × step)`.
   - All amount arithmetic in this file is `bigint`; the only `number` operations are argument checks.
   Done when `pnpm test -- src/core/money.rates.test.ts` passes, including the `@ts-expect-error`
   checks under `pnpm typecheck`.

5. **Allocation and accounting**: `src/core/allocation.ts` and `src/core/accounting.ts` (new),
   `src/core/index.ts`.
   - `allocate(m, n)`: `RangeError` unless `n` is a positive safe integer; split |m| as quotient and
     remainder (`bigint`), the first `remainder` parts get one extra øre, negate for m < 0, zero parts
     are `0` not `-0`.
   - `allocateByWeights(m, ws)`: `RangeError` for an empty list, any weight that is not a non-negative
     safe integer, or a zero total. In `bigint` (|m| × w can exceed 2^53): base = ⌊|m| × w / W⌋,
     remainder = |m| × w mod W; give the leftover øre one each by largest remainder, ties to the lower
     index (stable sort on index); zero weights always get `0`; negate for m < 0.
   - `applyCredit`: `negative-amount` if either is negative; `over-credit` with `excess = c − o` if
     c > o; else `ok(o − c)`. `toDebitCredit` / `fromDebitCredit` (`negative-amount` if a column is
     negative; `credit − debit` cannot leave the safe range for non-negative columns).
     `runningBalance`: fold with `add` (throws `RangeError` on overflow), one element per delta.
   Done when `pnpm test -- src/core/money.allocation.test.ts src/core/money.accounting.test.ts` passes.

6. **Wire-up, invariants and review checks**: `src/core/index.ts`, task Progress.
   - `index.ts` holds only the type re-exports from `types.ts` and value re-exports from the internal
     files; remove the `eslint-disable` stub comment and every "not implemented" stub.
   - Self-review for criterion 21: no `/`, `%`, `*`, `Math.round`/`floor`/`ceil`/`trunc` or
     `parseFloat`/`Number(string)` on amounts outside the `bigint` paths
     (`grep -nE "Math\.|parseFloat|Number\(" src/core/*.ts` and read each hit).
   - Record decisions D1–D3 and the step results in the task's Progress for the review gate.
   Done when `pnpm test -- src/core` is fully green (450/450) and `pnpm check` passes.

## Files to touch

- `src/core/exact.ts` (new): `MAX_SAFE_BIG`, `moneyFromBig`, `roundDiv`, `parseDecimal`; internal only.
- `src/core/money.ts` (new): construction, parsing, formatting, arithmetic, comparison.
- `src/core/rate.ts` (new): Rate representation, `parseRate`, `parsePercent`, `multiply`, `addPercent`,
  `removePercent`, `percentOf`, `roundTo`.
- `src/core/allocation.ts` (new): `allocate`, `allocateByWeights`.
- `src/core/accounting.ts` (new): `applyCredit`, `toDebitCredit`, `fromDebitCredit`, `runningBalance`.
- `src/core/index.ts`: stubs replaced by re-exports; the public surface is unchanged.
- `docs/tasks/T001-core-money.md` (Progress only) and `docs/STATUS.md`: hand-off.
- Not touched: `src/core/types.ts`, all `*.test.ts`, `tests/helpers/money.ts`, the fixture,
  `SPEC.md`, ADR 0002.

## Acceptance criteria

Numbered 1–23 in the task file's order.

- [ ] 1 `ore`: step 2, `src/core/money.construction.test.ts`
- [ ] 2 `kroner`: step 2, `src/core/money.construction.test.ts`
- [ ] 3 `isMoney`: step 2, `src/core/money.construction.test.ts`
- [ ] 4 `parseMoney` grammar and exact values: steps 1–2, `src/core/money.parse.test.ts`
- [ ] 5 `parseMoney` error kinds with input: steps 1–2, `src/core/money.parse.test.ts`
- [ ] 6 `toDecimalString` form and round trip: step 2, `src/core/money.parse.test.ts`
- [ ] 7 `add` … `abs`, `sum([])`: step 3, `src/core/money.arithmetic.test.ts`
- [ ] 8 comparisons, `min()`/`max()` empty: step 3, `src/core/money.arithmetic.test.ts`
- [ ] 9 `withinTolerance`: step 3, `src/core/money.arithmetic.test.ts`
- [ ] 10 `parseRate`/`parsePercent`: steps 1 and 4, `src/core/money.rates.test.ts`
- [ ] 11 rate functions round once, rounding table: steps 1 and 4, `src/core/money.rates.test.ts`
- [ ] 12 no default mode (`@ts-expect-error`): step 4, `pnpm typecheck` + `src/core/money.rates.test.ts`
- [ ] 13 `removePercent`/`percentOf` structural errors: step 4, `src/core/money.rates.test.ts`
- [ ] 14 `roundTo` multiples and step check: step 4, `src/core/money.rates.test.ts`
- [ ] 15 `allocate`: step 5, `src/core/money.allocation.test.ts`
- [ ] 16 `allocateByWeights`: step 5, `src/core/money.allocation.test.ts`
- [ ] 17 `applyCredit`: step 5, `src/core/money.accounting.test.ts`
- [ ] 18 `toDebitCredit`/`fromDebitCredit`: step 5, `src/core/money.accounting.test.ts`
- [ ] 19 `runningBalance`: step 5, `src/core/money.accounting.test.ts`
- [ ] 20 no -0, no unsafe Money: steps 1–5 (`moneyFromBig`, `norm`), `src/core/money.invariants.test.ts`
- [ ] 21 no floats on amounts, `bigint` rate arithmetic: steps 1, 4 and 6, near-limit tests in
  `src/core/money.rates.test.ts` + the step 6 grep and the review gate
- [ ] 22 exports and import boundary: step 6, `src/core/money.exports.test.ts` + `pnpm lint`
- [ ] 23 ADR 0002 accepted with the comparison: done before this phase (Progress); checked by review
  reading `docs/adr/0002-money-integer-ore.md`

## Decisions on the open SPEC-QUESTIONs (for the plan gate)

The tests leave these open; the plan picks one so the implementer does not have to. The owner can
override at the plan gate; none needs a SPEC or test change.

- **D1** `percentOf` when a negative exact value rounds to zero: returns `"0"` / `"0.00"`, never
  `"-0"`. Reason: the SPEC bans -0 for Money, and `bigint` formatting gives this naturally [L].
- **D2** `parseMoney` with 3+ decimals and a value outside the safe range: `too-many-decimals`.
  Reason: the grammar checks run before the value is computed; the tests accept either [V] (test file).
- **D3** `sum` when a partial sum leaves the safe range but the total is inside (e.g. [MAX, 1, −1]):
  throws `RangeError`, as a left fold of `add`. Reason: SPEC invariant "`sum(xs)` equals left-fold
  `add` over xs" [V] (SPEC § Property-test invariants); `runningBalance` behaves the same way.

## Risks

- **The tests have never run against an implementation** [V] (test-writer note). A test may encode a
  wrong expectation. Mitigation: approved tests are frozen; if one looks wrong, the implementer stops,
  writes the case into Progress and does not edit the test.
- **Structural constants look like literals**: 100 øre per krone, 2 Money decimals, 18 rate decimals,
  `percentOf` decimals 0–10. These are SPEC definitions, not rates, limits or tax values, so the
  data/ rule does not apply [L]. Mitigation: named constants in `exact.ts`/`money.ts`/`rate.ts` with a
  comment pointing to the SPEC; no rate value appears in code (rates come from callers).
- **`number` addition near the limit**: `add`/`subtract`/`kroner` rely on "a true result beyond the
  safe range never rounds back into it" [L] (IEEE 754 rounding is monotonic and 2^53 is exact).
  Mitigation: the limit tests in `money.arithmetic.test.ts` and `money.construction.test.ts`; if any
  fails, switch these functions to `bigint` + `moneyFromBig`.
- **Rate scale**: `parsePercent` of an 18-decimal string needs scale 20; a representation with a fixed
  10^18 denominator would lose digits [V] (test "a percent with 18 decimals is kept exactly").
  Mitigation: store `den` per Rate (step 4).
- **Opaque `Rate` forgery**: a caller could cast any object to `Rate`. Mitigation: `rateParts` checks
  `instanceof` and throws `TypeError` [L]; not a SPEC requirement, kept small.
- **Lint on new internal files**: the module-boundary rule only restricts imports from outside a
  module, so sibling imports inside `src/core` are allowed [L]. Check with `pnpm lint` in step 6.
- **Size**: about 400 lines of code across five files; fits one implementer session [L].
- Open, not blocking: fact `actual.api.amount_integer_minor_unit` is still [?]; it does not affect
  T001 (any conversion lives in `actual-sync`).

## Check commands

- `pnpm check:fast` after each step, plus the step's `pnpm test -- <file>`.
- `pnpm test -- src/core` at the end of step 6 (expect 450 passing).
- `pnpm check` before `/end-session`.
