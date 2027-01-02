// Display formatting and form input (SPEC § Display formatting and form input). String work only.

import {
  isNegative,
  type Money,
  type MoneyParseError,
  type MoneyResult,
  parseMoney,
  parsePercent,
  type Rate,
  type RateParseError,
  rateToPercentString,
  toDecimalString,
  ZERO,
} from "../core/index.js";

/** U+00A0, the no-break space. */
export const NBSP = " ";
/** Places between two digits with a multiple of three digits to the right, up to the decimal point or the end. */
const GROUP_BREAK = /\B(?=(?:\d{3})+(?:\.|$))/g;
/** U+0020, U+00A0 and U+202F: the spaces people type or paste between digits. */
const DIGIT_SPACES = /[   ]/g;

/** Display form of øre without the unit, e.g. "-12 600,00"; also the text an amount field is filled with. */
export function formatAmount(m: Money): string {
  return toDecimalString(m).replace(GROUP_BREAK, NBSP).replace(".", ",");
}

/** Display form of øre, e.g. "-12 600,00 kr" (U+00A0 spaces); string operations on `toDecimalString` only. */
export function formatMoney(m: Money): string {
  return `${formatAmount(m)}${NBSP}kr`;
}

/**
 * Whole-krone display form, half a krone away from zero, e.g. "-12 601 kr"; display only, never parsed back.
 * Works on the decimal string, since core's `roundTo` throws at the edge of the safe range.
 */
export function formatKroner(m: Money): string {
  const ore = BigInt(toDecimalString(m).replace("-", "").replace(".", ""));
  const kroner = (ore + 50n) / 100n;
  const sign = isNegative(m) && kroner !== 0n ? "-" : "";
  return `${sign}${kroner.toString().replace(GROUP_BREAK, NBSP)}${NBSP}kr`;
}

const NO_CHANGE = "No change";

/** `text` with "+" in front when `m` is positive; the text of a negative amount already has its "-". */
const signed = (m: Money, text: string): string => (isNegative(m) ? text : `+${text}`);

/** A difference with its sign and øre, e.g. "+2 000,00 kr"; "No change" at zero. */
export function formatMoneyDifference(m: Money): string {
  return m === ZERO ? NO_CHANGE : signed(m, formatMoney(m));
}

/** A difference with its sign in whole kroner, e.g. "+2 000 kr"; "No change" at zero, "Under 1 kr" below half a krone. */
export function formatKronerDifference(m: Money): string {
  if (m === ZERO) return NO_CHANGE;
  const text = formatKroner(m);
  return text === formatKroner(ZERO) ? `Under 1${NBSP}kr` : signed(m, text);
}

/** A gain or a loss with øre, e.g. "+500,00 kr"; "0,00 kr" at zero. */
export function formatGain(m: Money): string {
  return m === ZERO ? formatMoney(m) : signed(m, formatMoney(m));
}

/** The digits of a share in whole hundredths of a per cent: 8553 is "85" and "53". */
export function shareDigits(basisPoints: number): {
  readonly whole: string;
  readonly decimals: string;
} {
  const digits = String(basisPoints).padStart(3, "0");
  return { whole: digits.slice(0, -2), decimals: digits.slice(-2) };
}

/** Display form of a share in whole hundredths of a per cent, e.g. "85,53 %" (U+00A0 before %). */
export function formatShare(basisPoints: number): string {
  const { whole, decimals } = shareDigits(basisPoints);
  return `${whole},${decimals}${NBSP}%`;
}

/** Display form of a rate in percent, e.g. "5,25 %" (U+00A0 before %); from core's percent string (T013). */
export function formatPercent(r: Rate): string {
  return `${rateToPercentString(r).replace(".", ",")}${NBSP}%`;
}

const normalised = (s: string): string => s.trim().replace(DIGIT_SPACES, "").replaceAll(",", ".");

/** Reads a kroner amount typed in a form ("12 600,50", "12600.5"); normalises separators, then `parseMoney`. */
export function parseMoneyInput(s: string): MoneyResult<Money, MoneyParseError> {
  return parseMoney(normalised(s));
}

/** Reads a percent typed in a form ("5,25"); normalises separators, then `parsePercent`. */
export function parsePercentInput(s: string): MoneyResult<Rate, RateParseError> {
  return parsePercent(normalised(s));
}
