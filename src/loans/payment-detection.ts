// Payment detection (SPEC.md § Payment detection, T129, built in T147): which stored records are payments
// on the configured loans, which payment days have none, and what the payments of a range of days add up to. What is not certain is reported as unclear and never given to a loan. Pure: no
// clock and no store; the caller passes the records. No result or message holds a text of a record.
import type { LoanConfig } from "../config/index.js";
import type { IsoDate, Money } from "../core/index.js";
import { abs, add, isNegative, isZero, ZERO } from "../core/index.js";
import { checkedBalances, dayArgument, newestUpTo } from "./monthly-balances.js";
import { matchersNotFound } from "./payment-matchers.js";
import {
  dayNumber,
  dueMonth,
  FIRST_ISO_DAY,
  firstPlannedMonth,
  inFullHoliday,
  lastDayNumberOf,
  plannedDay,
} from "./planned-days.js";
import type { Day } from "./schedule-input.js";
import {
  compareDays,
  firstPaymentMonthOnOrAfter,
  fixedPaymentOf,
  formatDay,
  lastPaymentMonthOnOrBefore,
  parseDay,
  validDay,
} from "./schedule-input.js";
import type {
  LoanBalance,
  LoanDays,
  LoanMatcher,
  LoanPayment,
  LoanPaymentDivision,
  LoanPaymentKind,
  LoanPaymentMatches,
  LoanPaymentRecord,
  LoanPaymentTotals,
  UnclearLoanRecord,
} from "./types.js";

// ---- Finding the payments ----

/** A loan that has planned payment days, with the month index of the first one. */
type PlannedLoan = { readonly loan: LoanConfig; readonly first: number };

/** A record that at least one loan reads, with its day parsed. */
type ReadRecord = {
  readonly record: LoanPaymentRecord;
  readonly at: Day;
  readonly loans: readonly PlannedLoan[];
};

function refuseDuplicates(records: readonly LoanPaymentRecord[]): void {
  const idsByAccount = new Map<string, Set<string>>();
  for (const { accountId, id } of records) {
    const ids = idsByAccount.get(accountId) ?? new Set<string>();
    if (ids.has(id)) throw new TypeError("two records have the same account and id");
    idsByAccount.set(accountId, ids.add(id));
  }
}

/** The records that are read (SPEC § Which records are read). Checks all of them before any is matched. */
function readRecords(
  loans: readonly PlannedLoan[],
  records: readonly LoanPaymentRecord[],
): readonly ReadRecord[] {
  const read: ReadRecord[] = [];
  for (const record of records) {
    if (record.status !== "booked" || isZero(record.amount)) continue;
    const readBy = loans.filter(({ loan }) => loan.detection.from_account === record.accountId);
    if (readBy.length === 0) continue;
    const at = parseDay(record.bookingDate);
    if (at === null) throw new TypeError("a booked record has no valid booking date");
    read.push({ record, at, loans: readBy });
  }
  return read;
}

/** By UTF-16 code unit, never by locale. */
function compareTexts(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

type Found = {
  readonly accountId: string;
  readonly recordId: string;
  readonly kind: LoanPaymentKind;
  readonly day: IsoDate;
  readonly amount: Money;
};

/** By day, then `payment` before `return`, then account, then record. */
function compareFound(a: Found, b: Found): number {
  return (
    compareTexts(a.day, b.day) ||
    compareTexts(a.kind, b.kind) ||
    compareTexts(a.accountId, b.accountId) ||
    compareTexts(a.recordId, b.recordId)
  );
}

/** Find the payments on `loans` among stored records. */
export function findLoanPayments(
  loans: readonly LoanConfig[],
  records: readonly LoanPaymentRecord[],
): LoanPaymentMatches {
  if (!Array.isArray(loans)) throw new TypeError("loans is not an array");
  if (!Array.isArray(records)) throw new TypeError("records is not an array");
  refuseDuplicates(records);
  const planned: PlannedLoan[] = [];
  for (const loan of loans as readonly LoanConfig[]) {
    const first = firstPlannedMonth(loan);
    if (first !== null) planned.push({ loan, first });
  }

  const payments: LoanPayment[] = [];
  const unclear: UnclearLoanRecord[] = [];
  for (const { record, at, loans: readBy } of readRecords(planned, records)) {
    const kind: LoanPaymentKind = isNegative(record.amount) ? "payment" : "return";
    const found: Found = {
      accountId: record.accountId,
      recordId: record.id,
      kind,
      day: formatDay(at),
      amount: abs(record.amount),
    };
    const complete: PlannedLoan[] = [];
    const inPart: { readonly loanId: string; readonly notFound: readonly LoanMatcher[] }[] = [];
    for (const candidate of readBy) {
      const notFound = matchersNotFound(candidate.loan, record, kind);
      if (notFound === null) continue;
      if (notFound.length === 0) complete.push(candidate);
      else inPart.push({ loanId: candidate.loan.id, notFound });
    }

    const [only, ...others] = complete;
    if (only !== undefined && others.length === 0) {
      const dueDay = formatDay(plannedDay(only.loan, dueMonth(only.loan, only.first, at)));
      payments.push({ loanId: only.loan.id, ...found, dueDay });
      continue;
    }
    const candidates =
      only === undefined ? inPart : complete.map(({ loan }) => ({ loanId: loan.id, notFound: [] }));
    if (candidates.length === 0) continue;
    candidates.sort((a, b) => compareTexts(a.loanId, b.loanId));
    unclear.push({ ...found, candidates });
  }
  return { payments: payments.sort(compareFound), unclear: unclear.sort(compareFound) };
}

// ---- A range of days ----

type DayRange = { readonly from: Day; readonly to: Day };

/** Checks and parses a range of days, or throws a TypeError with a fixed message. */
export function checkedDays(days: LoanDays): DayRange {
  const from = dayArgument(days.from, "days.from");
  const to = dayArgument(days.to, "days.to");
  if (compareDays(from, to) > 0) throw new TypeError("days.from is after days.to");
  return { from, to };
}

/** Both ends included. */
function isInRange(day: IsoDate, { from, to }: DayRange): boolean {
  const at = validDay(day);
  return compareDays(from, at) <= 0 && compareDays(at, to) <= 0;
}

// ---- Missing payments ----

/** The planned payment days of `loan` without a payment, as far as `days` can tell; ascending. */
export function missingLoanPayments(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  payments: readonly LoanPayment[],
  days: LoanDays,
): readonly IsoDate[] {
  const dated = checkedBalances(balances, loan);
  if (!Array.isArray(payments)) throw new TypeError("payments is not an array");
  const range = checkedDays(days);
  const first = firstPlannedMonth(loan);
  if (first === null) return [];

  const paid = new Set<IsoDate>();
  for (const { loanId, kind, dueDay } of payments as readonly LoanPayment[]) {
    if (loanId === loan.id && kind === "payment") paid.add(dueDay);
  }
  const rangeStart = dayNumber(range.from);
  const rangeEnd = dayNumber(range.to);
  const hasTerm = fixedPaymentOf(loan) === null;
  /** True when every day whose due day is that of `month` is in the range, so a payment would be seen. */
  const isCovered = (month: number): boolean => {
    if (lastDayNumberOf(loan, month) > rangeEnd) return false;
    // Before the first payment of a term, the days do not count. Its payment day itself is in the range.
    if (month === first) return hasTerm || dayNumber(FIRST_ISO_DAY) >= rangeStart;
    return lastDayNumberOf(loan, month - 1) + 1 >= rangeStart;
  };

  const missing: IsoDate[] = [];
  const start = Math.max(first, firstPaymentMonthOnOrAfter(range.from, loan.payment_day));
  const end = lastPaymentMonthOnOrBefore(range.to, loan.payment_day);
  for (let month = start; month <= end; month += 1) {
    const planned = plannedDay(loan, month);
    const dueDay = formatDay(planned);
    if (!isCovered(month) || paid.has(dueDay) || inFullHoliday(loan, planned)) continue;
    const newest = newestUpTo(dated, planned);
    if (newest !== null && isZero(newest.value.balance)) continue;
    missing.push(dueDay);
  }
  return missing;
}

// ---- Totals ----

/** Add up the payments, returns and unclear records of `loan` that are dated in `days`. */
export function totalLoanPayments(
  loan: LoanConfig,
  divisions: readonly LoanPaymentDivision[],
  unclear: readonly UnclearLoanRecord[],
  days: LoanDays,
): LoanPaymentTotals {
  if (!Array.isArray(divisions)) throw new TypeError("divisions is not an array");
  if (!Array.isArray(unclear)) throw new TypeError("unclear is not an array");
  const range = checkedDays(days);

  let [paid, fee, interest, principal, undivided, returned] = [ZERO, ZERO, ZERO, ZERO, ZERO, ZERO];
  for (const division of divisions as readonly LoanPaymentDivision[]) {
    const { loanId, day, amount } = division.payment;
    if (loanId !== loan.id || !isInRange(day, range)) continue;
    if (division.kind === "return") {
      returned = add(returned, amount);
      continue;
    }
    paid = add(paid, amount);
    if (division.kind === "estimated") {
      fee = add(fee, division.fee);
      interest = add(interest, division.interest);
      principal = add(principal, division.principal);
    } else {
      undivided = add(undivided, amount);
    }
  }
  const mayBelong = (unclear as readonly UnclearLoanRecord[]).filter(
    ({ day, candidates }) =>
      isInRange(day, range) && candidates.some(({ loanId }) => loanId === loan.id),
  );
  return { paid, fee, interest, principal, undivided, returned, unclear: mayBelong.length };
}
