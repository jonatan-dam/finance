# Core: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.
Dates and Result: not yet specified.

## Purpose

Shared value types: Money (integer øre), calendar dates without time zones, the normalised output
types every bank adapter delivers, and Result types for expected failures.

## Public API (TypeScript signatures)

All exports go through `src/core/index.ts`.

### Money

Decided in T001 (ADR 0002): `Money` is a **branded safe-integer `number`** of øre (1 NOK = 100 øre).
Intermediate products in rate arithmetic are computed exactly with `bigint` inside the module and
rounded once, with a mode named at the call site. Money is NOK only and carries no currency code.
Signed: negative means money out of the user's account (debit), positive means money in (credit).
That is the sign of a transaction. For the sign of an account balance, see §Adapter output types, Rules.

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

#### Rate helpers (T013)

Exact operations on `Rate` for the planner (stressed rate = the larger of rate + addition and a
minimum; scenario rates stored as percent strings) and for loans (a month's interest, balance ×
annual rate ÷ 12, rounded once; a rate must be ≥ 0). Added to the Money exports of `src/core/index.ts`.

```ts
// ---- Rate arithmetic (exact; Rates have no range limit) ----

/** Exact a + b. */
export function addRates(a: Rate, b: Rate): Rate;

/** Exact a − b. */
export function subtractRates(a: Rate, b: Rate): Rate;

// ---- Rate comparison (by exact value, never by representation: "0.5" equals "0.50") ----

/** -1, 0 or 1 as a is less than, equal to or greater than b. */
export function compareRates(a: Rate, b: Rate): -1 | 0 | 1;

/** True if a and b have the same exact value. */
export function rateEquals(a: Rate, b: Rate): boolean;

/** The largest argument (the first of those with the largest value); throws RangeError for no arguments. */
export function maxRate(first: Rate, ...rest: readonly Rate[]): Rate;

/** The smallest argument (the first of those with the smallest value); throws RangeError for no arguments. */
export function minRate(first: Rate, ...rest: readonly Rate[]): Rate;

/** -1, 0 or 1 by the sign of r; loans checks a rate is ≥ 0 with rateSign(r) >= 0. */
export function rateSign(r: Rate): -1 | 0 | 1;

// ---- Rate strings (canonical: the shortest exact decimal) ----

/** The rate as a canonical decimal factor, e.g. "0.0525"; parseRate reads it back when it has ≤ 18 decimals. */
export function rateToDecimalString(r: Rate): string;

/** The rate × 100 as a canonical decimal percent, e.g. "5.25"; parsePercent always reads it back. */
export function rateToPercentString(r: Rate): string;

// ---- Money × rate ÷ integer ----

/** Exact m × rate ÷ divisor (divisor a safe integer ≥ 1), rounded once to whole øre with the given mode. */
export function multiplyDivide(m: Money, rate: Rate, divisor: number, mode: RoundingMode): Money;
```

Rules:
- **Decimal size.** `parseRate` gives at most 18 fractional digits and `parsePercent` at most 20;
  `addRates` and `subtractRates` give at most the larger count of their inputs. So every `Rate` has an
  exact decimal expansion with at most 20 fractional digits, and its percent form has at most 18.
- **Canonical string** (both functions): an optional `-`, the integer digits without leading zeros
  (at least one digit), then, only if the fraction is non-zero, `.` and the fractional digits without
  trailing zeros. Zero is `"0"`, never `"-0"`. No `+`, exponent, separators or whitespace. The output
  always matches the `parseRate` grammar `-?[0-9]+(\.[0-9]+)?`.
- **Round trip.** `parsePercent(rateToPercentString(r))` is ok and equals `r` for every `Rate`.
  `parseRate(rateToDecimalString(r))` is ok and equals `r` when the string has at most 18 fractional
  digits; with 19 or 20 it returns `too-many-decimals` (the `parseRate` grammar is unchanged).
- **Ties in `maxRate`/`minRate`** return the earliest argument with the extreme value, as the same
  object (`===`).
- **`multiplyDivide`** computes the exact rational `m × rate ÷ divisor` in `bigint` and rounds it
  once (the rounding definitions above). Intermediate products may exceed the safe range; only the
  rounded result must be a safe integer, otherwise `RangeError`. A `divisor` that is not a safe
  integer ≥ 1 (0, negative, fractional, `NaN`, `±Infinity`, above `Number.MAX_SAFE_INTEGER`) throws
  `RangeError`. `multiplyDivide(m, r, 1, mode)` is `multiply(m, r, mode)`.
- **Errors.** A `Rate` argument that core did not create throws `TypeError`, as the existing Rate
  functions do. No new result type: none of these functions has a data-dependent failure.

<a id="adapter-types"></a>

### Adapter output types (T023)

The normalised types every bank adapter delivers and ingest consumes (ADR 0003: "both return the same
normalised types from `src/core`"). Until T023 they were written out twice, in
`src/adapters/enable-banking/types.ts` and `src/ingest/types.ts`, and `IsoDate` lived in `src/config`.
Core may import no other module, so `IsoDate` moves to core with them. This section adds types only:
no function, no constant, no runtime export. The shapes are exactly the ones already approved in the
ingest SPEC (§Dedup, T004) and the enable-banking SPEC (§Adapter interface, T005); only their home
changes, and behaviour does not change.

```ts
// ---- Dates ----

/**
 * Calendar date `YYYY-MM-DD`, without a time zone. A plain string alias, not branded: whoever builds
 * one checks it (config validation, ingest's date helper, the adapters' parsers). The core §Dates task
 * may brand it later.
 */
export type IsoDate = string;

// ---- Adapter output ----

/** One transaction as an adapter delivers it, already normalised. */
export type FetchedTransaction = {
  /** `accounts[].id` from the instance config. */
  readonly accountId: string;
  readonly status: "pending" | "booked";
  /** Signed øre; negative is money out (the adapter has applied the profile's sign rules). */
  readonly amount: Money;
  /** Booking date; null only when `status` is "pending". */
  readonly bookingDate: IsoDate | null;
  /** Purchase or transaction date; the booking date when the bank gives none. Never null. */
  readonly transactionDate: IsoDate;
  /** Free text as the bank gives it, trimmed; "" when absent. */
  readonly description: string;
  /**
   * Source fields by name as canonical strings (amounts as integer øre, dates YYYY-MM-DD), null when
   * the bank left them empty. Every field the route knows (its adapter's field list) is a key.
   */
  readonly fields: Readonly<Record<string, string | null>>;
  /** Reference to the stored raw response this item was parsed from. */
  readonly rawRef: string;
};

/** One fetch of one account. */
export type FetchBatch = {
  readonly accountId: string;
  /**
   * Whole days, inclusive: every booked item of each covered day is in `transactions`, except when the parser that made the
   * batch says beside it that the answer is not complete (`src/ingest/SPEC.md` § Incomplete answer).
   */
  readonly window: { readonly from: IsoDate; readonly to: IsoDate };
  /** True when the fetch succeeded and its pending list is the bank's full current pending list. */
  readonly pendingComplete: boolean;
  readonly transactions: readonly FetchedTransaction[];
};

/** One account balance, of the balance type the bank's profile selects. */
export type AccountBalance = {
  readonly accountId: string;
  /** Øre, with the sign as the bank delivered it. A debt (a used credit card) can be negative or positive; see Rules. */
  readonly amount: Money;
  /** The balance type code as delivered, equal to the profile's `balance_type`. */
  readonly balanceType: string;
  /** Null when the bank gives no reference date. */
  readonly referenceDate: IsoDate | null;
  /** Reference to the stored raw response this balance was parsed from. */
  readonly rawRef: string;
};
```

Rules:
- **One definition.** These four types are declared only in `src/core` and exported from
  `src/core/index.ts` as type-only exports. Other modules re-export them; they never redeclare them.
- **Re-exports** (so existing imports keep working; approved tests import them this way):
  - `src/config/index.ts` re-exports `IsoDate` from core; `src/config` keeps no declaration of its own.
  - `src/facts/index.ts` re-exports `IsoDate` from core; `src/facts` keeps no declaration of its own.
  - `src/ingest/index.ts` re-exports `FetchedTransaction` and `FetchBatch` from core.
  - `src/adapters/enable-banking/index.ts` re-exports `FetchedTransaction`, `FetchBatch` and
    `AccountBalance` from core.
  - A later adapter (for example SB1) imports them from core and may re-export them the same way.
- **Sign of a balance** (corrected in T085). An adapter never changes the sign of `AccountBalance.amount`
  (`src/adapters/enable-banking/SPEC.md` A24), and a stored balance keeps it. So the amount alone does not say whether
  money is owed. A reader that needs to know uses a setting: the balance check of reconcile reads
  `profiles.<id>.balance_check.sign` (`src/reconcile/SPEC.md` §Config options). `FetchedTransaction.amount` is
  different: there the adapter has applied the profile's sign rules.
- **No runtime change.** The runtime export list of `src/core/index.ts` is unchanged, core still
  imports nothing from another module, and no behaviour of config, ingest or the enable-banking adapter
  changes. Date validation stays where it is today.

### Dates

TBD (spec phase of a later task). `IsoDate` itself is declared in §Adapter output types (T023); this
section adds the date functions and may brand the type.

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

### Rate helpers (T013)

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

### Adapter output types (T023)

Type-level criteria are checked by `pnpm typecheck` over test files (`expectTypeOf(...).toEqualTypeOf<...>()`
or an equivalent compile-time equality); the source criteria by a static test over `src/**/*.ts`
without test files, using `tests/helpers/boundaries.ts`.

- [ ] C1 `src/core/index.ts` exports the types `IsoDate`, `FetchedTransaction`, `FetchBatch` and `AccountBalance` (a type-only import of all four from `src/core/index.ts` compiles).
- [ ] C2 Each of the four core types is equal, at type level, to the shape in §Adapter output types: `IsoDate` equals `string`, and the three object types equal literal copies of their SPEC shapes written in the test (same keys, `readonly` modifiers, nullability and member types, with `Money` from core).
- [ ] C3 The re-exports are the same types: `IsoDate` from `src/config/index.ts`, `FetchedTransaction` and `FetchBatch` from `src/ingest/index.ts`, and `FetchedTransaction`, `FetchBatch` and `AccountBalance` from `src/adapters/enable-banking/index.ts` are each type-equal to the core type of the same name.
- [ ] C4 One definition: in non-test source under `src/`, a declaration `type IsoDate =`, `type FetchedTransaction =`, `type FetchBatch =` or `type AccountBalance =` (with or without `export`, comments stripped) appears only in files under `src/core/`, and each name is declared exactly once.
- [ ] C5 `src/config`, `src/ingest` and `src/adapters/enable-banking` get these four types only through `src/core/index.ts` (directly or by re-export); none of them imports a type of that name from another non-core module (static import check).
- [ ] C6 The runtime exports of `src/core/index.ts` are unchanged: `Object.keys` of the module equals the list before T023 (the existing exports test passes unchanged), and core still imports no other module.
- [ ] C7 No behaviour change: every approved test file in `src/core`, `src/config`, `src/ingest` and `src/adapters/enable-banking` passes without being edited.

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

Property-test invariants for Rate helpers (T013), over rates from `parseRate`, `parsePercent`,
`addRates` and `subtractRates` (up to 20 fractional digits, large integer parts included):
- `addRates` is commutative and associative; `addRates(r, parseRate("0"))` equals r;
  `addRates(subtractRates(a, b), b)` equals a; `rateSign(subtractRates(r, r)) = 0`.
- `compareRates` is a total order; `compareRates(a, b) = -compareRates(b, a)`;
  `compareRates(a, b) = rateSign(subtractRates(a, b))`; `rateEquals(a, b) ⇔ compareRates(a, b) = 0`.
- `rateEquals(a, b) ⇔ rateToDecimalString(a) === rateToDecimalString(b) ⇔ rateToPercentString(a) === rateToPercentString(b)`.
- `maxRate(...rs)` is one of its arguments (`===`) and `compareRates(maxRate(...rs), r) ≥ 0` for every
  r in rs; likewise `minRate` with `≤ 0`; `maxRate(r) === r`.
- Both strings match `-?[0-9]+(\.[0-9]+)?`, are never `"-0"`, never end in `0` after a `.`, and the
  percent string has at most 18 fractional digits.
- `parsePercent(rateToPercentString(r))` equals r; `parseRate(rateToDecimalString(r))` equals r
  whenever the string has at most 18 fractional digits.
- `multiplyDivide(m, r, 1, mode) = multiply(m, r, mode)`; `multiplyDivide(m, parseRate("0"), d, mode) = 0`;
  `multiplyDivide(negate(m), r, d, "half-away-from-zero") = negate(multiplyDivide(m, r, d, "half-away-from-zero"))`;
  the result is within the general rounding bounds (`floor ≤ exact ≤ ceil`, half modes within ½ øre).

Invariants for Adapter output types (T023), checked by the type-level and source tests of C1–C5 (no
property tests: the section has no functions):
- Each of `IsoDate`, `FetchedTransaction`, `FetchBatch` and `AccountBalance` has exactly one
  declaration in the repository's source, in `src/core`.
- A value typed with the core type is assignable to the re-exported type and back, in every module
  that re-exports it (they are the same type).
- Core's types section adds no runtime code: `src/core/index.ts` gains only `export type` lines.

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

Rate helpers (T013). `P(s)` is `parsePercent(s)` and `R(s)` is `parseRate(s)` (their `ok` value). A
Rate result is shown as its `rateToDecimalString` / `rateToPercentString`.

| Call | Result |
|---|---|
| `addRates(P("5"), P("2"))` | `"0.07"` / `"7"` |
| `addRates(R("0.1"), R("0.2"))` | `"0.3"` / `"30"` |
| `addRates(P("-1.5"), P("1.5"))` | `"0"` / `"0"`, `rateSign` 0 |
| `subtractRates(P("5"), P("7"))` | `"-0.02"` / `"-2"` |
| `compareRates(R("0.5"), R("0.50"))`, `rateEquals(R("0.5"), P("50"))` | 0, true |
| `compareRates(P("8"), R("0.09"))` | -1 |
| `maxRate(addRates(P("5"), P("2")), P("8"))` | `"8"` (percent) |
| `maxRate(addRates(P("7"), P("2")), P("8"))` | `"9"` (percent) |
| `maxRate(R("0.5"), R("0.50"))` | the first argument (`===`) |
| `minRate(P("3"), P("-1"), P("2"))` | `"-1"` (percent) |
| `rateSign(R("-0.000000000000000001"))`, `rateSign(R("-0"))`, `rateSign(P("0.01"))` | -1, 0, 1 |
| `R("007.500")` | `"7.5"` / `"750"` |
| `R("-0.000")` | `"0"` / `"0"` |
| `R("1")` | `"1"` / `"100"` |
| `R("-12.340")` | `"-12.34"` / `"-1234"` |
| `P("5.25")` | `"0.0525"` / `"5.25"` |
| `P("0.000000000000000001")` | `"0.00000000000000000001"` (20 decimals; `parseRate` of it: `too-many-decimals`) / `"0.000000000000000001"` |

`multiplyDivide` (Money as øre integers; `m` stands for each mode):

| Call | Exact | half-away-from-zero | half-even | floor | ceil | toward-zero |
|---|---|---|---|---|---|---|
| `multiplyDivide(ore(1000000), P("5"), 12, m)` | 4166.67 (4166⅔) | 4167 | 4167 | 4166 | 4167 | 4166 |
| `multiplyDivide(ore(6), R("1"), 12, m)` | 0.5 | 1 | 0 | 0 | 1 | 0 |
| `multiplyDivide(ore(3), R("0.5"), 3, m)` | 0.5 | 1 | 0 | 0 | 1 | 0 |
| `multiplyDivide(ore(-3), R("0.5"), 3, m)` | -0.5 | -1 | 0 | -1 | 0 | 0 |
| `multiplyDivide(ore(1200000), P("6"), 12, m)` | 6000 | 6000 | 6000 | 6000 | 6000 | 6000 |

Rounding twice gives a different result: `multiply(ore(3), R("0.5"), "half-even")` is 2 (1.5 to even),
and 2 ÷ 3 rounds to 1, but `multiplyDivide(ore(3), R("0.5"), 3, "half-even")` is 0.

Range: `multiplyDivide(ore(Number.MAX_SAFE_INTEGER), R("2"), 2, "floor")` is `Number.MAX_SAFE_INTEGER`
(no error); `multiplyDivide(ore(Number.MAX_SAFE_INTEGER), R("2"), 1, "floor")` throws `RangeError`;
divisors 0, -12, 1.5, `NaN`, `Infinity` and `2 ** 53` throw `RangeError`; `maxRate()` and
`minRate()` throw `RangeError`.

Adapter output types (T023). These values compile as the core types and, unchanged, as the
re-exported types from config, ingest and the enable-banking adapter:

```ts
const _synthetic = true;
const tx: FetchedTransaction = {
  accountId: "acc-001",
  status: "booked",
  amount: ore(-12550),
  bookingDate: "2026-03-02",
  transactionDate: "2026-03-02",
  description: "COFFEE SHOP 1",
  fields: { entry_reference: "ref-synth-1", amount: "-12550", merchant_category_code: null },
  rawRef: "raw-synth-1",
};
const pending: FetchedTransaction = { ...tx, status: "pending", bookingDate: null, rawRef: "raw-synth-2" };
const batch: FetchBatch = {
  accountId: "acc-001",
  window: { from: "2026-03-01", to: "2026-03-31" },
  pendingComplete: true,
  transactions: [tx, pending],
};
const balance: AccountBalance = {
  accountId: "acc-001",
  amount: ore(120000),
  balanceType: "ITAV",
  referenceDate: null,
  rawRef: "raw-synth-3",
};
```

Compile errors (`// @ts-expect-error`): `amount: -12550` (a plain number is not `Money`), a missing
`rawRef`, `status: "vanished"`, and `transactionDate: null`.

## Config options

Money (T001) has no config options. It reads no facts; callers pass rates parsed from data/ or the
instance config. (Reconcile's existing `balance_mismatch_tolerance_ore` is passed to
`withinTolerance` by the caller.)

Rate helpers (T013) have no config options and read no facts. Callers pass rates and the divisor
(loans passes 12 months from its own conventions).

Adapter output types (T023) have no config options and read no facts. Which source fields a route
puts in `fields` is the adapter's own list; which balance type is reported is the bank profile's
`balance_type` (instance config, see the enable-banking SPEC).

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

Rate helpers (T013):
- Multiplying or dividing two Rates, a Rate by an integer, or rounding a Rate to fewer decimals.
- Changing the `parseRate`/`parsePercent` grammar (still at most 18 decimals).
- Locale display of rates (e.g. `5,25 %`): planner-web's `formatPercent`, built on `rateToPercentString`.
- Converting a Rate to a JavaScript `number`: never offered.
- Day-count interest and the choice of divisor and rounding mode: loans conventions (T012).

Adapter output types (T023):
- Any change to the shapes: new fields, renamed fields, a named window type, or a branded `IsoDate`.
- Date functions (validation, day differences) and replacing ingest's internal date helper: the core
  §Dates task.
- The general Result type, and moving `EbResult`/`IngestResult` onto it: the core §Result task.
- Adapter-specific types (`EbError`, `RawTransactions`, `RawBalances`, field lists): they stay in
  their adapter.
- The SB1 adapter's types and SPEC.

## Open questions

- Does `@actual-app/api` take amounts as integer `number` in the minor unit? [?] (fact
  `actual.api.amount_integer_minor_unit`; not reachable in the spec session). If it does not, the
  conversion lives in `actual-sync`, not in core.
- Which rounding mode each tax and loan rule uses [?]: decided per rule in T003 and the loans tasks,
  from primary sources.
- Date library or hand-written date helpers [?].
- T013: rates with 19 or 20 decimals (only from `parsePercent` of 17–18-decimal percents) seem not to
  occur in facts or config, so the gap in the factor round trip (R6) does not matter in practice [L].
- T013: the planner SPEC (`serialiseScenario`) and planner-web SPEC (`formatPercent`) refer to "T013's
  percent string" without a name; it is `rateToPercentString`. Their own tasks update the reference [U].
- T023: whether `IsoDate` should become a branded type once core has date functions [L: likely
  useful, decided in the §Dates task]. Until then a plain `string` is accepted wherever a date is typed.
- T023: whether `expectTypeOf` from vitest is checked by `pnpm typecheck` over test files in this
  repository [U]; if not, the tests phase uses an equivalent compile-time equality helper.
