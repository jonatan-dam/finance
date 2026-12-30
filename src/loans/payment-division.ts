// The estimated parts of each payment on a loan (SPEC.md § Division rules, T129, built in T147): fee first,
// then interest, then principal, from the newest entered balance before the payment. The lender may have
// divided it differently: an estimate is never stored and never changes an entered balance. Pure.
import type { LoanConfig } from "../config/index.js";
import type { Money } from "../core/index.js";
import { add, greaterThan, isZero, min, rateSign, subtract, ZERO } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import { monthlyInterest } from "./amortisation.js";
import type { DatedBalance } from "./monthly-balances.js";
import { checkedBalances } from "./monthly-balances.js";
import { inFullHoliday, plannedDay } from "./planned-days.js";
import type { Day } from "./schedule-input.js";
import {
  compareDays,
  firstPaymentMonthOnOrAfter,
  fixedPaymentOf,
  formatDay,
  nextDay,
  rowOneMonth,
  validDay,
} from "./schedule-input.js";
import { resolveLoanRate } from "./schedule-from-config.js";
import type { LoanBalance, LoanPayment, LoanPaymentDivision, ResolvedRate } from "./types.js";

type Reason = Extract<LoanPaymentDivision, { kind: "not-divided" }>["reason"];

/** The estimate for the payments that have the same `from`. The amounts are those after the last payment. */
type Group = {
  readonly from: DatedBalance;
  /** The month index of the group's first period. */
  readonly firstMonth: number;
  /** The month index of the period that was opened last; `firstMonth - 1` before the first one. */
  month: number;
  balance: Money;
  feeOwed: Money;
  interestOwed: Money;
  /** Why no later payment of the group is divided; null as long as the balance is known. */
  reason: Reason | null;
};

/** The month index of a planned payment day. */
export function monthOf(loan: LoanConfig, dueDay: Day): number {
  return firstPaymentMonthOnOrAfter(dueDay, loan.payment_day);
}

/**
 * The month index of the first period of the group that starts from a balance on `from`. `firstDue` is the
 * due day of its first payment, which can be a late one: its period ended before the balance was entered.
 */
export function firstPeriodMonth(loan: LoanConfig, from: Day, firstDue: Day): number {
  const kind = fixedPaymentOf(loan) === null ? "term" : "payment";
  return Math.min(rowOneMonth(loan, kind, from), monthOf(loan, firstDue));
}

/** A new group. */
function startGroup(loan: LoanConfig, from: DatedBalance, firstDue: Day): Group {
  const firstMonth = firstPeriodMonth(loan, from.at, firstDue);
  return {
    from,
    firstMonth,
    month: firstMonth - 1,
    balance: from.value.balance,
    feeOwed: ZERO,
    interestOwed: ZERO,
    reason: null,
  };
}

/**
 * The yearly rate of the period `month` in the group with this `from` day and first period, or null when
 * none is found or it is below 0. No rate is carried on.
 */
export function periodRate(
  loan: LoanConfig,
  from: Day,
  firstMonth: number,
  month: number,
  facts: FactIndex,
): ResolvedRate | null {
  const rateDay = month === firstMonth ? from : nextDay(plannedDay(loan, month - 1));
  const found = resolveLoanRate(loan.rate, formatDay(rateDay), facts);
  return found.ok && rateSign(found.value.annualRate) >= 0 ? found.value : null;
}

/** Opens the group's next period: its fee and interest become owed. */
function openPeriod(
  loan: LoanConfig,
  group: Group,
  paidDays: ReadonlyMap<string, Day>,
  facts: FactIndex,
): void {
  const month = group.month + 1;
  const dueDay = plannedDay(loan, month);
  const firstPaid = paidDays.get(formatDay(dueDay));
  const alreadyPaid = firstPaid !== undefined && compareDays(firstPaid, group.from.at) <= 0;
  if (!alreadyPaid && !isZero(group.balance)) {
    const rate = periodRate(loan, group.from.at, group.firstMonth, month, facts);
    if (rate === null) {
      group.reason = "no-rate";
      return;
    }
    const interest = monthlyInterest(group.balance, rate.annualRate, loan.interest_rounding);
    group.interestOwed = add(group.interestOwed, interest);
  }
  // A fee that the period before left owed is dropped; its interest stays owed.
  group.feeOwed = alreadyPaid ? ZERO : loan.fees_per_payment_ore;
  if (inFullHoliday(loan, dueDay)) {
    group.balance = add(group.balance, group.interestOwed);
    group.interestOwed = ZERO;
  }
  group.month = month;
}

/** Divides one payment, in its own period, and lowers what the group owes by the parts. */
function dividePayment(group: Group, payment: LoanPayment): LoanPaymentDivision {
  const fee = min(group.feeOwed, payment.amount);
  const afterFee = subtract(payment.amount, fee);
  const interest = min(group.interestOwed, afterFee);
  const principal = subtract(afterFee, interest);
  if (greaterThan(principal, group.balance)) {
    group.reason = "above-balance";
    return { kind: "not-divided", payment, reason: group.reason };
  }
  group.feeOwed = subtract(group.feeOwed, fee);
  group.interestOwed = subtract(group.interestOwed, interest);
  group.balance = subtract(group.balance, principal);
  return {
    kind: "estimated",
    payment,
    from: group.from.value,
    fee,
    interest,
    principal,
    balanceAfter: group.balance,
  };
}

/** For each due day with a `payment`, the day of the earliest one. A return does not make a period paid. */
function earliestPayments(payments: readonly LoanPayment[]): ReadonlyMap<string, Day> {
  const earliest = new Map<string, Day>();
  for (const { kind, day, dueDay } of payments) {
    if (kind !== "payment") continue;
    const at = validDay(day);
    const known = earliest.get(dueDay);
    if (known === undefined || compareDays(at, known) < 0) earliest.set(dueDay, at);
  }
  return earliest;
}

/** Estimate the parts of every payment on `loan`; one result per payment or return, in the order of `payments`. */
export function divideLoanPayments(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  payments: readonly LoanPayment[],
  facts: FactIndex,
): readonly LoanPaymentDivision[] {
  const dated = checkedBalances(balances, loan);
  if (!Array.isArray(payments)) throw new TypeError("payments is not an array");
  const own = (payments as readonly LoanPayment[]).filter(({ loanId }) => loanId === loan.id);
  const paidDays = earliestPayments(own);

  let group: Group | null = null;
  return own.map((payment): LoanPaymentDivision => {
    const at = validDay(payment.day);
    const dueDay = validDay(payment.dueDay);
    // Before the day of the payment: a balance already includes the payments of its own day.
    const from = dated.findLast((balance) => compareDays(balance.at, at) < 0);
    if (from !== undefined && group?.from !== from) group = startGroup(loan, from, dueDay);

    if (payment.kind === "return") {
      if (from !== undefined && group !== null) group.reason ??= "after-return";
      return { kind: "return", payment };
    }
    if (from === undefined || group === null) {
      return { kind: "not-divided", payment, reason: "no-balance" };
    }
    const dueMonth = monthOf(loan, dueDay);
    while (group.reason === null && group.month < dueMonth) {
      openPeriod(loan, group, paidDays, facts);
    }
    if (group.reason !== null) return { kind: "not-divided", payment, reason: group.reason };
    return dividePayment(group, payment);
  });
}
