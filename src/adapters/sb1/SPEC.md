# Adapter: SpareBank 1 Personlig klient: specification

T133 specifies the first part: login, tokens and HTTP client (LT1 to LT12). Nothing is built yet; T135 builds it. The second part, fetching and parsing, is
only a draft at the end of this file (§ Draft: fetching and parsing). It has no acceptance criteria, and nothing is built from it before a follow-up spec
task has completed it and it is approved.

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Reads accounts, balances and transactions through SpareBank 1's Personlig klient API, the second access route of ADR 0003. The user of the app
logs in with OAuth and BankID in their own browser; the adapter then uses access tokens (fact `sb1.personal_client.access_token_lifetime` [V]) and
refresh tokens (fact `sb1.personal_client.refresh_token_lifetime` [V]). Read-only.

## Public API (TypeScript signatures)

All exports go through `src/adapters/sb1/index.ts`. A name is exported only once it is built.

<a id="adapter-interface"></a>

### Adapter interface

The adapter gets the same three parts as `src/adapters/enable-banking/SPEC.md`: setup checks (pure), calls, and parsing (pure). This SPEC has so far:

- **Setup check** (pure): `createClient` reads the client id and secret from the text of a secret.
- **I/O**: `Sb1Login` makes the address for the login, and gets and refreshes tokens. `createHttpClient` is the HTTP client for it.

Reading accounts, balances and transactions gets an object of its own in the second part, which never gets the client secret or a refresh token.

Everything from outside is injected: HTTP client, clock, log. Addresses, codes and lifetimes come from facts, through options (§ Options and facts). The
adapter imports only `core` and `config`, stores nothing and keeps no state between calls. Tokens go in and out as values.

The types of requests, transport errors and log entries are those of the whole adapter, so that the second part does not have to change them. In this part
`method` is always "POST", `op` is "exchange-code" or "refresh-tokens", and `attempt` and `attempts` are always 1.

```ts
export type Sb1Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

/** The error codes of RFC 6749 § 5.2; the only text from an answer that an error of a login can hold. */
export type OAuthErrorCode =
  | "invalid_request" | "invalid_client" | "invalid_grant" | "unauthorized_client" | "unsupported_grant_type" | "invalid_scope";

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
) => Promise<{ readonly ok: true; readonly response: HttpResponse } | { readonly ok: false; readonly failure: "network" | "timeout" }>;

/** The largest body that `createHttpClient` reads, in bytes: 16_777_216 (a technical limit). */
export const MAX_RESPONSE_BYTES: number;

/** An `HttpClient` on a `fetch` function, which the entry file passes in. */
export function createHttpClient(send: typeof globalThis.fetch): HttpClient;

/** The client id and secret, behind functions so that printing the object shows neither. */
export type Sb1Client = { readonly clientId: () => string; readonly clientSecret: () => string };

/** Reads the text of a bank's `credentials_ref` secret. The error carries nothing else. */
export function createClient(credentials: string): Sb1Result<Sb1Client, { readonly kind: "invalid-credentials" }>;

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
  refreshTokens(req: { readonly refreshToken: string; readonly refreshTokenUntil: Date }): Promise<Sb1Result<TokenGrant, Sb1LoginError>>;
};

/** Throws `RangeError` for options that are not usable (§ Options and facts). */
export function createSb1Login(
  deps: {
    readonly http: HttpClient;
    readonly client: Sb1Client;
    readonly now: () => Date;
    readonly log?: (entry: Sb1LogEntry) => void;
  },
  options: Sb1LoginOptions,
): Sb1Login;
```

<a id="login"></a>

### Login and tokens

The login is the authorization code flow of OAuth 2.0. The parameter and field names below are those of RFC 6749 [L: not read again for this section].
The developer portal shows the same names [L] (facts `sb1.personal_client.api.login_request` and `sb1.personal_client.api.token_answer`), and one more: a field
`state` in the exchange. This adapter does not send it (§ Open questions).

**Address.** `loginUrl` gives `authorizeUrl`, `?`, and these parameters in this order, in the form encoding of `URLSearchParams`: `response_type=code`,
`client_id`, `redirect_uri`, `state`, then `scope` when it is not null, then the bank parameter when there is one. The caller makes `state` from random
bytes, keeps it in memory, prints the address and reads the redirect back (T134). The address holds the client id and the state, so it is shown to the
user and never logged.

**Exchange.** `exchangeCode` compares `state` with `expectedState` in constant time. When they differ, or `expectedState` is empty, it gives
`state-mismatch`; after that check an empty `code` gives `code-refused`. Neither sends a request. Otherwise it sends one `POST` to `tokenUrl`:

- The body is form text with, in this order: `grant_type=authorization_code`, `code`, `redirect_uri`, and with `clientAuthentication` "body" also
  `client_id` and `client_secret`.
- The headers are `content-type: application/x-www-form-urlencoded`, `accept: application/json`, and with "basic" also `authorization: Basic` with the
  base64 of id, `:` and secret, where id and secret are each form-encoded first (RFC 6749 § 2.3.1 [L]). With "basic" neither is in the body.

**Refresh.** `refreshTokens` sends the same request with `grant_type=refresh_token` and `refresh_token` in place of the code and the redirect address. It
is sent also when `refreshTokenUntil` has passed: that end is only the latest one that is certain, and the caller decides whether to try.

**Token answer.** A body that is not JSON gives `invalid-response` "json". These rules then apply, and what fails them gives "shape":

- The body is an object. `access_token` is a usable token: 1 to 8192 characters from `!` to `~` (no white space, no control character).
- `token_type` is absent, null, or `bearer` in any mix of capitals.
- `refresh_token` is absent, null, `""` or a usable token. The first three mean that the answer has none. In the answer to an exchange that gives
  "shape", because the access would end with the first access token.
- A number of seconds is a JSON number whose value is an integer ≥ 0 (`240.0` is one, `240.5` is not), else it counts as absent. A very large one, such as
  `1e300`, is only later than the end from the facts, so it changes nothing. It never makes an answer invalid, because a refused answer to a refresh can
  lose the new refresh token.

**When a token ends.** `t` is `now()`, read once, directly before the request.

- `accessTokenUntil` is `t` + `accessTokenMinutes`, or `t` + `expires_in` seconds when that is earlier.
- `refreshTokenUntil` after an exchange is `t` + `refreshTokenDays` days of 24 hours. After a refresh it is the end that the caller passed in; only when
  the answer has a refresh token other than the one sent and `refreshRollsForward` is true is it `t` + `refreshTokenDays`. In all these cases, when
  `refreshEndField` names a field with a number of seconds, `t` + that number is used if it is earlier.
- So while it is unknown whether a refresh gives a new period [?] (fact `sb1.personal_client.refresh_rolls_forward`), the end is counted from the last
  login, and a warning comes too early rather than too late.

**Which refresh token to use.** When the answer has a refresh token that differs from the one sent, that one is returned with `saveFirst: true`: the old
one may no longer work [?], so the new one is saved before the access token is used. When the answer has none, or the same one, the token that was sent
is returned with `saveFirst: false`. After an exchange `saveFirst` is always true.

**After a failed refresh** the caller needs to know whether the refresh token that it holds still works:

| Error | The refresh token that was sent |
|---|---|
| `consent-expired` | does not work; a new login is needed |
| `rate-limited`, `client-error` with a status from 400 to 499 | was not used [L]; keep it |
| `network`, `server-error`, `invalid-response`, `client-error` with another status | unknown [?]: the bank may have replaced it, and the answer is lost. Keep it and try it again later; only `consent-expired` then means a new login |

#### Client id and secret

`createClient` takes the text of the secret that `banks[].credentials_ref` names (`src/secret-refs` `text`). It has two lines: the client id, then the
client secret.

- A line ends with `\n`; a `\r` before it is dropped. One line break at the end is allowed.
- Both are 1 to 1024 characters from `!` to `~`. Anything else, also a third line, gives `invalid-credentials`.
- No error or message holds a part of the text. `JSON.stringify` and `util.inspect` of the result show neither value.

#### HTTP client

Adapters never import each other, so this module has its own `createHttpClient`, with the rules and the limit of
`src/adapters/enable-banking/SPEC.md` § Signer and HTTP client:

- It calls `send` once per request with the method, headers and body, `redirect: "manual"`, and an abort signal that covers the whole answer after
  `timeoutMs`.
- It never rejects. The time limit gives `timeout`. Every other failure gives `network`, also a body above `MAX_RESPONSE_BYTES`, counted as `send`
  delivers it; no more of it is then read.
- Any status is a response, 3xx included. Header names are in lower case, and the body is decoded as UTF-8.
- The consent command passes in the client of the other adapter for both routes (T134), so it does not use this one. This one is for an entry file that
  uses only this route.

#### Errors and retries

Each answer to a request to `tokenUrl` is mapped in this order:

1. A transport failure gives `network`.
2. 2xx: the body is read by the rules of **Token answer** in § Login and tokens.
3. 429 gives `rate-limited`. `retryAfterSeconds` is the `retry-after` header when it is digits only and a safe integer, else null.
4. Another 4xx whose JSON body has an `error` in `grantRefusedCodes` gives `code-refused` for an exchange and `consent-expired` for a refresh.
5. 5xx gives `server-error`.
6. Every other status gives `client-error`. Its `code` is the `error` of the JSON body when that is one of `OAuthErrorCode`, else null.

- A `POST` is never sent twice: a code can be used once, and a refresh may have replaced the token. `attempts` is then 1.
- No redirect is followed, so no token is sent to an address that an answer names.
- The API documents 429 and, for an account key that it does not know, 404 [L]. For the token address it says only that errors are often a generic message,
  so a refused code or refresh token can also come without a code and then gives `client-error` (fact `sb1.personal_client.api.error_responses`). For all
  other statuses the general meaning in HTTP is used [U].

<a id="options-and-facts"></a>

### Options and facts

The composition root reads facts and config and builds the options; the adapter never reads a fact. A fact with the value "unknown" or not in its form
refuses the options with the id of the fact, as `aggregatorOptions` does in `src/consent-command/SPEC.md`, unless the table says otherwise. So while a needed
fact is unknown, no login can start. The ids below start with `sb1.personal_client.`; the value and label of each are in `data/facts.json` (read from the
developer portal on 2026-12-29). The facts that only the second part needs are in the draft.

| Fact | Option or rule | Form | While it is unknown | Criteria that need it |
|---|---|---|---|---|
| `api.authorize_url`, `api.token_url` | `authorizeUrl`, `tokenUrl` | an address as below | no login | none; first use |
| `api.client_authentication` | `clientAuthentication` | `body` or `basic` | no login | none; first use |
| `api.login_scope` | `scope` | `none`, or the read-only scope | no login | none; first use |
| `api.bank_parameter` | `bankParameter` | `none`, or the name; the value is `banks[].bank_key` | no login | none; first use |
| `api.grant_refused_codes` | `grantRefusedCodes` | codes with one space between them | no login | none; first use |
| `api.login_request`, `api.token_answer` | § Login and tokens | description | the names of RFC 6749 | LT1 to LT6 only if the names differ; first use |
| `access_token_lifetime` [V], `refresh_token_lifetime` [V] | `accessTokenMinutes`, `refreshTokenDays` | minutes, days | no login | none |
| `refresh_rolls_forward` [?] | `refreshRollsForward` | true only for `yes` | false; no refusal | none |
| `api.refresh_end_field` | `refreshEndField` | `none`, or the name | null; no refusal | none |
| `api.error_responses` | § Errors and retries | description | the general meaning of the statuses | none; first use |

- **No checked fact is needed to build this part**: its tests use invented options. First use waits for the facts in the rows marked "first use".
- **Address**: `https:`, no user name or password, no `?` or `#` anywhere in the text, and equal to its `URL.href`. The text itself is checked, because `URL`
  gives an empty `search` and `hash` for an address that ends with `?` or `#` [L: tried on Node.js 26.13.1 on 2026-12-28].
- `createSb1Login` throws a `RangeError` with a fixed text when an address does not have its form, or a lifetime is not an integer ≥ 1. So the client secret
  and a token are never sent without encryption, also after a mistake in a caller.

<a id="read-only"></a>

**Read-only.** The closed list of requests of this part is: `POST` to `tokenUrl`. The second part adds only `GET` requests, by three templates (draft). The API
documents a transfer endpoint [V] (fact `sb1.personal_client.documented_apis`); no option, type or function of this module names it. Whether a token itself can
be limited to reading depends on the scope [?] (fact `sb1.personal_client.api.login_scope`); while that fact is unknown, no login can start. The developer
portal names no scope and says that the tokens can be used to transfer money, so "read-only" is a property of this adapter and not of the token.

## Acceptance criteria

Tests use a stand-in for the HTTP client that records requests, a fake clock, and invented tokens, codes and ids. No test sends a request outside the machine.

- [ ] LT1 **Address.** `loginUrl` gives exactly the texts of L1 and L2. A redirect address and a state with `&`, `=`, `#`, a space and `å` come back unchanged
      from the query of the result. No request is sent.
- [ ] LT2 **Exchange.** `exchangeCode` gives `state-mismatch` for another state and for an empty `expectedState` (also when `state` is empty), and
      `code-refused` for an empty code, each without a request. Else it sends exactly one `POST` to `tokenUrl` with the body and headers of L3, for "body" and
      for "basic", and with `timeoutMs` equal to `requestTimeoutMs`.
- [ ] LT3 **Refresh.** `refreshTokens` sends exactly one `POST` to `tokenUrl` with the body and headers of L4, for "body" and "basic", also when
      `refreshTokenUntil` is before `now()`.
- [ ] LT4 **Token answer.** Each unusable answer of L9 gives the named `invalid-response`, for an exchange and, except for the last one, for a refresh. The
      usable ones of L10 give a `TokenGrant`.
- [ ] LT5 **Ends.** `accessTokenUntil` and `refreshTokenUntil` are those of L5 to L8, counted from the `now()` before the request, also when the clock moves on
      while the request is open.
- [ ] LT6 **New or same refresh token.** An answer to a refresh with another refresh token gives that one with `saveFirst: true`. One without a refresh token
      (absent, null, `""`), or with the one that was sent, gives the one that was sent with `saveFirst: false`. After an exchange `saveFirst` is true.
- [ ] LT7 **Errors of a POST.** Each answer of L11 gives the named error for an exchange and for a refresh. `client-error` has a `code` only when the body's
      `error` is one of `OAuthErrorCode`; any other text gives null.
- [ ] LT8 **No second POST.** After a transport failure, a time-out, a 429, a 4xx, a 5xx, a 302 and an unusable answer, exactly one request was sent, and
      `attempts`, where the error has it, is 1.
- [ ] LT9 **Client.** `createClient` accepts and refuses the texts of L12. No error, and no `JSON.stringify` or `util.inspect` (with `showHidden` and unlimited
      depth) of a result, holds the id, the secret or another part of the text.
- [ ] LT10 **HTTP client.** `createHttpClient` passes method, address, headers and body on unchanged. A 302 is returned as a response, also from a localhost
      server through the real `fetch`, and its target gets no request. A rejecting `send`, a body that fails halfway and a body of `MAX_RESPONSE_BYTES` + 1
      bytes give `network`; one of exactly `MAX_RESPONSE_BYTES` is a response. An answer or a body that does not come within `timeoutMs` gives `timeout`. It
      never rejects.
- [ ] LT11 **Secrecy.** With markers as client id, client secret, code, state, both tokens, and in every field and header of an answer, no error holds a
      marker, and each log entry has exactly the four keys of `Sb1LogEntry` and holds none. There is one entry per request. The result of `loginUrl` does not
      hold the client secret.
- [ ] LT12 **Wiring.** `createSb1Login` throws a `RangeError` whose text holds none of the options for an `authorizeUrl` or `tokenUrl` with `http:`, a user
      name, a password, a query, a fragment, only a `?` or `#` at its end, or a host in capitals, and for a lifetime of 0, −1 or 1.5. An invalid
      `Date` as `refreshTokenUntil` makes `refreshTokens` reject with a `RangeError` without a request. The module imports only `core`, `config`, its own
      files and `node:` built-ins, never `node:fs`, and does not use the global `fetch`. `index.ts` exports the names of the code block in § Adapter
      interface and no other. Every fixture carries `"_synthetic": true`.

## Invariants

- Read-only: never calls a transfer or payment endpoint, even though one is documented [V]. The only request is a `POST` to `tokenUrl`.
- Never sees BankID credentials; the browser login is done by the user of the app.
- Tokens, codes, states, the client id and secret and answers are never logged and never in an error, except an error code of the closed list
  `OAuthErrorCode`. Nothing is stored by this module.
- For any answers, at most one request is sent per call of `exchangeCode` and `refreshTokens`.
- For any answer to a refresh with `refreshRollsForward` false, `refreshTokenUntil` is never later than the one passed in. With any options it is never later
  than the later of that one and `t` + `refreshTokenDays`. `accessTokenUntil` is never later than `t` + `accessTokenMinutes`.
- For any successful refresh: `saveFirst` is true exactly when `refreshToken` differs from the one passed in.
- No rate, limit or tax literal in code; values are read from data/ by fact id, through options. No bank name and no bank-specific branch in code (ADR 0003).

## Synthetic examples

Every value is invented, and every fixture carries `"_synthetic": true`. Shared setup: `authorizeUrl` `https://login.example/authorize`, `tokenUrl`
`https://login.example/token`, client id `synthetic-client`, client secret `SECRET-SYNTH`, `clientAuthentication` "body", `scope` null, `bankParameter` null,
`accessTokenMinutes` 5, `refreshTokenDays` 20 (not the values of the facts), `refreshRollsForward` false, `refreshEndField` null, `grantRefusedCodes`
`["invalid_grant"]`. The redirect address is `https://app.example/cb`. A login is at `2026-03-01T10:00:00Z`, and a refresh at `2026-03-11T10:00:00Z` with `RT-1`
and its end `2026-03-21T10:00:00Z`.

`GOOD` is `{"access_token":"AT-1","token_type":"Bearer","expires_in":240,"refresh_token":"RT-2"}`.

| # | Input | Expected |
|---|---|---|
| L1 address | state `s-1` | `https://login.example/authorize?response_type=code&client_id=synthetic-client&redirect_uri=https%3A%2F%2Fapp.example%2Fcb&state=s-1` |
| L2 scope and bank | as L1, `scope` `syn.read`, `bankParameter` `{name: "syn_bank", value: "bank-x"}` | the text of L1 followed by `&scope=syn.read&syn_bank=bank-x` |
| L3 exchange | code `CODE-1`; "body" / "basic" / "basic" with the id `c:1` and the secret `s+/2` | body `grant_type=authorization_code&code=CODE-1&redirect_uri=https%3A%2F%2Fapp.example%2Fcb`, followed by `&client_id=synthetic-client&client_secret=SECRET-SYNTH` / by nothing, and `authorization` is `Basic` and the base64 of `synthetic-client:SECRET-SYNTH` / the same with the base64 of `c%3A1:s%2B%2F2` |
| L4 refresh | `RT-1`; "body" / "basic" | body `grant_type=refresh_token&refresh_token=RT-1`, then as L3 |
| L5 end of an access token | login; `expires_in` 240 / 900 / absent / `"240"` / 0 / −1 / 240.0 / 240.5 / 1e300 | `10:04:00Z` / `10:05:00Z` / `10:05:00Z` / `10:05:00Z` / `10:00:00Z` / `10:05:00Z` / `10:04:00Z` / `10:05:00Z` / `10:05:00Z`, all on 2026-03-01 |
| L6 end after a login | `GOOD`; without `refreshEndField` / with `syn_end` and `"syn_end": 864000` / the same with 2592000 | `2026-03-21T10:00:00Z` / `2026-03-11T10:00:00Z` / `2026-03-21T10:00:00Z` |
| L7 end after a refresh, new token | `GOOD`; `refreshRollsForward` false / true | `2026-03-21T10:00:00Z` / `2026-03-31T10:00:00Z`; both `RT-2`, `saveFirst` true |
| L8 end after a refresh, other cases | `refreshRollsForward` true and no `refresh_token` / false, `RT-2`, `syn_end` 86400 / false, `RT-2`, `syn_end` 2592000 / true, `RT-2`, `syn_end` 2592000 | `2026-03-21T10:00:00Z` with `RT-1` / `2026-03-12T10:00:00Z` / `2026-03-21T10:00:00Z` / `2026-03-31T10:00:00Z` |
| L9 unusable | `<html>` / `[]` / `GOOD` without `access_token` / with `"access_token":"A T"` / `"access_token":7` / `"token_type":"mac"` / `"refresh_token":7` / `"refresh_token":"R\nT"` / for an exchange only: without `refresh_token` | "json" / "shape" for all others |
| L10 usable | `GOOD` with `"token_type":"bearer"` / without `token_type` / with `"expires_in":"soon"` / with an unknown extra field | a `TokenGrant` with `AT-1` and `RT-2` |
| L11 errors | 400 `{"error":"invalid_grant"}` / 401 `{"error":"invalid_client"}` / 400 `{"error":"SYN-TEXT"}` / 400 `no json` / 429 with `retry-after: 60` / 429 with `retry-after: soon` / 503 / 302 / no answer in time | exchange `code-refused`, refresh `consent-expired` / `client-error` 401 `invalid_client` / `client-error` 400 null / `client-error` 400 null / `rate-limited` 60 / `rate-limited` null / `server-error` 503, attempts 1 / `client-error` 302 null / `network` "timeout", attempts 1 |
| L12 credentials | `synthetic-client\nSECRET-SYNTH`, also with `\r\n` and with a line break at the end / empty / only one line / three lines / an empty first line / a space in the id / `å` in the secret / a secret of 1025 characters | ok / `invalid-credentials` for all others |

## Config options

A follow-up config task adds these to the `src/config` schema. Owner values live in the private instance config; the values below are synthetic. The limits are
technical and not the bank's. The login uses `redirect_url`, `request_timeout_ms`, `bank_key` and `credentials_ref`; the others are for the second part.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `adapters.sb1` | object with the five fields below | absent | Settings of this route. Optional, so that an existing config stays valid; a command that needs it refuses the bank without it | the five examples below |
| `adapters.sb1.redirect_url` | URL by the rule of `adapters.enable_banking.redirect_url` | required in `adapters.sb1` | Where the bank sends the user back after the login; the same text as registered with the bank | `"https://app.example/consent/callback"` |
| `adapters.sb1.max_retries` | integer 0 to 10 | required in `adapters.sb1` | How often a `GET` is sent again after a network error or 5xx | `2` |
| `adapters.sb1.retry_backoff_ms` | integer 0 to 60000 | required in `adapters.sb1` | Wait before each of them | `1000` |
| `adapters.sb1.max_pages` | integer 1 to 1000 | required in `adapters.sb1` | Most transaction pages per account and fetch | `50` |
| `adapters.sb1.request_timeout_ms` | integer 1 to 600000 | required in `adapters.sb1` | Time limit of one request | `10000` |
| `banks[].bank_key` | text `^[A-Za-z0-9._-]{1,64}$`; refused for another adapter than `sb1` | absent | Names the bank within the group at the login. When the fact `sb1.personal_client.api.bank_parameter` names a parameter, a bank without it is refused at the login; when the fact is `none`, it is not sent | `"bank-x"` |
| `banks[].credentials_ref` (existing) | SecretRef | required | Names the secret with the client id and the client secret, one on each line (§ Client id and secret) | `"secret:bank-a"` |
| `banks[].profile` (existing) | id or null | required | null gives the default profile of this route, which the second part settles (draft, § Profiles) | `null` |

**What that config task changes.** T135 changes nothing in `src/config`. The config task does, and one approved test becomes wrong with it. Its spec and tests phases
change these places in `src/config`:

| Place | Now | With the new fields |
|---|---|---|
| Criterion E12 of `SPEC.md` and its approved test "AdaptersConfig has exactly one optional readonly field, enable_banking: EnableBankingConfig" in `config.enable-banking-types.test.ts` | the test asks for a type equal to `{ readonly enable_banking?: EnableBankingConfig }` | **fails** as soon as the type has `sb1`. The tests phase changes the name and the type of this test: two optional readonly fields, `enable_banking` and `sb1` |
| `AdaptersConfig` in § Public API of `SPEC.md` | only `enable_banking` | also an optional `sb1`, with a type of its own that `index.ts` exports |
| `BankConfig` in § Public API of `SPEC.md` | no `bank_key` | an optional `bank_key`. The tests of E12 check single fields of this type, so they stay right |
| § Validation rules of `SPEC.md`, Enable Banking options: "Its only key is `enable_banking`" | one key | two optional keys, and the rules of the table above |
| § Config options and § Out of scope of `SPEC.md` ("Settings for the `sb1` route under `adapters`") | no `sb1` fields; named as left out | the new rows; the line leaves § Out of scope |
| The case `adapters.sb1` in the list of unknown keys of E3, in `config.enable-banking.test.ts` | the value 1 gives `invalid-schema` at `adapters.sb1` | the result stays the same, because 1 is not an object, but the key is no longer unknown: the tests phase moves the case to the tests of the new fields |
| The generator in `config.enable-banking.properties.test.ts` with `{ sb1: {} }` | `invalid-schema` | stays right: the five fields are missing |

`config/example.json` and `fixtures/config/valid.json` stay valid as they are, because both new fields are optional, also for their bank with the adapter `sb1`.

## Out of scope

Follow-up tasks, in the order in which they must be built:

- Specified in T134 (`src/consent-command/SPEC.md` § Login on the SB1 route): the command, `state`, the pasted redirect, linking, where tokens are stored, the
  order of a refresh, and the function that builds `Sb1LoginOptions`. Its code comes in three tasks, and § Out of scope there says where they stand between the
  tasks below. For linking, `Sb1Account` in the draft shows what is planned; code that links accounts waits until fetching is built.
- Follow-up task: SB1 adapter: login, tokens and HTTP client (T135). LT1 to LT12.
- Follow-up task: Config: settings of the SB1 route. § Config options, with the approved test of E12 in `src/config` that it changes.
- Follow-up task: SB1 adapter: fetching and parsing (spec). It completes § Draft: fetching and parsing after the facts named there are checked: the real names
  replace `‹name›`, the open rules are settled, and it gets acceptance criteria, at most 12 for each task that builds it.
- Follow-up task: SB1 adapter: fetching and parsing. The code of that part.
- Follow-up task: Ingest: route for the SB1 adapter. `BankRoute` on `Sb1Reader`, what it does after `access-refused`, and how often it may fetch.
- Follow-up task: Import command: banks on the SB1 route. Until then their accounts are `no-route`. That task
  makes approved results wrong, and its spec and tests phases change them: § Accounts without a route, IC3, IE3 and N7 of `src/import-command/SPEC.md`, and the
  tests in that module that expect `no-route` for a bank with the adapter `sb1`.
- Follow-up task: Balance check for accounts on the SB1 route. Which balance and which sign its profile names, and the default.
- Follow-up task: Runbook for the SB1 personal client. It completes `docs/runbooks/sb1-personal-client.md`, with the form of the secret and the checks by hand.

Not planned here:

- Payments and transfers of any kind; loans, and cards that the API does not document.
- Ending the access at the bank. If the API has a request for it [?] (fact `sb1.personal_client.api.revocation`), T134 says whether the adapter gets it, as a
  change to the closed list under **Read-only**. Until then the user ends the access at the bank by hand.
- PKCE (RFC 7636): whether the API takes it is [?] (fact `sb1.personal_client.api.login_request`). `state` and the client secret protect the exchange until then.
- A test against the real API. No test environment is known [?] (fact `sb1.personal_client.sandbox`), so all tests use invented answers.

## Open questions

- Most facts `sb1.personal_client.api.*` were read from the developer portal on 2026-12-29 (`docs/facts-log.md`). Of those that the login needs only
  `login_scope` is still [?]: the owner decided to keep it unknown while no source names a scope that only reads, so no login can start.
- Whether the exchange needs the field `state` [?]. The developer portal has it in its example, RFC 6749 does not have it, and a third-party client works
  without it [U]. If the first login by hand is refused, this is the first thing to look at. Sending it changes approved results (LT2, L3), so it is a task of its own.
- Whether a refresh gives a new period [?], and whether the old refresh token still works after a lost answer [?]. A refresh does give a new refresh token [L].
  The rules above hold in both cases.
- The open questions of the second part are at the end of the draft.

<a id="draft-fetching-and-parsing"></a>

## Draft: fetching and parsing

**Not approved with T133.** This is the design of the second part so far, kept for the follow-up spec task (§ Out of scope). Nothing is built from it: it has no
acceptance criteria, most of it depends on facts that are still [?], and every rule in it can still change.

`Sb1Reader` fetches raw answers and never parses transactions, so that the caller can store an answer first. `parseTransactions` and `parseBalance` turn stored
raw answers into the shared types of `src/core/SPEC.md` § Adapter output types. `checkBank` gives the profile of a bank.

### Types of the second part

```ts
import type { AccountBalance, FetchBatch, FetchedTransaction, IsoDate } from "../../core/index.js";
import type { BankConfig, BankProfile } from "../../config/index.js";

/** Re-exported unchanged from core. */
export type { AccountBalance, FetchBatch, FetchedTransaction } from "../../core/index.js";

export type Sb1ReadError =
  | Sb1TransportError
  /** The bank did not take the access token. The caller refreshes; a new login is needed only when that gives `consent-expired`. */
  | { readonly kind: "access-refused" }
  | { readonly kind: "invalid-window" }
  | { readonly kind: "invalid-link" }
  | { readonly kind: "pagination-loop" }
  | { readonly kind: "pagination-limit"; readonly pages: number };

export type Sb1ParseError =
  | { readonly kind: "invalid-response"; readonly detail: "json" | "shape" }
  | { readonly kind: "unsupported-currency"; readonly currency: string }
  | { readonly kind: "invalid-amount"; readonly index: number }
  | { readonly kind: "missing-date"; readonly index: number }
  | { readonly kind: "missing-balance-type"; readonly balanceType: string };

export type Sb1SetupError =
  | { readonly kind: "wrong-adapter"; readonly bankId: string }
  | { readonly kind: "profile-not-found"; readonly bankId: string; readonly profileId: string }
  | { readonly kind: "unknown-field"; readonly profileId: string; readonly setting: string; readonly field: string }
  | { readonly kind: "unstable-field"; readonly profileId: string; readonly setting: string; readonly field: string };

/** Names of `FetchedTransaction.fields` on this route, in this order (§ Parsing). */
export const SB1_FIELDS: readonly string[];
/** Names in SB1_FIELDS that a profile may not use to recognise an item. */
export const SB1_UNSTABLE_FIELDS: readonly string[];
/** Balances that a profile can name: "booked" and "available". */
export const SB1_BALANCE_TYPES: readonly string[];

/** The bank's own profile, or this route's default for `profile: null`; or the first setup error. */
export function checkBank(
  bank: BankConfig,
  profiles: Readonly<Record<string, BankProfile>>,
  refreshTokenDays: number,
): Sb1Result<BankProfile, Sb1SetupError>;

/** One account of the list. `name`, `numberEnd` and both keys are personal data and are never logged. */
export type Sb1Account = {
  /** The id with which the account is asked for. */
  readonly accountKey: string;
  /** Three capital letters, or null. */
  readonly currency: string | null;
  /** The account's own name, never its holder's. Cleaned, at most 40 characters; null when there is none. */
  readonly name: string | null;
  /** The last 4 characters of the account number; null when there is none. The full number is never returned. */
  readonly numberEnd: string | null;
  /** An id that is the same after a new login, or null while it is not known that there is one. */
  readonly matchKey: string | null;
};

export type AccountLink = { readonly accountId: string; readonly accountKey: string };

/** Raw transaction pages of one account, in request order. */
export type RawTransactions = {
  readonly accountId: string;
  readonly window: { readonly from: IsoDate; readonly to: IsoDate };
  readonly pages: readonly string[];
};

/** The raw balance answer of one account. */
export type RawBalance = { readonly accountId: string; readonly body: string };

export type AccountFetch = {
  readonly transactions: Sb1Result<RawTransactions, Sb1ReadError>;
  readonly balance: Sb1Result<RawBalance, Sb1ReadError>;
};

export type Sb1ReaderOptions = {
  readonly baseUrl: string;
  /** Value of the `accept` header. */
  readonly accept: string;
  /** Request templates: path and query, with `{account}`, `{from}` and `{to}` where the values go. */
  readonly accountsRequest: string;
  readonly balanceRequest: string;
  readonly transactionsRequest: string;
  /** True only when it is known that an account's id stays the same after a new login. */
  readonly accountKeyStable: boolean;
  readonly maxRetries: number;
  readonly retryBackoffMs: number;
  readonly maxPages: number;
  readonly requestTimeoutMs: number;
};

export type Sb1Reader = {
  /** The accounts that the access covers. `accountsWithoutKey` counts entries that cannot be asked for. */
  listAccounts(accessToken: string): Promise<
    Sb1Result<{ readonly accounts: readonly Sb1Account[]; readonly accountsWithoutKey: number }, Sb1ReadError>
  >;
  /** All transaction pages of the window (both days included) and then the balance of one account. */
  fetchAccount(req: {
    readonly accessToken: string;
    readonly link: AccountLink;
    readonly window: { readonly from: IsoDate; readonly to: IsoDate };
  }): Promise<AccountFetch>;
};

/** Throws `RangeError` for options that are not usable (§ Facts and options of the second part). */
export function createSb1Reader(
  deps: { readonly http: HttpClient; readonly sleep: (ms: number) => Promise<void>; readonly log?: (entry: Sb1LogEntry) => void },
  options: Sb1ReaderOptions,
): Sb1Reader;

export type Sb1ParseRules = {
  /** IANA zone in which a point in time becomes a day; config `sync.timezone`. */
  readonly timeZone: string;
  /** True only when it is known that an answer lists every current pending item. */
  readonly pendingComplete: boolean;
};

/** Builds a FetchBatch from stored raw pages. `skipped` lists items that are neither booked nor pending. */
export function parseTransactions(raw: RawTransactions, rawRef: string, profile: BankProfile, rules: Sb1ParseRules): Sb1Result<
  { readonly batch: FetchBatch; readonly skipped: readonly { readonly index: number }[] },
  Sb1ParseError
>;

/** The balance that the profile's `balance_type` names; "booked" when the profile names none. */
export function parseBalance(raw: RawBalance, rawRef: string, profile: BankProfile, rules: Sb1ParseRules): Sb1Result<AccountBalance, Sb1ParseError>;
```

<a id="fetching"></a>

### Fetching

In this draft, `‹name›` stands for the name or place of something in the API's answer. Most of them are known since 2026-12-29: § What the checked facts settle
has the real names and the rules of this draft that they make wrong. The follow-up spec task works them in.

**Requests.** The reader sends only `GET`, to `baseUrl` followed by one of the three templates. `{account}`, `{from}` and `{to}` are replaced by the
account key and the days as `YYYY-MM-DD`, each encoded with `encodeURIComponent`. The headers are `accept` and `authorization: Bearer <accessToken>`. An
access token that is not usable (§ Login and tokens) gives `access-refused` without a request.

**Usable account key.** A text of 1 to 512 characters from `!` to `~`, but not `.` or `..`, which would change the path. In an answer, a JSON number counts
as its text in the body.

**`listAccounts`.** Reads ‹accounts›, a list. A body that is not JSON gives "json"; one without the list, or in which two entries have the same key, gives
"shape".

- An entry that is not an object, or whose ‹account id› is not usable, is left out and counted in `accountsWithoutKey`.
- `currency` is ‹account currency› when it matches `^[A-Z]{3}$`, else null.
- `name` is ‹account name›: characters of the Unicode categories C, Zl and Zp are removed, the rest is trimmed and cut to 40 code points. Empty gives null.
  The name of the account's holder is never read.
- `numberEnd` is the last 4 characters of ‹account number›, after white space and dots are removed, when the rest is 8 to 64 characters from
  `[A-Za-z0-9]`; else null.
- `matchKey` equals `accountKey` when `accountKeyStable` is true, else null. The user then confirms each link again after a new login (T134).

**`fetchAccount`.** The checks come first, and each gives its error for both parts without a request: the access token, then `window.from > window.to`
(`invalid-window`), then an account key that is not usable (`invalid-link`). Then come the transactions, and then the balance.

- `pages` and `body` are the bodies exactly as received. The fetch checks only that they are JSON ("json") and reads ‹next page›.
- After `access-refused` for the transactions the balance gets the same error without a request. After any other error the balance is still fetched.
- A stored answer holds no token. The adapter does not check that an answer is about the account that was asked for.

**Pages** [?] (fact `sb1.personal_client.api.transaction_pages`):

- If the API has pages, the next request is the first one with ‹next page› added, percent-encoded. A value that is null, absent or `""` ends the fetch; one
  that is not a text or a number gives "shape". A value that was seen before gives `pagination-loop`, and more than `maxPages` pages `pagination-limit`.
- If it has none, `pages` has one body.
- If it has none but cuts a long list at a fixed number of items, an answer with that many items must not be taken as complete, because items would be
  missing without a sign. The follow-up spec task then adds a rule for it.

**Errors of a `GET`.** The order of § Errors and retries holds, with these differences: a 2xx body is read by the rules of the operation, 401 gives
`access-refused` in place of step 4, and the `code` of `client-error` is always null. A `GET` is sent again after `network` or `server-error`, at most
`maxRetries` times, each after `sleep(retryBackoffMs)`. No other error is tried again, and no redirect is followed.

### Parsing

**Shape.** Each page is JSON ("json") and has the list ‹transactions› ("shape"). `index` counts items over all pages from 0. An item that is not an object
gives "shape".

**Status** [?] (fact `sb1.personal_client.api.transaction_fields`). ‹booked› gives `booked` and ‹pending› gives `pending`. Any other text is left out and
listed in `skipped` with its index only. A status that is not a text gives "shape". If the API gives no status, every item is booked.

**Pending items** [?] (fact `sb1.personal_client.pending_transactions`). The rules hold with and without them. `batch.pendingComplete` is
`rules.pendingComplete`, which stays false while the fact is unknown. Ingest then never marks a pending item as vanished (`src/ingest/SPEC.md` D12); it is
flagged as old after `pending_stale_after_days`.

**Amount.** ‹amount› is a text, or a JSON number that is read as its text in the body, so that it is never a floating-point value on the way
(`JSON.parse` gives that text to its reviver [L, tried on 26.13.1 on 2026-12-28]). Core's `parseMoney` reads the text. What it refuses, also a third decimal
or an exponent, and any other kind of value, gives `invalid-amount` for the whole account: nothing is rounded.

**Sign.** With the profile's `amount_sign` "debit_negative" the amount is as delivered, and with "debit_positive" it is turned around. Zero is `0`, never
`-0`. If the API gives the direction in a field of its own [?] (fact `sb1.personal_client.api.amount_format`), the follow-up spec task changes this rule.

**Currency.** ‹currency› that is not three capital letters gives "shape"; another one than `NOK` gives `unsupported-currency`.

**Dates.** A date is one of these forms, after trimming a text; anything else counts as absent [?] (fact `sb1.personal_client.api.date_format`):

- a text `YYYY-MM-DD` that is a real calendar date;
- a text that starts with such a date and goes on with `T`, a real time `hh:mm`, `hh:mm:ss` or with a fraction, and nothing, `Z` or `±hh:mm`. Without `Z` or an
  offset it is the date as written; else it is the day of that instant in `rules.timeZone`;
- a JSON integer: milliseconds since 1970-01-01T00:00:00Z, and the day of that instant in `rules.timeZone`. A day before 2000-01-01 or after 2099-12-31 counts
  as absent, so that seconds are not taken for milliseconds.

`bookingDate` of a booked item is the field that the profile's `booking_date_field` names, else `missing-date`; of a pending item it is null.
`transactionDate` is `transaction_date`, else `bookingDate`, else `value_date`, else `booking_date`; none gives `missing-date`. A `timeZone` that the runtime
does not know throws `RangeError`.

**Fields.** Every name of `SB1_FIELDS` is a key of `fields`, in the order of this table. A text is trimmed, a JSON number is its text in the body, and
anything else or an empty text is null:

| Key | Value |
|---|---|
| `transaction_id` | ‹transaction id› |
| `status` | the status as delivered |
| `booking_date`, `value_date`, `transaction_date` | the day by the rules above, or null |
| `amount` | the signed amount in øre, for example `"-12550"` |
| `currency` | `"NOK"` |
| `description` | ‹description›; `FetchedTransaction.description` is the same text, `""` when null |
| `counterparty_name`, `counterparty_account` | ‹counterparty name›, ‹counterparty account› |
| `type_code` | ‹transaction type› |

A name for which the API has nothing is always null. The list is settled before the first import: a later name changes the fingerprint of every stored item
(`src/ingest/SPEC.md` § Keys).

**Batch.** `window` is `raw.window`, and every transaction has `accountId` and `rawRef`.

**Balance.** `parseBalance` reads ‹booked balance› or ‹available balance›, as `balance_type` says. A body that is not JSON gives "json", one that is not an
object "shape", and an absent or null balance `missing-balance-type`. Amount and currency follow the rules above, with index 0 for `invalid-amount`, but the
sign stays as delivered (`src/core/SPEC.md` § Adapter output types, Rules). `referenceDate` is ‹balance date›, or null.

- `balanceType` is "booked" or "available": here the name of a source field, where core speaks of a code as delivered.
- If the API gives the balance only inside the list of accounts [?] (fact `sb1.personal_client.api.balance_fields`), the follow-up spec task first adds a rule
  that keeps the balances of other accounts out of the stored answer.

<a id="profiles"></a>

### Profiles

`checkBank` gives the first error in this order, or the profile:

1. `bank.adapter` is not `"sb1"`: `wrong-adapter`.
2. `bank.profile` is null: the default profile below, and no further check. Not a key of `profiles`: `profile-not-found`.
3. `booking_date_field` is not `booking_date`, `value_date` or `transaction_date`: `unknown-field`.
4. `balance_type` is present and not in `SB1_BALANCE_TYPES`: `unknown-field` with setting `balance_type`. When it is absent, the profile is returned with
   "booked".
5. `stable_id_field` and then each of `dedup_fields`: not in `SB1_FIELDS` gives `unknown-field`, and in `SB1_UNSTABLE_FIELDS` `unstable-field`.

A valid profile is otherwise returned unchanged. `consent_days` is not used on this route: the end of the access comes from § Login and tokens.

**Default profile**, for `profile: null`:

| Setting | Value |
|---|---|
| `consent_days` | the argument `refreshTokenDays` (fact `sb1.personal_client.refresh_token_lifetime`) |
| `dedup_fields` | `["booking_date", "amount", "description"]` |
| `pending_has_stable_id` | `false`; no `stable_id_field`, no `pending_match` |
| `amount_sign` | `"debit_negative"` |
| `booking_date_field` | `"booking_date"` |
| `balance_type` | `"booked"`; no `balance_check`, because the sign of a debt is unknown |

`SB1_UNSTABLE_FIELDS` is `["transaction_id"]` while it is unknown whether that id stays the same [?] (fact `sb1.personal_client.api.transaction_fields`).
When the checked fact says that it does, the follow-up spec task changes this: the list becomes empty, and `transaction_id` comes first in the default
`dedup_fields`. That is decided before the first import, because changing `dedup_fields` later needs a migration (`src/ingest/SPEC.md` § Out of scope).

### Facts and options of the second part

The rules of § Options and facts hold here too. While a needed fact is unknown, nothing is fetched, and this part is not built before the facts in the rows
"this part is not built" are checked.

| Fact | Option or rule | Form | While it is unknown | Rules that need it |
|---|---|---|---|---|
| `api.base_url` | `baseUrl` | an https origin | nothing is fetched | none; first use |
| `api.accept_header` | `accept` | the value of the header | nothing is fetched | none; first use |
| `api.accounts_request`, `api.balance_request`, `api.transactions_request` | the three templates | a template as below | nothing is fetched | Requests, only if a template cannot describe the request; first use |
| `api.account_id_stable` | `accountKeyStable` | true only for `yes` | false; no refusal | none |
| `api.account_fields` | ‹…› in `listAccounts` | description | this part is not built | `listAccounts` |
| `api.transaction_pages` | § Fetching, Pages | description | this part is not built | Pages |
| `api.transaction_fields` | ‹…› of an item, status, `SB1_UNSTABLE_FIELDS` | description | this part is not built | Status, Fields, § Profiles |
| `api.amount_format` | amount, sign, currency | description | this part is not built | Amount, Sign, Currency, Balance |
| `api.date_format` | dates, and the days in a request | description | this part is not built | Requests, Dates |
| `api.balance_fields` | ‹…› of a balance | description | this part is not built | Balance |
| `pending_transactions` [?] | `pendingComplete`; whether ‹pending› exists | true only when the value begins with `yes, all` | false; no refusal | Status, for the code ‹pending› |
| `api.request_limits` | how often the import may fetch (route in `src/ingest`) | description | no route is built | none here |

- `baseUrl` has `https:`, no user name or password, and equals its `URL.origin`.
- **Template**: starts with exactly one `/`, has no `#`, `\`, white space or segment `.` or `..`. It holds `{account}` exactly once for a balance and for
  transactions, `{from}` and `{to}` exactly once for transactions, and no other brace.
- `createSb1Reader` throws a `RangeError` with a fixed text when `baseUrl` or a template does not have its form.
- The reader cannot send a `POST`. With `POST` to `tokenUrl` and `GET` for the three templates, the closed list of requests of the adapter is complete.

<a id="what-the-checked-facts-settle"></a>

### What the checked facts settle

Read from the developer portal on 2026-12-29 (`docs/facts-log.md`). The rest of the draft was written before that. Where it differs from this section, this
section is right, and the follow-up spec task changes the draft, its types and its examples.

| In the draft | In the API |
|---|---|
| ‹accounts›; ‹account id›, ‹account name›, ‹account number›, ‹account currency› | `accounts`; `key`, `name`, `accountNumber`, `currencyCode` |
| ‹booked balance›, ‹available balance›, ‹balance date› | `balance` (not stated that it is the booked one [?]), `availableBalance`, no date |
| ‹transactions›, ‹next page› | `transactions`; there are no pages |
| ‹transaction id›, status, ‹pending›, ‹booked› | `id`, `bookingStatus`, `PENDING`, `BOOKED` [L: only in a third-party copy of the specification] |
| ‹amount›, ‹currency› | `amount`, a JSON number, and `currencyCode`; the API marks both as optional |
| ‹description›, ‹counterparty name›, ‹counterparty account›, ‹transaction type› | `description`, `remoteAccountName`, `remoteAccountNumber`, `typeCode` |
| transaction date, value date | `date`, `interestDate`, both milliseconds since 1970 |
| booking date | not in the list; only the details of one transaction have `bookedDate` |

Rules that the follow-up spec task has to change or add:

1. **Balance.** There is no `GET` for the balance of one account. It is read from the answer that lists the accounts, so `balanceRequest` and its template go.
   That answer also holds the balances of other accounts and data about the holder: only the entry of the account that was asked for may be stored.
2. **Incomplete lists.** An answer with status 200 can lack items: `transactions` can come with `errors` (such as `CREDIT_ACCOUNTS_FAILED`), and credit cards
   that the bank cannot fetch are left out of `accounts`, which also has `errors`. An answer with an error in `errors` must not count as complete, and an
   account that is missing from the list must not count as closed or as having no balance.
3. **Row limit.** `rowLimit` is the maximum number of items, and its default is not stated [?]. A long list may be cut without a sign, as § Fetching, Pages
   already fears.
4. **Booking date.** The default profile has `booking_date_field` `booking_date`, which the list does not have, so every booked item would give `missing-date`.
   Either the default becomes `transaction_date`, or a request for the details of each item is added, which costs calls (rule 6).
5. **Transaction id.** It "is not persistent, and may change over sessions" [V]. `SB1_UNSTABLE_FIELDS` keeps `transaction_id`, and the default `dedup_fields`
   stay without it. Whether `nonUniqueId` helps is [?].
6. **Request limit.** Normally 60 requests each hour for each API [L].
7. **Credit cards and pension agreements.** Their key does not work in the other requests of the Accounts API [V]. Whether a card's key works for
   transactions is [?].

Still open, and only to be seen in a real answer by the user of the app, who reports the rule and never the data: the sign of money out and of a debt, how
far back the history goes, whether both days of a window are included, and whether an account's key stays the same after a refresh and after a new login.

### Invariants of the second part

- Every request to the API itself is a `GET`.
- Access tokens, account ids and answers are never logged and never in an error, except the currency of `unsupported-currency`.
- Parsing is pure: it does not depend on the clock, and the same input gives a deep-equal result.
- For any parsed transaction: it is `booked` exactly when `bookingDate` is not null, `amount` is a safe integer, and `fields` has exactly the keys of
  `SB1_FIELDS`.
- For any amount text that `parseMoney` accepts and that is also a JSON number, the text and the number give the same øre.
- Output uses the shared adapter types from `core`; no type of this route is needed outside an adapter's caller.
- Money is integer øre; no floating point for money.

### Synthetic examples of the second part

Setup: `baseUrl` `https://api.example`, `accept` `application/json`, `accountsRequest` `/syn/accounts`, `balanceRequest`
`/syn/accounts/{account}/balance`, `transactionsRequest` `/syn/transactions?account={account}&from={from}&to={to}`, `maxRetries` 2, `retryBackoffMs` 1000,
`maxPages` 3, access token `AT-1`, link `{accountId: "acc-001", accountKey: "key/1="}`, window `2026-03-01` to `2026-03-31`, `timeZone` `Europe/Oslo`, the default
profile. `{‹x›: …}` is an object in which `x` has that value. A value in quotes is a text; one without is a JSON number.

| # | Input | Expected |
|---|---|---|
| D1 accounts | `{‹account id›: "key/1=", ‹account name›: " Example\u0007  Account ", ‹account number›: "0000.00.01234", ‹account currency›: "NOK"}`, `{‹account id›: 42, ‹account number›: "1234"}`, `{‹account id›: ".."}`, `7`; `accountKeyStable` false / true | two accounts: `key/1=`, `Example  Account`, `1234`, `NOK`, and `42` with null for name, number end and currency; `accountsWithoutKey` 2; every `matchKey` null / equal to the `accountKey` |
| D2 requests | `fetchAccount` | `GET https://api.example/syn/transactions?account=key%2F1%3D&from=2026-03-01&to=2026-03-31`, then `GET https://api.example/syn/accounts/key%2F1%3D/balance` |
| D3 errors | transactions 503, 503, 200 / 503 three times / no connection three times / 429 / 401 / 403 / 302 / `<html>` with status 200 | ok, 3 requests, 2 sleeps of 1000 / `server-error` 503, attempts 3 / `network` "network", attempts 3 / `rate-limited` null, 1 request / `access-refused` for both parts, 1 request in all / `client-error` 403 null / `client-error` 302 null / "json" |
| D4 amounts | ‹amount› −125.50 / 1000 / 0.1 / −0.0 / 12.345 / 1e3 / `"1 000,00"` / null, at index 4 | −12550 / 100000 / 10 / 0 / `invalid-amount` 4 for the other four |
| D5 dates | `"2026-03-02"` / `"2026-03-01T23:30:00Z"` / `"2026-03-01T23:30:00"` / the milliseconds of `2026-03-02T00:00:00+01:00` / those of `2026-07-01T00:00:00+02:00` / the seconds of the first instant / `"2026-02-30"` / `"02.03.2026"` | 2026-03-02 / 2026-03-02 / 2026-03-01 / 2026-03-02 / 2026-07-01 / absent for the other three |
| D6 balance | `{‹booked balance›: 1500.00, ‹available balance›: -20.5}` in NOK; default profile / own profile with `balance_type` "available" and "debit_positive" / the default profile and no ‹booked balance› | 150000, "booked" / −2050, "available" / `missing-balance-type` "booked"; `referenceDate` null in the first two |
| D7 profiles | adapter `enable-banking` / profile `p9`, which does not exist / `booking_date_field` `posted` / `balance_type` `ITAV` / `dedup_fields` `["entry_reference"]` / `stable_id_field` `transaction_id` | `wrong-adapter` / `profile-not-found` / `unknown-field` for the next three / `unstable-field` |
| D8 options | `baseUrl` `http://api.example`, `https://api.example/`, `https://u@api.example`; `transactionsRequest` without `{to}`, with `{account}` twice, with `{page}`, `//other.example/x`, `/syn/../x`, with `#` | `RangeError` for each |

### Out of scope and open questions of the second part

- Out of scope: accounts in another currency than NOK, and currency conversion; splitting a window that is too long for the API, and history before the first
  window.
- The status `PENDING` exists [V]. Whether all pending items are delivered, and what stays the same when one is booked, is [?] (fact
  `sb1.personal_client.pending_transactions`).
- Whether an account's id changes with a refresh or a login [?] (fact `sb1.personal_client.api.account_id_stable`). A stored link with an old id gives
  `client-error` [L], so the import fails and says so.
- Whether a description stays the same when a list is fetched again [?]. If it changes, the default profile imports the item twice; the fact about the
  transaction fields decides the default before the first import.
- Whether a large amount can come as a JSON number with an exponent [?]. It would give `invalid-amount`, never a wrong amount.
- In which time zone a date that is a point in time is meant: the one example in the developer portal is midnight in Norway [L]; `sync.timezone` is used.
- Whether the developer terms allow automatic calls, and how far back the history goes [?] (facts `sb1.personal_client.api.request_limits` and
  `sb1.personal_client.api.transaction_pages`).
- Loan endpoints [?].
