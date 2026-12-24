// Types of the Enable Banking adapter (SPEC.md § Public API › Adapter interface, T005 and T021).

import type { IsoDate } from "../../core/index.js";

// ---- Results and errors ----

export type EbResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: EbError };

/** Every failure is data. No variant carries a response body, token, session id, code, state or uid. */
export type EbError =
  // setup
  | { readonly kind: "profile-required"; readonly bankId: string }
  | { readonly kind: "profile-not-found"; readonly bankId: string; readonly profileId: string }
  | { readonly kind: "wrong-adapter"; readonly bankId: string }
  | {
      readonly kind: "unknown-field";
      readonly profileId: string;
      readonly setting: string;
      readonly field: string;
    }
  | {
      readonly kind: "unstable-field";
      readonly profileId: string;
      readonly setting: string;
      readonly field: string;
    }
  | {
      readonly kind: "missing-profile-setting";
      readonly profileId: string;
      readonly setting: string;
    }
  | { readonly kind: "consent-too-long"; readonly consentDays: number; readonly maxDays: number }
  // consent
  | { readonly kind: "state-mismatch" }
  | { readonly kind: "consent-expired" }
  // transport
  | { readonly kind: "rate-limited"; readonly retryAfterSeconds: number | null }
  | { readonly kind: "client-error"; readonly status: number; readonly code: string | null }
  | { readonly kind: "server-error"; readonly status: number; readonly attempts: number }
  | { readonly kind: "network"; readonly cause: "network" | "timeout"; readonly attempts: number }
  | { readonly kind: "pagination-loop" }
  | { readonly kind: "pagination-limit"; readonly pages: number }
  | { readonly kind: "invalid-response"; readonly detail: "json" | "shape" }
  | { readonly kind: "invalid-window" }
  // parsing
  | { readonly kind: "unsupported-currency"; readonly currency: string }
  | { readonly kind: "invalid-amount"; readonly index: number }
  | { readonly kind: "missing-date"; readonly index: number }
  | { readonly kind: "missing-balance-type"; readonly balanceType: string };

// ---- Injected dependencies ----

export type HttpRequest = {
  readonly method: "GET" | "POST" | "DELETE";
  /** Absolute URL; always starts with `options.baseUrl`. */
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  /** JSON text, or null. */
  readonly body: string | null;
  readonly timeoutMs: number;
};

export type HttpResponse = {
  readonly status: number;
  /** Header names in lower case. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
};

/** Never throws; transport failures are values. Must not follow redirects. */
export type HttpClient = (
  req: HttpRequest,
) => Promise<
  | { readonly ok: true; readonly response: HttpResponse }
  | { readonly ok: false; readonly failure: "network" | "timeout" }
>;

/**
 * Holds the app's RSA private key; on the production machine only. `keyId` is the JWT `kid`.
 * `sign` returns the RS256 (RSASSA-PKCS1-v1_5, SHA-256) signature of `signingInput`.
 */
export type Signer = {
  readonly keyId: string;
  sign(signingInput: Uint8Array): Promise<Uint8Array>;
};

/** One log line. Never contains a JWT, signature, session id, code, state, account uid or body. */
export type EbLogEntry = {
  readonly op:
    | "start-authorization"
    | "complete-authorization"
    | "session-status"
    | "revoke-session"
    | "transactions"
    | "balances";
  readonly method: "GET" | "POST" | "DELETE";
  /** Path with ids replaced, e.g. "/accounts/:uid/transactions". */
  readonly pathTemplate: string;
  /** Null on a transport failure. */
  readonly status: number | null;
  /** 1 for the first attempt. */
  readonly attempt: number;
};

export type EbDeps = {
  readonly http: HttpClient;
  readonly signer: Signer;
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
  readonly log?: (entry: EbLogEntry) => void;
};

/** Facts are read by the composition root; config values come from `adapters.enable_banking`. */
export type EbOptions = {
  /** Fact `enable_banking.api.base_url`; no trailing slash. */
  readonly baseUrl: string;
  /** Fact `enable_banking.api.jwt_claims`. */
  readonly jwtIssuer: string;
  readonly jwtAudience: string;
  readonly jwtLifetimeSeconds: number;
  /** Fact `enable_banking.api.error_responses`: error codes that mean the bank's access limit. */
  readonly rateLimitedCodes: readonly string[];
  /** Same fact: error codes that mean the session is expired or revoked. */
  readonly consentExpiredCodes: readonly string[];
  /** Config `adapters.enable_banking.*`. */
  readonly maxRetries: number;
  readonly retryBackoffMs: number;
  readonly maxPages: number;
  readonly requestTimeoutMs: number;
};

// ---- Consent and fetch (I/O) ----

/** The bank to authorise at, from config `banks[].aspsp`. */
export type Aspsp = { readonly name: string; readonly country: string };

export type AuthorizationStart = {
  /** Where the person approves access at their bank, in their own browser. */
  readonly url: string;
};

/** A consent session. `sessionId` is secret: stored encrypted, never logged. */
export type ConsentSession = {
  readonly sessionId: string;
  readonly validUntil: Date;
  readonly accounts: readonly SessionAccount[];
  /** How many accounts in the answer had no `uid` and were left out of `accounts` (T021). */
  readonly accountsWithoutUid: number;
};

/**
 * One account of a new session (T070). `name`, `numberEnd` and `matchKey` are personal data: they are for showing the
 * account to the user once and for recognising it at a renewal, and are never logged.
 */
export type SessionAccount = {
  readonly uid: string;
  readonly currency: string;
  // The three keys below are optional in the stub only, so that adapter.ts still type checks (T072).
  // The implementation makes them required, as in the SPEC; a test checks that.
  /** The account's description or product name, never its holder's name. Cleaned, at most 40 characters; null when there is none. */
  readonly name?: string | null;
  /** The last 4 characters of the IBAN or BBAN; null when there is none. The full number is never returned. */
  readonly numberEnd?: string | null;
  /** The aggregator's primary hash of the account, the same in every session; null when there is none. */
  readonly matchKey?: string | null;
};

/** `status` is the session status as delivered; `active` is true only when it is "AUTHORIZED" (T021). */
export type SessionStatus = {
  readonly status: string;
  readonly active: boolean;
  readonly validUntil: Date;
};

/** Which aggregator account (`uid`, from a ConsentSession) is which configured account. */
export type AccountLink = { readonly accountId: string; readonly uid: string };

/** Raw transaction pages of one account, in request order. */
export type RawTransactions = {
  readonly accountId: string;
  readonly window: { readonly from: IsoDate; readonly to: IsoDate };
  readonly pages: readonly string[];
};

/** Raw balances response of one account. */
export type RawBalances = { readonly accountId: string; readonly body: string };

export type AccountFetch = {
  readonly accountId: string;
  readonly transactions: EbResult<RawTransactions>;
  readonly balances: EbResult<RawBalances>;
};

export type EnableBankingAdapter = {
  /** Starts consent for read access to accounts, balances and transactions; returns the bank URL. */
  startAuthorization(req: {
    readonly aspsp: Aspsp;
    readonly validUntil: Date;
    readonly redirectUrl: string;
    /** Random value made by the caller; checked again in completeAuthorization. */
    readonly state: string;
  }): Promise<EbResult<AuthorizationStart>>;

  /** Exchanges the redirect's code for a session; refuses before any request if state differs. */
  completeAuthorization(req: {
    readonly code: string;
    readonly state: string;
    readonly expectedState: string;
  }): Promise<EbResult<ConsentSession>>;

  /** Whether a session is still usable and until when (for consent alerts). */
  sessionStatus(sessionId: string): Promise<EbResult<SessionStatus>>;

  /** Ends a session at the aggregator (the user withdraws consent). */
  revokeSession(sessionId: string): Promise<EbResult<null>>;

  /** Fetches transactions (all pages) and balances for each link, in order. */
  fetchAccounts(
    links: readonly AccountLink[],
    window: { readonly from: IsoDate; readonly to: IsoDate },
  ): Promise<readonly AccountFetch[]>;
};
