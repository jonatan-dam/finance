// Public API of src/core (SPEC.md § Public API › Money, T001).
// Interface stubs written in the tests phase: every function throws until the implement phase.
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs; parameters are used once implemented */

import type {
  CreditError,
  DebitCreditError,
  Money,
  MoneyParseError,
  MoneyResult,
  PercentOfError,
  Rate,
  RateParseError,
  RoundingMode,
} from "./types.js";

export type {
  CreditError,
  DebitCreditError,
  Money,
  MoneyParseError,
  MoneyResult,
  PercentOfError,
  Rate,
  RateParseError,
  RoundingMode,
} from "./types.js";

// ---- Construction and conversion ----

/** Zero øre. */
export const ZERO: Money = 0 as Money;

/** Money from an integer number of øre; throws RangeError if n is not a safe integer. Normalises -0 to 0. */
export function ore(n: number): Money {
  throw new Error("not implemented");
}

/** Money from a whole number of kroner (n × 100 øre); throws RangeError if n is not an integer or the result is unsafe. */
export function kroner(n: number): Money {
  throw new Error("not implemented");
}

/** True if x is a number that is a safe integer and not -0 (type guard). */
export function isMoney(x: unknown): x is Money {
  throw new Error("not implemented");
}

/** Parse a strict decimal string `-?[0-9]+(\.[0-9]{1,2})?` into Money; nothing else is accepted. */
export function parseMoney(s: string): MoneyResult<Money, MoneyParseError> {
  throw new Error("not implemented");
}

/** Canonical decimal string in kroner with exactly two decimals, e.g. "-1234.56", "0.00"; no separators. */
export function toDecimalString(m: Money): string {
  throw new Error("not implemented");
}

/** The plain integer number of øre, for JSON, SQLite and external APIs. */
export function toOre(m: Money): number {
  throw new Error("not implemented");
}

// ---- Arithmetic (exact; throws RangeError on leaving the safe range) ----

/** a + b. */
export function add(a: Money, b: Money): Money {
  throw new Error("not implemented");
}

/** a − b. */
export function subtract(a: Money, b: Money): Money {
  throw new Error("not implemented");
}

/** Sum of all amounts; ZERO for an empty list. */
export function sum(ms: readonly Money[]): Money {
  throw new Error("not implemented");
}

/** −m. */
export function negate(m: Money): Money {
  throw new Error("not implemented");
}

/** Accounting reversal of an entry: same as negate, named for full reversals and credit notes. */
export function reverse(m: Money): Money {
  throw new Error("not implemented");
}

/** |m|. */
export function abs(m: Money): Money {
  throw new Error("not implemented");
}

// ---- Comparison ----

/** -1, 0 or 1 as a is less than, equal to or greater than b. */
export function compare(a: Money, b: Money): -1 | 0 | 1 {
  throw new Error("not implemented");
}

/** a === b. */
export function equals(a: Money, b: Money): boolean {
  throw new Error("not implemented");
}

/** a < b. */
export function lessThan(a: Money, b: Money): boolean {
  throw new Error("not implemented");
}

/** a > b. */
export function greaterThan(a: Money, b: Money): boolean {
  throw new Error("not implemented");
}

/** Smallest amount; throws RangeError for an empty list. */
export function min(first: Money, ...rest: readonly Money[]): Money {
  throw new Error("not implemented");
}

/** Largest amount; throws RangeError for an empty list. */
export function max(first: Money, ...rest: readonly Money[]): Money {
  throw new Error("not implemented");
}

/** m === 0. */
export function isZero(m: Money): boolean {
  throw new Error("not implemented");
}

/** m < 0. */
export function isNegative(m: Money): boolean {
  throw new Error("not implemented");
}

/** m > 0. */
export function isPositive(m: Money): boolean {
  throw new Error("not implemented");
}

/** -1, 0 or 1 by the sign of m. */
export function sign(m: Money): -1 | 0 | 1 {
  throw new Error("not implemented");
}

/** True if |a − b| ≤ tolerance; throws RangeError if tolerance is negative. */
export function withinTolerance(a: Money, b: Money, tolerance: Money): boolean {
  throw new Error("not implemented");
}

// ---- Rates and rounding ----

/** Parse a strict decimal factor `-?[0-9]+(\.[0-9]{1,18})?`, e.g. "0.22" or "1.5". */
export function parseRate(s: string): MoneyResult<Rate, RateParseError> {
  throw new Error("not implemented");
}

/** Parse a decimal percent (same syntax as parseRate) and divide by 100 exactly: "22" → 0.22. */
export function parsePercent(s: string): MoneyResult<Rate, RateParseError> {
  throw new Error("not implemented");
}

/** Exact m × rate, rounded once to whole øre with the given mode. */
export function multiply(m: Money, rate: Rate, mode: RoundingMode): Money {
  throw new Error("not implemented");
}

/** Exact m × (1 + pct), rounded once: gross from net, e.g. interest or a fee on top. */
export function addPercent(m: Money, pct: Rate, mode: RoundingMode): Money {
  throw new Error("not implemented");
}

/** Exact m ÷ (1 + pct), rounded once: net from gross when pct is already included. Throws RangeError if 1 + pct is 0. */
export function removePercent(m: Money, pct: Rate, mode: RoundingMode): Money {
  throw new Error("not implemented");
}

/** part ÷ whole × 100 as a decimal string with exactly `decimals` (0–10) fractional digits, e.g. "25.00". */
export function percentOf(
  part: Money,
  whole: Money,
  decimals: number,
  mode: RoundingMode,
): MoneyResult<string, PercentOfError> {
  throw new Error("not implemented");
}

/** Round m to a multiple of `step` øre (a positive safe integer), e.g. step 100 for whole kroner. */
export function roundTo(m: Money, step: number, mode: RoundingMode): Money {
  throw new Error("not implemented");
}

// ---- Allocation ----

/** Split m into n parts (n ≥ 1 integer) that sum to m and differ by at most 1 øre; larger magnitudes first. */
export function allocate(m: Money, n: number): Money[] {
  throw new Error("not implemented");
}

/** Split m by non-negative safe-integer weights (sum > 0) using largest remainder; ties go to the lower index. */
export function allocateByWeights(m: Money, weights: readonly number[]): Money[] {
  throw new Error("not implemented");
}

// ---- Accounting ----

/** Remaining amount after a full or partial credit note: original − credit. Both are non-negative magnitudes; over-credit is an error. */
export function applyCredit(original: Money, credit: Money): MoneyResult<Money, CreditError> {
  throw new Error("not implemented");
}

/** Split a signed amount into debit (money out) and credit (money in) columns; both ≥ 0, at most one non-zero. */
export function toDebitCredit(m: Money): { readonly debit: Money; readonly credit: Money } {
  throw new Error("not implemented");
}

/** Combine non-negative debit and credit columns into a signed amount: credit − debit. */
export function fromDebitCredit(cols: {
  readonly debit: Money;
  readonly credit: Money;
}): MoneyResult<Money, DebitCreditError> {
  throw new Error("not implemented");
}

/** Balance after each delta: element i = opening + deltas[0] + … + deltas[i]; empty for no deltas. */
export function runningBalance(opening: Money, deltas: readonly Money[]): Money[] {
  throw new Error("not implemented");
}
