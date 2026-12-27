// Calendar days for the alerts that count them (SPEC.md § Consent that ends soon, § Wrong input, T098; § Import that
// fails or stops, T108). Messages name the argument only, never a value.
import type { IsoDate } from "../core/index.js";

/** Local years that are accepted for `now`, the last one also for an end: technical bounds, not facts. */
const FIRST_LOCAL_YEAR = 1970;
export const LAST_LOCAL_YEAR = 9999;
/** Every day of the UTC calendar has this many milliseconds. */
const MS_PER_UTC_DAY = 86_400_000;

/** A calendar day in the time zone: its year, and a whole number that goes up by one per day. */
type LocalDay = { readonly year: number; readonly dayNumber: number };

export function dayFormat(timezone: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      calendar: "gregory",
      numberingSystem: "latn",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
  } catch {
    // The runtime's own message holds the time zone, so it is not passed on, not even as a cause.
    throw new RangeError("timezone must be a time zone that the runtime accepts");
  }
}

/** The calendar day of `date`. The year has no era, so the caller keeps dates before our era away. */
export function localDay(date: Date, format: Intl.DateTimeFormat): LocalDay {
  const parts = format.formatToParts(date);
  const part = (type: "year" | "month" | "day"): number =>
    Number(parts.find((p) => p.type === type)?.value);
  const year = part("year");
  // Midnight UTC of that calendar day, so the division is exact and a change of the clock has no effect.
  return { year, dayNumber: Date.UTC(year, part("month") - 1, part("day")) / MS_PER_UTC_DAY };
}

/** The calendar day of `now`; `RangeError` unless it is valid and within the supported years. */
export function requireToday(now: Date, format: Intl.DateTimeFormat): LocalDay {
  // The UTC year refuses an invalid Date (NaN) and years before our era, before anything is formatted.
  if (now.getUTCFullYear() >= FIRST_LOCAL_YEAR - 1) {
    const today = localDay(now, format);
    if (today.year >= FIRST_LOCAL_YEAR && today.year <= LAST_LOCAL_YEAR) return today;
  }
  throw new RangeError("now must be a valid Date within the supported years");
}

/** The number of a stored day, on the scale of `LocalDay.dayNumber`. `RangeError` with `name` unless it is a real `YYYY-MM-DD` day. */
export function storedDayNumber(day: IsoDate, name: string): number {
  if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)) {
    // Not Date.UTC, which reads the years 0 to 99 as 1900 to 1999.
    const midnight = new Date(`${day}T00:00:00.000Z`);
    const ms = midnight.getTime();
    // A day that its month does not have can parse as a day of the next month, so the result is compared with the input.
    if (!Number.isNaN(ms) && midnight.toISOString().slice(0, 10) === day)
      return ms / MS_PER_UTC_DAY;
  }
  throw new RangeError(`${name} must be a real calendar day in the form YYYY-MM-DD`);
}
