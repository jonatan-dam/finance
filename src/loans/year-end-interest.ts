// The estimated interest of one loan in one year (SPEC.md § Year-end check, "The interest", T153, built in
// T165), with every known reason to doubt it as a named gap. Internal: not exported from index.ts. The
// amounts are those of `totalLoanPayments`; none is added up here. Pure: no clock and no store.
import type { LoanConfig } from "../config/index.js";
import { isZero } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import { checkedDays, missingLoanPayments, totalLoanPayments } from "./payment-detection.js";
import { firstPeriodMonth, monthOf, periodRate } from "./payment-division.js";
import { firstDayOf, firstPlannedMonth, LAST_ISO_DAY, lastDayOf } from "./planned-days.js";
import type { Day } from "./schedule-input.js";
import {
  compareDays,
  firstPaymentMonthOnOrAfter,
  formatDay,
  lastPaymentMonthOnOrBefore,
  nextDay,
  validDay,
} from "./schedule-input.js";
import type {
  LoanDays,
  LoanPaymentDivision,
  LoanYearGap,
  LoanYearInput,
  LoanYearInterest,
  ResolvedRate,
} from "./types.js";

type Estimate = Extract<LoanPaymentDivision, { kind: "estimated" }>;

/** The estimates that start from the same entered balance. */
type EstimateGroup = {
  readonly from: Day;
  /** The first one of any year: it decides the group's first period. */
  readonly first: Estimate;
  /** The last one that is dated in the year. */
  readonly last: Estimate;
};

const earlier = (a: Day, b: Day): Day => (compareDays(a, b) <= 0 ? a : b);
const later = (a: Day, b: Day): Day => (compareDays(a, b) >= 0 ? a : b);

/** The groups with an estimate dated in `year`, ascending by the day of their balance. */
function groupsOfYear(estimates: readonly Estimate[], year: number): readonly EstimateGroup[] {
  const firstByFrom = new Map<string, Estimate>();
  const groups = new Map<string, EstimateGroup>();
  // In the order of the payments, so by day.
  for (const estimate of estimates) {
    const { day } = estimate.from;
    const first = firstByFrom.get(day) ?? estimate;
    firstByFrom.set(day, first);
    if (validDay(estimate.payment.day).year !== year) continue;
    groups.set(day, { from: validDay(day), first, last: estimate });
  }
  return [...groups.values()].sort((a, b) => compareDays(a.from, b.from));
}

/** The rates behind the estimates of the year: by group, then by period, each fact once. */
function ratesOf(
  loan: LoanConfig,
  groups: readonly EstimateGroup[],
  facts: FactIndex,
): readonly ResolvedRate[] {
  // A config rate has no id; it is the only one of its loan.
  const rates = new Map<string | null, ResolvedRate>();
  for (const { from, first, last } of groups) {
    const firstMonth = firstPeriodMonth(loan, from, validDay(first.payment.dueDay));
    const lastMonth = monthOf(loan, validDay(last.payment.dueDay));
    for (let month = firstMonth; month <= lastMonth; month += 1) {
      const rate = periodRate(loan, from, firstMonth, month, facts);
      // Without a rate, the period was already paid or had a balance of 0: it added no interest.
      if (rate === null) continue;
      const id = rate.source === "fact" ? rate.factId : null;
      if (!rates.has(id)) rates.set(id, rate);
    }
  }
  return [...rates.values()];
}

/** The needed payment days as month indexes, both included (none when `start` is after `end`), and the needed days. */
type Needed = {
  readonly start: number;
  readonly end: number;
  readonly from: Day;
  readonly to: Day;
};

/** SPEC § The interest, "Needed payment days". `earliest` is the first group of the year, if there is one. */
function neededOf(loan: LoanConfig, yearEnd: Day, earliest: EstimateGroup | undefined): Needed {
  const { year } = yearEnd;
  const newYear: Day = { year, month: 1, day: 1 };
  const nextNewYear = earlier(nextDay(yearEnd), LAST_ISO_DAY);
  const end = lastPaymentMonthOnOrBefore(yearEnd, loan.payment_day);
  const first = firstPlannedMonth(loan);
  // No planned payment day at all, or none up to the end of the year.
  if (first === null || first > end) {
    return { start: end + 1, end, from: newYear, to: nextNewYear };
  }

  // An estimate from a balance before the year needs the payment days after that balance too.
  const since = earliest === undefined ? newYear : earlier(newYear, nextDay(earliest.from));
  const start = Math.max(first, firstPaymentMonthOnOrAfter(since, loan.payment_day));
  return {
    start,
    end,
    from: earlier(newYear, firstDayOf(loan, first, start)),
    to: later(nextNewYear, lastDayOf(loan, end)),
  };
}

function isCovered(days: LoanDays | null, needed: Needed): boolean {
  if (days === null) return false;
  const { from, to } = checkedDays(days);
  return compareDays(from, needed.from) <= 0 && compareDays(needed.to, to) <= 0;
}

/** The interest that was paid on one loan in the year that ends on `yearEnd`. */
export function loanYearInterest(
  { loan, balances, payments }: LoanYearInput,
  yearEnd: Day,
  facts: FactIndex,
): LoanYearInterest {
  const loanId = loan.id;
  if (payments.kind === "unknown") return { kind: "unknown", loanId, reason: payments.reason };

  const { divisions, unclear, days } = payments;
  const { year } = yearEnd;
  const totals = totalLoanPayments(loan, divisions, unclear, {
    from: formatDay({ year, month: 1, day: 1 }),
    to: formatDay(yearEnd),
  });
  const estimates = divisions.filter(
    (division): division is Estimate =>
      division.kind === "estimated" && division.payment.loanId === loanId,
  );
  const groups = groupsOfYear(estimates, year);
  const needed = neededOf(loan, yearEnd, groups[0]);

  // In the order of the SPEC's table.
  const gaps: LoanYearGap[] = [];
  if (!isCovered(days, needed)) {
    const neededDays: LoanDays = { from: formatDay(needed.from), to: formatDay(needed.to) };
    gaps.push({ kind: "not-covered", days, needed: neededDays });
  }
  if (days !== null) {
    const found = divisions.map(({ payment }) => payment);
    const missing = missingLoanPayments(loan, balances, found, days).filter((day) => {
      const month = monthOf(loan, validDay(day));
      return needed.start <= month && month <= needed.end;
    });
    if (missing.length > 0) gaps.push({ kind: "missing", days: missing });
  }
  if (totals.unclear > 0) gaps.push({ kind: "unclear", records: totals.unclear });
  if (!isZero(totals.undivided)) gaps.push({ kind: "undivided", amount: totals.undivided });
  if (!isZero(totals.returned)) gaps.push({ kind: "returned", amount: totals.returned });

  // The sum would be 0, and that 0 would say nothing.
  if (groups.length === 0 && gaps.length > 0) {
    return { kind: "unknown", loanId, reason: "no-estimate", gaps };
  }
  const { interest, fee } = totals;
  return { kind: "estimated", loanId, interest, fee, gaps, rates: ratesOf(loan, groups, facts) };
}
