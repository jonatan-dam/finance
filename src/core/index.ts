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
