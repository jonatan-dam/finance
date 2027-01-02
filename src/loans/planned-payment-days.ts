// Planned payment days of a configured loan in a range (SPEC.md § Planned payment days, T212). Uses the
// day rules of the schedule and the payment detection, and adds none. Pure: no clock, no store.
import type { LoanConfig } from "../config/index.js";
import type { IsoDate } from "../core/index.js";
import { checkedDays } from "./payment-detection.js";
import { firstPlannedMonth, plannedDay } from "./planned-days.js";
import {
  firstPaymentMonthOnOrAfter,
  formatDay,
  lastPaymentMonthOnOrBefore,
} from "./schedule-input.js";
import type { LoanDays } from "./types.js";

/** The planned payment days of `loan` that lie in `days`, both ends included; ascending. */
export function loanPaymentDays(loan: LoanConfig, days: LoanDays): readonly IsoDate[] {
  // Checked first, so a range that is not valid is refused for every loan.
  const range = checkedDays(days);
  const first = firstPlannedMonth(loan);
  if (first === null) return [];

  const planned: IsoDate[] = [];
  const start = Math.max(first, firstPaymentMonthOnOrAfter(range.from, loan.payment_day));
  const end = lastPaymentMonthOnOrBefore(range.to, loan.payment_day);
  for (let month = start; month <= end; month += 1) {
    planned.push(formatDay(plannedDay(loan, month)));
  }
  return planned;
}
