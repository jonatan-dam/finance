// Monthly balances (SPEC.md § Monthly balances, T127, built in T143): the balance of a loan that the user
// of the app enters. The entered balance is the truth: nothing here changes, corrects or fills in one.
// Pure: no clock and no store; the caller passes today's date and the stored documents.
import type { LoanConfig } from "../config/index.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import { isMoney } from "../core/index.js";
import type { Day } from "./schedule-input.js";
import { compareDays, parseDay } from "./schedule-input.js";
import type { LoanBalance, LoanBalanceDocument, LoanBalanceInputError } from "./types.js";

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
  const counting: { readonly at: Day; readonly value: LoanBalance }[] = [];
  for (const [day, balance] of byDay) {
    if (balance === null) continue;
    counting.push({ at: dayArgument(day, "day"), value: { loanId: loan.id, day, balance } });
  }
  counting.sort((a, b) => compareDays(a.at, b.at));
  return { ok: true, value: counting.map(({ value }) => value) };
}
