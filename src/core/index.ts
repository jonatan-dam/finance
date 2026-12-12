// Public API of src/core (SPEC.md § Public API › Money, T001).
// Only re-exports: the implementation lives in the internal files of this module.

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

export { isMoney, kroner, ore, parseMoney, toDecimalString, toOre, ZERO } from "./money.js";

// ---- Arithmetic and comparison ----

export {
  abs,
  add,
  compare,
  equals,
  greaterThan,
  isNegative,
  isPositive,
  isZero,
  lessThan,
  max,
  min,
  negate,
  reverse,
  sign,
  subtract,
  sum,
  withinTolerance,
} from "./money.js";

// ---- Rates and rounding ----

export {
  addPercent,
  multiply,
  parsePercent,
  parseRate,
  percentOf,
  removePercent,
  roundTo,
} from "./rate.js";

// ---- Rate helpers (T013, SPEC.md § Money › Rate helpers) ----
// Interface stubs written in the tests phase; the implement phase replaces them.
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs: parameters unused until implemented */

import type { Money, Rate, RoundingMode } from "./types.js";

/** Exact a + b. */
export function addRates(a: Rate, b: Rate): Rate {
  throw new Error("not implemented");
}

/** Exact a − b. */
export function subtractRates(a: Rate, b: Rate): Rate {
  throw new Error("not implemented");
}

/** -1, 0 or 1 as a is less than, equal to or greater than b. */
export function compareRates(a: Rate, b: Rate): -1 | 0 | 1 {
  throw new Error("not implemented");
}

/** True if a and b have the same exact value. */
export function rateEquals(a: Rate, b: Rate): boolean {
  throw new Error("not implemented");
}

/** The largest argument (the first of those with the largest value); throws RangeError for no arguments. */
export function maxRate(first: Rate, ...rest: readonly Rate[]): Rate {
  throw new Error("not implemented");
}

/** The smallest argument (the first of those with the smallest value); throws RangeError for no arguments. */
export function minRate(first: Rate, ...rest: readonly Rate[]): Rate {
  throw new Error("not implemented");
}

/** -1, 0 or 1 by the sign of r; loans checks a rate is ≥ 0 with rateSign(r) >= 0. */
export function rateSign(r: Rate): -1 | 0 | 1 {
  throw new Error("not implemented");
}

/** The rate as a canonical decimal factor, e.g. "0.0525"; parseRate reads it back when it has ≤ 18 decimals. */
export function rateToDecimalString(r: Rate): string {
  throw new Error("not implemented");
}

/** The rate × 100 as a canonical decimal percent, e.g. "5.25"; parsePercent always reads it back. */
export function rateToPercentString(r: Rate): string {
  throw new Error("not implemented");
}

/** Exact m × rate ÷ divisor (divisor a safe integer ≥ 1), rounded once to whole øre with the given mode. */
export function multiplyDivide(m: Money, rate: Rate, divisor: number, mode: RoundingMode): Money {
  throw new Error("not implemented");
}
/* eslint-enable @typescript-eslint/no-unused-vars */

// ---- Allocation ----

export { allocate, allocateByWeights } from "./allocation.js";

// ---- Accounting ----

export { applyCredit, fromDebitCredit, runningBalance, toDebitCredit } from "./accounting.js";
