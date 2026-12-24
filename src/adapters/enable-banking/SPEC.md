# Adapter: Enable Banking: specification

Status: approved (T005 spec gate: adapter interface, signing, consent, errors, profiles); implemented in T021 (PR #57).
T021 amendment (aligned with the checked `enable_banking.api.*` facts; criteria A4–A7, A24 and examples X26–X30): approved and merged (PR #57).
T023 amendment (shared types moved to core; T021 SPEC-QUESTIONs settled as implemented; criteria A29–A41 and examples X31–X40): approved at the T023 spec gate and merged (PR #59).

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Reads accounts, balances and transactions through the Enable Banking PSD2 aggregator in restricted mode. The app key belongs to the user of the app and lives only on the production machine. Bank quirks are instance-config "profiles", not code.

## Public API (TypeScript signatures)

All exports go through `src/adapters/enable-banking/index.ts`.

<a id="adapter-interface"></a>

### Adapter interface

The adapter is one access route for every bank behind the aggregator (ADR 0003). It has three parts:

- **Setup checks** (pure): `checkBank` validates a bank's profile for this route; `consentValidUntil`
  computes the requested consent end.
- **I/O** (`createEnableBankingAdapter`): signed HTTP calls for consent and for fetching. It returns
  raw response bodies and never parses transactions, so the caller can store every raw response
  before parsing (ingest invariant).
- **Parsing** (pure): `parseTransactions` and `parseBalances` turn stored raw responses into the
  shared output types.

Everything the adapter needs from outside is injected: HTTP client, signer, clock, sleep, log. Values
that are public facts (base URL, JWT claims, error codes, PSD2 maximum) come in through options; the
composition root reads them from `data/facts.json`. The adapter imports only `core` and `config`.

```ts
import type { AccountBalance, FetchBatch, FetchedTransaction, IsoDate } from "../../core/index.js";
import type { BankConfig, BankProfile } from "../../config/index.js";

// ---- Shared output types (defined in src/core/SPEC.md §Adapter output types, T023) ----

/**
 * Re-exported unchanged from core. Here, `FetchedTransaction.fields` has exactly the keys of
 * ENABLE_BANKING_FIELDS, and `transactionDate` follows "Dates" under §Parsing.
 */
export type { AccountBalance, FetchBatch, FetchedTransaction } from "../../core/index.js";

// ---- Results and errors ----

export type EbResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: EbError };

/** Every failure is data. No variant carries a response body, token, session id, code, state or uid. */
export type EbError =
  // setup
  | { readonly kind: "profile-required"; readonly bankId: string }
  | { readonly kind: "profile-not-found"; readonly bankId: string; readonly profileId: string }
  | { readonly kind: "wrong-adapter"; readonly bankId: string }
  | { readonly kind: "unknown-field"; readonly profileId: string; readonly setting: string; readonly field: string }
  | { readonly kind: "unstable-field"; readonly profileId: string; readonly setting: string; readonly field: string }
  | { readonly kind: "missing-profile-setting"; readonly profileId: string; readonly setting: string }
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
) => Promise<{ readonly ok: true; readonly response: HttpResponse } | { readonly ok: false; readonly failure: "network" | "timeout" }>;

/**
 * Holds the app's RSA private key; on the production machine only. `keyId` is the JWT `kid`, which
 * the API defines as the aggregator's application id.
 * `sign` returns the RS256 (RSASSA-PKCS1-v1_5, SHA-256) signature of `signingInput`.
 */
export type Signer = {
  readonly keyId: string;
  sign(signingInput: Uint8Array): Promise<Uint8Array>;
};

/** One log line. Never contains a JWT, signature, session id, code, state, account uid or body. */
export type EbLogEntry = {
  readonly op: "start-authorization" | "complete-authorization" | "session-status" | "revoke-session" | "transactions" | "balances";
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

// ---- Setup checks (pure) ----

/** Source field names this route delivers in `FetchedTransaction.fields`, in this order. */
export const ENABLE_BANKING_FIELDS: readonly string[];

/** Fields documented as unstable on this route (fact `enable_banking.pending_id_stable_on_booking`). */
export const UNSTABLE_FIELDS: readonly string[];

/** Effective profile of one bank on this route, or the first setup error. */
export function checkBank(bank: BankConfig, profiles: Readonly<Record<string, BankProfile>>): EbResult<BankProfile>;

/** `now` plus the profile's consent days; refuses more days than the PSD2 maximum (fact `psd2.consent.max_days`). */
export function consentValidUntil(now: Date, consentDays: number, maxDays: number): EbResult<Date>;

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
  /** The account's description or product name, never its holder's name. Cleaned, at most 40 characters; null when there is none. */
  readonly name: string | null;
  /** The last 4 characters of the IBAN or BBAN; null when there is none. The full number is never returned. */
  readonly numberEnd: string | null;
  /** The aggregator's primary hash of the account, the same in every session; null when there is none. */
  readonly matchKey: string | null;
};

/** `status` is the session status as delivered; `active` is true only when it is "AUTHORIZED" (T021). */
export type SessionStatus = { readonly status: string; readonly active: boolean; readonly validUntil: Date };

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

export function createEnableBankingAdapter(deps: EbDeps, options: EbOptions): EnableBankingAdapter;

// ---- For composition roots (T070) ----

/** The signer from the text of a bank's `credentials_ref` secret. The error carries nothing else. */
export function createSigner(
  credentials: string,
): { readonly ok: true; readonly value: Signer } | { readonly ok: false; readonly error: { readonly kind: "invalid-credentials" } };

/** The largest body that `createHttpClient` reads, in bytes: 16_777_216 (a technical limit). */
export const MAX_RESPONSE_BYTES: number;

/** An `HttpClient` on a `fetch` function, which the entry file passes in. */
export function createHttpClient(send: typeof globalThis.fetch): HttpClient;

// ---- Parsing (pure) ----

/** Builds a FetchBatch from stored raw pages. `skipped` lists items with a status other than booked or pending. */
export function parseTransactions(
  raw: RawTransactions,
  rawRef: string,
  profile: BankProfile,
): EbResult<{ readonly batch: FetchBatch; readonly skipped: readonly { readonly index: number; readonly status: string }[] }>;

/** Picks the profile's `balance_type` from a stored raw balances response. */
export function parseBalances(raw: RawBalances, rawRef: string, profile: BankProfile): EbResult<AccountBalance>;
```

#### Request signing

- Every request carries `Authorization: Bearer <jwt>`. The JWT header is
  `{"alg":"RS256","typ":"JWT","kid":signer.keyId}`, and the claims are
  `{"iss":jwtIssuer,"aud":jwtAudience,"iat":t,"exp":t+jwtLifetimeSeconds}`, where `t` is
  `floor(now()/1000)` when the token is made. Header and claims are serialised in exactly that key order.
  `iat` and `exp` are whole seconds, the JWT NumericDate (RFC 7519); the API does not state the unit [L].
- Signing input: `base64url(header) + "." + base64url(claims)` as UTF-8 bytes, base64url without padding.
- One token is made per adapter method call and reused for that call's requests, retries included.
  A token is never stored outside the call, never logged, and never put in an error.
- The adapter never sees the private key. Tests use a key pair generated at test time.
- Claim names and values are an API property [V] (fact `enable_banking.api.jwt_claims`, checked
  2026-12-12); the adapter takes their values from options and does not hard-code them. The same fact
  gives the maximum `exp − iat`; keeping `jwtLifetimeSeconds` within it is the composition root's job.

#### Signer and HTTP client (T070)

Two helpers for composition roots, so that each command need not write its own. `createEnableBankingAdapter` still gets a
`Signer` and an `HttpClient` and never sees the key.

`createSigner` takes the text of the secret (`src/secret-refs` `text`) in this form: the application id on the first line,
then the private key as PEM.

- The first line ends at the first `\n`; a `\r` before it is dropped. It is the `keyId` and matches
  `^[A-Za-z0-9-]{1,128}$`.
- The rest, with white space at both ends removed, starts with `-----BEGIN `, holds that text only once, and is read by
  `node:crypto` `createPrivateKey` as an unencrypted RSA key of at least 2048 bits (a technical minimum).
- Anything else gives `invalid-credentials`. No error, message or property of the signer holds a part of the text, and
  `JSON.stringify` and `util.inspect` of the signer show the `keyId` at most.

`createHttpClient(send)` calls `send` once per request with the request's method, headers and body (no body for null),
`redirect: "manual"`, and an abort signal that covers the whole answer, its body included, after `timeoutMs`.

- It never rejects. The time limit gives `timeout`; every other failure gives `network`, also a body above
  `MAX_RESPONSE_BYTES`, after which no more of it is read. The bytes are counted as the body stream of `send` delivers
  them, so after any decompression; a `content-length` header is not relied on (T072).
- Any status is a response, 3xx included. Header names are in lower case, and the body is decoded as UTF-8.

#### Consent

- `startAuthorization` sends `POST {baseUrl}/auth` with a JSON body of exactly these keys:
  `access` (`{"valid_until": <validUntil as ISO 8601 UTC>}`), `aspsp` (`{"name", "country"}`),
  `state`, `redirect_url` and `psu_type: "personal"`. It returns the `url` field of the answer. It asks
  only for account-information access, never payment initiation. The field names are [V] (fact
  `enable_banking.api.auth_flow`, checked 2026-12-12). `psu_type` is always `"personal"` (T021
  decision): the app serves private individuals.
- `completeAuthorization` first compares `state` with `expectedState` in constant time. If they
  differ it returns `state-mismatch` and sends no request. Otherwise it sends `POST {baseUrl}/sessions`
  with `{"code": <code>}` and returns `session_id`, `access.valid_until` and the accounts (`uid`,
  `currency`). The API marks an account's `uid` as optional [V]: an account without a `uid` (absent,
  null or "") is left out of `accounts` and counted in `accountsWithoutUid`. A missing `session_id`,
  `access.valid_until` or `accounts` array gives `invalid-response` "shape".
  Answer checks (T023, as implemented in T021):
  - `session_id` must be a non-empty string, and `access.valid_until` a string that `Date.parse`
    accepts; anything else gives "shape".
  - An `accounts` entry that is not an object counts as an account without a uid.
  - An account with a uid but without a string `currency` gives "shape" for the whole answer.
- `startAuthorization` gives "shape" when the answer's `url` is not a string (T023).
- `sessionStatus` sends `GET {baseUrl}/sessions/{id}` and returns `status` as delivered, `active`
  true only for `"AUTHORIZED"`, and `validUntil` from `access.valid_until` [L: the GET answer's field
  for the end date is assumed to match POST /sessions]. A status the API does not list is returned
  as delivered with `active: false`. A missing `status` or `access.valid_until` gives
  `invalid-response` "shape". As in `completeAuthorization`, `status` must be a string and
  `access.valid_until` a string `Date.parse` accepts; anything else gives "shape" (T023).
- `revokeSession` sends `DELETE {baseUrl}/sessions/{id}`. It does not read the 2xx body: any 2xx
  answer, an empty 204 or a non-JSON body included, returns `null` (T023).
- **Account details** (T070, source paths T072). The fields are [V] (fact `enable_banking.api.session_account_fields`,
  checked 2026-12-24); the paths below start at one entry of `accounts`. Each detail is the first usable value among its
  sources, in the order given, and null when there is none. A source is not usable when it is absent, not a string, or
  refused by the rules below, or when an object on its path (`account_id`, `other`) is not an object. A detail never makes
  an answer invalid.
  - `name`: `details` (the account's description), then `product` (the bank's product name). Every character of the
    Unicode categories C (control, format, unassigned and so on), Zl and Zp is removed, so the text cannot steer a
    terminal or change its reading direction. The rest is trimmed and cut to 40 code points. An empty result is not
    usable. The entry's own `name` field holds the account holder's name [V]; it is never read.
  - `numberEnd`: `account_id.iban`, then `account_id.other.identification`, the latter only when
    `account_id.other.scheme_name` is exactly `"BBAN"`: another scheme can be something else than an account number.
    White space is removed. The rest must be 8 to 64 characters from `[A-Za-z0-9]`; the last 4 are returned. A shorter
    number would be shown almost whole, so it is not usable. `all_account_ids` is never read.
  - `matchKey`: `identification_hash`, a string of 1 to 512 characters, unchanged. The API marks it as required, but an
    answer without it stays valid. `identification_hashes` is never read, because not all of its entries identify one
    account uniquely [V].
- Opening the URL, receiving the redirect, making `state`, linking uids to configured accounts and
  storing the session are the composition root's job (out of scope).

#### Fetching

- `fetchAccounts` returns one `AccountFetch` per link, in the order given. For each account it
  requests the transactions and then the balances.
- Transactions: `GET {baseUrl}/accounts/{uid}/transactions?date_from={from}&date_to={to}`. While the
  answer has a `continuation_key`, it requests again with `&continuation_key=<key>` added. A key that is
  `null`, absent or `""` ends the fetch; the API sends `null` on the last page [V].
  - A key that was already seen in this account's fetch gives `pagination-loop`.
  - More than `maxPages` pages gives `pagination-limit`.
  - No other query parameter is sent: no `transaction_status` and no `strategy`, so the API defaults
    apply. Without a status filter, booked and pending items come in one list [L] (fact
    `enable_banking.api.transactions_endpoint`, [V], checked 2026-12-12).
  - `date_from` and `date_to` both include their day [V].
- Balances: `GET {baseUrl}/accounts/{uid}/balances`.
- `window.from > window.to` gives `invalid-window` for every account, and no request is sent.
- An empty `links` list returns `[]`, makes no token and sends no request (T023).
- Shape checks during the fetch (T023): the fetch reads only `continuation_key`. A transactions page
  that is not JSON gives "json". A page that is JSON but not an object, or whose `continuation_key`
  is neither a string, `null` nor absent, gives "shape". The page's `transactions` array is checked
  only by `parseTransactions`. The balances body gets only the JSON check here; its content is checked
  by `parseBalances`.
- Path segments (`uid`, session id) are percent-encoded. Query values are dates or keys, also encoded.
- Consent failure: when one request answers with `consent-expired`, every later account in the same
  call gets `consent-expired` for both parts without a request. Earlier results are kept.
- Other failures are per part. A failed transactions fetch does not stop the balances fetch, and one
  account's failure does not stop the next account.

#### Errors, retries and rate limits

Each response is mapped in this order:

1. Transport failure → `network` (`cause` "network" or "timeout").
2. 2xx → success; a body that is not JSON gives `invalid-response` "json", and a body missing the
   fields the operation reads gives `invalid-response` "shape".
3. 429, or any 4xx whose error code is in `rateLimitedCodes` → `rate-limited`. `retryAfterSeconds`
   is the `retry-after` header when it is a non-negative integer, otherwise null.
4. Any 4xx whose error code is in `consentExpiredCodes` → `consent-expired`.
5. Any other 4xx → `client-error` with the status and the error code (null when the body has none).
6. 5xx → `server-error`.
7. Any other status (1xx, 3xx, 600 and above; the client never follows redirects) → `client-error`
   with the status and the body's error code, never retried. Steps 3 and 4 do not apply: an error code
   in `rateLimitedCodes` or `consentExpiredCodes` still gives `client-error` (T023).

Step 2 does not apply to `revokeSession`, which reads no body (see §Consent).

The error code is read from the JSON body's `error` field [V] (fact `enable_banking.api.error_responses`,
checked 2026-12-12). The rest of the body (`message`, `code`, `detail`) is ignored and never copied
into a result or a log line. The API does not document a `retry-after` header [V]; the adapter still
reads it when present, so `retryAfterSeconds` is usually null.

Retries:
- Only GET requests are retried, and only after `network` or `server-error`. Each retry waits
  `sleep(retryBackoffMs)`, and there are at most `maxRetries` retries per request, so at most
  `maxRetries + 1` attempts. The final error reports `attempts`.
- POST and DELETE are never retried: the code exchange is single-use.
- `rate-limited`, `consent-expired`, `client-error` (including step 7) and `invalid-response` are never retried.
- The adapter keeps no state between calls and does not count fetches. The daily background-fetch
  limit (fact `enable_banking.background_fetches_per_day`) is enforced by the ingest schedule.

#### Parsing

`parseTransactions` reads the `transactions` array of each page in order; `index` counts items
across all pages from 0. For each item:

- **Page shape** (T023): a page that is not JSON gives `invalid-response` "json"; a page without a
  `transactions` array gives "shape".
- **Status**: `BOOK` → `booked`; `PDNG` → `pending`. Any other status (the API also lists `CNCL`,
  `HOLD`, `OTHR`, `RJCT` and `SCHD` [V]) is left out and listed in `skipped` with its index and status.
  An item whose `status` is not a string gives `invalid-response` "shape" (T023).
- **Currency**: `transaction_amount.currency` other than `NOK` → `unsupported-currency` for the whole
  account. A `currency` that is not a string gives `invalid-response` "shape" (T023).
- **Amount**: `transaction_amount.amount` is a decimal string, read with core's `parseMoney`. If that
  fails, or the value has more than two decimals → `invalid-amount`. The sign is then:
  - with `credit_debit_indicator` `DBIT` → `−|a|`; `CRDT` → `+|a|`; the profile is not used;
  - without an indicator, `amount_sign: "debit_negative"` → `a` as delivered, and
    `"debit_positive"` → `−a`. The API marks the indicator as required on transactions [V]; this
    fallback is kept for answers that leave it out anyway (T021 decision).
  - The indicator is trimmed first. A blank, null or absent indicator, or one that is not a string,
    counts as no indicator. Any other value (neither `DBIT` nor `CRDT`) → `invalid-amount` with the
    item's index; it does not fall back to `amount_sign` (T023).
  - A zero amount is `0`, never `-0`, whatever the sign rule.
- **Valid dates** (T023): a date value counts only when it is a string that, after trimming, is a
  `YYYY-MM-DD` real calendar date (29 February only in leap years). Any other value (another format,
  `"2026-02-30"`, a timestamp, a number) counts as absent. This applies to every date below, to the
  date keys of `fields` and to a balance's `reference_date`.
- **Dates**:
  - Booked items: `bookingDate` is the field named by the profile's `booking_date_field`; when that
    is null → `missing-date`.
  - Pending items: `bookingDate` is null.
  - `transactionDate` is `transaction_date`, else `bookingDate`, else `value_date`, else
    `booking_date`; when all are null → `missing-date`.
- **Description** (wording settled in T023): each string in the `remittance_information` array is
  trimmed; blank strings and entries that are not strings are dropped; the rest are joined with one
  space. "" when the array is absent, not an array, or has no non-blank string. Spaces inside one
  string are kept as delivered.
- **Fields**: every name in `ENABLE_BANKING_FIELDS` is a key. Amounts are signed integer øre as a
  decimal string, dates are `YYYY-MM-DD`, other values are trimmed strings, and empty values are null.
  Except for `balance_after_transaction` (see the table), a value that is not a string (number,
  object, array) counts as empty. Per field (T023; the nested
  source paths are [U], see the field list below):

  | Key | Value |
  |---|---|
  | `status` | the status code as delivered, trimmed (`"BOOK"` or `"PDNG"`), not the mapped status |
  | `amount` | the signed amount in øre after the sign rule, e.g. `"-12550"` |
  | `currency` | `transaction_amount.currency` (always `"NOK"` here) |
  | `credit_debit_indicator` | the trimmed indicator, or null when there is none |
  | `remittance_information` | the description, or null when the description is "" |
  | `booking_date`, `value_date`, `transaction_date` | the valid date, or null |
  | `creditor_name`, `debtor_name` | `creditor.name`, `debtor.name` |
  | `creditor_account`, `debtor_account` | the account object's `iban`, else its `other.identification` |
  | `balance_after_transaction` | `balance_after_transaction.amount` in øre, sign as delivered; null when absent; `invalid-amount` with the item's index when present but not a valid amount |
  | `exchange_rate` | `exchange_rate.exchange_rate` as delivered (a decimal string, not a `Rate`) |
  | `instructed_amount`, `instructed_currency` | `exchange_rate.instructed_amount.amount` / `.currency` as delivered |
  | `entry_reference`, `transaction_id`, `merchant_category_code` | the top-level value |

`parseTransactions` returns `pendingComplete: true`: a `RawTransactions` value exists only when every
page was fetched. The batch window is `raw.window`, and every transaction carries `rawRef`.

`parseBalances` picks the entry of the `balances` array whose `balance_type` equals the profile's
`balance_type`, the first one when there are several. None → `missing-balance-type`. The amount
`balance_amount.amount` follows the same currency and decimal rules as transactions. Balances carry no
`credit_debit_indicator` [V], so the amount keeps the sign as delivered and the profile's
`amount_sign` is not used (T021 decision). `referenceDate` is `reference_date`, or null when absent.

Balance details (T023, as implemented in T021):
- A body that is not JSON gives "json"; a body without a `balances` array gives "shape".
- The `index` of a balance `invalid-amount` is the position of the chosen entry in the `balances`
  array, counted from 0.
- A balance `currency` that is not a string gives "shape"; another currency gives
  `unsupported-currency`, as for transactions.
- A `reference_date` that is not a valid date gives `referenceDate: null`.
- A profile without `balance_type` (which `checkBank` already refuses) gives `missing-balance-type`
  with `balanceType` "".
- Only the chosen entry is read: a malformed entry before or after it does not matter.

`ENABLE_BANKING_FIELDS`: `entry_reference`, `transaction_id`, `status`, `booking_date`, `value_date`,
`transaction_date`, `amount`, `currency`, `credit_debit_indicator`, `creditor_name`,
`creditor_account`, `debtor_name`, `debtor_account`, `remittance_information`,
`merchant_category_code`, `balance_after_transaction`, `exchange_rate`, `instructed_amount`,
`instructed_currency`. `instructed_amount` is the decimal string as delivered (foreign currency, not
øre). The list follows the API's transaction schema [V] (fact `enable_banking.transaction_fields`).
`transaction_date` exists as an optional field [V] (fact `enable_banking.api.transactions_endpoint`);
the nested source paths (for example the creditor's name and account) are [U].

<a id="profiles"></a>

### Profiles

A bank on this route must name a profile; there is no default profile. `checkBank` returns the first
error, checked in this order:

1. `bank.adapter` is not `"enable-banking"` → `wrong-adapter`.
2. `bank.profile` is null → `profile-required`; not a key of `profiles` → `profile-not-found`.
3. `balance_type` is absent → `missing-profile-setting` (setting `balance_type`).
4. In the order `booking_date_field`, `stable_id_field`, then `dedup_fields` in list order, each named
   field is checked against `ENABLE_BANKING_FIELDS`:
   - not in the list → `unknown-field`;
   - in `UNSTABLE_FIELDS` and named in `stable_id_field` or `dedup_fields` → `unstable-field`.
5. `booking_date_field` must be one of `booking_date`, `value_date` or `transaction_date`, else
   `unknown-field`.

The profile settings this route uses, in addition to the matching settings in `src/ingest/SPEC.md`:

| Profile setting | Used for |
|---|---|
| `consent_days` | `consentValidUntil` |
| `amount_sign` | sign when the item has no `credit_debit_indicator` |
| `booking_date_field` | `bookingDate` of booked items |
| `balance_type` (new) | which balance `parseBalances` returns |
| `dedup_fields`, `pending_has_stable_id`, `stable_id_field`, `pending_match` | checked here, used by ingest |

`UNSTABLE_FIELDS` is `["transaction_id"]` [V]: the aggregator states it may change when the list is
fetched again (fact `enable_banking.pending_id_stable_on_booking`, checked 2026-12-10).

## Acceptance criteria

### Adapter interface (T005)

Tests use an injected fake `HttpClient` that records requests, a fake clock and sleep, and an RSA key
pair generated at test time. No test touches the network.

- [ ] A1 Every request has `Authorization: Bearer <jwt>`. The JWT verifies with the test public key under RS256, and its header is exactly `{"alg":"RS256","typ":"JWT","kid":<signer.keyId>}`. Its claims are exactly `iss`, `aud`, `iat`, `exp`, from options and the fake clock, with `exp − iat = jwtLifetimeSeconds`.
- [ ] A2 Within one method call, every request (retries included) carries the same token. Two calls with the clock advanced make tokens with different `iat`.
- [ ] A3 Every request URL starts with `options.baseUrl`. Across all operations the only method and path pairs sent are `POST /auth`, `POST /sessions`, `GET /sessions/{id}`, `DELETE /sessions/{id}`, `GET /accounts/{uid}/transactions` and `GET /accounts/{uid}/balances`.
- [ ] A4 `startAuthorization` sends one `POST /auth` whose JSON body has exactly the keys `access` (only `valid_until`, the ISO 8601 UTC form of `validUntil`), `aspsp` (`name`, `country`), `state`, `redirect_url` and `psu_type` equal to `"personal"`, and returns the answer's `url`. The body requests no payment scope. (Amended T021.)
- [ ] A5 `completeAuthorization` with `state ≠ expectedState` returns `state-mismatch` and sends no request. With equal states it sends one `POST /sessions` with body `{"code": <code>}` and returns `sessionId`, `validUntil` (from `access.valid_until`) and the accounts' uid and currency. Accounts whose `uid` is absent, null or "" are left out and counted in `accountsWithoutUid`. A missing `session_id`, `access.valid_until` or `accounts` gives `invalid-response` "shape". (Amended T021.)
- [ ] A6 `sessionStatus` and `revokeSession` send one `GET` and one `DELETE` to `/sessions/{id}` respectively, with the id percent-encoded. `sessionStatus` returns `status` as delivered, `active: true` only for `"AUTHORIZED"` (every other value, listed or not, gives `false`), and `validUntil` from `access.valid_until`. A missing `status` or `access.valid_until` gives `invalid-response` "shape". (Amended T021.)
- [ ] A7 `fetchAccounts` follows `continuation_key` until a page's key is `null`, absent or `""`. The second and later requests carry the previous key, and `pages` holds the bodies in request order. Transaction requests carry only `date_from`, `date_to` and, from the second page, `continuation_key` as query parameters. (Amended T021.)
- [ ] A8 A repeated `continuation_key` gives `pagination-loop`. A page count above `maxPages` gives `pagination-limit`, with no request beyond page `maxPages`.
- [ ] A9 `window.from > window.to` gives `invalid-window` for every account, and no request is sent.
- [ ] A10 A GET answered with a 5xx or a transport failure is retried up to `maxRetries` times, with `sleep(retryBackoffMs)` before each retry. Success on a retry returns the data. Exhaustion returns `server-error` or `network` with `attempts = maxRetries + 1`.
- [ ] A11 POST and DELETE are sent once, never retried, whatever the failure.
- [ ] A12 HTTP 429, or a 4xx whose error code is in `rateLimitedCodes`, returns `rate-limited` after one request, with no sleep. `retryAfterSeconds` is the integer `retry-after` header, or null when it is absent or not a non-negative integer.
- [ ] A13 A 4xx whose code is in `consentExpiredCodes` returns `consent-expired`, and every later account in the same call gets `consent-expired` for transactions and balances with no request. Earlier accounts keep their results.
- [ ] A14 Any other 4xx returns `client-error` with the status and the body's `error` code (null when the body has none or is not JSON). It is not retried.
- [ ] A15 A transactions failure for one account does not stop its balances request or the next account's requests.
- [ ] A16 A 2xx body that is not JSON returns `invalid-response` "json"; JSON without the fields an operation reads returns `invalid-response` "shape".
- [ ] A17 No log entry, and no field of any returned error, contains the JWT, its signature, a session id, an authorization code, a state, an account uid or any part of a response body (checked with distinctive synthetic values).
- [ ] A18 `parseTransactions` maps `BOOK` to booked and `PDNG` to pending. Other statuses are left out and listed in `skipped` with index and status, and item indexes count across pages.
- [ ] A19 Amount sign: `DBIT` gives a negative amount and `CRDT` a positive one, whatever `amount_sign` says. Without an indicator, `debit_negative` keeps the delivered sign and `debit_positive` flips it.
- [ ] A20 A decimal string `parseMoney` rejects, or one with more than two decimals, returns `invalid-amount` with its index. A currency other than `NOK` returns `unsupported-currency`.
- [ ] A21 A booked item's `bookingDate` comes from the profile's `booking_date_field`, and when that is null the result is `missing-date`. Pending items have `bookingDate: null`. `transactionDate` follows the fallback order `transaction_date`, `bookingDate`, `value_date`, `booking_date`, and all null gives `missing-date`.
- [ ] A22 Every transaction's `fields` has exactly the keys of `ENABLE_BANKING_FIELDS`. Amount fields are signed integer øre strings, dates are `YYYY-MM-DD`, and empty values are null. `description` is the remittance strings joined by one space and trimmed, or "".
- [ ] A23 The batch has `pendingComplete: true`, `window` equal to `raw.window`, and `rawRef` on every transaction. The output is deterministic: the same input gives a deep-equal output.
- [ ] A24 `parseBalances` returns the first balance whose `balance_type` equals the profile's, with its reference date (null when absent) and its amount in øre with the sign as delivered, whatever the profile's `amount_sign` says. None returns `missing-balance-type`. (Amended T021.)
- [ ] A25 `checkBank` returns `wrong-adapter`, `profile-required`, `profile-not-found`, `missing-profile-setting`, `unknown-field` and `unstable-field` for their cases, in the order given in §Profiles. A valid bank returns its profile unchanged.
- [ ] A26 `consentValidUntil(now, d, max)` returns `now + d × 24 h` when `d ≤ max`, and `consent-too-long` when `d > max`.
- [ ] A27 The module imports only `src/core/index.ts` and `src/config/index.ts` (boundary test). It has no disk access and does not use the global `fetch`.
- [ ] A28 Every synthetic example below passes as a test, and every fixture carries `"_synthetic": true`.

### T023 amendment (shared types in core; T021 SPEC-QUESTIONs settled)

These criteria pin behaviour that T021 implemented but the SPEC did not state. The code is expected to
pass them unchanged; a failing test means a SPEC/code mismatch to raise, not a code change to make
silently. Same test setup as above.

- [ ] A29 `FetchedTransaction`, `FetchBatch` and `AccountBalance` exported from this module's `index.ts` are type-equal to the core types of the same name, and no source file of this module declares a type with one of these names or `IsoDate` (core criteria C3–C5).
- [ ] A30 `description` trims each `remittance_information` string, drops blank strings and non-strings, and joins the rest with one space, keeping inner spaces as delivered; it is "" when nothing is left or the value is not an array (X31).
- [ ] A31 `fields` holds the values in the §Parsing › Fields table: `status` is the delivered code (`"BOOK"`/`"PDNG"`), `remittance_information` is the description or null when it is "", `credit_debit_indicator` is the trimmed indicator or null, the account keys take `iban` before `other.identification`, `balance_after_transaction` is signed øre as delivered or null when absent, the exchange keys are as delivered, and a non-string value of any other key is null (X32).
- [ ] A32 A `balance_after_transaction.amount` that is present but not a valid amount returns `invalid-amount` with the item's index (X33).
- [ ] A33 A blank, absent, null or non-string `credit_debit_indicator` uses the `amount_sign` fallback; a trimmed indicator other than `DBIT` or `CRDT` returns `invalid-amount` with the item's index (X34).
- [ ] A34 A date value counts only when it is a trimmed `YYYY-MM-DD` real calendar date. An invalid one is treated as absent: a booked item's `bookingDate` gives `missing-date`, the `transactionDate` fallback moves to the next source, and `fields` dates and `referenceDate` are null (X35).
- [ ] A35 Parser shape checks: a page or balances body that is not JSON gives "json"; a page without a `transactions` array, a balances body without a `balances` array, an item whose `status` is not a string, and a transaction or chosen balance whose `currency` is not a string each give `invalid-response` "shape".
- [ ] A36 A balance `invalid-amount` carries the chosen entry's position in `balances` (from 0); entries other than the chosen one are not read; a profile without `balance_type` gives `missing-balance-type` with `balanceType` "" (X36).
- [ ] A37 Consent answer checks: `completeAuthorization` gives "shape" when `session_id` is not a non-empty string, when `access.valid_until` is not a string `Date.parse` accepts, or when an account with a uid has no string `currency`; a non-object `accounts` entry is counted in `accountsWithoutUid`. `sessionStatus` gives "shape" for a non-string `status` or an unparseable `access.valid_until`; `startAuthorization` gives "shape" for a non-string `url` (X37).
- [ ] A38 `revokeSession` returns ok `null` for any 2xx answer, including 204 with an empty body and a 200 with a non-JSON body.
- [ ] A39 `fetchAccounts([], window)` returns `[]`, calls `signer.sign` zero times and sends no request.
- [ ] A40 During `fetchAccounts`, a transactions page that is JSON but not an object, or whose `continuation_key` is neither a string, `null` nor absent, gives "shape". A page whose `transactions` array is missing still succeeds at fetch level, with its body kept in `pages`. A balances body that is JSON of any shape succeeds; a non-JSON one gives "json" (X40).
- [ ] A41 A status outside 2xx, 4xx and 5xx (for example 101, 302, 304, 600) gives `client-error` with that status and the body's `error` code (null when absent) after one request, with no sleep and no retry, also for GET. An error code in `rateLimitedCodes` or `consentExpiredCodes` does not change that, and it does not end the later accounts' fetches as `consent-expired` does (X38).

### T070 amendment (account details, signer and HTTP client)

Specified by T070; completed (source paths and fallbacks) and built by T072. The entries of `accounts` get three more
keys, which amends X27 and X37 (there all three are null); the test-writer updates those tests. A27 still holds: the
module uses Node built-ins but no global `fetch`. A test may pass the global `fetch` to `createHttpClient`, but only for a
server that the test itself starts on localhost.

- [ ] A42 `completeAuthorization` returns `name`, `numberEnd` and `matchKey` for each account with a uid, from the sources
      and by the rules of §Consent (X41 to X45). Whatever these sources hold (absent, null, a number, an array, an object,
      text that is too long), and also when `account_id` or `account_id.other` is not an object, the answer stays `ok`,
      and a detail without a usable source is null.
- [ ] A43 With distinctive markers in every source field and in `name`, `all_account_ids` and `identification_hashes`, no
      log entry and no error holds a marker. The returned session holds nothing from `name`, `all_account_ids`,
      `identification_hashes` or an `other` whose scheme is not `BBAN`, and of the number only its last 4 characters.
- [ ] A44 `createSigner` accepts the id line and an RSA key made by the test, as PKCS#8 and as PKCS#1, with `\n` and with
      `\r\n`. Its `sign` gives a signature that the public key verifies as RS256, and `keyId` is the first line.
- [ ] A45 `createSigner` gives `invalid-credentials` for: an empty text, only an id, only a PEM, an id with a space or of
      129 characters, two PEM blocks, a public key, an encrypted key, an EC key, an RSA key of 1024 bits, and a damaged
      PEM. No error, and no `JSON.stringify` or `util.inspect` of a result, holds a part of the PEM.
- [ ] A46 `createHttpClient` passes method, URL, headers and body on unchanged and asks for no redirects. A 302 is
      returned as a response with status 302, also from a localhost server through the real `fetch`, and its target is not
      requested. A rejecting `send`, a body that fails halfway and a body of `MAX_RESPONSE_BYTES` + 1 bytes
      give `network`; a body of exactly `MAX_RESPONSE_BYTES` is a response. An answer, or a body, that does not come within
      `timeoutMs` gives `timeout`. It never rejects.

## Invariants

- Bank-agnostic: no bank name or bank-specific branch in code; differences come from profiles (ADR 0003).
- Read-only account information; no payment initiation. Only the six method and path pairs in A3 are ever sent.
- The private key never reaches the adapter. JWTs, session ids, codes, states, uids and response bodies are never logged or put in an error, and never leave the production machine.
- The adapter is stateless and fetches only when called. The per-day limit (default from fact `enable_banking.background_fetches_per_day`) is enforced by the ingest schedule.
- Requests go only to `options.baseUrl`.
- Only GET is retried, at most `maxRetries` times; a rate-limit answer is never retried.
- `parseTransactions` and `parseBalances` are pure. For any input, the result does not depend on the clock and repeated calls are deep-equal.
- For any parsed transaction: `status = "booked"` ⇔ `bookingDate ≠ null`; `amount` is an integer; `fields` has exactly the keys of `ENABLE_BANKING_FIELDS`.
- Sign rule: for any item with an indicator, `sign(amount)` is −1 for `DBIT` and +1 for `CRDT` (0 for a zero amount).
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id, through options.

## Synthetic examples

Every example and fixture carries `"_synthetic": true`. Shared setup: `baseUrl` `"https://aggregator.example"`,
`jwtIssuer` `"synthetic-issuer"`, `jwtAudience` `"synthetic-audience"`, `jwtLifetimeSeconds` `3600`,
`rateLimitedCodes` `["SYN_LIMIT"]`, `consentExpiredCodes` `["SYN_EXPIRED"]`, `maxRetries` `2`,
`retryBackoffMs` `1000`, `maxPages` `3`, `requestTimeoutMs` `10000`, `signer.keyId` `"synthetic-key-1"`.
Link `{accountId: "acc-001", uid: "uid-synth-1"}`. Window `2026-03-01..2026-03-31`. Profile `p1`:
`amount_sign "debit_negative"`, `booking_date_field "booking_date"`, `balance_type "ITAV"`,
`dedup_fields ["entry_reference","booking_date","amount"]`, `pending_has_stable_id false`, `consent_days 90`.
Balance type codes and response shapes follow the checked API facts [V] (`enable_banking.api.*`,
checked 2026-12-12). Error codes stay synthetic (`SYN_*`); real codes reach the adapter only through
options built from fact `enable_banking.api.error_responses`.

| # | Input | Expected |
|---|---|---|
| X1 JWT | clock `2026-03-01T00:00:00Z`, any call | header `{"alg":"RS256","typ":"JWT","kid":"synthetic-key-1"}`; claims `{"iss":"synthetic-issuer","aud":"synthetic-audience","iat":1772323200,"exp":1772326800}` |
| X2 debit | `{"status":"BOOK","booking_date":"2026-03-02","transaction_amount":{"currency":"NOK","amount":"125.50"},"credit_debit_indicator":"DBIT","remittance_information":["COFFEE"," SHOP 1 "]}` | booked, amount −12550, bookingDate and transactionDate 2026-03-02, description "COFFEE SHOP 1", `fields.amount` "-12550" |
| X3 credit | as X2 with `"amount":"1000.00"`, `"CRDT"` | amount +100000 |
| X4 no indicator | amount `"-45.00"`, no indicator; `debit_negative` / `debit_positive` | −4500 / +4500 |
| X5 bad amount | amount `"12.345"` at index 4 | `invalid-amount`, index 4 |
| X6 currency | currency `"EUR"` | `unsupported-currency` "EUR" |
| X7 value date | profile `booking_date_field "value_date"`; BOOK with booking_date 03-02, value_date 03-03 | bookingDate 2026-03-03, transactionDate 2026-03-03 |
| X8 pending | `{"status":"PDNG","value_date":"2026-03-05", ...}`, no other dates | pending, bookingDate null, transactionDate 2026-03-05 |
| X9 other status | item 2 has status `"INFO"` | left out; `skipped: [{index: 2, status: "INFO"}]` |
| X10 pages | page 1 `{"transactions":[…2 items],"continuation_key":"k1"}`, page 2 `{"transactions":[…1 item]}` | 2 GETs, the second with `continuation_key=k1`; parsed batch has 3 transactions |
| X11 loop | page 1 key "k1", page 2 key "k1" | `pagination-loop` after 2 requests |
| X12 page limit | pages 1–3 all carry a new key | `pagination-limit` (pages 3), 3 requests |
| X13 retry ok | transactions GET: 503, 503, 200 | success; 2 sleeps of 1000 ms; 3 attempts |
| X14 retry out | transactions GET: 503 ×3 | `server-error` status 503, attempts 3 |
| X15 rate limit | 429 with `retry-after: 120` | `rate-limited` 120; 1 request; no sleep |
| X16 bank limit | 400 body `{"error":"SYN_LIMIT"}`, no header | `rate-limited` null |
| X17 consent | links acc-001, acc-002, acc-003; acc-002 transactions answers 401 `{"error":"SYN_EXPIRED"}` | acc-001 ok; acc-002 transactions and balances `consent-expired`, balances not requested; acc-003 both `consent-expired`, no requests |
| X18 other 4xx | 404 `{"error":"SYN_OTHER"}` | `client-error` 404 "SYN_OTHER"; 1 request |
| X19 POST fail | `completeAuthorization` with matching state; transport failure | `network` "network", attempts 1 |
| X20 state | `state "s-1"`, `expectedState "s-2"` | `state-mismatch`; 0 requests |
| X21 balances | `{"balances":[{"balance_type":"CLBD","balance_amount":{"currency":"NOK","amount":"1500.00"},"reference_date":"2026-03-01"},{"balance_type":"ITAV","balance_amount":{"currency":"NOK","amount":"1200.00"},"reference_date":"2026-03-01"}]}` | amount 120000, balanceType "ITAV", referenceDate 2026-03-01 |
| X22 no type | same body, profile `balance_type "XPCD"` | `missing-balance-type` "XPCD" |
| X23 consent days | now `2026-03-01T10:00:00Z`, 90, max 180 / 200, max 180 | `2026-05-30T10:00:00Z` / `consent-too-long` (200, 180) |
| X24 profiles | `profile: null` / `stable_id_field "transaction_id"` / `dedup_fields ["foo"]` / no `balance_type` | `profile-required` / `unstable-field` / `unknown-field` / `missing-profile-setting` |
| X25 secrets | JWT, session id `"SESSION-SYNTH-SECRET"`, code `"CODE-SYNTH-SECRET"`, uid `"uid-synth-1"`, body containing `"BODY-SYNTH-SECRET"` across all error cases | none of these strings appears in any log entry or error |
| X26 auth body (T021) | `startAuthorization` with aspsp `{name:"Example Bank",country:"NO"}`, validUntil `2026-05-30T10:00:00Z`, redirect `"https://app.example/consent/callback"`, state `"s-1"` | one POST `/auth`; body deep-equals `{"access":{"valid_until":"2026-05-30T10:00:00.000Z"},"aspsp":{"name":"Example Bank","country":"NO"},"state":"s-1","redirect_url":"https://app.example/consent/callback","psu_type":"personal"}` |
| X27 no uid (T021) | POST `/sessions` answers `{"session_id":"SESSION-SYNTH-SECRET","access":{"valid_until":"2026-05-30T10:00:00Z"},"accounts":[{"uid":"uid-synth-1","currency":"NOK"},{"currency":"NOK"},{"uid":"","currency":"NOK"}]}` | `accounts` `[{uid:"uid-synth-1",currency:"NOK"}]`, `accountsWithoutUid` 2, validUntil 2026-05-30T10:00:00Z |
| X28 session status (T021) | GET `/sessions/{id}` answers `status` `"AUTHORIZED"` / `"EXPIRED"` / `"SYN_NEW_STATUS"`, each with `access.valid_until` `2026-05-30T10:00:00Z` | active true / false / false; `status` as delivered |
| X29 null key (T021) | page 1 `{"transactions":[…1 item],"continuation_key":null}` | 1 GET; `pages` has 1 body |
| X30 balance sign (T021) | profile `amount_sign "debit_positive"`; ITAV `balance_amount` `{"currency":"NOK","amount":"-250.00"}` | amount −25000 (sign as delivered) |
| X31 description (T023) | X2 with `"remittance_information":["  ","RENT",42,""," MARCH  2026 "]` / `["", " "]` / `"RENT"` (not an array) | `"RENT MARCH  2026"` (inner double space kept) / `""` and `fields.remittance_information` null / `""` |
| X32 fields (T023) | X2 plus `"entry_reference":" ref-synth-1 "`, `"creditor":{"name":" Synthetic Shop "}`, `"creditor_account":{"other":{"identification":"SYNTH-ACC-1"}}`, `"debtor_account":{"iban":"SYNTH-IBAN-1","other":{"identification":"SYNTH-ACC-2"}}`, `"balance_after_transaction":{"amount":"1000.00"}`, `"exchange_rate":{"exchange_rate":"11.5","instructed_amount":{"amount":"10.00","currency":"EUR"}}`, `"merchant_category_code":5814` | `fields`: `status` "BOOK", `entry_reference` "ref-synth-1", `creditor_name` "Synthetic Shop", `creditor_account` "SYNTH-ACC-1", `debtor_account` "SYNTH-IBAN-1", `balance_after_transaction` "100000", `exchange_rate` "11.5", `instructed_amount` "10.00", `instructed_currency` "EUR", `merchant_category_code` null, `credit_debit_indicator` "DBIT", `remittance_information` "COFFEE SHOP 1", `debtor_name` null, `transaction_id` null |
| X33 balance after (T023) | item 3 has `"balance_after_transaction":{"amount":"1.005"}` / `{"amount":12}` / `{}` | `invalid-amount` index 3 / `invalid-amount` index 3 / `fields.balance_after_transaction` null |
| X34 indicator (T023) | amount `"-45.00"`, profile `debit_negative`; indicator `" "` / `null` / `" CRDT "` / `"DEBIT"` at index 1 | −4500 / −4500 / +4500 / `invalid-amount` index 1 |
| X35 dates (T023) | BOOK, `booking_date` `"2026-02-30"`, index 0 / PDNG, `transaction_date` `"2026-03-05T10:00:00Z"`, `value_date` `"2026-03-04"` / BOOK, `booking_date` `" 2028-02-29 "` / BOOK, `booking_date` `"2027-02-29"` | `missing-date` index 0 / transactionDate 2026-03-04, `fields.transaction_date` null / bookingDate 2028-02-29 / `missing-date` |
| X36 balance index (T023) | profile `balance_type "ITAV"`; `{"balances":[{"balance_type":"CLBD"},7,{"balance_type":"ITAV","balance_amount":{"currency":"NOK","amount":"12.345"}}]}` / same with ITAV amount `"12.30"` and `"reference_date":"01.03.2026"` | `invalid-amount` index 2 / amount 1230, referenceDate null |
| X37 consent answers (T023) | POST `/sessions` answers with `"session_id":""` / `access.valid_until` `"not-a-date"` / `"accounts":[{"uid":"uid-synth-1","currency":"NOK"},"x",null]` / `"accounts":[{"uid":"uid-synth-2"}]`; GET `/sessions/{id}` with `"status":7` | "shape" / "shape" / ok, 1 account, `accountsWithoutUid` 2 / "shape" / "shape" |
| X38 other status (T023) | links acc-001, acc-002; acc-001 transactions GET answers 302 `{"error":"SYN_EXPIRED"}` / 101 with body `""` | `client-error` 302 "SYN_EXPIRED" / `client-error` 101 null; 1 request for that part, no sleep; acc-001 balances and acc-002 are still requested |
| X39 no work (T023) | `revokeSession` answered 204 with body `""` / 200 with body `"done"`; `fetchAccounts([], window)` | ok `null` / ok `null`; `[]`, 0 requests, 0 signatures |
| X40 fetch shape (T023) | transactions page `[1,2]` / `{"transactions":[],"continuation_key":5}` / `{"continuation_key":null}`; balances body `{"other":1}` | "shape" / "shape" / ok, `pages` has 1 body (parsing it later gives "shape"); balances ok (parsing it later gives "shape") |

Account details (T070; source fields and X44, X45 from T072). `BBAN-1` stands for
`{"identification":"SYNTH0005678","scheme_name":"BBAN"}`. A source that a row does not mention is absent:

| # | Input: an account with uid `"uid-synth-1"` and currency `"NOK"` | Expected |
|---|---|---|
| X41 details | `"details":" Example  Account "`, `"product":"Example Product"`, `"name":"HOLDER-SYNTH"`, `"account_id":{"iban":"SYNTH 0000 1234","other":BBAN-1}`, `"identification_hash":"match-synth-1"` | name `"Example  Account"`, numberEnd `"1234"`, matchKey `"match-synth-1"` |
| X42 unsafe text | `details` `"A\u001b[2JB\u202eC"` / 50 times `"x"` / `"\u0007 "` | name `"A[2JBC"` / 40 times `"x"` / null |
| X43 not usable | `account_id.iban` `"SYN1234"` (7 characters) / `"SYNTH-0001234"` (a `-`) / 12345678 (a number); `identification_hash` `""` / 513 times `"h"` / absent with `"identification_hashes":["match-synth-2"]` | numberEnd null in each case; matchKey null in each case |
| X44 name fallback | `"details":"\u0007 "`, `"product":" Example Product "` / `"details":7`, `"product":"Example Product"` / only `"name":"HOLDER-SYNTH"` | name `"Example Product"` / `"Example Product"` / null |
| X45 number fallback | `account_id` `{"other":BBAN-1}` / `{"iban":"SYN1234","other":BBAN-1}` / `{"other":{"identification":"SYNTH0005678","scheme_name":"SYN_OTHER"}}` / the same without `scheme_name` / `{"other":"SYNTH0005678"}` / `"SYNTH0005678"` / null with `"all_account_ids":[BBAN-1]` | numberEnd `"5678"` / `"5678"` / null / null / null / null / null |

## Config options

New instance-config fields; a follow-up config task adds them to the `src/config` schema (as T010 did
for ingest). Owner values live in the private instance config; the values below are synthetic.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `banks[].aspsp.name` | non-empty string | required when `adapter` is `enable-banking`, else forbidden | The bank's name as the aggregator lists it, used to start consent | `"Example Bank"` |
| `banks[].aspsp.country` | ISO 3166-1 alpha-2 | same as above | The bank's country at the aggregator | `"NO"` |
| `profiles.<id>.balance_type` | non-empty string | absent; required by `checkBank` on this route | Balance type code to report as the account balance | `"ITAV"` |
| `adapters.enable_banking.redirect_url` | https URL | required if any bank uses the route | Where the bank sends the person back after consent; registered with the aggregator app | `"https://app.example/consent/callback"` |
| `adapters.enable_banking.max_retries` | integer ≥ 0 | required | Retries of a GET after a network error or 5xx | `2` |
| `adapters.enable_banking.retry_backoff_ms` | integer ≥ 0 | required | Wait before each retry | `1000` |
| `adapters.enable_banking.max_pages` | integer ≥ 1 | required | Most transaction pages fetched per account per call | `50` |
| `adapters.enable_banking.request_timeout_ms` | integer ≥ 1 | required | Timeout for one HTTP request | `10000` |
| `banks[].credentials_ref` (existing) | SecretRef | required | Names the secret the composition root uses to build the `Signer` on the production machine: one text file with the application id on the first line, then the private key as PEM (§Signer and HTTP client, T070) | `"secret:enable-banking-app"` |

Options that come from facts, not config: `baseUrl`, `jwtIssuer`, `jwtAudience`, `jwtLifetimeSeconds`,
`rateLimitedCodes`, `consentExpiredCodes` (facts `enable_banking.api.*`), and the PSD2 maximum for
`consentValidUntil` (fact `psd2.consent.max_days`).

## Out of scope

- The consent UI: opening the URL, the redirect, making and keeping `state`, linking uids to configured accounts
  (`src/consent-command/SPEC.md`, T070).
- Storing sessions, links and raw responses (store), and choosing `rawRef`.
- The fetch schedule, window choice, overlap and first-fetch depth, and counting fetches against the daily limit (ingest schedule).
- Resolving `credentials_ref` (the composition root; `createSigner` takes the resolved text, T070).
- Building `EbOptions` from facts and config (`aggregatorOptions` in `src/consent-command/SPEC.md`, T070).
- Requests with the person present (PSU headers) to get past background limits; every fetch here is a background fetch.
- Accounts in a currency other than NOK, and currency conversion.
- A smoke test against the aggregator's Mock ASPSP (a later, opt-in task; never in CI).
- Account details beyond those of `SessionAccount` (T070), and card or loan endpoints.
- Payment initiation of any kind.
- `GET /aspsps` and reading a bank's `maximum_consent_validity` (T021 decision). The per-bank maximum
  is read by hand and set as the profile's `consent_days`; `consentValidUntil` checks only the PSD2
  maximum (fact `enable_banking.consent_length_per_bank` [V]).
- The `strategy` and `transaction_status` query parameters (for example a longer first fetch).
- A `psu_type` other than `"personal"`.

## Open questions

- Settled in T072: the fields that hold an account's name, its number and the id that stays the same are [V] (fact
  `enable_banking.api.session_account_fields`, checked 2026-12-24); §Consent has the paths.
- How often banks fill `details`, `product`, `iban` or a `BBAN` [?]: the API marks them all as optional [V]. An account
  without them is shown as `no name` or `no number` in the consent command, and can still be linked.
- Which status and error code `DELETE /sessions/{id}` gives for a session that has already ended or does not exist [?].
  Four error codes exist for such sessions, and only `EXPIRED_SESSION` has a documented status, 401 [V] (fact
  `enable_banking.api.session_end_effect`). Only the codes in `consentExpiredCodes` count as ended (T070).
- Whether `fetch` returns a 3xx answer with its real status under `redirect: "manual"` in Node.js [L]. A46 checks it with a
  server on localhost (T070).
- The API facts `enable_banking.api.base_url`, `jwt_claims`, `auth_flow`, `transactions_endpoint`,
  `amount_format`, `balances` and `error_responses` are [V] (checked 2026-12-12). The fixtures follow
  those shapes. Details these facts leave open are listed below.
- Whether an `amount` can carry a minus sign [?] (fact `enable_banking.api.amount_format` says it is
  not stated). Transactions with an indicator are safe either way (`|a|`). A balance keeps the sign as
  delivered, so an overdrawn or used-credit balance is negative only if the API signs it.
- Which HTTP status the session errors (`EXPIRED_SESSION`, `CLOSED_SESSION`, `REVOKED_SESSION`) come
  with [?]. Any 4xx with a code in `consentExpiredCodes` is handled, so the adapter does not depend on it.
- Whether `GET /sessions/{id}` carries the end date at `access.valid_until`, as `POST /sessions` does [L].
- The API recommends waiting about 6 hours after a bank's rate limit before fetching in the background
  again [V] (fact `enable_banking.api.error_responses`). That belongs to the ingest schedule, not here.
- What counts against the daily background limit: a request, a page, an endpoint or an account [?]
  (fact `enable_banking.access_limit_unit`). One account fetch here is at least two requests.
- Whether `date_from`/`date_to` filter by booking or value date, and whether pending items ignore the
  range [?] (facts `enable_banking.api.transactions_endpoint`, `enable_banking.pending_date_range`).
  This decides whether `FetchBatch.window` really covers every booked item of each day.
- Whether every bank fills `credit_debit_indicator` in practice [L: the API marks it required]. If
  not, `amount_sign` decides the sign (fact `enable_banking.api.amount_format`).
- Consent length per bank: set per bank and read from `GET /aspsps`; most allow 180 days, some fewer
  [V] (fact `enable_banking.consent_length_per_bank`, checked 2026-12-13). Per-bank values go in
  profiles. Sessions may end before `valid_until` [V]; `sessionStatus` shows that.
- Mock ASPSP exists [V] but needs an account, and is not used in tests or CI (decided at the T005 interview).
- Which transaction fields are stable enough for dedup per bank [?]. Fields vary by bank [V]; per-bank
  choices are profile settings in the instance config.
- Whether a status other than BOOK or PDNG (for example a cancelled item) should affect a stored pending record [?]. Today such items are skipped and reported.
- Settled in T023: `FetchedTransaction`, `FetchBatch`, `AccountBalance` and `IsoDate` are defined in
  `src/core/SPEC.md` §Adapter output types; this module, ingest and config re-export them.
- Settled in T023 (owner decision): statuses outside 2xx, 4xx and 5xx stay `client-error` (§Errors step
  7). Whether the API ever sends a 1xx or 3xx to these endpoints is still [U]; it does not change the
  mapping.
- The nested source paths in the §Parsing › Fields table (`creditor.name`, the account objects'
  `iban`/`other.identification`, `balance_after_transaction.amount`, `exchange_rate.*`) are [U]: they
  follow the API's transaction schema as read in T021 and are not yet confirmed by a checked fact.
