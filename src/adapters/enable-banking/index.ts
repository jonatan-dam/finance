// Public API of src/adapters/enable-banking (SPEC.md § Public API › Adapter interface, T005 and T021).
// The implementation lives in the internal files of this module; the T070 functions below are stubs (T072).

import type { HttpClient, Signer } from "./types.js";

export type { AccountBalance, FetchBatch, FetchedTransaction } from "../../core/index.js";
export type {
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
  HttpClient,
  HttpRequest,
  HttpResponse,
  RawBalances,
  RawTransactions,
  SessionAccount,
  SessionStatus,
  Signer,
} from "./types.js";

// ---- Setup checks (pure) ----

export { ENABLE_BANKING_FIELDS, UNSTABLE_FIELDS } from "./fields.js";
export { checkBank, consentValidUntil } from "./setup.js";

// ---- Consent and fetch (I/O) ----

export { createEnableBankingAdapter } from "./adapter.js";

// ---- For composition roots (T070) ----

/** The signer from the text of a bank's `credentials_ref` secret. The error carries nothing else. */
export function createSigner(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- stub
  credentials: string,
):
  | { readonly ok: true; readonly value: Signer }
  | { readonly ok: false; readonly error: { readonly kind: "invalid-credentials" } } {
  throw new Error("not implemented");
}

/** The largest body that `createHttpClient` reads, in bytes: 16_777_216 (a technical limit). Stub value. */
export const MAX_RESPONSE_BYTES: number = 0;

/** An `HttpClient` on a `fetch` function, which the entry file passes in. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- stub
export function createHttpClient(send: typeof globalThis.fetch): HttpClient {
  throw new Error("not implemented");
}

// ---- Parsing (pure) ----

export { parseBalances, parseTransactions } from "./parse.js";
