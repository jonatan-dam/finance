// Days as `YYYY-MM-DD`: the day of an instant in Norway (SPEC.md § Parsing, Dates), and the days of a window.
// Pure: nothing here depends on the clock or on `TZ`.

import type { IsoDate } from "../../core/index.js";
import { JsonNumber } from "./json.js";

const DIGITS_PATTERN = /^\d+$/;
/** The days that count: 2000-01-01 to 2099-12-31. Seconds taken for milliseconds give a day before them. */
const DAY_PATTERN = /^20\d\d-\d\d-\d\d$/;

/** The API counts days in Norwegian time, whatever `sync.timezone` is. */
const NORWEGIAN_DAY = new Intl.DateTimeFormat("en-u-ca-gregory-nu-latn", {
  timeZone: "Europe/Oslo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The day of a number of milliseconds since 1970, written with digits only; null for anything else. */
export function dayOf(x: unknown): IsoDate | null {
  if (!(x instanceof JsonNumber) || !DIGITS_PATTERN.test(x.source)) return null;
  const instant = new Date(Number(x.source));
  // `formatToParts` throws for an instant that is too large for a date.
  if (Number.isNaN(instant.getTime())) return null;
  const parts = NORWEGIAN_DAY.formatToParts(instant);
  const part = (type: "year" | "month" | "day"): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  const day = `${part("year")}-${part("month")}-${part("day")}`;
  return DAY_PATTERN.test(day) ? day : null;
}

/** Any year with four digits. */
const CALENDAR_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** The start of a day in UTC. Not `Date.UTC`, which takes the years 0 to 99 for 1900 to 1999. */
const startOf = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** A date `YYYY-MM-DD` that the calendar has. */
export function isDay(text: string): boolean {
  // A day such as 30 February is either refused or moved to another day.
  return CALENDAR_DAY_PATTERN.test(text) && daysFrom(text, 0) === text;
}

/** The day `days` days after `day`, or before it when negative; null when its year cannot be written with four digits. */
export function daysFrom(day: IsoDate, days: number): IsoDate | null {
  const moved = startOf(day);
  moved.setUTCDate(moved.getUTCDate() + days);
  // `toISOString` throws for an instant that is not a date.
  if (Number.isNaN(moved.getTime())) return null;
  // Any other year is written with a sign and six digits.
  const [text = ""] = moved.toISOString().split("T");
  return CALENDAR_DAY_PATTERN.test(text) ? text : null;
}
