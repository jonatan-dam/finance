// Reference functions for the dated plan in the schedule from config (src/loans/SPEC.md § Dated plan in
// the schedule from config, T040): payment days listed one by one, the row bound, the plan's extras and
// holidays by the Date rules, and the remaining months with past holidays. Kept apart from
// tests/helpers/dated-plan.ts (the synthetic loans) so that composeReference can use them without an
// import cycle. Test oracles, not the implementation.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IsoDate, LoanConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { Money } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type {
  ExtraPayment,
  HolidayKind,
  PaymentHoliday,
  ScheduleInput,
} from "../../src/loans/index.js";
import { m } from "./loans.js";
import { rowPaymentDay } from "./rate-changes.js";
import { plannedPayment } from "./schedule-input.js";

/** True when payment day `d` is inside one of the loan's configured holidays (both ends included). */
export function insideHoliday(loan: LoanConfig, d: IsoDate): boolean {
  return loan.payment_holidays.some((h) => h.from <= d && d <= h.to);
}

/** The kind of the configured holiday that contains payment day `d`, or null. */
export function holidayKindOn(loan: LoanConfig, d: IsoDate): HolidayKind | null {
  return loan.payment_holidays.find((h) => h.from <= d && d <= h.to)?.kind ?? null;
}

/** The payment days of rows 1…count, one by one (SPEC § Row rate rules, Payment day of a row). */
export function paymentDaysOf(
  loan: LoanConfig,
  input: ScheduleInput,
  asOf: IsoDate,
  count: number,
): IsoDate[] {
  const days: IsoDate[] = [];
  for (let k = 1; k <= count; k += 1) days.push(rowPaymentDay(loan, input, asOf, k));
  return days;
}

/**
 * An upper bound on the rows the schedule can build: `maxRows` for a fixed payment; for a loan with a
 * term, the row where the regular rows (payment day not inside a holiday) would exceed `termMonths`,
 * at most `maxRows` (a loan with a term has at most `termMonths` regular rows, T037).
 */
export function rowBound(loan: LoanConfig, input: ScheduleInput, asOf: IsoDate): number {
  const maxRows = input.conventions.maxRows;
  if (input.kind === "payment") return maxRows;
  let regular = 0;
  for (let k = 1; k <= maxRows; k += 1) {
    if (!insideHoliday(loan, rowPaymentDay(loan, input, asOf, k))) regular += 1;
    if (regular > input.terms.termMonths) return k;
  }
  return maxRows;
}

/** The plan's extras and holidays of the Date rules, for the rows whose payment days are `days`. */
export function referenceDatedPlan(
  loan: LoanConfig,
  days: readonly IsoDate[],
  asOf: IsoDate,
): { extras: ExtraPayment[]; holidays: PaymentHoliday[] } {
  const sums = new Map<number, bigint>();
  for (const e of loan.extra_payments) {
    if (e.date <= asOf) continue; // the balance already includes it
    const k = days.findIndex((d) => d >= e.date) + 1;
    if (k === 0) continue; // beyond the rows listed: no effect
    sums.set(k, (sums.get(k) ?? 0n) + BigInt(e.amount_ore));
  }
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  const extras = [...sums.entries()]
    .sort(([a], [b]) => a - b)
    .map(([row, sum]) => ({ row, amount: m(Number(sum > max ? max : sum)) }));
  const holidays: PaymentHoliday[] = [];
  for (const h of loan.payment_holidays) {
    const rows = days.flatMap((d, i) => (h.from <= d && d <= h.to ? [i + 1] : []));
    const first = rows[0];
    const last = rows[rows.length - 1];
    if (first !== undefined && last !== undefined)
      holidays.push({ fromRow: first, toRow: last, kind: h.kind });
  }
  holidays.sort((a, b) => a.fromRow - b.fromRow);
  return { extras, holidays };
}

/** The total extra that the Date rules give row `k` (0 when none), for the rows whose payment days are `days`. */
export function plannedExtraOn(
  loan: LoanConfig,
  days: readonly IsoDate[],
  asOf: IsoDate,
  k: number,
): Money {
  return referenceDatedPlan(loan, days, asOf).extras.find((e) => e.row === k)?.amount ?? m(0);
}

/**
 * term_months − passed, never below 0. `passed` counts the payment days from the first payment up to
 * and including `asOf`; under "extend" the days inside a configured holiday are not counted (SPEC
 * § Remaining months with past holidays). Lists the payment days one by one.
 */
export function referenceRemainingWithHolidays(loan: LoanConfig, asOf: IsoDate): number {
  const term = loan.term_months ?? 0;
  const start = loan.start_date ?? asOf;
  let passed = 0;
  for (let n = 0; passed < term; n += 1) {
    const d = plannedPayment(start, loan.payment_day, n);
    if (d > asOf) break;
    if (loan.after_payment_holiday === "keep-end" || !insideHoliday(loan, d)) passed += 1;
  }
  return term - passed;
}
