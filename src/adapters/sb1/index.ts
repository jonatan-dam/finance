// Public API of src/adapters/sb1 (SPEC.md § Adapter interface): login, tokens and HTTP client.

import type {
  HttpClient,
  Sb1Client,
  Sb1LogEntry,
  Sb1Login,
  Sb1LoginOptions,
  Sb1Result,
} from "./types.js";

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

/** The largest body that `createHttpClient` reads, in bytes (a technical limit). Not implemented: 0 is a stand-in. */
export const MAX_RESPONSE_BYTES: number = 0;

/** An `HttpClient` on a `fetch` function, which the entry file passes in. */
export const createHttpClient: (send: typeof globalThis.fetch) => HttpClient = () => {
  throw new Error("not implemented");
};

/** Reads the text of a bank's `credentials_ref` secret. The error carries nothing else. */
export const createClient: (
  credentials: string,
) => Sb1Result<Sb1Client, { readonly kind: "invalid-credentials" }> = () => {
  throw new Error("not implemented");
};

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
