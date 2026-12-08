// Rates, percentages and rounding (SPEC.md § Money, T001, ADR 0002).
// Every amount computation here is exact in bigint and rounded once, with the mode the caller names.
// The only `number` operations are argument checks.

import { moneyFromBig, parseDecimal, roundDiv } from "./exact.js";
import type {
  Money,
  MoneyResult,
  PercentOfError,
  Rate,
  RateParseError,
  RoundingMode,
} from "./types.js";

/** Fractional digits a rate string may have (SPEC § Money, parseRate grammar). */
const RATE_DECIMALS = 18;
/** "Per cent": the divisor that turns a percent into a factor (SPEC § Money, parsePercent). */
const PERCENT = 100n;
/** Allowed range of `decimals` in percentOf (SPEC § Money). */
const PERCENT_OF_MIN_DECIMALS = 0;
const PERCENT_OF_MAX_DECIMALS = 10;

/**
 * The exact factor num ÷ den, den a positive power of ten. The scale is stored per Rate, because
 * parsePercent of an 18-decimal string needs 20 decimals.
 */
class ExactRate {
  // Declared fields, not parameter properties: Node's native type stripping (facts:due) only accepts
  // erasable syntax (T002 plan D5).
  readonly num: bigint;
  readonly den: bigint;
  constructor(num: bigint, den: bigint) {
    this.num = num;
    this.den = den;
  }
}

function makeRate(num: bigint, den: bigint): Rate {
  return new ExactRate(num, den) as unknown as Rate;
}

/** The exact parts of a Rate; throws TypeError for a value that was not built by parseRate/parsePercent. */
function rateParts(rate: Rate): ExactRate {
  const value: unknown = rate;
  if (!(value instanceof ExactRate)) {
    throw new TypeError("not a Rate from parseRate or parsePercent");
  }
  return value;
}

function parseExact(s: string, extraDen: bigint): MoneyResult<Rate, RateParseError> {
  const parsed = parseDecimal(s, RATE_DECIMALS);
  if (!parsed.ok) return { ok: false, error: { kind: parsed.kind, input: s } };
  const { negative, intDigits, fracDigits } = parsed.value;
  const magnitude = BigInt(intDigits + fracDigits);
  const den = 10n ** BigInt(fracDigits.length) * extraDen;
  return { ok: true, value: makeRate(negative ? -magnitude : magnitude, den) };
}

/** Parse a strict decimal factor `-?[0-9]+(\.[0-9]{1,18})?`, e.g. "0.22" or "1.5". */
export function parseRate(s: string): MoneyResult<Rate, RateParseError> {
  return parseExact(s, 1n);
}

/** Parse a decimal percent (same syntax as parseRate) and divide by 100 exactly: "22" → 0.22. */
export function parsePercent(s: string): MoneyResult<Rate, RateParseError> {
  return parseExact(s, PERCENT);
}

/** Exact m × rate, rounded once to whole øre with the given mode. */
export function multiply(m: Money, rate: Rate, mode: RoundingMode): Money {
  const { num, den } = rateParts(rate);
  return moneyFromBig(roundDiv(BigInt(m) * num, den, mode));
}

/** Exact m × (1 + pct), rounded once: gross from net, e.g. interest or a fee on top. */
export function addPercent(m: Money, pct: Rate, mode: RoundingMode): Money {
  const { num, den } = rateParts(pct);
  return moneyFromBig(roundDiv(BigInt(m) * (den + num), den, mode));
}

/** Exact m ÷ (1 + pct), rounded once: net from gross when pct is already included. Throws RangeError if 1 + pct is 0. */
export function removePercent(m: Money, pct: Rate, mode: RoundingMode): Money {
  const { num, den } = rateParts(pct);
  const onePlus = den + num;
  if (onePlus === 0n) throw new RangeError("removePercent: 1 + pct is 0");
  return moneyFromBig(roundDiv(BigInt(m) * den, onePlus, mode));
}

/** A scaled integer as a decimal string with exactly `decimals` fractional digits; 0 is never "-0" (decision D1). */
function formatScaled(n: bigint, decimals: number): string {
  const negative = n < 0n;
  const digits = (negative ? -n : n).toString().padStart(decimals + 1, "0");
  const split = digits.length - decimals;
  const fraction = decimals > 0 ? `.${digits.slice(split)}` : "";
  return `${negative ? "-" : ""}${digits.slice(0, split)}${fraction}`;
}

/** part ÷ whole × 100 as a decimal string with exactly `decimals` (0–10) fractional digits, e.g. "25.00". */
export function percentOf(
  part: Money,
  whole: Money,
  decimals: number,
  mode: RoundingMode,
): MoneyResult<string, PercentOfError> {
  if (
    !Number.isInteger(decimals) ||
    decimals < PERCENT_OF_MIN_DECIMALS ||
    decimals > PERCENT_OF_MAX_DECIMALS
  ) {
    throw new RangeError("percentOf: decimals must be an integer from 0 to 10");
  }
  if (whole === 0) return { ok: false, error: { kind: "zero-whole" } };
  const scaled = roundDiv(BigInt(part) * PERCENT * 10n ** BigInt(decimals), BigInt(whole), mode);
  return { ok: true, value: formatScaled(scaled, decimals) };
}

/** Round m to a multiple of `step` øre (a positive safe integer), e.g. step 100 for whole kroner. */
export function roundTo(m: Money, step: number, mode: RoundingMode): Money {
  if (!Number.isSafeInteger(step) || step <= 0) {
    throw new RangeError("roundTo: step must be a positive safe integer");
  }
  const bigStep = BigInt(step);
  return moneyFromBig(roundDiv(BigInt(m), bigStep, mode) * bigStep);
}
