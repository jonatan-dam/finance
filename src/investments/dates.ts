// Calendar days (SPEC.md § Entry rules, T138). Texts only: no clock and no date object.
import type { IsoDate } from "../core/index.js";

const ISO_DAY_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
const FEBRUARY = 2;
const LEAP_EVERY = 4;
const CENTURY = 100;
const LEAP_CENTURY = 400;

function isLeapYear(year: number): boolean {
  return (year % LEAP_EVERY === 0 && year % CENTURY !== 0) || year % LEAP_CENTURY === 0;
}

/** Days in the month; 0 for a month that does not exist, so that no day is valid in it. */
function daysInMonth(year: number, month: number): number {
  const days = DAYS_IN_MONTH[month - 1] ?? 0;
  return month === FEBRUARY && isLeapYear(year) ? days + 1 : days;
}

/** True for a valid calendar day `YYYY-MM-DD`, years 0000 to 9999, Gregorian leap years. */
export function isDay(x: unknown): x is IsoDate {
  if (typeof x !== "string") return false;
  const match = ISO_DAY_PATTERN.exec(x);
  if (match === null) return false;
  const day = Number(match[3]);
  return day >= 1 && day <= daysInMonth(Number(match[1]), Number(match[2]));
}

/** -1, 0 or 1. With four digits for the year, the order of the texts is that of the calendar. */
export function compareDays(a: IsoDate, b: IsoDate): -1 | 0 | 1 {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}
