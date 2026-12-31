// Turning the stored texts of this route into the shared types of core (SPEC.md § Parsing). Pure; an error or a
// skipped item names only what kind of thing was wrong, never a part of the answer.

import type { BankProfile } from "../../config/index.js";
import { isNegative, isPositive, negate, parseMoney, toOre } from "../../core/index.js";
import type { Money } from "../../core/index.js";
import { hasErrors } from "./accounts-answer.js";
import { dayOf } from "./day.js";
import { get, isObject, JsonNumber, parseJsonNumbers, trimmedOrNull } from "./json.js";
import { DEFAULT_BALANCE_TYPE } from "./profiles.js";
import { invalidResponse } from "./token-answer.js";
import type {
  AccountBalance,
  FetchedTransaction,
  ParsedTransactions,
  RawBalance,
  RawTransactions,
  Sb1Incomplete,
  Sb1ParseError,
  Sb1ParseRules,
  Sb1Result,
  SkippedItem,
} from "./types.js";

/** The only currency of this route. */
const CURRENCY = "NOK";
const DIGITS_PATTERN = /^\d+$/;

/** The øre of a JSON number, read from its text; null when it is not an exact amount. The error holds its input, so it is dropped. */
function moneyOf(x: JsonNumber): Money | null {
  const parsed = parseMoney(x.source);
  return parsed.ok ? parsed.value : null;
}

/** `bookingStatus` as delivered, and what it means; null for any other value. */
function statusOf(
  item: unknown,
): { readonly code: string; readonly status: FetchedTransaction["status"] } | null {
  const code = get(item, "bookingStatus");
  if (code === "BOOKED") return { code, status: "booked" };
  if (code === "PENDING") return { code, status: "pending" };
  return null;
}

/** The signed amount, negative for money out; null when it cannot be read exactly. */
function signedAmountOf(item: unknown, amountSign: BankProfile["amount_sign"]): Money | null {
  const delivered = get(item, "amount");
  const amount = delivered instanceof JsonNumber ? moneyOf(delivered) : null;
  if (amount === null) return null;
  return amountSign === "debit_positive" ? negate(amount) : amount;
}

/** Whether nothing in the item speaks of another currency (SPEC.md § Parsing, Currency). */
function isInCurrency(item: unknown): boolean {
  const presentCode = (key: string): unknown => {
    const code = get(item, key) ?? null;
    return code === "" ? null : code;
  };
  const own = presentCode("currencyCode");
  const codes = [own, presentCode("accountCurrency")].filter((code) => code !== null);
  if (codes.length === 0 || codes.some((code) => code !== CURRENCY)) return false;
  // An amount in a currency that is not named could be of another one.
  return own !== null || (get(item, "currencyAmount") ?? null) === null;
}

type ParsedItem =
  { readonly transaction: FetchedTransaction } | { readonly reason: SkippedItem["reason"] };

/** One item, judged in the order status, amount, currency, date. Its ids are never read. */
function parseItem(
  item: unknown,
  accountId: string,
  rawRef: string,
  amountSign: BankProfile["amount_sign"],
): ParsedItem {
  const status = statusOf(item);
  if (status === null) return { reason: "status" };
  const amount = signedAmountOf(item, amountSign);
  if (amount === null) return { reason: "amount" };
  if (!isInCurrency(item)) return { reason: "currency" };
  const day = dayOf(get(item, "date"));
  if (day === null) return { reason: "date" };

  const text = (key: string): string | null => trimmedOrNull(get(item, key));
  const description = text("description");
  const title = text("transactionTitle");
  const otherName = text("remoteAccountName");
  const otherAccount = text("remoteAccountNumber");
  const isOut = isNegative(amount);
  const isIn = isPositive(amount);
  return {
    transaction: {
      accountId,
      status: status.status,
      amount,
      bookingDate: status.status === "booked" ? day : null,
      transactionDate: day,
      description: description ?? title ?? "",
      // The keys of SB1_FIELDS, in that order.
      fields: {
        status: status.code,
        transaction_date: day,
        value_date: dayOf(get(item, "interestDate")),
        amount: String(toOre(amount)),
        currency: CURRENCY,
        description,
        title,
        creditor_name: isOut ? otherName : null,
        creditor_account: isOut ? otherAccount : null,
        debtor_name: isIn ? otherName : null,
        debtor_account: isIn ? otherAccount : null,
        type_code: text("typeCode"),
      },
      rawRef,
    },
  };
}

/** The row limit that was stored with the answer: a safe integer ≥ 1 written with digits only; else null. */
function rowLimitOf(x: unknown): number | null {
  if (!(x instanceof JsonNumber) || !DIGITS_PATTERN.test(x.source)) return null;
  const rowLimit = Number(x.source);
  return Number.isSafeInteger(rowLimit) && rowLimit >= 1 ? rowLimit : null;
}

/** Builds a batch from a stored answer. Of the profile it reads only `amount_sign`. Never throws. */
export function parseTransactions(
  raw: RawTransactions,
  rawRef: string,
  profile: BankProfile,
  rules: Sb1ParseRules,
): Sb1Result<ParsedTransactions, Sb1ParseError> {
  const [page] = raw.pages;
  if (page === undefined || raw.pages.length !== 1) return invalidResponse("shape");
  const parsed = parseJsonNumbers(page);
  if (!parsed.ok) return invalidResponse("json");
  const rowLimit = rowLimitOf(get(parsed.value, "rowLimit"));
  const answer = get(parsed.value, "answer");
  const list = get(answer, "transactions");
  if (rowLimit === null || !Array.isArray(list)) return invalidResponse("shape");
  const items = list as readonly unknown[];
  if (!items.every(isObject)) return invalidResponse("shape");

  const transactions: FetchedTransaction[] = [];
  const skipped: SkippedItem[] = [];
  for (const [index, item] of items.entries()) {
    const result = parseItem(item, raw.accountId, rawRef, profile.amount_sign);
    if ("transaction" in result) transactions.push(result.transaction);
    else skipped.push({ index, reason: result.reason });
  }

  const incomplete: Sb1Incomplete[] = [];
  if (hasErrors(answer)) incomplete.push("errors");
  // The skipped items count too: the bank counted them.
  if (items.length >= rowLimit) incomplete.push("row-limit");
  if (skipped.length > 0) incomplete.push("skipped");
  const batch = {
    accountId: raw.accountId,
    window: raw.window,
    pendingComplete: rules.pendingComplete && incomplete.length === 0,
    transactions,
  };
  return { ok: true, value: { batch, incomplete, skipped } };
}

/** The balance that the profile's `balance_type` names; "balance" when it names none. Never throws. */
export function parseBalance(
  raw: RawBalance,
  rawRef: string,
  profile: BankProfile,
): Sb1Result<AccountBalance, Sb1ParseError> {
  const parsed = parseJsonNumbers(raw.body);
  if (!parsed.ok) return invalidResponse("json");
  if (!isObject(parsed.value)) return invalidResponse("shape");
  if (get(parsed.value, "currencyCode") !== CURRENCY) {
    return { ok: false, error: { kind: "unsupported-currency" } };
  }

  const balanceType = profile.balance_type ?? DEFAULT_BALANCE_TYPE;
  const balance = get(parsed.value, balanceType);
  if (!(balance instanceof JsonNumber)) {
    return { ok: false, error: { kind: "missing-balance-type", balanceType } };
  }
  const amount = moneyOf(balance);
  if (amount === null) return { ok: false, error: { kind: "invalid-amount" } };
  return {
    ok: true,
    value: { accountId: raw.accountId, amount, balanceType, referenceDate: null, rawRef },
  };
}
