// Display formatting and form input (SPEC § Display formatting and form input). String work only.

import {
  type Money,
  type MoneyParseError,
  type MoneyResult,
  parseMoney,
  parsePercent,
  type Rate,
  type RateParseError,
  rateToPercentString,
  toDecimalString,
} from "../core/index.js";

/** U+00A0, the no-break space. */
const NBSP = " ";
/** Places between two digits with a multiple of three digits to the right, up to the decimal point. */
const GROUP_BREAK = /\B(?=(?:\d{3})+\.)/g;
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
