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

- **Phase and state:** implement done (plan steps 1–6); ready for the review gate. One check that
  T001 does not touch fails (see Failing checks); this role cannot fix it. Three later implement
  sessions (all 2026-12-08) re-ran every check, found the same result and changed no code. `main`
  (at "Pass each role's effort to the CLI in runner sessions (#5)") still has the old test. Blocked
  on the owner: do not restart the implement phase until the runner test is fixed; send T001 to the
  review gate instead.
- **Done (implement phase, all sessions):** `src/core/exact.ts`, `src/core/money.ts`,
  `src/core/rate.ts`, and in this session `src/core/allocation.ts` (`allocate`, `allocateByWeights`,
  all in bigint) and `src/core/accounting.ts` (`applyCredit`, `toDebitCredit`, `fromDebitCredit`,
  `runningBalance`). `index.ts` now holds only re-exports; the stubs and the stub `eslint-disable`
  comment are gone. Commits: "T001: internal bigint helpers for exact rounding and decimal parsing",
  "T001: Money construction, parsing and formatting", "T001: Money arithmetic and comparison",
  "T001: rates, percentages and rounding in bigint", "T001: allocation and accounting helpers;
  index.ts is re-exports only".
- **Step 6 no-float review (criterion 21):** grep for `Math.`, `parseFloat`, `Number(`, `/`, `%`
  and `*` in `src/core/*.ts` (tests excluded). Every `/`, `%` and `*` on amounts is on `bigint`,
  except `kroner`'s `n * 100`, which `Number.isSafeInteger` checks. `Number(n)` appears only in
  `moneyFromBig`, after the range check. `add`/`subtract` use `number` with the same safe-integer
  check (see Decisions).
- **Next step:** review gate (`/review-task T001`, `/security-pass T001`). Before the merge, the
  owner brings the runner test below in line with the role config, so `pnpm check` is fully green.
- **Failing checks:** `pnpm check` stops at `test:tools`: the runner dry-run test (A12) in the
  runner flow tests expects the planner role with permission mode `default`. Owner commit 78d81fa
  (outside T001) set it to `acceptEdits` in the role config but did not update the test. T001
  changes neither file, and this role may not edit either. Every other step passes: typecheck, lint,
  format:check, `pnpm test` (450/450 in `src/core`), test:golden (no files yet), fixtures:check,
  secrets:scan and public:check (each run on its own after the failure). Confirmed three more times
  on 2026-12-08: still the only failure.
- **Files changed (implement phase):** `src/core/exact.ts`, `src/core/money.ts`,
  `src/core/rate.ts`, `src/core/allocation.ts`, `src/core/accounting.ts`, `src/core/index.ts`,
  `docs/tasks/T001-core-money.md`, `docs/STATUS.md`. The 2026-12-08 sessions changed only this file.
- The earlier TEST-DISPUTE (`roundTo` and `-0`) is resolved by the test fix in commit 65dc068.
- SPEC-QUESTIONs D1–D3 (from the tests phase) are decided in the plan and implemented: `percentOf`
  never returns `"-0"` (D1), `parseMoney` reports `too-many-decimals` before `out-of-range` (D2), and
  `sum` is a left fold of `add` (D3).
- SPEC-QUESTION (open, does not block T001): `@actual-app/api` amount representation [?]; re-run
  `/reverify-facts actual.api.amount_integer_minor_unit` in a session with web access.
- Lint note for the owner (from the tests phase, still open): the module-boundary rule flags
  test-helper imports from `src/core/*.test.ts`. Each one carries an `eslint-disable-next-line`
  comment. Consider exempting `tests/helpers/` in the ESLint config.

## Decisions and assumptions (with labels)

- Implement phase: in `allocateByWeights` a zero weight never gets an extra øre. The leftover is
  smaller than the number of positive remainders, and the loop stops at the first zero remainder
  [V] (leftover = Σr ÷ W with every r < W; the property test compares with the reference).
- Implement phase: `applyCredit` checks `negative-amount` before `over-credit` [L] (the test with a
  negative original and a larger credit expects `negative-amount`).

- Implement phase: `add`/`subtract`/`kroner` compute in `number` and reject a result that is not a
  safe integer. This works because a true result beyond ±(2^53 − 1) rounds to at least ±2^53 [L]
  (plan risk; the limit tests pass). `withinTolerance` compares in `bigint`.
- Implement phase: a value cast to `Rate` that was not built by `parseRate`/`parsePercent` makes the
  rate functions throw `TypeError` [L] (plan risk; not a SPEC requirement).
- Implement phase: JavaScript `%` gives `-0` for an exact negative dividend [V] (ECMAScript
  Number::remainder; checked with `node -e`). This is the basis of the TEST-DISPUTE.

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
