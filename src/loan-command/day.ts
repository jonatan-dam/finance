// The calendar day in a time zone (SPEC.md § Day). A message names the argument only, never its value.
import type { IsoDate } from "../core/index.js";

/** Local years that are accepted: technical bounds, not facts. */
const FIRST_LOCAL_YEAR = 1970;
const LAST_LOCAL_YEAR = 9999;

function dayFormat(timezone: string): Intl.DateTimeFormat {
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

/** The calendar day of `now` in `timezone`. Pure. */
export function dayIn(now: Date, timezone: string): IsoDate {
  const format = dayFormat(timezone);
  // The formatted year has no era, so the UTC year first refuses an invalid Date (NaN) and years before our era.
  if (now.getUTCFullYear() >= FIRST_LOCAL_YEAR - 1) {
    const parts = format.formatToParts(now);
    const part = (type: "year" | "month" | "day"): string =>
      (parts.find((p) => p.type === type)?.value ?? "").padStart(2, "0");
    const year = Number(part("year"));
    if (year >= FIRST_LOCAL_YEAR && year <= LAST_LOCAL_YEAR)
      return `${part("year")}-${part("month")}-${part("day")}`;
  }
  throw new RangeError("now must be a valid Date within the supported years");
}
