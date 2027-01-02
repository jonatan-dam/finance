// Reads the day and the amount typed in an investment form (SPEC § Investment forms, Form fields; T216). What can be
// read in two ways is refused and never guessed.

import type { IsoDate, Money } from "../core/index.js";
import { parseMoneyInput } from "./format.js";
import { EARLIEST_ENTRY_DAY } from "./limits.js";

const DAY = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Kroner with at most two decimals; a space (U+0020, U+00A0 or U+202F) only between groups of three digits. */
const AMOUNT = /^(?:[0-9]{1,12}|[0-9]{1,3}(?:[ \u00A0\u202F][0-9]{3}){1,3})(?:[.,][0-9]{1,2})?$/;

/** A valid calendar date `YYYY-MM-DD` from `EARLIEST_ENTRY_DAY`, or null. */
export function readDay(text: string): IsoDate | null {
  const typed = text.trim();
  const parts = DAY.exec(typed);
  // The comparison comes first: `Date.UTC` reads the years 0 to 99 as 1900 to 1999.
  if (parts === null || typed < EARLIEST_ENTRY_DAY) return null;
  const [year = NaN, month = NaN, day = NaN] = parts.slice(1).map(Number);
  // A day that the month does not have falls on or after the first day of the next month.
  return Date.UTC(year, month - 1, day) < Date.UTC(year, month, 1) ? typed : null;
}

/** An amount in kroner without a sign, or null; an empty text is null too, never 0. */
export function readAmount(text: string): Money | null {
  const typed = text.trim();
  if (!AMOUNT.test(typed)) return null;
  const amount = parseMoneyInput(typed);
  return amount.ok ? amount.value : null;
}
