// Reads the day, the amount and the revision of an investment form (SPEC § Investment forms, Form fields; T216). What
// can be read in two ways is refused and never guessed.

import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import { parseMoneyInput } from "./format.js";
import { AMOUNT_UNREAD, DAY_UNREAD } from "./investment-messages.js";
import { EARLIEST_ENTRY_DAY } from "./limits.js";
import { fail, type FieldError, ok } from "./rules.js";

const DAY = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Kroner with at most two decimals; a space (U+0020, U+00A0 or U+202F) only between groups of three digits. */
const AMOUNT = /^(?:[0-9]{1,12}|[0-9]{1,3}(?:[ \u00A0\u202F][0-9]{3}){1,3})(?:[.,][0-9]{1,2})?$/;
/** A whole number in its shortest form, as the page writes it. */
const REVISION = /^(?:0|[1-9][0-9]{0,8})$/;

/** A posted field, "" when it is not there. */
type Field = (name: string) => string;

/** A valid calendar date `YYYY-MM-DD` from `EARLIEST_ENTRY_DAY`, or null. */
function readDay(text: string): IsoDate | null {
  const typed = text.trim();
  const parts = DAY.exec(typed);
  // The comparison comes first: `Date.UTC` reads the years 0 to 99 as 1900 to 1999.
  if (parts === null || typed < EARLIEST_ENTRY_DAY) return null;
  const [year = NaN, month = NaN, day = NaN] = parts.slice(1).map(Number);
  // A day that the month does not have falls on or after the first day of the next month.
  return Date.UTC(year, month - 1, day) < Date.UTC(year, month, 1) ? typed : null;
}

/** An amount in kroner without a sign, or null; an empty text is null too, never 0. */
function readAmount(text: string): Money | null {
  const typed = text.trim();
  if (!AMOUNT.test(typed)) return null;
  const amount = parseMoneyInput(typed);
  return amount.ok ? amount.value : null;
}

/** The number of stored documents when the form was opened, or null when it is not as the page made it. */
export function readRevision(field: Field): number | null {
  const text = field("revision");
  return REVISION.test(text) ? Number(text) : null;
}

/** The day and the amount of a movement or a value, or a message for each that cannot be read. Never without an amount. */
export function readTyped(
  field: Field,
): MoneyResult<{ readonly day: IsoDate; readonly amount: Money }, readonly FieldError[]> {
  const day = readDay(field("day"));
  const amount = readAmount(field("amount"));
  if (day !== null && amount !== null) return ok({ day, amount });
  return fail([...(day === null ? [DAY_UNREAD] : []), ...(amount === null ? [AMOUNT_UNREAD] : [])]);
}

/** As `readTyped`, for an opening. Only there can the amount be left out: it is then not known, which is not 0. */
export function readTypedOpening(
  field: Field,
): MoneyResult<{ readonly day: IsoDate; readonly paidIn: Money | null }, readonly FieldError[]> {
  if (field("amount").trim() === "") {
    const day = readDay(field("day"));
    return day === null ? fail([DAY_UNREAD]) : ok({ day, paidIn: null });
  }
  const typed = readTyped(field);
  return typed.ok ? ok({ day: typed.value.day, paidIn: typed.value.amount }) : typed;
}
