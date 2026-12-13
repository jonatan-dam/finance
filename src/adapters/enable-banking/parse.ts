// Pure parsing of stored raw responses (SPEC.md § Parsing). No clock, no I/O; the same input always
// gives a deep-equal output. Errors carry only kinds, indexes and currency codes, never body text.

import type { BankProfile, IsoDate } from "../../config/index.js";
import { abs, negate, parseMoney } from "../../core/index.js";
import type { Money } from "../../core/index.js";
import { ENABLE_BANKING_FIELDS } from "./fields.js";
import { get, parseJson, str, trimmedOrNull } from "./json.js";
import type {
  AccountBalance,
  EbError,
  EbResult,
  FetchBatch,
  FetchedTransaction,
  RawBalances,
  RawTransactions,
} from "./types.js";

/** The only currency this route accepts (SPEC.md § Out of scope: other currencies). */
const SUPPORTED_CURRENCY = "NOK";

const STATUS_MAP: Readonly<Record<string, FetchedTransaction["status"]>> = {
  BOOK: "booked",
  PDNG: "pending",
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type Skipped = { readonly index: number; readonly status: string };
type Parsed = { readonly batch: FetchBatch; readonly skipped: readonly Skipped[] };

/** Thrown inside this file only, to stop at the first item error; always caught in this file. */
class ParseStop extends Error {
  readonly error: EbError;
  constructor(error: EbError) {
    super("parse stopped");
    this.error = error;
  }
}

function stop(error: EbError): never {
  throw new ParseStop(error);
}

/** A calendar date `YYYY-MM-DD` as delivered (trimmed), or null when absent or not such a date. */
function isoDate(x: unknown): IsoDate | null {
  const s = trimmedOrNull(x);
  if (s === null || !DATE_PATTERN.test(s)) return null;
  const ms = Date.parse(`${s}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== s) return null;
  return s;
}

/** Money from a decimal string with at most two decimals (core grammar); null when not accepted. */
function money(x: unknown): Money | null {
  const s = str(x);
  if (s === undefined) return null;
  const parsed = parseMoney(s);
  return parsed.ok ? parsed.value : null;
}

/** Signed øre as an integer string, or null when absent; invalid-amount when present and not money. */
function oreField(x: unknown, index: number): string | null {
  if (x === undefined || x === null) return null;
  const m = money(x);
  if (m === null) stop({ kind: "invalid-amount", index });
  return String(m);
}

/** An account object's IBAN, else its other identification [U: nested path]. */
function accountId(x: unknown): string | null {
  return trimmedOrNull(get(x, "iban")) ?? trimmedOrNull(get(get(x, "other"), "identification"));
}

/** Remittance strings trimmed, blank ones dropped, joined with one space; "" when none. */
function description(x: unknown): string {
  if (!Array.isArray(x)) return "";
  const parts: string[] = [];
  for (const part of x as readonly unknown[]) {
    const t = trimmedOrNull(part);
    if (t !== null) parts.push(t);
  }
  return parts.join(" ");
}

/**
 * The signed amount: DBIT → −|a|, CRDT → +|a|; without an indicator, `debit_negative` keeps `a` and
 * `debit_positive` gives −a. Any other indicator value is an invalid amount [L].
 */
function signed(a: Money, indicator: string | null, profile: BankProfile, index: number): Money {
  if (indicator === "DBIT") return negate(abs(a));
  if (indicator === "CRDT") return abs(a);
  if (indicator !== null) stop({ kind: "invalid-amount", index });
  return profile.amount_sign === "debit_negative" ? a : negate(a);
}

function parseItem(
  item: unknown,
  index: number,
  status: FetchedTransaction["status"],
  raw: RawTransactions,
  rawRef: string,
  profile: BankProfile,
): FetchedTransaction {
  const txAmount = get(item, "transaction_amount");
  const currency = str(get(txAmount, "currency"));
  if (currency === undefined) stop({ kind: "invalid-response", detail: "shape" });
  if (currency !== SUPPORTED_CURRENCY) stop({ kind: "unsupported-currency", currency });
  const delivered = money(get(txAmount, "amount"));
  if (delivered === null) stop({ kind: "invalid-amount", index });
  const indicator = trimmedOrNull(get(item, "credit_debit_indicator"));
  const amount = signed(delivered, indicator, profile, index);

  const bookingDateField = isoDate(get(item, profile.booking_date_field));
  if (status === "booked" && bookingDateField === null) stop({ kind: "missing-date", index });
  const bookingDate = status === "booked" ? bookingDateField : null;
  const transactionDate =
    isoDate(get(item, "transaction_date")) ??
    bookingDate ??
    isoDate(get(item, "value_date")) ??
    isoDate(get(item, "booking_date"));
  if (transactionDate === null) stop({ kind: "missing-date", index });

  const text = description(get(item, "remittance_information"));
  const exchange = get(item, "exchange_rate");
  const instructed = get(exchange, "instructed_amount");
  const values: Readonly<Record<string, string | null>> = {
    entry_reference: trimmedOrNull(get(item, "entry_reference")),
    transaction_id: trimmedOrNull(get(item, "transaction_id")),
    status: trimmedOrNull(get(item, "status")),
    booking_date: isoDate(get(item, "booking_date")),
    value_date: isoDate(get(item, "value_date")),
    transaction_date: isoDate(get(item, "transaction_date")),
    amount: String(amount),
    currency,
    credit_debit_indicator: indicator,
    creditor_name: trimmedOrNull(get(get(item, "creditor"), "name")),
    creditor_account: accountId(get(item, "creditor_account")),
    debtor_name: trimmedOrNull(get(get(item, "debtor"), "name")),
    debtor_account: accountId(get(item, "debtor_account")),
    remittance_information: text === "" ? null : text,
    merchant_category_code: trimmedOrNull(get(item, "merchant_category_code")),
    balance_after_transaction: oreField(
      get(get(item, "balance_after_transaction"), "amount"),
      index,
    ),
    exchange_rate: trimmedOrNull(get(exchange, "exchange_rate")),
    instructed_amount: trimmedOrNull(get(instructed, "amount")),
    instructed_currency: trimmedOrNull(get(instructed, "currency")),
  };
  const fields: Record<string, string | null> = {};
  for (const name of ENABLE_BANKING_FIELDS) fields[name] = values[name] ?? null;

  return {
    accountId: raw.accountId,
    status,
    amount,
    bookingDate,
    transactionDate,
    description: text,
    fields,
    rawRef,
  };
}

function walkPages(raw: RawTransactions, rawRef: string, profile: BankProfile): Parsed {
  const transactions: FetchedTransaction[] = [];
  const skipped: Skipped[] = [];
  let index = 0;
  for (const text of raw.pages) {
    const parsed = parseJson(text);
    if (!parsed.ok) stop({ kind: "invalid-response", detail: "json" });
    const items = get(parsed.value, "transactions");
    if (!Array.isArray(items)) stop({ kind: "invalid-response", detail: "shape" });
    for (const item of items as readonly unknown[]) {
      const code = str(get(item, "status"));
      if (code === undefined) stop({ kind: "invalid-response", detail: "shape" });
      const status = Object.hasOwn(STATUS_MAP, code) ? STATUS_MAP[code] : undefined;
      if (status === undefined) skipped.push({ index, status: code });
      else transactions.push(parseItem(item, index, status, raw, rawRef, profile));
      index += 1;
    }
  }
  return {
    batch: { accountId: raw.accountId, window: raw.window, pendingComplete: true, transactions },
    skipped,
  };
}

/** Runs `f`, turning a ParseStop into an error result; any other exception is rethrown. */
function guarded<T>(f: () => T): EbResult<T> {
  try {
    return { ok: true, value: f() };
  } catch (e) {
    if (e instanceof ParseStop) return { ok: false, error: e.error };
    throw e;
  }
}

/** Builds a FetchBatch from stored raw pages. `skipped` lists items with a status other than booked or pending. */
export function parseTransactions(
  raw: RawTransactions,
  rawRef: string,
  profile: BankProfile,
): EbResult<Parsed> {
  return guarded(() => walkPages(raw, rawRef, profile));
}

/** Picks the profile's `balance_type` from a stored raw balances response; sign as delivered. */
export function parseBalances(
  raw: RawBalances,
  rawRef: string,
  profile: BankProfile,
): EbResult<AccountBalance> {
  return guarded(() => {
    const parsed = parseJson(raw.body);
    if (!parsed.ok) stop({ kind: "invalid-response", detail: "json" });
    const balances = get(parsed.value, "balances");
    if (!Array.isArray(balances)) stop({ kind: "invalid-response", detail: "shape" });
    const wanted = profile.balance_type;
    const index = (balances as readonly unknown[]).findIndex(
      (entry) => wanted !== undefined && str(get(entry, "balance_type")) === wanted,
    );
    if (wanted === undefined || index < 0) {
      stop({ kind: "missing-balance-type", balanceType: wanted ?? "" });
    }
    const entry: unknown = balances[index];
    const balanceAmount = get(entry, "balance_amount");
    const currency = str(get(balanceAmount, "currency"));
    if (currency === undefined) stop({ kind: "invalid-response", detail: "shape" });
    if (currency !== SUPPORTED_CURRENCY) stop({ kind: "unsupported-currency", currency });
    const amount = money(get(balanceAmount, "amount"));
    if (amount === null) stop({ kind: "invalid-amount", index });
    return {
      accountId: raw.accountId,
      amount,
      balanceType: wanted,
      referenceDate: isoDate(get(entry, "reference_date")),
      rawRef,
    };
  });
}
