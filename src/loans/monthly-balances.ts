// Monthly balances (SPEC.md § Monthly balances, T127, built in T143): the balance of a loan that the user
// of the app enters. The entered balance is the truth: nothing here changes, corrects or fills in one.
// Pure: no clock and no store; the caller passes today's date and the stored documents.
import type { LoanConfig } from "../config/index.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import { isMoney, isZero } from "../core/index.js";
import type { Day } from "./schedule-input.js";
import { compareDays, parseDay, validDay } from "./schedule-input.js";
import type { LoanBalance, LoanBalanceDocument, LoanBalanceInputError } from "./types.js";

// ---- Shared checks ----

/** A balance with its day parsed. */
type DatedBalance = { readonly at: Day; readonly value: LoanBalance };

/** Parses a day argument, or throws. Fixed message: `name` is the argument's name, never its value. */
function dayArgument(day: IsoDate, name: string): Day {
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
function checkedBalances(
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
function newestUpTo(dated: readonly DatedBalance[], day: Day): DatedBalance | null {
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

/** The balance that counts for 31 December of `year`, or null when none does. */
export function yearEndLoanBalance(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  year: number,
): LoanBalance | null {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new TypeError("year is not an integer from 1 to 9999");
  }
  const dated = checkedBalances(balances, loan);
  const yearEnd: Day = { year, month: DECEMBER, day: LAST_DAY_OF_DECEMBER };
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
