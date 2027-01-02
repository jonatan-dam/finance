// Shared helpers for the tests of loanPaymentDays (src/loans/planned-payment-days*.test.ts, T212): Loan T of
// src/loans/SPEC.md § Synthetic examples (Planned payment days), a reference that lists the planned payment
// days month by month, and the generator of criterion DL6. The reference is a test oracle, not the
// implementation. Every value is invented. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IsoDate, LoanConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type { LoanDays } from "../../src/loans/index.js";
import { datedCaseArb } from "./dated-plan-cases.js";
import { m, pct } from "./loans.js";
import { deepFreeze } from "./monthly-balances.js";
import { LOAN_F } from "./schedule-from-config.js";

/** Loan T: serial, principal 2 400 000, 24 months from 2029-01-01, payment day 15, no fee, config rate 12 %. */
export const LOAN_T: LoanConfig = {
  ...LOAN_F,
  id: "loan-t",
  rate: { source: "config", value: pct("12") },
  principal_ore: m(2_400_000),
  term_months: 24,
  start_date: "2029-01-01",
  payment_day: 15,
  detection: { from_account: "acc-001", payee_account: "SYNTHETIC-PAYEE" },
};

/** A range of days, both included. */
export function range(from: IsoDate, to: IsoDate): LoanDays {
  return { from, to };
}

// ---- Calendar ----

/** The first day that the tests use, and the last one that an IsoDate can hold. */
export const FIRST_DAY = "0001-01-01";
export const LAST_DAY = "9999-12-31";

const DAY_MS = 86_400_000;
const dayNumber = (day: IsoDate): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const two = (n: number): string => String(n).padStart(2, "0");

/** `day` moved by `by` calendar days, but never before FIRST_DAY or after LAST_DAY. */
export function movedDay(day: IsoDate, by: number): IsoDate {
  const moved = Math.min(Math.max(dayNumber(day) + by, dayNumber(FIRST_DAY)), dayNumber(LAST_DAY));
  return new Date(moved * DAY_MS).toISOString().slice(0, 10);
}

/** A calendar month: its name `YYYY-MM` and its number of days. */
export type Month = { readonly name: string; readonly length: number };

/** Every calendar month that has a day in the range, in order. */
export function monthsOf({ from, to }: LoanDays): Month[] {
  const months: Month[] = [];
  const end = to.slice(0, 7);
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const nameOf = () => `${String(year).padStart(4, "0")}-${two(month)}`;
  // By length first: the name of the month after 9999-12 has one digit more.
  for (let name = nameOf(); name.length === end.length && name <= end; name = nameOf()) {
    // The calendar repeats after 400 years. Date.UTC reads a year below 100 as 19xx.
    const length = new Date(Date.UTC(2000 + (year % 400), month, 0)).getUTCDate();
    months.push({ name, length });
    if (month === 12) year += 1;
    month = month === 12 ? 1 : month + 1;
  }
  return months;
}

/** The calendar months of which every day is in the range. */
export function wholeMonthsOf(days: LoanDays): Month[] {
  return monthsOf(days).filter(
    ({ name, length }) => `${name}-01` >= days.from && `${name}-${two(length)}` <= days.to,
  );
}

// ---- Reference: planned payment days (SPEC § Mapping rules and § Planned payment days) ----

/** The `start_date` of a loan that maps to a `term`; null for one that maps to a `payment`. */
export function termStart(loan: LoanConfig): IsoDate | null {
  if (loan.amortisation === "annuity" && loan.monthly_payment_ore !== undefined) return null;
  if (loan.start_date === undefined) throw new Error("test helper: a term loan has a start_date");
  return loan.start_date;
}

/** One day in each month: `payment_day`, or the month's last day; for a `term` none before `start_date`. */
export function referencePaymentDays(loan: LoanConfig, days: LoanDays): IsoDate[] {
  const start = termStart(loan) ?? FIRST_DAY;
  return monthsOf(days)
    .map(({ name, length }) => `${name}-${two(Math.min(loan.payment_day, length))}`)
    .filter((day) => day >= start && day >= days.from && day <= days.to);
}

// ---- Generator (DL6) ----

/** One call of `loanPaymentDays`, and where to cut its range in two. */
export type PaymentDaysCase = {
  readonly loan: LoanConfig;
  readonly days: LoanDays;
  /** The last day of the first part, before `days.to`; null for a range of one day. */
  readonly cut: IsoDate | null;
};

/** The start of a loan near an end of the calendar, or null to keep the generated one. */
const startAtAnEndArb: fc.Arbitrary<IsoDate | null> = fc.oneof(
  { weight: 8, arbitrary: fc.constant(null) },
  { weight: 1, arbitrary: fc.integer({ min: -100, max: 0 }).map((n) => movedDay(LAST_DAY, n)) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: 100 }).map((n) => movedDay(FIRST_DAY, n)) },
);

/** The loans of D18: both forms, every payment day, with extras and holidays; and a day to look around. */
const loanArb: fc.Arbitrary<{ readonly loan: LoanConfig; readonly around: IsoDate }> = fc
  .tuple(datedCaseArb, startAtAnEndArb, fc.boolean())
  .map(([{ loan, asOf }, startAtAnEnd, nearStart]) => {
    // A start_date has no effect on a loan that maps to a `payment`; config accepts it there.
    if (startAtAnEnd !== null)
      return { loan: { ...loan, start_date: startAtAnEnd }, around: startAtAnEnd };
    return { loan, around: nearStart ? (loan.start_date ?? asOf) : asOf };
  });

/** A range of 1 to 1500 days near `around` or, now and then, at an end of the calendar. */
function daysArb(around: IsoDate): fc.Arbitrary<LoanDays> {
  const near = fc.oneof(
    { weight: 8, arbitrary: fc.constant(around) },
    { weight: 1, arbitrary: fc.constantFrom(FIRST_DAY, LAST_DAY) },
  );
  const shift = fc.oneof(fc.integer({ min: -400, max: 400 }), fc.integer({ min: -40, max: 40 }));
  const length = fc.oneof(
    { weight: 1, arbitrary: fc.constant(0) },
    { weight: 1, arbitrary: fc.integer({ min: 0, max: 62 }) },
    { weight: 2, arbitrary: fc.integer({ min: 0, max: 1499 }) },
  );
  return fc.tuple(near, shift, length).map(([day, by, more]) => {
    const from = movedDay(day, by);
    return range(from, movedDay(from, more));
  });
}

/** The cases of DL6. Every argument is frozen, so a function that changes one throws. */
export const paymentDaysCaseArb: fc.Arbitrary<PaymentDaysCase> = loanArb.chain(({ loan, around }) =>
  fc.tuple(daysArb(around), fc.nat({ max: 1498 })).map(([days, at]) => {
    const length = dayNumber(days.to) - dayNumber(days.from);
    return deepFreeze({
      loan,
      days,
      cut: length === 0 ? null : movedDay(days.from, at % length),
    });
  }),
);
