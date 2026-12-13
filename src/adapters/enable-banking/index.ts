// Public API of src/adapters/enable-banking (SPEC.md § Public API › Adapter interface, T005 and T021).
// Interface stubs written at the tests phase of T021: every function throws "not implemented", and
// the two lists are empty until the implementation fills them in as the SPEC gives them.
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs; remove with the implementation */

import type { BankProfile } from "../../config/index.js";
import type {
  AccountBalance,
  EbDeps,
  EbOptions,
  EbResult,
  EnableBankingAdapter,
  FetchBatch,
  RawBalances,
  RawTransactions,
} from "./types.js";

export type {
  AccountBalance,
  AccountFetch,
  AccountLink,
  Aspsp,
  AuthorizationStart,
  ConsentSession,
  EbDeps,
  EbError,
  EbLogEntry,
  EbOptions,
  EbResult,
  EnableBankingAdapter,
  FetchBatch,
  FetchedTransaction,
  HttpClient,
  HttpRequest,
  HttpResponse,
  RawBalances,
  RawTransactions,
  SessionStatus,
  Signer,
} from "./types.js";

// ---- Setup checks (pure) ----

export { ENABLE_BANKING_FIELDS, UNSTABLE_FIELDS } from "./fields.js";
export { checkBank, consentValidUntil } from "./setup.js";

// ---- Consent and fetch (I/O) ----

export function createEnableBankingAdapter(
  _deps: EbDeps,
  _options: EbOptions,
): EnableBankingAdapter {
  throw new Error("not implemented");
}

// ---- Parsing (pure) ----

/** Builds a FetchBatch from stored raw pages. `skipped` lists items with a status other than booked or pending. */
export function parseTransactions(
  _raw: RawTransactions,
  _rawRef: string,
  _profile: BankProfile,
): EbResult<{
  readonly batch: FetchBatch;
  readonly skipped: readonly { readonly index: number; readonly status: string }[];
}> {
  throw new Error("not implemented");
}

/** Picks the profile's `balance_type` from a stored raw balances response. */
export function parseBalances(
  _raw: RawBalances,
  _rawRef: string,
  _profile: BankProfile,
): EbResult<AccountBalance> {
  throw new Error("not implemented");
}
