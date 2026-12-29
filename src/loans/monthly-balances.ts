// Monthly balances (SPEC.md § Monthly balances, T127, built in T143): the balance of a loan that the user
// of the app enters. The entered balance is the truth: nothing here changes, corrects or fills in one.
// Pure: no clock and no store; the caller passes today's date and the stored documents.
import type { LoanConfig } from "../config/index.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import { isMoney } from "../core/index.js";
import type { Day } from "./schedule-input.js";
import { compareDays, parseDay } from "./schedule-input.js";
import type { LoanBalanceDocument, LoanBalanceInputError } from "./types.js";

// ---- Shared checks ----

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
