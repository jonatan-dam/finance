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

// ---- Adapter output types (T023, SPEC.md § Public API › Adapter output types) ----

export type { AccountBalance, FetchBatch, FetchedTransaction, IsoDate } from "./types.js";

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

export {
  addRates,
  compareRates,
  maxRate,
  minRate,
  multiplyDivide,
  rateEquals,
  rateSign,
  rateToDecimalString,
  rateToPercentString,
  subtractRates,
} from "./rate.js";

// ---- Allocation ----

export { allocate, allocateByWeights } from "./allocation.js";

// ---- Accounting ----

export { applyCredit, fromDebitCredit, runningBalance, toDebitCredit } from "./accounting.js";
