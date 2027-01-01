// Shared helpers for the tests of the SB1 adapter's parser and profiles (src/adapters/sb1/sb1.parse.*.test.ts and
// sb1.profiles.test.ts, T180). Everything is synthetic: the setup of SPEC.md § Synthetic examples of parsing and
// profiles, with the window and the account of fixtures/adapters/sb1/fetching.json. An answer is built from JSON
// texts and not from values, because the text of a number matters. Test code only; nothing here is implementation.
import * as fc from "fast-check";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import { parseBalance, parseTransactions } from "../../src/adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import type {
  FetchedTransaction,
  ParsedTransactions,
  RawBalance,
  RawTransactions,
  Sb1ParseRules,
  Sb1Result,
  SkippedItem,
} from "../../src/adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of config
import type { BankProfile } from "../../src/config/index.js";
import { READER } from "./sb1-reader.js";

// Deterministic property runs: a fixed seed, no time or randomness outside fast-check.
fc.configureGlobal({ seed: 1800, numRuns: 200, includeErrorInReport: true });

// ---- Setup (SPEC.md § Synthetic examples of parsing and profiles) ----

export const RAW_REF = "raw-1";
export const ACCOUNT_ID = READER.link.accountId;
export const WINDOW = READER.window;
export const RULES: Sb1ParseRules = { pendingComplete: true };

/** `D1`: midnight at the start of 2026-03-02 in Norway. */
export const D1 = String(Date.parse("2026-03-01T23:00:00Z"));

export const NO_BALANCE_TYPE: BankProfile = {
  consent_days: 20,
  dedup_fields: ["transaction_date", "amount"],
  pending_has_stable_id: false,
  amount_sign: "debit_negative",
  booking_date_field: "transaction_date",
};
/** The default profile of § Profiles, for a refresh token of 20 days. */
export const DEFAULT_PROFILE: BankProfile = { ...NO_BALANCE_TYPE, balance_type: "balance" };
export const DEBIT_POSITIVE: BankProfile = { ...DEFAULT_PROFILE, amount_sign: "debit_positive" };

/** The keys of `fields`, in the order of the table in § Parsing, Fields. */
export const SPEC_FIELDS = [
  "status",
  "transaction_date",
  "value_date",
  "amount",
  "currency",
  "description",
  "title",
  "creditor_name",
  "creditor_account",
  "debtor_name",
  "debtor_account",
  "type_code",
] as const;

// ---- Texts of an answer ----

/** Members of a JSON object, each with the JSON text of its value; `undefined` takes the member out. */
export type Members = Readonly<Record<string, string | undefined>>;

/** `ITEM` of the SPEC. */
export const ITEM = {
  id: '"ID-1"',
  nonUniqueId: '"NU-1"',
  bookingStatus: '"BOOKED"',
  date: D1,
  interestDate: D1,
  amount: "-125.50",
  currencyCode: '"NOK"',
  description: '" Example shop "',
  transactionTitle: '"Purchase"',
  remoteAccountName: '"Example shop AS"',
  remoteAccountNumber: '"SYNTH-0002"',
  typeCode: '"SYN"',
} as const satisfies Members;

/** The JSON text of an object with these members. */
export const objectText = (members: Members): string =>
  `{${Object.entries(members)
    .flatMap(([name, text]) => (text === undefined ? [] : [`${JSON.stringify(name)}:${text}`]))
    .join(",")}}`;

/** The JSON text of `ITEM`, with other, extra or missing members. */
export const item = (over: Members = {}): string => objectText({ ...ITEM, ...over });

/** The parts of a stored text, each as a JSON text, so that a test can also write a wrong one. */
export type StoredParts = {
  readonly longer?: string;
  readonly others?: string;
  readonly as?: string;
  readonly from?: string;
  readonly to?: string;
};

/** A stored text (§ What is stored for a cut list) with any `answer`. */
export const storedAnswer = (
  answer: string,
  {
    longer = "100",
    others = "null",
    as = '"first"',
    from = JSON.stringify(WINDOW.from),
    to = JSON.stringify(WINDOW.to),
  }: StoredParts = {},
): string =>
  `{"longer":${longer},"others":${others},"lists":[{"as":${as},"from":${from},"to":${to},"answer":${answer}}]}`;

/** A stored text with these items; `more` holds other members of `answer`, such as `errors`. */
export const stored = (
  items: readonly string[],
  { more = {}, ...parts }: StoredParts & { readonly more?: Members } = {},
): string => storedAnswer(objectText({ transactions: `[${items.join(",")}]`, ...more }), parts);

/** `[[[…]]]`, nested this deep. */
export const nested = (levels: number): string => "[".repeat(levels) + "]".repeat(levels);

export const rawTransactions = (...pages: readonly string[]): RawTransactions => ({
  accountId: ACCOUNT_ID,
  window: WINDOW,
  pages,
});
export const rawBalance = (body: string): RawBalance => ({ accountId: ACCOUNT_ID, body });

// ---- Calls with the setup ----

export const parseText = (text: string, profile = DEFAULT_PROFILE, rules = RULES) =>
  parseTransactions(rawTransactions(text), RAW_REF, profile, rules);
export const parseBody = (body: string, profile = DEFAULT_PROFILE) =>
  parseBalance(rawBalance(body), RAW_REF, profile);

/** The value of a result; fails the test for an error. */
export function parsed<T, E>(result: Sb1Result<T, E>): T {
  if (!result.ok) throw new Error(`expected a value, got ${JSON.stringify(result.error)}`);
  return result.value;
}

/** The result with this error. */
export const refused = <E>(error: E) => ({ ok: false, error }) as const;

/** What these items give with the setup. */
export const parseItems = (
  items: readonly string[],
  profile = DEFAULT_PROFILE,
): ParsedTransactions => parsed(parseText(stored(items), profile));

/** The one transaction that this item gives; fails the test when it is skipped. */
export function transactionOf(text: string, profile = DEFAULT_PROFILE): FetchedTransaction {
  const { batch, skipped } = parseItems([text], profile);
  expect(skipped).toStrictEqual([]);
  expect(batch.transactions).toHaveLength(1);
  const [transaction] = batch.transactions;
  if (transaction === undefined) throw new Error("expected one transaction");
  return transaction;
}

/** Fails unless this item, between two that can be read, is skipped alone, once and with this reason. */
export function expectSkipped(
  text: string,
  reason: SkippedItem["reason"],
  profile = DEFAULT_PROFILE,
): void {
  const { batch, incomplete, skipped } = parseItems([item(), text, item()], profile);
  expect(skipped).toStrictEqual([{ index: 1, reason }]);
  expect(batch.transactions).toHaveLength(2);
  expect(incomplete).toStrictEqual(["skipped"]);
}

/** The value and everything in it, frozen: a function that changes its input then throws. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** Fails unless every kind was generated at least once. */
export function expectSeen(seen: Readonly<Record<string, number>>): void {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
}
