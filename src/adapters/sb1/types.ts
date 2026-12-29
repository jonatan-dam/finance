// Types of the SB1 adapter (SPEC.md § Adapter interface): login, tokens and HTTP client.

export type Sb1Result<T, E> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

/** The error codes of RFC 6749 § 5.2; the only text from an answer that an error of a login can hold. */
export type OAuthErrorCode =
  | "invalid_request"
  | "invalid_client"
  | "invalid_grant"
  | "unauthorized_client"
  | "unsupported_grant_type"
  | "invalid_scope";

/** Failures of one HTTP exchange, the same for both parts. No variant carries a body, token, code, state or id. */
export type Sb1TransportError =
  | { readonly kind: "rate-limited"; readonly retryAfterSeconds: number | null }
  | { readonly kind: "client-error"; readonly status: number; readonly code: OAuthErrorCode | null }
  | { readonly kind: "server-error"; readonly status: number; readonly attempts: number }
  | { readonly kind: "network"; readonly cause: "network" | "timeout"; readonly attempts: number }
  | { readonly kind: "invalid-response"; readonly detail: "json" | "shape" };

export type Sb1LoginError =
  | Sb1TransportError
  /** The state of the redirect is not the one of this login; no request was sent. */
  | { readonly kind: "state-mismatch" }
  /** The bank did not take the code: used, too old or wrong. The user starts the login again. */
  | { readonly kind: "code-refused" }
  /** The bank did not take the refresh token. Only a new login helps. */
  | { readonly kind: "consent-expired" };

export type HttpRequest = {
  readonly method: "GET" | "POST";
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  /** Form text, or null. */
  readonly body: string | null;
  readonly timeoutMs: number;
};

export type HttpResponse = {
  readonly status: number;
  /** Header names in lower case. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
};

/** Never rejects; a transport failure is a value. Must not follow redirects. */
export type HttpClient = (
  req: HttpRequest,
) => Promise<
  | { readonly ok: true; readonly response: HttpResponse }
  | { readonly ok: false; readonly failure: "network" | "timeout" }
>;

/** The client id and secret, behind functions so that printing the object shows neither. */
export type Sb1Client = { readonly clientId: () => string; readonly clientSecret: () => string };

/** One line per HTTP attempt. It holds nothing but these keys. */
export type Sb1LogEntry = {
  readonly op: "exchange-code" | "refresh-tokens" | "accounts" | "transactions" | "balance";
  readonly method: "GET" | "POST";
  /** Null on a transport failure. */
  readonly status: number | null;
  /** 1 for the first attempt. */
  readonly attempt: number;
};

/** What an exchange or a refresh gives. Both tokens are secret. */
export type TokenGrant = {
  readonly accessToken: string;
  /** Never later than the real end, as far as the facts and the answer tell. */
  readonly accessTokenUntil: Date;
  /** The refresh token to use from now on. */
  readonly refreshToken: string;
  /** The end of the access without a new login; never assumed to be later than is known. */
  readonly refreshTokenUntil: Date;
  /** True when `refreshToken` is new: the caller saves it before it does anything else, also before it uses `accessToken`. */
  readonly saveFirst: boolean;
};

export type Sb1LoginOptions = {
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  /** How the client id and secret are sent to `tokenUrl`. */
  readonly clientAuthentication: "body" | "basic";
  /** The read-only scope, or null when the login takes none. */
  readonly scope: string | null;
  /** Names the bank within the group, or null when the login does not need it. */
  readonly bankParameter: { readonly name: string; readonly value: string } | null;
  readonly accessTokenMinutes: number;
  readonly refreshTokenDays: number;
  /** True only when it is known that a new refresh token has a new, full period. */
  readonly refreshRollsForward: boolean;
  /** The field of a token answer with the seconds until the refresh token ends, or null. */
  readonly refreshEndField: string | null;
  /** Error codes that mean that the code or the refresh token is not valid. */
  readonly grantRefusedCodes: readonly string[];
  readonly requestTimeoutMs: number;
};

export type Sb1Login = {
  /** The address that the user opens in a browser. Pure; sends nothing. */
  loginUrl(req: { readonly redirectUrl: string; readonly state: string }): string;
  /** Exchanges the code of the redirect for tokens; refuses before any request if the state differs. */
  exchangeCode(req: {
    readonly code: string;
    readonly state: string;
    readonly expectedState: string;
    /** The same text as in `loginUrl`. */
    readonly redirectUrl: string;
  }): Promise<Sb1Result<TokenGrant, Sb1LoginError>>;
  /** Gets a new access token. `refreshTokenUntil` is the end that the caller has stored with the token. */
  refreshTokens(req: {
    readonly refreshToken: string;
    readonly refreshTokenUntil: Date;
  }): Promise<Sb1Result<TokenGrant, Sb1LoginError>>;
};
