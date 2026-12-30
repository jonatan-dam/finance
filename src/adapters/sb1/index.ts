// Public API of src/adapters/sb1 (SPEC.md § Adapter interface): login, tokens and HTTP client; the reader
// (SPEC.md § Types of fetching); and the parser and profiles (SPEC.md § Types of parsing and profiles).

import type { BankConfig, BankProfile } from "../../config/index.js";
import type {
  AccountBalance,
  ParsedTransactions,
  RawBalance,
  RawTransactions,
  Sb1ParseError,
  Sb1ParseRules,
  Sb1Result,
  Sb1SetupError,
} from "./types.js";

export type {
  AccountBalance,
  AccountFetch,
  AccountLink,
  FetchBatch,
  FetchedTransaction,
  HttpClient,
  HttpRequest,
  HttpResponse,
  OAuthErrorCode,
  ParsedTransactions,
  RawBalance,
  RawTransactions,
  Sb1Account,
  Sb1AccountList,
  Sb1Client,
  Sb1Incomplete,
  Sb1LogEntry,
  Sb1Login,
  Sb1LoginError,
  Sb1LoginOptions,
  Sb1ParseError,
  Sb1ParseRules,
  Sb1Reader,
  Sb1ReaderOptions,
  Sb1ReadError,
  Sb1Result,
  Sb1SetupError,
  Sb1TransportError,
  SkippedItem,
  TokenGrant,
} from "./types.js";

export { createClient } from "./client.js";
export { createHttpClient, MAX_RESPONSE_BYTES } from "./http-client.js";
export { createSb1Login } from "./login.js";
export { createSb1Reader } from "./reader.js";

// ---- Stubs of T180: not implemented yet ----
/* eslint-disable @typescript-eslint/no-unused-vars -- a stub does not read its arguments */

/** The keys of `FetchedTransaction.fields` on this route, in this order (SPEC.md § Parsing, Fields). */
export const SB1_FIELDS: readonly string[] = [];
/** Ids of the API that are not in `fields`, and that a profile may not name: "transaction_id" and "non_unique_id", in this order. */
export const SB1_UNSTABLE_FIELDS: readonly string[] = [];
/** Balances that a profile can name: "balance" and "availableBalance", in this order; the names of the API. */
export const SB1_BALANCE_TYPES: readonly string[] = [];

/** The bank's own profile, or this route's default for `profile: null`; or the first setup error (SPEC.md § Profiles). */
export function checkBank(
  bank: BankConfig,
  profiles: Readonly<Record<string, BankProfile>>,
  refreshTokenDays: number,
): Sb1Result<BankProfile, Sb1SetupError> {
  throw new Error("not implemented");
}

/** Builds a batch from a stored answer. Of the profile it reads only `amount_sign`. Never throws. */
export function parseTransactions(
  raw: RawTransactions,
  rawRef: string,
  profile: BankProfile,
  rules: Sb1ParseRules,
): Sb1Result<ParsedTransactions, Sb1ParseError> {
  throw new Error("not implemented");
}

/** The balance that the profile's `balance_type` names; "balance" when it names none. Never throws. */
export function parseBalance(
  raw: RawBalance,
  rawRef: string,
  profile: BankProfile,
): Sb1Result<AccountBalance, Sb1ParseError> {
  throw new Error("not implemented");
}
