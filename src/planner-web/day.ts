// The current day (SPEC § Baseline from stored data, Startup and reading; T174). Only run.ts uses it, and it is the only
// file with `Intl`, which never formats an amount.

import type { IsoDate } from "../core/index.js";

const FIRST_YEAR = 1970;
const LAST_YEAR = 9999;
const COMMON_ERA = "AD";

type DayParts = { readonly era: string; readonly year: string; readonly day: IsoDate };

/** The Gregorian day at `instant`, in milliseconds since the epoch. */
function partsOf(instant: number, timezone: string): DayParts {
  const parts = new Intl.DateTimeFormat("en-u-ca-gregory-nu-latn", {
    timeZone: timezone,
    era: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const text = (type: "era" | "year" | "month" | "day"): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  const year = text("year");
  return { era: text("era"), year, day: [year, text("month"), text("day")].join("-") };
}

/** The calendar day in `timezone` at `now`, in milliseconds since the epoch. Reads no clock. */
export function dayIn(now: number, timezone: string): IsoDate {
  const { era, year, day } = partsOf(now, timezone);
  // A year before our era has a number too, so the number alone is not enough.
  if (era !== COMMON_ERA || Number(year) < FIRST_YEAR || Number(year) > LAST_YEAR)
    throw new RangeError("the clock is outside the years that the page can use");
  return day;
}

/** The day that is `days` calendar days before `day`. In UTC, so that a change of the clock has no effect. */
export function daysBefore(day: IsoDate, days: number): IsoDate {
  const [year = NaN, month = NaN, date = NaN] = day.split("-").map(Number);
  return partsOf(Date.UTC(year, month - 1, date - days), "UTC").day;
}
