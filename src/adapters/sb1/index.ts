// Public API of src/adapters/sb1 (SPEC.md § Adapter interface): login, tokens and HTTP client; and the reader
// (SPEC.md § Types of fetching).

import type { HttpClient, Sb1LogEntry, Sb1Reader, Sb1ReaderOptions } from "./types.js";

export type {
  AccountFetch,
  AccountLink,
  HttpClient,
  HttpRequest,
  HttpResponse,
  OAuthErrorCode,
  RawBalance,
  RawTransactions,
  Sb1Account,
  Sb1AccountList,
  Sb1Client,
  Sb1LogEntry,
  Sb1Login,
  Sb1LoginError,
  Sb1LoginOptions,
  Sb1Reader,
  Sb1ReaderOptions,
  Sb1ReadError,
  Sb1Result,
  Sb1TransportError,
  TokenGrant,
} from "./types.js";

export { createClient } from "./client.js";
export { createHttpClient, MAX_RESPONSE_BYTES } from "./http-client.js";
export { createSb1Login } from "./login.js";

/** Throws `RangeError` for options that are not usable (SPEC.md § Facts and options of the reader). */
export const createSb1Reader: (
  deps: {
    readonly http: HttpClient;
    readonly sleep: (ms: number) => Promise<void>;
    readonly log?: (entry: Sb1LogEntry) => void;
  },
  options: Sb1ReaderOptions,
) => Sb1Reader = () => {
  throw new Error("not implemented");
};
