// Public API of src/adapters/enable-banking (SPEC.md § Public API › Adapter interface, T005 and T021).
// The implementation lives in the internal files of this module.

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

export { createHttpClient, MAX_RESPONSE_BYTES } from "./http-client.js";
export { createSigner } from "./signer.js";

// ---- Parsing (pure) ----

export { parseBalances, parseTransactions } from "./parse.js";
