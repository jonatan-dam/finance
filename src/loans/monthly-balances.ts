// Monthly balances (SPEC.md § Monthly balances, T127, built in T143): the balance of a loan that the user
// of the app enters. The entered balance is the truth: nothing here changes, corrects or fills in one.
// Pure: no clock and no store; the caller passes today's date and the stored documents.
import type { LoanConfig } from "../config/index.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import { isMoney, isZero, max, subtract, withinTolerance, ZERO } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import { loanScheduleFromConfig } from "./schedule-from-config.js";
import type { Day } from "./schedule-input.js";
import {
  compareDays,
  lastPaymentMonthOnOrBefore,
  parseDay,
  rowOneMonth,
  rowPaymentDay,
  validDay,
} from "./schedule-input.js";
import type {
  LoanBalance,
  LoanBalanceComparison,
  LoanBalanceDocument,
  LoanBalanceInputError,
  RateStep,
} from "./types.js";

// ---- Shared checks ----

/** A balance with its day parsed. */
export type DatedBalance = { readonly at: Day; readonly value: LoanBalance };

/** Parses a day argument, or throws. Fixed message: `name` is the argument's name, never its value. */
export function dayArgument(day: IsoDate, name: string): Day {
  const parsed = parseDay(day);
  if (parsed === null) throw new TypeError(`${name} is not a valid calendar date`);
  return parsed;
}

/** What an entry can hold: null for a withdrawal, or a debt of 0 or more. */
function isEntryBalance(x: unknown): x is Money | null {
  return x === null || (isMoney(x) && x >= 0);
}

// ---- New entry ----

/** Check one entry and make the document to store. `today` is the current day in the user's time zone. */
export function createLoanBalance(
  loan: LoanConfig,
  day: IsoDate,
  balance: Money | null,
  today: IsoDate,
): MoneyResult<LoanBalanceDocument, LoanBalanceInputError> {
  const todayDay = dayArgument(today, "today");
  if (!isEntryBalance(balance)) {
    return { ok: false, error: { kind: "invalid-input", field: "balance" } };
  }
  const entryDay = parseDay(day);
  if (entryDay === null) return { ok: false, error: { kind: "invalid-input", field: "day" } };
  if (compareDays(entryDay, todayDay) > 0) return { ok: false, error: { kind: "day-in-future" } };
  return { ok: true, value: { version: 1, loanId: loan.id, day, balance } };
}

// ---- Stored documents ----

const DOCUMENT_KEYS = ["version", "loanId", "day", "balance"] as const;

/** An object with exactly the keys of a document. */
function hasDocumentKeys(x: unknown): x is Record<(typeof DOCUMENT_KEYS)[number], unknown> {
  return (
    typeof x === "object" &&
    x !== null &&
    !Array.isArray(x) &&
    Reflect.ownKeys(x).length === DOCUMENT_KEYS.length &&
    DOCUMENT_KEYS.every((key) => Object.hasOwn(x, key))
  );
}

function isDocumentOf(loan: LoanConfig, x: unknown): x is LoanBalanceDocument {
  return (
    hasDocumentKeys(x) &&
    x.version === 1 &&
    x.loanId === loan.id &&
    parseDay(x.day) !== null &&
    isEntryBalance(x.balance)
  );
}

/** Check the stored documents of one loan, in the order in which they were added, and return the balance that counts for each day, ascending by day. */
export function readLoanBalances(
  loan: LoanConfig,
  documents: readonly unknown[],
): MoneyResult<readonly LoanBalance[], { readonly kind: "stored-invalid" }> {
  if (!Array.isArray(documents)) throw new TypeError("documents is not an array");
  // The document added last for a day replaces the others, a withdrawal (null) included.
  const byDay = new Map<IsoDate, Money | null>();
  // for…of also visits a hole in the array, so it is refused like any other wrong document.
  for (const document of documents as readonly unknown[]) {
    if (!isDocumentOf(loan, document)) return { ok: false, error: { kind: "stored-invalid" } };
    byDay.set(document.day, document.balance);
  }
  const counting: DatedBalance[] = [];
  for (const [day, balance] of byDay) {
    if (balance === null) continue;
    counting.push({ at: dayArgument(day, "day"), value: { loanId: loan.id, day, balance } });
  }
  counting.sort((a, b) => compareDays(a.at, b.at));
  return { ok: true, value: counting.map(({ value }) => value) };
}

// ---- Picking a balance ----

const MIN_YEAR = 1;
const MAX_YEAR = 9999;
const DECEMBER = 12;
const LAST_DAY_OF_DECEMBER = 31;

/**
 * Checks the whole list before anything is computed, and parses its days: valid dates that rise strictly
 * and, when `loan` is given, balances of that loan only. Throws a TypeError with a fixed message.
 */
export function checkedBalances(
  balances: readonly LoanBalance[],
  loan: LoanConfig | null,
): readonly DatedBalance[] {
  if (!Array.isArray(balances)) throw new TypeError("balances is not an array");
  const dated: DatedBalance[] = [];
  for (const value of balances as readonly LoanBalance[]) {
    const at = dayArgument(value.day, "the day of a balance");
    const previous = dated.at(-1);
    if (previous !== undefined && compareDays(previous.at, at) >= 0) {
      throw new TypeError("the days of balances do not rise strictly");
    }
    if (loan !== null && value.loanId !== loan.id) {
      throw new TypeError("balances holds a balance of another loan");
    }
    dated.push({ at, value });
  }
  return dated;
}

/** The newest balance on or before `day`, or null when there is none. */
export function newestUpTo(dated: readonly DatedBalance[], day: Day): DatedBalance | null {
  return dated.findLast(({ at }) => compareDays(at, day) <= 0) ?? null;
}

/** The newest balance on or before `day`, or null when there is none. */
export function latestLoanBalance(
  balances: readonly LoanBalance[],
  day: IsoDate,
): LoanBalance | null {
  const upTo = dayArgument(day, "day");
  return newestUpTo(checkedBalances(balances, null), upTo)?.value ?? null;
}

/** Returns 31 December of a valid `year`, or throws a TypeError with a fixed message. */
export function checkedYear(year: number): Day {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new TypeError("year is not an integer from 1 to 9999");
  }
  return { year, month: DECEMBER, day: LAST_DAY_OF_DECEMBER };
}

/** The balance that counts for 31 December of `year`, or null when none does. */
export function yearEndLoanBalance(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  year: number,
): LoanBalance | null {
  const yearEnd = checkedYear(year);
  const dated = checkedBalances(balances, loan);
  const newest = newestUpTo(dated, yearEnd);
  if (newest === null) return null;
  if (isZero(newest.value.balance)) return newest.value;
  // December is never shorter than the payment day, so its payment day is `payment_day` itself.
  const lastPayment: Day = { year, month: DECEMBER, day: loan.payment_day };
  if (compareDays(newest.at, lastPayment) < 0) return null;
  const extraAfter = loan.extra_payments.some(({ date }) => isWithin(date, newest.at, yearEnd));
  return extraAfter ? null : newest.value;
}

/** True when `date` (checked by config) is after `after` and on or before `upTo`. */
function isWithin(date: IsoDate, after: Day, upTo: Day): boolean {
  const day = validDay(date);
  return compareDays(day, after) > 0 && compareDays(day, upTo) <= 0;
}

// ---- Comparison with the forecast ----

/** `expected` less the extras dated after `after` and on or before `upTo`, never below 0. */
function withoutLateExtras(loan: LoanConfig, expected: Money, after: Day, upTo: Day): Money {
  let left = expected;
  // One at a time: the sum of the extras could leave the safe range, and core `add` throws then.
  for (const { date, amount_ore } of loan.extra_payments) {
    if (isWithin(date, after, upTo)) left = max(ZERO, subtract(left, amount_ore));
  }
  return left;
}

/** Compares `current` with the forecast from `previous`, the balance before it. */
function compareWithForecast(
  loan: LoanConfig,
  previous: DatedBalance,
  current: DatedBalance,
  facts: FactIndex,
): LoanBalanceComparison {
  const from = previous.value;
  const balance = current.value;
  const compared = (
    rows: number,
    expected: Money,
    rateSteps: readonly RateStep[],
  ): LoanBalanceComparison => ({
    kind: "compared",
    balance,
    from,
    rows,
    expected,
    difference: subtract(balance.balance, expected),
    large: !withinTolerance(balance.balance, expected, loan.balance_tolerance_ore),
    rateSteps,
  });

  // A loan that was paid off needs no schedule, so a rate that is missing does not matter.
  if (isZero(from.balance)) return compared(0, ZERO, []);
  const schedule = loanScheduleFromConfig(loan, from.balance, from.day, facts);
  if (!schedule.ok) return { kind: "no-forecast", balance, from, error: schedule.error };

  const { input, rateSteps, rows: allRows } = schedule.value;
  // The payment days after `from.day`, up to and including `balance.day`. A count, not money.
  const rowOne = rowOneMonth(loan, input.kind, previous.at);
  const paymentDays = lastPaymentMonthOnOrBefore(current.at, loan.payment_day) - rowOne + 1;
  const rows = Math.min(Math.max(0, paymentDays), allRows.length);
  const afterRows = allRows[rows - 1]?.balanceAfter ?? from.balance;
  // Received by the lender, but on a schedule row after `balance.day`.
  const lastCounted = rows === 0 ? previous.at : rowPaymentDay(rowOne, loan.payment_day, rows);
  return compared(
    rows,
    withoutLateExtras(loan, afterRows, lastCounted, current.at),
    rateSteps.filter((step) => step.fromRow <= rows),
  );
}

/** Compare every balance with the forecast from the one before it; one result per balance, in the same order. */
export function compareLoanBalances(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  facts: FactIndex,
): readonly LoanBalanceComparison[] {
  const dated = checkedBalances(balances, loan);
  return dated.map((current, i) => {
    const previous = dated[i - 1];
    return previous === undefined
      ? { kind: "first", balance: current.value }
      : compareWithForecast(loan, previous, current, facts);
  });
}
