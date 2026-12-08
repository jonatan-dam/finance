// Money as integer øre: construction, parsing, formatting, arithmetic and comparison
// (SPEC.md § Money, T001, ADR 0002). Amounts are safe-integer numbers; nothing here rounds.

import { MAX_SAFE_BIG, moneyFromBig, parseDecimal } from "./exact.js";
import type { Money, MoneyParseError, MoneyResult } from "./types.js";

/** Øre per krone: a SPEC definition of the unit, not a rate (SPEC § Money). */
const ORE_PER_KRONE = 100;
/** Fractional digits of a Money decimal string (SPEC § Money, parseMoney grammar). */
const MONEY_DECIMALS = 2;

/** The one place -0 becomes 0 for results computed in `number`. */
function norm(n: number): Money {
  return (n === 0 ? 0 : n) as Money;
}

// ---- Construction and conversion ----

/** Zero øre. */
export const ZERO: Money = 0 as Money;

/** Money from an integer number of øre; throws RangeError if n is not a safe integer. Normalises -0 to 0. */
export function ore(n: number): Money {
  if (!Number.isSafeInteger(n)) throw new RangeError("ore: not a safe integer");
  return norm(n);
}

/** Money from a whole number of kroner (n × 100 øre); throws RangeError if n is not an integer or the result is unsafe. */
export function kroner(n: number): Money {
  if (!Number.isInteger(n)) throw new RangeError("kroner: not an integer");
  // Exact while the product is a safe integer; an unsafe product is rejected, never used.
  const result = n * ORE_PER_KRONE;
  if (!Number.isSafeInteger(result)) throw new RangeError("kroner: result is not a safe integer");
  return norm(result);
}

/** True if x is a number that is a safe integer and not -0 (type guard). */
export function isMoney(x: unknown): x is Money {
  return typeof x === "number" && Number.isSafeInteger(x) && !Object.is(x, -0);
}

/** Parse a strict decimal string `-?[0-9]+(\.[0-9]{1,2})?` into Money; nothing else is accepted. */
export function parseMoney(s: string): MoneyResult<Money, MoneyParseError> {
  const parsed = parseDecimal(s, MONEY_DECIMALS);
  if (!parsed.ok) return { ok: false, error: { kind: parsed.kind, input: s } };
  const { negative, intDigits, fracDigits } = parsed.value;
  const magnitude = BigInt(intDigits + fracDigits.padEnd(MONEY_DECIMALS, "0"));
  if (magnitude > MAX_SAFE_BIG) return { ok: false, error: { kind: "out-of-range", input: s } };
  return { ok: true, value: moneyFromBig(negative ? -magnitude : magnitude) };
}

/** Canonical decimal string in kroner with exactly two decimals, e.g. "-1234.56", "0.00"; no separators. */
export function toDecimalString(m: Money): string {
  // String arithmetic only: the digits of |m|, split before the last two.
  const n: number = m;
  const digits = String(n < 0 ? -n : n).padStart(MONEY_DECIMALS + 1, "0");
  const split = digits.length - MONEY_DECIMALS;
  return `${n < 0 ? "-" : ""}${digits.slice(0, split)}.${digits.slice(split)}`;
}

/** The plain integer number of øre, for JSON, SQLite and external APIs. */
export function toOre(m: Money): number {
  return m;
}

// ---- Arithmetic (exact; throws RangeError on leaving the safe range) ----

/**
 * Money from a `number` result of adding or subtracting two safe integers; throws RangeError if unsafe.
 * Sound because such a result is exact whenever the true value is a safe integer, and a true value
 * beyond ±(2^53 − 1) rounds to at least ±2^53, which is not a safe integer.
 */
function checked(n: number): Money {
  if (!Number.isSafeInteger(n)) {
    throw new RangeError("Money result is outside the safe integer range");
  }
  return norm(n);
}

/** a + b. */
export function add(a: Money, b: Money): Money {
  return checked(a + b);
}

/** a − b. */
export function subtract(a: Money, b: Money): Money {
  return checked(a - b);
}

/** Sum of all amounts; ZERO for an empty list. A left fold of `add`: a partial sum outside the safe range throws (decision D3). */
export function sum(ms: readonly Money[]): Money {
  return ms.reduce(add, ZERO);
}

/** −m. */
export function negate(m: Money): Money {
  return norm(0 - m);
}

/** Accounting reversal of an entry: same as negate, named for full reversals and credit notes. */
export function reverse(m: Money): Money {
  return negate(m);
}

/** |m|. */
export function abs(m: Money): Money {
  return m < 0 ? negate(m) : m;
}

// ---- Comparison ----

/** -1, 0 or 1 as a is less than, equal to or greater than b. */
export function compare(a: Money, b: Money): -1 | 0 | 1 {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** a === b. */
export function equals(a: Money, b: Money): boolean {
  return a === b;
}

/** a < b. */
export function lessThan(a: Money, b: Money): boolean {
  return a < b;
}

/** a > b. */
export function greaterThan(a: Money, b: Money): boolean {
  return a > b;
}

/** Throws RangeError when min/max are called with no arguments (possible from untyped callers). */
function requireFirst(first: Money | undefined, name: string): Money {
  if (first === undefined) throw new RangeError(`${name}: needs at least one amount`);
  return first;
}

/** Smallest amount; throws RangeError for an empty list. */
export function min(first: Money, ...rest: readonly Money[]): Money {
  return rest.reduce((acc, m) => (m < acc ? m : acc), requireFirst(first, "min"));
}

/** Largest amount; throws RangeError for an empty list. */
export function max(first: Money, ...rest: readonly Money[]): Money {
  return rest.reduce((acc, m) => (m > acc ? m : acc), requireFirst(first, "max"));
}

/** m === 0. */
export function isZero(m: Money): boolean {
  return m === 0;
}

/** m < 0. */
export function isNegative(m: Money): boolean {
  return m < 0;
}

/** m > 0. */
export function isPositive(m: Money): boolean {
  return m > 0;
}

/** -1, 0 or 1 by the sign of m. */
export function sign(m: Money): -1 | 0 | 1 {
  return compare(m, ZERO);
}

/** True if |a − b| ≤ tolerance; throws RangeError if tolerance is negative. */
export function withinTolerance(a: Money, b: Money, tolerance: Money): boolean {
  if (tolerance < 0) throw new RangeError("withinTolerance: negative tolerance");
  // In bigint: |a − b| can exceed the safe range, and the answer must still be exact.
  const diff = BigInt(a) - BigInt(b);
  return (diff < 0n ? -diff : diff) <= BigInt(tolerance);
}
