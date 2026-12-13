// Public API of src/adapters/enable-banking (SPEC.md § Public API › Adapter interface, T005 and T021).
// Interface stub for the adapter factory remains until the I/O part lands.
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs; remove with the implementation */

import type { EbDeps, EbOptions, EnableBankingAdapter } from "./types.js";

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

export { parseBalances, parseTransactions } from "./parse.js";
