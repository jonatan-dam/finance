// Checks of what the store holds for the balance check (SPEC.md § Reading the stored data, T089). Internal. A check
// gives null at the first fault; it never repairs, skips or describes one.
import { type AccountBalance, isMoney, type IsoDate } from "../core/index.js";
import type { IngestRecord } from "../ingest/index.js";
import { isValidDate } from "./dates.js";
import type { BookedAmount, SavedBalance } from "./types.js";

const NUMBER_SHAPE = /^[1-9][0-9]*$/;

/** The number in `raw:<accountId>:<number>`; null when the text does not have exactly that form. */
function rawNumber(rawRef: string, accountId: string): number | null {
  const prefix = `raw:${accountId}:`;
  if (!rawRef.startsWith(prefix)) return null;
  const digits = rawRef.slice(prefix.length);
  if (!NUMBER_SHAPE.test(digits)) return null;
  const number = Number(digits);
  return Number.isSafeInteger(number) ? number : null;
}

type Check = (value: unknown) => boolean;

/** One check for each key; the type makes a missing key a type error. */
const BALANCE_CHECKS: { readonly [K in keyof AccountBalance]-?: Check } = {
  accountId: (value) => typeof value === "string",
  amount: isMoney,
  balanceType: (value) => typeof value === "string" && value !== "",
  referenceDate: (value) => value === null || (typeof value === "string" && isValidDate(value)),
  rawRef: (value) => typeof value === "string",
};

/** True for an object with exactly the keys of `AccountBalance`, each with a valid value. */
function isAccountBalance(document: unknown): document is AccountBalance {
  if (typeof document !== "object" || document === null || Array.isArray(document)) return false;
  const checks = Object.entries<Check>(BALANCE_CHECKS);
  const values = document as Readonly<Record<string, unknown>>;
  return (
    Object.keys(document).length === checks.length &&
    checks.every(([key, check]) => Object.hasOwn(document, key) && check(values[key]))
  );
}

/** The stored balances of `accountId`, or null when one is not valid or a number occurs twice. */
export function savedBalances(
  rows: readonly { readonly day: IsoDate; readonly document: unknown }[],
  accountId: string,
): readonly SavedBalance[] | null {
  const balances: SavedBalance[] = [];
  const numbers = new Set<number>();
  for (const { day, document } of rows) {
    if (!isAccountBalance(document) || document.accountId !== accountId) return null;
    const { amount, balanceType, referenceDate, rawRef } = document;
    const number = rawNumber(rawRef, accountId);
    if (number === null || numbers.has(number)) return null;
    numbers.add(number);
    balances.push({ number, day, amount, balanceType, referenceDate });
  }
  return balances;
}

/** The booked ones of the checked records, or null when one has a wrong `rawRef`. That of the others is not read. */
export function bookedAmounts(
  records: readonly IngestRecord[],
  accountId: string,
): readonly BookedAmount[] | null {
  const booked: BookedAmount[] = [];
  for (const { status, rawRef, bookingDate, amount } of records) {
    if (status !== "booked") continue;
    const number = rawNumber(rawRef, accountId);
    if (number === null || bookingDate === null) return null;
    booked.push({ number, bookingDate, amount });
  }
  return booked;
}
