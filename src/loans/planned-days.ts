// Planned payment days of a configured loan without an end (SPEC.md § Payment detection, Due day, T147).
// Internal: not exported from index.ts. Unlike a schedule, the days go on after `term_months`, and a
// holiday does not remove one. Integer arithmetic on month indexes and day numbers; no clock.
import type { LoanConfig } from "../config/index.js";
import type { Day } from "./schedule-input.js";
import {
  compareDays,
  firstPaymentMonthOnOrAfter,
  fixedPaymentOf,
  lastPaymentMonthOnOrBefore,
  nextDay,
  parseDay,
  rowPaymentDay,
  validDay,
} from "./schedule-input.js";

/** The first and the last day that an ISO date string can hold. */
export const FIRST_ISO_DAY: Day = { year: 0, month: 1, day: 1 };
export const LAST_ISO_DAY: Day = { year: 9999, month: 12, day: 31 };

// ---- Day numbers (days-from-civil: a year starts in March, so a leap day is the last day of its year) ----

const YEARS_PER_ERA = 400;
const DAYS_PER_ERA = 146_097;
const DAYS_PER_YEAR = 365;
const MONTHS_PER_YEAR = 12;
const MARCH = 3;

/** An integer that grows by 1 for each calendar day. Only differences and order have a meaning. */
export function dayNumber({ year, month, day }: Day): number {
  const marchYear = month < MARCH ? year - 1 : year;
  const era = Math.floor(marchYear / YEARS_PER_ERA);
  const yearOfEra = marchYear - era * YEARS_PER_ERA;
  const monthFromMarch = (month - MARCH + MONTHS_PER_YEAR) % MONTHS_PER_YEAR;
  // Every five months from March have 153 days: 31, 30, 31, 30, 31.
  const dayOfYear = Math.floor((153 * monthFromMarch + 2) / 5) + day - 1;
  const leapDays = Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100);
  return era * DAYS_PER_ERA + yearOfEra * DAYS_PER_YEAR + leapDays + dayOfYear;
}

// ---- Planned payment days, by month index (months since year 0, as in schedule-input.ts) ----

/** The payment day in the month with this index. */
export function plannedDay(loan: LoanConfig, month: number): Day {
  return rowPaymentDay(month, loan.payment_day, 1);
}

/** The month index of the last planned payment day that an ISO date can hold. */
function lastPlannedMonth(loan: LoanConfig): number {
  return lastPaymentMonthOnOrBefore(LAST_ISO_DAY, loan.payment_day);
}

/**
 * The month index of the first planned payment day: that of the first payment for a loan with a term,
 * else the first month of the calendar. Null when no planned payment day exists.
 */
export function firstPlannedMonth(loan: LoanConfig): number | null {
  let from = FIRST_ISO_DAY;
  if (fixedPaymentOf(loan) === null) {
    const start = parseDay(loan.start_date);
    // Fixed message: no value from the loan. Config refuses such a loan.
    if (start === null) throw new TypeError("loan lacks a valid start_date for its payment days");
    from = start;
  }
  const first = firstPaymentMonthOnOrAfter(from, loan.payment_day);
  return first > lastPlannedMonth(loan) ? null : first;
}

/**
 * The last day number whose due day is the planned payment day of `month`: halfway to the next one,
 * and of two equally near payment days the earlier one wins. The calendar's last month has no next one.
 */
export function lastDayNumberOf(loan: LoanConfig, month: number): number {
  if (month >= lastPlannedMonth(loan)) return dayNumber(LAST_ISO_DAY);
  const here = dayNumber(plannedDay(loan, month));
  const next = dayNumber(plannedDay(loan, month + 1));
  return Math.floor((here + next) / 2);
}

/** The last day whose due day is the planned payment day of `month`: `lastDayNumberOf` as a calendar day. */
export function lastDayOf(loan: LoanConfig, month: number): Day {
  const last = lastDayNumberOf(loan, month);
  let day = plannedDay(loan, month);
  // At most half a month of steps, or to the end of the calendar's last month.
  while (dayNumber(day) < last) day = nextDay(day);
  return day;
}

/**
 * The first day whose due day is the planned payment day of `month`. `first` is `firstPlannedMonth(loan)`:
 * before the first payment of a term the days do not count, and without a term they start with the calendar.
 */
export function firstDayOf(loan: LoanConfig, first: number, month: number): Day {
  if (month > first) return nextDay(lastDayOf(loan, month - 1));
  return fixedPaymentOf(loan) === null ? plannedDay(loan, month) : FIRST_ISO_DAY;
}

/** The month index of the planned payment day nearest to `day`. `first` is `firstPlannedMonth(loan)`. */
export function dueMonth(loan: LoanConfig, first: number, day: Day): number {
  const month = Math.max(first, lastPaymentMonthOnOrBefore(day, loan.payment_day));
  return dayNumber(day) <= lastDayNumberOf(loan, month) ? month : month + 1;
}

/** True when `day` is inside a payment holiday of kind `full`, both ends included. */
export function inFullHoliday(loan: LoanConfig, day: Day): boolean {
  return loan.payment_holidays.some(
    ({ kind, from, to }) =>
      kind === "full" &&
      compareDays(validDay(from), day) <= 0 &&
      compareDays(day, validDay(to)) <= 0,
  );
}
