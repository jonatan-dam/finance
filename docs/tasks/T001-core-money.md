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

Copied from `src/core/SPEC.md` § Acceptance criteria › Money (T001), approved at the spec gate
(2026-12-07).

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

- **Phase and state:** plan done (2026-12-08); `docs/tasks/T001-plan.md` is ready for the plan gate.
  Spec and tests gates approved 2026-12-07.
- **Done (plan phase):** the plan: 6 steps. Internal `bigint` helpers (`exact.ts`),
  construction/parse/format and arithmetic/comparison (`money.ts`), rates and rounding (`rate.ts`),
  allocation and accounting (`allocation.ts`, `accounting.ts`), then `index.ts` as re-exports plus a
  no-float self-review. No dependency, no test, SPEC or ADR change. Every criterion maps to a step and
  a test file. Commit: "T001: hand-off plan".
- **Open for the plan gate:** the plan decides the three test-phase SPEC-QUESTIONs below (D1–D3 in
  the plan); the owner can override any of them at the gate.
- **Next step:** owner runs the plan gate (`pnpm task approve|reject T001 plan`); then the implement
  phase follows `docs/tasks/T001-plan.md` step 1.
- **Failing checks:** none new. The 408 Money tests still fail on the stubs, as expected until
  implementation.
- **Files changed (plan phase):** `docs/tasks/T001-plan.md`, `docs/tasks/T001-core-money.md`,
  `docs/STATUS.md`.
- **Criterion 23 (ADR 0002 accepted):** done before the plan phase. The ADR status line no longer
  carries the "binding once the T001 spec gate approves" condition, and the SPEC status line says the
  Money section is approved. The plan needs no ADR or SPEC step; review only confirms it.
- **Done (tests phase):** interface stubs in `src/core/index.ts` and `src/core/types.ts` (exactly the
  SPEC signatures; every function throws "not implemented", `ZERO` is the constant 0); 450 tests in 8
  files; shared helpers with a `bigint` reference for exact rational rounding in
  `tests/helpers/money.ts`; synthetic rounding-table fixture `fixtures/core/money-rounding-table.json`.
  fast-check runs use a fixed seed (4242) and `includeErrorInReport`. Commit: "T001: hand-off tests".
- **Test files** (criteria numbered 1–23 in the order listed above):
  - `src/core/money.construction.test.ts`: criteria 1–3 (`ore`, `kroner`, `isMoney`), plus `ZERO`
    and `toOre`. Fails: stubs throw "not implemented".
  - `src/core/money.parse.test.ts`: criteria 4–6 (`parseMoney` grammar, exact values, error kinds
    with input, `toDecimalString` canonical form and round trip); all parsing synthetic examples.
    Fails: stubs throw.
  - `src/core/money.arithmetic.test.ts`: criteria 7–9 (`add`…`abs` exact with `RangeError` at the
    limits, `sum([])`, all comparisons against integer order, `min()`/`max()` with no arguments,
    `withinTolerance` including |a − b| beyond the safe range). Fails: stubs throw.
  - `src/core/money.rates.test.ts`: criteria 10–14 and 21 (`parseRate`/`parsePercent` grammar and
    exact ÷ 100; rounding table from the fixture for all five functions and modes; all rate
    synthetic examples; properties against the `bigint` reference; rounding invariants; exactness near
    ±MAX_SAFE_INTEGER, e.g. rate 0.999999999999999999; `// @ts-expect-error` for an omitted mode;
    structural `RangeError`s). Fails: stubs throw.
  - `src/core/money.allocation.test.ts`: criteria 15–16 (synthetic examples, -0 parts, sign rule,
    largest remainder with lower-index ties against a reference, invalid `n` and weights). Fails: stubs throw.
  - `src/core/money.accounting.test.ts`: criteria 17–19 (`applyCredit`, `toDebitCredit`,
    `fromDebitCredit`, `runningBalance`, synthetic examples and properties). Fails: stubs throw.
  - `src/core/money.invariants.test.ts`: criterion 20 (no function returns -0 or a non-safe-integer
    Money, a property per function group) and the Money brand (`@ts-expect-error`). Fails: stubs throw.
  - `src/core/money.exports.test.ts`: criterion 22 (every SPEC function and type exported from
    `index.ts`; no file outside `src/core` imports a core file other than its index). **Passes by
    design:** it checks the interface stubs, which this phase delivers.
- **Pass by design (42 of 450):** 38 export-surface checks (36 functions, `ZERO`, types), the
  import-boundary scan, 2 `ZERO` checks (a constant in the stub), and the fixture's
  `"_synthetic": true` check. All other 408 tests
  fail, each because a stub throws "not implemented" (`toThrow(RangeError)` tests receive the stub's
  plain `Error`); none fail for a syntax, import or fixture reason.
- **Not covered by tests:** criterion 23 (ADR 0002 accepted) is a document check for review.
  Criterion 21 (no floats on amounts) is covered by review plus the near-limit tests.
- **Hand-computed expectations** near the safe limit were checked against the `bigint` reference
  (`node -e`, read-only). The tests have not been run against any implementation: the guard keeps
  the test-writer from writing a scratch implementation, even outside the repository.
- **Lint note for the owner:** the module-boundary rule in `eslint.config.mjs` flags imports of
  `tests/helpers/money.ts` from `src/core/*.test.ts` (and the helper's type import of
  `src/core/index.ts`) as cross-module deep imports. Each such import has an
  `eslint-disable-next-line no-restricted-imports` comment with a reason. Consider exempting test
  helpers in the ESLint config; then the comments can go.
- **Files changed (tests phase):** `src/core/index.ts`, `src/core/types.ts`, `src/core/money.*.test.ts`
  (8 files), `tests/helpers/money.ts`, `fixtures/core/money-rounding-table.json`,
  `docs/tasks/T001-core-money.md`, `docs/STATUS.md`.
- SPEC-QUESTION: `percentOf` when a negative exact value rounds to zero (e.g. part −1, whole 1000,
  0 decimals, `toward-zero`): is the string `"0"` or `"-0"`? Not tested; the property test skips
  this case. Plan D1: `"0"` (no -0 anywhere), pending the plan gate.
- SPEC-QUESTION: `parseMoney` for a string with 3+ decimals whose value is also outside the safe
  range: `too-many-decimals` or `out-of-range`? The tests accept either kind for that case only.
  Plan D2: `too-many-decimals` (grammar checks first), pending the plan gate.
- SPEC-QUESTION: `sum` when a partial sum leaves the safe range but the total is inside (e.g.
  [MAX, 1, −1]): `RangeError` (a left fold of `add`) or the exact total? Not tested; the overflow
  tests use lists whose total is out of range. Plan D3: `RangeError`, following the SPEC invariant
  "`sum(xs)` equals left-fold `add`", pending the plan gate.
- SPEC-QUESTION (from the spec phase): `@actual-app/api` amount representation [?]; re-run
  `/reverify-facts actual.api.amount_integer_minor_unit` in a session with web access. Does not block
  T001.

## Decisions and assumptions (with labels)

- Plan phase: D1 `percentOf` never returns `"-0"` [L]; D2 `parseMoney` reports `too-many-decimals`
  before `out-of-range` [L]; D3 `sum` is a left fold of `add` and throws on a partial overflow [V]
  (SPEC § Property-test invariants). All three await the plan gate.
- Plan phase: a Rate stores its own power-of-ten denominator, because `parsePercent` of an
  18-decimal string needs scale 20 [V] (test "a percent with 18 decimals is kept exactly").
- Plan phase: 100 øre per krone, the decimal limits 2 and 18 and the `percentOf` range 0–10 are SPEC
  definitions, not rates or limits from data/; they become named constants [L].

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
- Tests phase: Rate is opaque, so two Rates count as equal when `multiply` gives the same result for
  a fixed set of probe amounts (including ±MAX_SAFE_INTEGER) in every mode [L] (decision of the test
  writer; deep equality would tie the tests to one internal representation).
- Tests phase: a `-0` ban covers every returned Money, including the zero parts of `allocate` and
  `allocateByWeights` for a negative amount and both columns of `toDebitCredit(ZERO)` [V] (SPEC
  invariant "every returned Money … !Object.is(m, -0)").
- Tests phase: `withinTolerance` must return a boolean, not throw, when |a − b| is beyond the safe
  range [L] (the criterion "true exactly when |a − b| ≤ t" covers all Money; only a negative
  tolerance throws).
