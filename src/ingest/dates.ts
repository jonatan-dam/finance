// Internal calendar-date helper of src/ingest (SPEC.md § Dates, T019). Not exported from index.ts;
// replaced when src/core specifies dates. Integer arithmetic only: no Date object, no time zone.
import type { IsoDate } from "../core/index.js";

const DATE_SHAPE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

function parts(date: IsoDate): [number, number, number] {
  return [
    Number.parseInt(date.slice(0, 4), 10),
    Number.parseInt(date.slice(5, 7), 10),
    Number.parseInt(date.slice(8, 10), 10),
  ];
}

/** True when `s` is `YYYY-MM-DD` and names a real day of the proleptic Gregorian calendar. */
export function isValidDate(s: string): boolean {
  if (!DATE_SHAPE.test(s)) return false;
  const [y, m, d] = parts(s);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

/** Days since 1970-01-01 of a valid date (days-from-civil, integer arithmetic). */
export function dayNumber(date: IsoDate): number {
  const [y0, m, d] = parts(date);
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/**
 * The date of a day number: the inverse of `dayNumber` for the years 0000 to 9999 (civil-from-days,
 * integer arithmetic). The caller keeps `n` in that range.
 */
export function dateFromDayNumber(n: number): IsoDate {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  const pad = (value: number, length: number) => String(value).padStart(length, "0");
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

/** Calendar days from `a` to `b` (b − a); both must be valid dates. */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return dayNumber(b) - dayNumber(a);
}
