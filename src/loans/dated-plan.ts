// Dated extra payments and payment holidays of a configured loan as schedule rows (SPEC.md § Dated plan
// in the schedule from config, Date rules, T040). Internal: not exported from index.ts. Month arithmetic
// on payment days only: the work grows with the number of entries, never with a date range or the row
// cap (D13). Pure: no clock, no file read.
import type { LoanConfig } from "../config/index.js";
import { add, greaterThan, ore, subtract } from "../core/index.js";
import type { Money } from "../core/index.js";
import type { Day } from "./schedule-input.js";
import {
  compareDays,
  firstPaymentMonthOnOrAfter,
  lastPaymentMonthOnOrBefore,
  rowOneMonth,
  validDay,
} from "./schedule-input.js";
import type { ExtraPayment, PaymentHoliday, ScheduleInput } from "./types.js";

/** The largest planned extra. An extra is capped at the balance, so a larger sum gives the same rows. */
const MAX_EXTRA = ore(Number.MAX_SAFE_INTEGER);

/** `a + b`, limited to MAX_EXTRA. Compared first, because core `add` throws above the safe range. */
function addUpToMax(a: Money, b: Money): Money {
  return greaterThan(a, subtract(MAX_EXTRA, b)) ? MAX_EXTRA : add(a, b);
}

/** The plan's `extras` and `holidays` for the rows after `asOf`, in increasing row order. */
export function datedEntries(
  loan: LoanConfig,
  kind: ScheduleInput["kind"],
  asOf: Day,
): { readonly extras: readonly ExtraPayment[]; readonly holidays: readonly PaymentHoliday[] } {
  const rowOne = rowOneMonth(loan, kind, asOf);
  /** The first row whose payment day is on or after `d`; row 1 when `d` is before it. */
  const firstRowFrom = (d: Day): number =>
    Math.max(1, firstPaymentMonthOnOrAfter(d, loan.payment_day) - rowOne + 1);

  const extras: ExtraPayment[] = [];
  for (const entry of loan.extra_payments) {
    const date = validDay(entry.date);
    // The balance on `asOf` already includes it.
    if (compareDays(date, asOf) <= 0) continue;
    const row = firstRowFrom(date);
    // Config dates increase, so an entry on the same row can only be the previous one.
    const last = extras.at(-1);
    if (last?.row === row) {
      extras[extras.length - 1] = { row, amount: addUpToMax(last.amount, entry.amount_ore) };
    } else {
      extras.push({ row, amount: entry.amount_ore });
    }
  }

  const holidays: PaymentHoliday[] = [];
  for (const entry of loan.payment_holidays) {
    const fromRow = firstRowFrom(validDay(entry.from));
    const toRow = lastPaymentMonthOnOrBefore(validDay(entry.to), loan.payment_day) - rowOne + 1;
    // No row: the holiday ended on or before `asOf`, or no payment day falls in its range.
    if (toRow >= fromRow) holidays.push({ fromRow, toRow, kind: entry.kind });
  }
  return { extras, holidays };
}
