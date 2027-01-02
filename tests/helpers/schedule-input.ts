// Shared helpers for the tests of scheduleInputFromConfig (src/loans/schedule-input.*.test.ts, T033):
// the synthetic loans S and P of src/loans/SPEC.md § Synthetic examples, and reference date functions.
// The reference follows the Mapping rules directly (it lists the payment days one by one); it is a test
// oracle, not the implementation. Every value is invented.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IsoDate, LoanConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type { ScheduleInput } from "../../src/loans/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import { scheduleInputFromConfig } from "../../src/loans/index.js";
import { m, pct, unwrap } from "./loans.js";

/**
 * Loan S: serial, principal 10 000 000, 120 months from 2026-01-01, payment day 20, no fee, default
 * options. Its own `rate` differs from every rate the tests pass, so reading it by mistake shows.
 */
export const LOAN_S = {
  id: "loan-s",
  nickname: "example s",
  kind: "other",
  amortisation: "serial",
  rate: { source: "config", value: pct("4.5") },
  principal_ore: m(10_000_000),
  term_months: 120,
  start_date: "2026-01-01",
  fees_per_payment_ore: m(0),
  payment_day: 20,
  interest_rounding: "half-away-from-zero",
  max_schedule_rows: 1200,
  after_extra_payment: "keep-term",
  after_payment_holiday: "extend",
  extra_payments: [],
  payment_holidays: [],
  detection: { from_account: "acc-001", payee_name_contains: "EXAMPLE LENDER" },
  balance_entry: "monthly_manual",
  balance_tolerance_ore: m(0),
  own_interest_percent: null,
} as const satisfies LoanConfig;

/** Loan P: annuity with a fixed payment 250 000, fee 5 000, payment day 15, default options, no term. */
export const LOAN_P = {
  id: "loan-p",
  nickname: "example p",
  kind: "student",
  amortisation: "annuity",
  rate: { source: "fact", fact_prefix: "example.rate" },
  monthly_payment_ore: m(250_000),
  fees_per_payment_ore: m(5_000),
  payment_day: 15,
  interest_rounding: "half-away-from-zero",
  max_schedule_rows: 1200,
  after_extra_payment: "keep-term",
  after_payment_holiday: "extend",
  extra_payments: [],
  payment_holidays: [],
  detection: { from_account: "acc-001", payee_account: "SYNTHETIC-PAYEE" },
  balance_entry: "monthly_manual",
  balance_tolerance_ore: m(0),
  own_interest_percent: null,
} as const satisfies LoanConfig;

/** Loan S as an annuity without a fixed payment: the other kind that gives `term`. */
export const LOAN_A = { ...LOAN_S, id: "loan-a", amortisation: "annuity" } as const;

/** A copy of `loan` without `keys`, also when config would reject the result (criterion M11). */
export function without(loan: LoanConfig, ...keys: (keyof LoanConfig)[]): LoanConfig {
  return Object.fromEntries(
    Object.entries(loan).filter(([key]) => !(keys as string[]).includes(key)),
  ) as unknown as LoanConfig;
}

/** The mapping of a `term` loan with the given dates: the month count, or "term-ended". */
export function remainingMonths(
  loan: LoanConfig,
  asOf: IsoDate,
  balance = 100_000,
): number | "term-ended" {
  const result = scheduleInputFromConfig(loan, m(balance), pct("12"), asOf);
  if (!result.ok && result.error.kind === "term-ended") return "term-ended";
  return termInput(unwrap(result)).terms.termMonths;
}

/** Narrows a ScheduleInput to the `term` form; fails the test when it is `payment`. */
export function termInput(input: ScheduleInput): Extract<ScheduleInput, { kind: "term" }> {
  if (input.kind !== "term") throw new Error(`expected kind "term", got "${input.kind}"`);
  return input;
}

/** Narrows a ScheduleInput to the `payment` form; fails the test when it is `term`. */
export function paymentInput(input: ScheduleInput): Extract<ScheduleInput, { kind: "payment" }> {
  if (input.kind !== "payment") throw new Error(`expected kind "payment", got "${input.kind}"`);
  return input;
}

// ---- Reference dates (SPEC § Mapping rules, Payment days) ----

const DAY_MS = 86_400_000;

/** `date` moved by `days` calendar days. */
export function addDays(date: IsoDate, days: number): IsoDate {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The payment day in the month `offset` months after the month of `start`: payment_day or the last day. */
function paymentDayInMonth(start: IsoDate, offset: number, paymentDay: number): IsoDate {
  const year = Number(start.slice(0, 4));
  const monthIndex = Number(start.slice(5, 7)) - 1 + offset;
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, monthIndex, Math.min(paymentDay, lastDay)))
    .toISOString()
    .slice(0, 10);
}

/** Planned payment number `n` (0 is the first: the first payment day on or after `start`). */
export function plannedPayment(start: IsoDate, paymentDay: number, n: number): IsoDate {
  const skip = paymentDayInMonth(start, 0, paymentDay) < start ? 1 : 0;
  return paymentDayInMonth(start, skip + n, paymentDay);
}

/** term − (payment days from the first payment up to and including asOf), never below 0. */
export function referenceRemaining(
  start: IsoDate,
  paymentDay: number,
  term: number,
  asOf: IsoDate,
): number {
  let passed = 0;
  while (passed < term && plannedPayment(start, paymentDay, passed) <= asOf) passed += 1;
  return term - passed;
}
