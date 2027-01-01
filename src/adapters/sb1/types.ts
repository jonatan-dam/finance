// Types of the SB1 adapter (SPEC.md § Adapter interface, § Types of fetching and § Types of parsing and
// profiles): login, tokens, HTTP client, fetching, parsing and profiles.

import type { FetchBatch, IsoDate } from "../../core/index.js";

/** Re-exported unchanged from core. */
export type { AccountBalance, FetchBatch, FetchedTransaction } from "../../core/index.js";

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

// ---- Fetching (SPEC.md § Types of fetching) ----

/** No variant holds a token, an account key or text of an answer. `code` of `client-error` is always null here. */
export type Sb1ReadError =
  | Sb1TransportError
  /** The bank did not take the access token. The caller refreshes; a new login is needed only when that gives `consent-expired`. */
  | { readonly kind: "access-refused" }
  | { readonly kind: "invalid-window" }
  | { readonly kind: "invalid-link" }
  /** The list of accounts does not have the account. It says nothing about whether the account is closed. */
  | { readonly kind: "account-not-listed" };

/** One account of the list. `name`, `numberEnd` and both keys are personal data and are never logged. */
export type Sb1Account = {
  /** The key with which the account is asked for. */
  readonly accountKey: string;
  /** Three capital letters, or null. */
  readonly currency: string | null;
  /** The account's own name, never its holder's. Cleaned, at most 40 characters; null when there is none. */
  readonly name: string | null;
  /** The last 4 characters of the account number; null when there is none. The full number is never returned. */
  readonly numberEnd: string | null;
  /** A key that is the same after a new login, or null while it is not known that there is one. */
  readonly matchKey: string | null;
};

export type Sb1AccountList = {
  readonly accounts: readonly Sb1Account[];
  /** Entries without a usable key. */
  readonly accountsWithoutKey: number;
  /** Entries without an owner: credit cards and pension agreements, which this route does not support yet. */
  readonly accountsWithoutOwner: number;
  /** True when the bank reported errors with the list: an account can then be missing. */
  readonly incomplete: boolean;
};

export type AccountLink = { readonly accountId: string; readonly accountKey: string };

/** The answer with the transactions of one account, ready to be stored. */
export type RawTransactions = {
  readonly accountId: string;
  readonly window: { readonly from: IsoDate; readonly to: IsoDate };
  /** Always exactly one text on this route (§ What is stored). */
  readonly pages: readonly string[];
};

/** The balances of one account, ready to be stored (§ What is stored). */
export type RawBalance = { readonly accountId: string; readonly body: string };

export type AccountFetch = {
  readonly transactions: Sb1Result<RawTransactions, Sb1ReadError>;
  readonly balance: Sb1Result<RawBalance, Sb1ReadError>;
  /** What was sent for the transactions (§ Types of cut lists). Stub of T201: the code task makes it required. */
  readonly requests?: Sb1RequestCount;
};

/** What one call of `fetchAccount` sent for transactions. It holds numbers and an error only. */
export type Sb1RequestCount = {
  /** Requests for transactions, every try included. */
  readonly sent: number;
  /** The highest number of items in one answer without errors, the longer period included; null without such an answer. */
  readonly most: number | null;
  /** The error of the extra request (§ Requests, Faults), or null. */
  readonly stoppedBy: Sb1ReadError | null;
};

export type Sb1ReaderOptions = {
  readonly baseUrl: string;
  /** Value of the `accept` header. */
  readonly accept: string;
  /** Path and query of the request for the list of accounts. */
  readonly accountsRequest: string;
  /** Path and query of the request for transactions, with `{account}`, `{from}` and `{to}` where the values go. */
  readonly transactionsRequest: string;
  /** Stub of T201: the code task removes this option. */
  readonly rowLimit: number;
  /** True only when it is known that an account's key stays the same after a refresh and after a new login. */
  readonly accountKeyStable: boolean;
  readonly maxRetries: number;
  readonly retryBackoffMs: number;
  readonly requestTimeoutMs: number;
};

export type Sb1Reader = {
  /** The accounts that the access covers and that this route supports. One request, plus retries. */
  listAccounts(accessToken: string): Promise<Sb1Result<Sb1AccountList, Sb1ReadError>>;
  /**
   * The transactions of the window (both days asked for), then the balance of one account, and then at most one request for a
   * longer period (§ Cut lists). Two or three requests, plus retries.
   */
  fetchAccount(req: {
    readonly accessToken: string;
    readonly link: AccountLink;
    readonly window: { readonly from: IsoDate; readonly to: IsoDate };
    /** The highest `most` of another account of the bank in this run. Absent or null: none. A safe integer >= 0, else RangeError. */
    readonly othersMost?: number | null;
  }): Promise<AccountFetch>;
};

// ---- Parsing and profiles (SPEC.md § Types of parsing and profiles) ----

/** Why an answer does not count as complete. Stub of T201: the code task removes "row-limit". */
export type Sb1Incomplete = "errors" | "not-shown" | "row-limit" | "skipped";

/** An item that was left out because it cannot be read with certainty. `index` counts from 0. */
export type SkippedItem = {
  readonly index: number;
  readonly reason: "status" | "amount" | "currency" | "date";
};

/** What a stored answer with transactions gives. */
export type ParsedTransactions = {
  readonly batch: FetchBatch;
  /** Empty only for a complete answer. Else the caller must not count the window as imported (§ Incomplete answers). */
  readonly incomplete: readonly Sb1Incomplete[];
  /** In the order of the answer. */
  readonly skipped: readonly SkippedItem[];
};

/** No variant holds text of an answer. `parseTransactions` gives only the first one. */
export type Sb1ParseError =
  | { readonly kind: "invalid-response"; readonly detail: "json" | "shape" }
  | { readonly kind: "unsupported-currency" }
  | { readonly kind: "invalid-amount" }
  | { readonly kind: "missing-balance-type"; readonly balanceType: string };

/** Why a bank or its profile cannot be used on this route. `bank` is the id of the bank in the config. */
export type Sb1SetupError =
  | { readonly kind: "wrong-adapter"; readonly bank: string }
  | { readonly kind: "profile-not-found"; readonly bank: string; readonly profileId: string }
  /** The setting names something that this route does not deliver, or cannot use there. */
  | {
      readonly kind: "unknown-field";
      readonly profileId: string;
      readonly setting: string;
      readonly field: string;
    }
  /** The setting needs a value that stays the same, and this one is not known to. */
  | {
      readonly kind: "unstable-field";
      readonly profileId: string;
      readonly setting: string;
      readonly field: string;
    };

/** What the caller knows from facts, and the parser cannot see in an answer. */
export type Sb1ParseRules = {
  /** True only when it is known that an answer lists every current pending item. */
  readonly pendingComplete: boolean;
};
