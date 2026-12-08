# Core: specification

Status: Money section approved at the T001 spec gate (2026-12-07). Dates and Result: not yet specified.

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Shared value types: Money (integer øre), calendar dates without time zones, and Result types for expected failures.

## Public API (TypeScript signatures)

All exports go through `src/core/index.ts`.

### Money

Decided in T001 (ADR 0002): `Money` is a **branded safe-integer `number`** of øre (1 NOK = 100 øre).
Intermediate products in rate arithmetic are computed exactly with `bigint` inside the module and
rounded once, with a mode named at the call site. Money is NOK only and carries no currency code.
Signed: negative means money out of the user's account (debit), positive means money in (credit).

Error policy:
- **Throws `RangeError`** only for programmer errors: a non-safe-integer passed to `ore`/`kroner`,
  any result outside `±Number.MAX_SAFE_INTEGER`, and invalid structural arguments (`n < 1`,
  `step < 1`, invalid weights, `decimals` out of range, negative tolerance).
- **Returns a `MoneyResult`** for failures that depend on input data: parse errors, over-credit,
  negative amounts where magnitudes are required, and division by a zero whole.

```ts
// ---- Types ----

/** Integer number of øre, always a safe integer and never -0. Branded: a plain number is not a Money. */
export type Money = number & { readonly __brand: "Money" };

/** Exact decimal factor parsed from a decimal string (e.g. "0.22"); opaque, never a float. */
export type Rate = { readonly __brand: "Rate" };

/** How an exact value between two representable results is rounded. No default; always named. */
export type RoundingMode =
  | "half-away-from-zero" // ties go away from zero: 2.5 → 3, -2.5 → -3
  | "half-even"           // ties go to the even neighbour: 2.5 → 2, 3.5 → 4
  | "floor"               // toward -∞
  | "ceil"                // toward +∞
  | "toward-zero";        // truncate

/** Success or a typed failure; used for data-dependent failures only. */
export type MoneyResult<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

/** Why a decimal string was not accepted as Money. */
export type MoneyParseError = { readonly kind: "empty" | "syntax" | "too-many-decimals" | "out-of-range"; readonly input: string };

/** Why a decimal string was not accepted as a Rate. */
export type RateParseError = { readonly kind: "empty" | "syntax" | "too-many-decimals"; readonly input: string };

/** Why a credit could not be applied. */
export type CreditError =
  | { readonly kind: "over-credit"; readonly excess: Money }
  | { readonly kind: "negative-amount" };

/** Why debit/credit columns could not be combined. */
export type DebitCreditError = { readonly kind: "negative-amount" };

/** Why a percentage could not be computed. */
export type PercentOfError = { readonly kind: "zero-whole" };

// ---- Construction and conversion ----

/** Zero øre. */
export const ZERO: Money;

/** Money from an integer number of øre; throws RangeError if n is not a safe integer. Normalises -0 to 0. */
export function ore(n: number): Money;

/** Money from a whole number of kroner (n × 100 øre); throws RangeError if n is not an integer or the result is unsafe. */
export function kroner(n: number): Money;

/** True if x is a number that is a safe integer and not -0 (type guard). */
export function isMoney(x: unknown): x is Money;

/** Parse a strict decimal string `-?[0-9]+(\.[0-9]{1,2})?` into Money; nothing else is accepted. */
export function parseMoney(s: string): MoneyResult<Money, MoneyParseError>;

/** Canonical decimal string in kroner with exactly two decimals, e.g. "-1234.56", "0.00"; no separators. */
export function toDecimalString(m: Money): string;

/** The plain integer number of øre, for JSON, SQLite and external APIs. */
export function toOre(m: Money): number;

// ---- Arithmetic (exact; throws RangeError on leaving the safe range) ----

/** a + b. */
export function add(a: Money, b: Money): Money;

/** a − b. */
export function subtract(a: Money, b: Money): Money;

/** Sum of all amounts; ZERO for an empty list. */
export function sum(ms: readonly Money[]): Money;

/** −m. */
export function negate(m: Money): Money;

/** Accounting reversal of an entry: same as negate, named for full reversals and credit notes. */
export function reverse(m: Money): Money;

/** |m|. */
export function abs(m: Money): Money;

// ---- Comparison ----

/** -1, 0 or 1 as a is less than, equal to or greater than b. */
export function compare(a: Money, b: Money): -1 | 0 | 1;

/** a === b. */
export function equals(a: Money, b: Money): boolean;

/** a < b. */
export function lessThan(a: Money, b: Money): boolean;

/** a > b. */
export function greaterThan(a: Money, b: Money): boolean;

/** Smallest amount; throws RangeError for an empty list. */
export function min(first: Money, ...rest: readonly Money[]): Money;

/** Largest amount; throws RangeError for an empty list. */
export function max(first: Money, ...rest: readonly Money[]): Money;

/** m === 0. */
export function isZero(m: Money): boolean;

/** m < 0. */
export function isNegative(m: Money): boolean;

/** m > 0. */
export function isPositive(m: Money): boolean;

/** -1, 0 or 1 by the sign of m. */
export function sign(m: Money): -1 | 0 | 1;

/** True if |a − b| ≤ tolerance; throws RangeError if tolerance is negative. */
export function withinTolerance(a: Money, b: Money, tolerance: Money): boolean;

// ---- Rates and rounding ----

/** Parse a strict decimal factor `-?[0-9]+(\.[0-9]{1,18})?`, e.g. "0.22" or "1.5". */
export function parseRate(s: string): MoneyResult<Rate, RateParseError>;

/** Parse a decimal percent (same syntax as parseRate) and divide by 100 exactly: "22" → 0.22. */
export function parsePercent(s: string): MoneyResult<Rate, RateParseError>;

/** Exact m × rate, rounded once to whole øre with the given mode. */
export function multiply(m: Money, rate: Rate, mode: RoundingMode): Money;

/** Exact m × (1 + pct), rounded once: gross from net, e.g. interest or a fee on top. */
export function addPercent(m: Money, pct: Rate, mode: RoundingMode): Money;

/** Exact m ÷ (1 + pct), rounded once: net from gross when pct is already included. Throws RangeError if 1 + pct is 0. */
export function removePercent(m: Money, pct: Rate, mode: RoundingMode): Money;

/** part ÷ whole × 100 as a decimal string with exactly `decimals` (0–10) fractional digits, e.g. "25.00". */
export function percentOf(part: Money, whole: Money, decimals: number, mode: RoundingMode): MoneyResult<string, PercentOfError>;

/** Round m to a multiple of `step` øre (a positive safe integer), e.g. step 100 for whole kroner. */
export function roundTo(m: Money, step: number, mode: RoundingMode): Money;

// ---- Allocation ----

/** Split m into n parts (n ≥ 1 integer) that sum to m and differ by at most 1 øre; larger magnitudes first. */
export function allocate(m: Money, n: number): Money[];

/** Split m by non-negative safe-integer weights (sum > 0) using largest remainder; ties go to the lower index. */
export function allocateByWeights(m: Money, weights: readonly number[]): Money[];

// ---- Accounting ----

/** Remaining amount after a full or partial credit note: original − credit. Both are non-negative magnitudes; over-credit is an error. */
export function applyCredit(original: Money, credit: Money): MoneyResult<Money, CreditError>;

/** Split a signed amount into debit (money out) and credit (money in) columns; both ≥ 0, at most one non-zero. */
export function toDebitCredit(m: Money): { readonly debit: Money; readonly credit: Money };

/** Combine non-negative debit and credit columns into a signed amount: credit − debit. */
export function fromDebitCredit(cols: { readonly debit: Money; readonly credit: Money }): MoneyResult<Money, DebitCreditError>;

/** Balance after each delta: element i = opening + deltas[0] + … + deltas[i]; empty for no deltas. */
export function runningBalance(opening: Money, deltas: readonly Money[]): Money[];
```

Parsing rules (`parseMoney`, `parseRate`, `parsePercent`):
- `""` → `empty`. Leading or trailing whitespace, `+`, `,`, thousand separators, exponents, `.5`,
  `5.`, `NaN`, `Infinity` → `syntax`. Leading zeros are accepted (`"007"` → 700 øre).
- `parseMoney`: more than 2 fractional digits → `too-many-decimals` (no implicit rounding); a value
  outside the safe range → `out-of-range`. `"-0"` and `"-0.00"` → `0` (never -0).
- `parseRate`/`parsePercent`: more than 18 fractional digits → `too-many-decimals`. Negative rates
  are accepted.

Rounding definitions apply to every function that takes a `RoundingMode`: the exact rational result
is computed first, then rounded once. An exact result that is already representable is returned
unchanged in every mode.

Allocation of a negative amount: `allocate(m, n)` for `m < 0` is `allocate(abs(m), n)` with each part
negated, so the extra øre go to the first parts in both cases. `allocateByWeights` with the same rule;
a zero weight always gets `ZERO`.

### Dates

TBD (spec phase of a later task)

### Result

TBD (spec phase of a later task). `MoneyResult` above is local to Money; the general Result type may
replace it later as long as the shape `{ ok, value } | { ok, error }` is kept.

## Acceptance criteria

### Money (T001)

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

## Invariants

- Money is an integer number of øre, represented as a branded safe-integer `number` (ADR 0002).
- Arithmetic never silently loses øre: rounding is explicit and named at the call site.
- Dates are plain calendar dates (YYYY-MM-DD) unless a timestamp is really needed.
- Pure functions only; no dependency on any other module.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

Property-test invariants for Money (T001):
- Every returned Money satisfies `Number.isSafeInteger(m) && !Object.is(m, -0)`.
- Round trip: `parseMoney(toDecimalString(m))` is `{ ok: true, value: m }`.
- `add` is commutative and associative (within range); `add(m, negate(m)) = 0`; `subtract(a, b) = add(a, negate(b))`; `reverse = negate`; `negate(negate(m)) = m`.
- `sum(xs)` equals left-fold `add` over xs.
- For every mode, `|round(x) − x| < 1` øre (`< step` for `roundTo`); `floor(x) ≤ x ≤ ceil(x)`; `toward-zero(x) = floor(x)` for x ≥ 0 and `ceil(x)` for x < 0; the half modes are within ½ øre of x.
- `multiply(m, parseRate("1"), any) = m`; `multiply(m, parseRate("0"), any) = 0`; `multiply(negate(m), r, half-away-from-zero) = negate(multiply(m, r, half-away-from-zero))`.
- `roundTo(m, step, mode) % step === 0`; `roundTo(m, 1, mode) = m`.
- `sum(allocate(m, n)) = m` and `max − min ≤ 1` over the parts; `sum(allocateByWeights(m, w)) = m`.
- `applyCredit(o, c).value + c = o` whenever ok; the result is never negative.
- `fromDebitCredit(toDebitCredit(m)).value = m`; `min(debit, credit) = 0`.
- `runningBalance(o, ds).at(-1) = add(o, sum(ds))` for non-empty ds.
- `compare` is a total order consistent with `<` on the underlying integers.

## Synthetic examples

Every example and fixture carries `"_synthetic": true`. All values are invented round numbers.
In the tables, `parseRate(s)` and `parsePercent(s)` used as arguments stand for their `ok` value, and
Money results are shown as their øre integer.

Parsing and formatting:

| Input | Result |
|---|---|
| `parseMoney("1234.56")` | ok, 123456 |
| `parseMoney("-0.5")` | ok, -50 |
| `parseMoney("7")` | ok, 700 |
| `parseMoney("0.05")` | ok, 5 |
| `parseMoney("007.10")` | ok, 710 |
| `parseMoney("-0.00")` | ok, 0 (not -0) |
| `parseMoney("12.345")` | error `too-many-decimals` |
| `parseMoney("1 234,56")` | error `syntax` |
| `parseMoney("+5")`, `parseMoney("1e3")`, `parseMoney(".5")`, `parseMoney("5.")`, `parseMoney(" 5")` | error `syntax` |
| `parseMoney("")` | error `empty` |
| `parseMoney("99999999999999999")` | error `out-of-range` |
| `toDecimalString(ore(123456))` | `"1234.56"` |
| `toDecimalString(ore(-5))` | `"-0.05"` |
| `toDecimalString(ZERO)` | `"0.00"` |
| `kroner(100)` | 10000 |
| `parsePercent("22")` | same Rate as `parseRate("0.22")` |

Rounding table (exact value in øre → result per mode):

| Exact | half-away-from-zero | half-even | floor | ceil | toward-zero |
|---|---|---|---|---|---|
| 2.5 | 3 | 2 | 2 | 3 | 2 |
| 3.5 | 4 | 4 | 3 | 4 | 3 |
| -2.5 | -3 | -2 | -3 | -2 | -2 |
| 2.4 | 2 | 2 | 2 | 3 | 2 |
| -2.6 | -3 | -3 | -3 | -2 | -2 |
| 4 | 4 | 4 | 4 | 4 | 4 |

Rates and percentages:

| Call | Result |
|---|---|
| `multiply(ore(10000), parsePercent("25"), "half-even")` | 2500 |
| `multiply(ore(333), parseRate("0.5"), m)` (exact 166.5) | half-away 167, half-even 166, floor 166, ceil 167, toward-zero 166 |
| `multiply(ore(-333), parseRate("0.5"), "half-away-from-zero")` | -167 |
| `multiply(ore(100000), parsePercent("5.25"), "half-even")` | 5250 |
| `addPercent(ore(10000), parsePercent("25"), "half-even")` | 12500 |
| `removePercent(ore(12500), parsePercent("25"), "half-even")` | 10000 |
| `removePercent(ore(1), parsePercent("25"), "half-even")` (exact 0.8) | 1 |
| `percentOf(ore(2500), ore(10000), 2, "half-even")` | ok, `"25.00"` |
| `percentOf(ore(1), ore(3), 2, "half-even")` | ok, `"33.33"` |
| `percentOf(ore(-1), ore(3), 0, "half-away-from-zero")` | ok, `"-33"` |
| `percentOf(ore(1), ZERO, 2, "half-even")` | error `zero-whole` |
| `roundTo(ore(12350), 100, "half-even")` | 12400 |
| `roundTo(ore(12250), 100, "half-even")` | 12200 |
| `roundTo(ore(12250), 100, "half-away-from-zero")` | 12300 |
| `roundTo(ore(-12250), 100, "floor")` | -12300 |

Allocation:

| Call | Result |
|---|---|
| `allocate(ore(1000), 3)` | [334, 333, 333] |
| `allocate(ore(-1000), 3)` | [-334, -333, -333] |
| `allocate(ore(2), 3)` | [1, 1, 0] |
| `allocate(ore(1000), 1)` | [1000] |
| `allocateByWeights(ore(100), [1, 2])` | [33, 67] |
| `allocateByWeights(ore(1000), [1, 1, 1])` | [334, 333, 333] |
| `allocateByWeights(ore(1000), [1, 0, 1])` | [500, 0, 500] |

Accounting:

| Call | Result |
|---|---|
| `applyCredit(ore(50000), ore(20000))` | ok, 30000 |
| `applyCredit(ore(50000), ore(50000))` | ok, 0 |
| `applyCredit(ore(50000), ore(60000))` | error `over-credit`, excess 10000 |
| `applyCredit(ore(-100), ore(50))` | error `negative-amount` |
| `reverse(ore(50000))` | -50000 |
| `toDebitCredit(ore(-2500))` | `{ debit: 2500, credit: 0 }` |
| `fromDebitCredit({ debit: ore(2500), credit: ore(1000) })` | ok, -1500 |
| `runningBalance(ore(1000), [ore(-200), ore(500)])` | [800, 1300] |
| `withinTolerance(ore(1000), ore(1002), ore(2))` | true |
| `withinTolerance(ore(1000), ore(1002), ore(1))` | false |

Range errors: `add(ore(Number.MAX_SAFE_INTEGER), ore(1))`, `ore(1.5)`, `allocate(ore(1), 0)`,
`roundTo(ore(1), 0, "floor")` all throw `RangeError`.

## Config options

Money (T001) has no config options. It reads no facts; callers pass rates parsed from data/ or the
instance config. (Reconcile's existing `balance_mismatch_tolerance_ore` is passed to
`withinTolerance` by the caller.)

## Out of scope

Money (T001):
- Matching credit notes or refunds to their original transactions, and tracking partly credited
  items over time (reconcile/ingest).
- Bank-specific sign and number formats (`amount_sign`, comma decimals): adapters normalise to the
  strict format before `parseMoney`.
- Locale display formatting (e.g. `kr 1 234,56`): a later UI or report task.
- Other currencies and exchange rates: Money is NOK only.
- Interest accrual by day count, amortisation and tax rules: loans and tax modules, built on
  `multiply` and `roundTo`.
- Dates and the general Result type.

## Open questions

- Does `@actual-app/api` take amounts as integer `number` in the minor unit? [?] (fact
  `actual.api.amount_integer_minor_unit`; not reachable in the spec session). If it does not, the
  conversion lives in `actual-sync`, not in core.
- Which rounding mode each tax and loan rule uses [?]: decided per rule in T003 and the loans tasks,
  from primary sources.
- Date library or hand-written date helpers [?].
