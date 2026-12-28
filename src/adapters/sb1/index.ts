// Public API of src/adapters/sb1 (SPEC.md § Adapter interface): login, tokens and HTTP client.

import type { HttpClient, Sb1Client, Sb1LogEntry, Sb1Login, Sb1LoginOptions } from "./types.js";

export type {
  HttpClient,
  HttpRequest,
  HttpResponse,
  OAuthErrorCode,
  Sb1Client,
  Sb1LogEntry,
  Sb1Login,
  Sb1LoginError,
  Sb1LoginOptions,
  Sb1Result,
  Sb1TransportError,
  TokenGrant,
} from "./types.js";

export { createClient } from "./client.js";
export { createHttpClient, MAX_RESPONSE_BYTES } from "./http-client.js";

/** Throws `RangeError` for options that are not usable (SPEC.md § Options and facts). */
export const createSb1Login: (
  deps: {
    readonly http: HttpClient;
    readonly client: Sb1Client;
    readonly now: () => Date;
    readonly log?: (entry: Sb1LogEntry) => void;
  },
  options: Sb1LoginOptions,
) => Sb1Login = () => {
  throw new Error("not implemented");
};
