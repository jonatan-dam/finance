// The months that count (SPEC.md § Months that count, T170). Internal: not exported from index.ts. Integer
// arithmetic on the text of a day only: no clock and no time zone.
import type { InstanceConfig } from "../config/index.js";
import type { IsoDate } from "../core/index.js";
import type { IngestRecord } from "../ingest/index.js";
import type { BaselineMonths, Month, StoredAccount } from "./types.js";

// ---- Days ----

const DAY_SHAPE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const MONTHS_PER_YEAR = 12;

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

const yearOf = (day: string): number => Number.parseInt(day.slice(0, 4), 10);
/** The calendar month of a day or a `Month`, 1 to 12. */
export const calendarMonthOf = (day: string): number => Number.parseInt(day.slice(5, 7), 10);
const dayOfMonth = (day: IsoDate): number => Number.parseInt(day.slice(8, 10), 10);

/** True when `text` is `YYYY-MM-DD` and names a real calendar day. A copy, as in `src/reconcile/dates.ts`. */
export function isValidDay(text: string): boolean {
  if (!DAY_SHAPE.test(text)) return false;
  const [m, d] = [calendarMonthOf(text), dayOfMonth(text)];
  return m >= 1 && m <= MONTHS_PER_YEAR && d >= 1 && d <= daysInMonth(yearOf(text), m);
}

// ---- Months ----

export function monthOf(day: IsoDate): Month {
  return day.slice(0, 7);
}

/** Months since year 0, so that months can be compared and counted. */
function monthNumber(day: IsoDate): number {
  return yearOf(day) * MONTHS_PER_YEAR + calendarMonthOf(day) - 1;
}

function formatMonth(number: number): Month {
  const month = number % MONTHS_PER_YEAR;
  const year = (number - month) / MONTHS_PER_YEAR;
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}`;
}

// ---- Booked records ----

export type BookedRecord = IngestRecord & { readonly bookingDate: IsoDate };

/** The booked records of all accounts. One without a day is a fault of the caller: leaving it out would drop money. */
export function bookedRecords(accounts: readonly StoredAccount[]): readonly BookedRecord[] {
  const booked: BookedRecord[] = [];
  for (const { records } of accounts) {
    for (const record of records) {
      if (record.status !== "booked") continue;
      const { bookingDate } = record;
      if (bookingDate === null) throw new TypeError("accounts: a booked record has no booking day");
      booked.push({ ...record, bookingDate });
    }
  }
  return booked;
}

/** The ids of the counted accounts: those that are on budget. */
export function countedAccountIds(config: InstanceConfig): ReadonlySet<string> {
  return new Set(config.accounts.filter(({ on_budget }) => on_budget).map(({ id }) => id));
}

// ---- The months that count ----

/** The newest whole months, at most `wanted`, or why there are none. */
export function countedMonths(
  accounts: readonly StoredAccount[],
  booked: readonly BookedRecord[],
  counted: ReadonlySet<string>,
  rules: { readonly from: IsoDate; readonly wanted: number; readonly today: IsoDate },
): BaselineMonths {
  const { from, wanted, today } = rules;
  if (counted.size === 0) return { kind: "none", reason: "no-account" };

  // A month is over before a day exactly when it is earlier than the month of that day.
  let last = monthNumber(today) - 1;
  for (const { accountId, importedTo } of accounts) {
    if (!counted.has(accountId)) continue;
    if (importedTo === null) return { kind: "none", reason: "not-imported" };
    last = Math.min(last, monthNumber(importedTo) - 1);
  }

  let earliest: number | null = null;
  for (const { accountId, bookingDate } of booked) {
    if (!counted.has(accountId)) continue;
    const month = monthNumber(bookingDate);
    if (earliest === null || month < earliest) earliest = month;
  }
  if (earliest === null) return { kind: "none", reason: "no-whole-month" };

  const firstFull = dayOfMonth(from) === 1 ? monthNumber(from) : monthNumber(from) + 1;
  const first = Math.max(firstFull, earliest, last - wanted + 1);
  if (first > last) return { kind: "none", reason: "no-whole-month" };
  const months: Month[] = [];
  for (let month = first; month <= last; month += 1) months.push(formatMonth(month));
  return { kind: "counted", months, wanted };
}
