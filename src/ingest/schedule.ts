// When an account may be fetched and which days to ask for (SPEC.md § When a fetch is due, § Which dates;
// T067). Pure: the caller passes `now` or `today`. Messages name the argument only, never a value.
import type { IsoDate } from "../core/index.js";
import { dateFromDayNumber, dayNumber, isValidDate } from "./dates.js";
import type { WindowRules } from "./types.js";

/** First day that `YYYY-MM-DD` can hold: a technical bound, not a fact. */
const FIRST_DAY_NUMBER = dayNumber("0000-01-01");

/** Throws `RangeError` unless `value` is a safe integer from `least`. */
function requireInteger(value: number, least: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < least)
    throw new RangeError(`${name} must be a safe integer from ${String(least)}`);
}

/** The days to ask for, both included. Pure. `RangeError` for arguments that are not valid (SPEC § Which dates). */
export function fetchWindow(
  importedTo: IsoDate | null,
  today: IsoDate,
  rules: WindowRules,
): { readonly from: IsoDate; readonly to: IsoDate } {
  if (!isValidDate(today)) throw new RangeError("today must be a valid date");
  if (importedTo !== null && !isValidDate(importedTo))
    throw new RangeError("importedTo must be a valid date or null");
  requireInteger(rules.overlapDays, 0, "overlapDays");
  requireInteger(rules.firstFetchDays, 1, "firstFetchDays");

  const todayNumber = dayNumber(today);
  const from =
    importedTo === null
      ? todayNumber - rules.firstFetchDays
      : dayNumber(importedTo) - rules.overlapDays;
  if (from < FIRST_DAY_NUMBER) {
    const name = importedTo === null ? "firstFetchDays" : "overlapDays";
    throw new RangeError(`${name} gives a start before the first supported year`);
  }
  return { from: dateFromDayNumber(Math.min(from, todayNumber)), to: today };
}
