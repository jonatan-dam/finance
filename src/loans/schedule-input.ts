// Loans Schedule input from config (src/loans/SPEC.md § Public API › Schedule input from config, T033;
// § Dated plan in the schedule from config, T040: past payment holidays in the remaining months).
// Maps one validated loan, its balance on `asOf` and its resolved yearly rate to the arguments of
// amortisationSchedule or scheduleFromPayment. Builds no schedule; reads no clock and no facts.
// The month rules are internal until core has dates (plan D8, D9): plain integers, no calendar object.
import type { LoanConfig } from "../config/index.js";
import { isMoney, rateSign } from "../core/index.js";
import type { IsoDate, Money, MoneyResult, Rate } from "../core/index.js";
import type { LoanConventions, ScheduleInput, ScheduleInputError } from "./types.js";

type Result = MoneyResult<ScheduleInput, ScheduleInputError>;

/** A calendar day as integers. */
type Day = { readonly year: number; readonly month: number; readonly day: number };

/** Months per year, for the month index (calendar, not a rate). */
const MONTHS_PER_YEAR = 12;
const FEBRUARY = 2;
/** Days per month in a common year; February gets one more in a leap year. */
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
/** Gregorian leap-year rule: divisible by 4 and not by 100, or divisible by 400. */
const LEAP_EVERY = 4;
const CENTURY = 100;
const LEAP_CENTURY = 400;
/** `YYYY-MM-DD` only; no `m` flag, so a trailing line break does not match. */
const ISO_DAY_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

const TERM_ENDED: Result = { ok: false, error: { kind: "term-ended" } };

function invalid(field: "balance" | "annualRate" | "asOf"): Result {
  return { ok: false, error: { kind: "invalid-input", field } };
}

function isLeapYear(year: number): boolean {
  return (year % LEAP_EVERY === 0 && year % CENTURY !== 0) || year % LEAP_CENTURY === 0;
}

function daysInMonth(year: number, month: number): number {
  const days = DAYS_IN_MONTH[month - 1] ?? 0;
  return month === FEBRUARY && isLeapYear(year) ? days + 1 : days;
}

/** Parses a valid calendar day `YYYY-MM-DD`, or returns null. */
export function parseDay(x: unknown): Day | null {
  if (typeof x !== "string") return null;
  const match = ISO_DAY_PATTERN.exec(x);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > MONTHS_PER_YEAR) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/** Months since year 0, so consecutive months differ by 1. */
function monthIndex(d: Day): number {
  return d.year * MONTHS_PER_YEAR + d.month;
}

/** The payment day of a month: `paymentDay`, or the month's last day when the month is shorter. */
function payDay(d: Day, paymentDay: number): number {
  return Math.min(paymentDay, daysInMonth(d.year, d.month));
}

/** A date that was checked before (config, or the `asOf` check), so an invalid one is a programmer error. */
export function validDay(date: IsoDate): Day {
  const day = parseDay(date);
  // Fixed message: no value from the loan (SPEC Thrown errors).
  if (day === null) throw new TypeError("loan has a date that is not a valid calendar day");
  return day;
}

/**
 * Payment days from the first payment (the first payment day on or after `start`) up to and including
 * `asOf`. Under `after_payment_holiday: "extend"`, payment days inside a configured holiday do not count
 * (T040); config holidays do not overlap, so none is subtracted twice. A month count, not money.
 */
function paymentsPassed(loan: LoanConfig, start: Day, asOf: Day): number {
  const first = firstPaymentMonthOnOrAfter(start, loan.payment_day);
  const last = lastPaymentMonthOnOrBefore(asOf, loan.payment_day);
  const all = Math.max(0, last - first + 1);
  if (loan.after_payment_holiday !== "extend") return all;
  let insideHolidays = 0;
  for (const holiday of loan.payment_holidays) {
    const from = firstPaymentMonthOnOrAfter(validDay(holiday.from), loan.payment_day);
    const to = lastPaymentMonthOnOrBefore(validDay(holiday.to), loan.payment_day);
    insideHolidays += Math.max(0, Math.min(last, to) - Math.max(first, from) + 1);
  }
  return all - insideHolidays;
}

// ---- Row payment days (T035, SPEC § Row rate rules; internal, not exported from index.ts) ----

/** The day of a month index (months since year 0) that falls on the loan's payment day. */
function payDayOfMonth(index: number, paymentDay: number): Day {
  // index = year * 12 + month with month 1…12, so month 12 is index ≡ 0 of the next "year".
  const year = Math.floor((index - 1) / MONTHS_PER_YEAR);
  const month = index - year * MONTHS_PER_YEAR;
  return { year, month, day: Math.min(paymentDay, daysInMonth(year, month)) };
}

/** The month index of the first payment day on or after `d`. */
export function firstPaymentMonthOnOrAfter(d: Day, paymentDay: number): number {
  return monthIndex(d) + (d.day > payDay(d, paymentDay) ? 1 : 0);
}

/** The month index of the last payment day on or before `d`. */
export function lastPaymentMonthOnOrBefore(d: Day, paymentDay: number): number {
  return monthIndex(d) - (d.day < payDay(d, paymentDay) ? 1 : 0);
}

/**
 * The month index of row 1's payment day: the first payment day after `asOf`; for a term schedule
 * also on or after the first payment (the first payment day on or after `start_date`). A month count,
 * not money.
 */
export function rowOneMonth(loan: LoanConfig, kind: "term" | "payment", asOf: Day): number {
  const afterAsOf = monthIndex(asOf) + (asOf.day >= payDay(asOf, loan.payment_day) ? 1 : 0);
  if (kind === "payment") return afterAsOf;
  const start = parseDay(loan.start_date);
  if (start === null) return afterAsOf;
  return Math.max(afterAsOf, firstPaymentMonthOnOrAfter(start, loan.payment_day));
}

/** Row k's payment day, given row 1's month index. */
export function rowPaymentDay(rowOne: number, paymentDay: number, k: number): Day {
  return payDayOfMonth(rowOne + k - 1, paymentDay);
}

/** The next calendar day. */
export function nextDay(d: Day): Day {
  if (d.day < daysInMonth(d.year, d.month)) return { year: d.year, month: d.month, day: d.day + 1 };
  if (d.month < MONTHS_PER_YEAR) return { year: d.year, month: d.month + 1, day: 1 };
  return { year: d.year + 1, month: 1, day: 1 };
}

/** Negative, zero or positive as `a` is before, on or after `b`. Numeric, never as strings. */
export function compareDays(a: Day, b: Day): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

/** `YYYY-MM-DD`, zero-padded. Only for years 0…9999. */
export function formatDay(d: Day): IsoDate {
  const pad = (n: number, width: number): string => String(n).padStart(width, "0");
  return `${pad(d.year, 4)}-${pad(d.month, 2)}-${pad(d.day, 2)}`;
}

export type { Day };

function conventionsOf(loan: LoanConfig): LoanConventions {
  return { interestRounding: loan.interest_rounding, maxRows: loan.max_schedule_rows };
}

/**
 * The fixed monthly payment of a loan that maps to a `payment` schedule (SPEC § Mapping rules, "Which
 * form"), or null for a loan that maps to a `term` schedule.
 */
export function fixedPaymentOf(loan: LoanConfig): Money | null {
  return loan.amortisation === "annuity" ? (loan.monthly_payment_ore ?? null) : null;
}

/** Map a validated loan, its balance on `asOf` and its resolved yearly rate (a factor) to a ScheduleInput. */
export function scheduleInputFromConfig(
  loan: LoanConfig,
  balance: Money,
  annualRate: Rate,
  asOf: IsoDate,
): Result {
  if (!isMoney(balance) || balance < 0) return invalid("balance");
  // rateSign throws core's TypeError for a Rate not built by core; it propagates (SPEC Thrown errors).
  if (rateSign(annualRate) < 0) return invalid("annualRate");
  const asOfDay = parseDay(asOf);
  if (asOfDay === null) return invalid("asOf");

  const conventions = conventionsOf(loan);
  const fixedPayment = fixedPaymentOf(loan);
  if (fixedPayment !== null) {
    return {
      ok: true,
      value: {
        kind: "payment",
        balance,
        annualRate,
        payment: fixedPayment,
        feePerPayment: loan.fees_per_payment_ore,
        conventions,
      },
    };
  }

  // Fixed message: no value from the loan (SPEC Thrown errors).
  const start = parseDay(loan.start_date);
  if (loan.term_months === undefined || start === null) {
    throw new TypeError("loan lacks term_months or a valid start_date for a term schedule");
  }
  const remaining = Math.max(0, loan.term_months - paymentsPassed(loan, start, asOfDay));
  if (remaining === 0 && balance > 0) return TERM_ENDED;
  return {
    ok: true,
    value: {
      kind: "term",
      terms: {
        principal: balance,
        annualRate,
        termMonths: remaining === 0 ? 1 : remaining,
        amortisation: loan.amortisation,
        feePerPayment: loan.fees_per_payment_ore,
      },
      conventions,
    },
  };
}
