# Adapter: SpareBank 1 Personlig klient: specification

T133 specifies the first part: login, tokens and HTTP client (LT1 to LT12), built by T135. T160 specifies the second part, § Fetching
(SF1 to SF12), built by T177. T179 specifies the third part, § Parsing and profiles (SP1 to SP11), built by T180. The second and the
third part have their own types, criteria, invariants and examples. T190 specifies § Cut lists (CL1 to CL10), built by T201: how the app finds out whether a list
was cut. The parts before it say what holds with it. The fact `api.login_scope` is `none` [L] since 2026-12-31: where this file still calls it unknown, that is out of
date, and it no longer stops a login.

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Reads accounts, balances and transactions through SpareBank 1's Personlig klient API, the second access route of ADR 0003. The user of the app
logs in with OAuth and BankID in their own browser; the adapter then uses access tokens (fact `sb1.personal_client.access_token_lifetime` [V]) and
refresh tokens (fact `sb1.personal_client.refresh_token_lifetime` [V]). Read-only.

## Public API (TypeScript signatures)

All exports go through `src/adapters/sb1/index.ts`. A name is exported only once it is built.

<a id="adapter-interface"></a>

### Adapter interface

The adapter gets the same three parts as `src/adapters/enable-banking/SPEC.md`: setup checks (pure), calls, and parsing (pure). The first part has:

- **Setup check** (pure): `createClient` reads the client id and secret from the text of a secret.
- **I/O**: `Sb1Login` makes the address for the login, and gets and refreshes tokens. `createHttpClient` is the HTTP client for it.

Reading accounts, balances and transactions has an object of its own in the second part, `Sb1Reader`, which never gets the client secret or a refresh token.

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
developer portal on 2026-12-29). The facts that only the second part needs are in § Facts and options of the reader.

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

**Read-only.** The closed list of requests of the adapter is: `POST` to `tokenUrl` (this part), `GET` for the list of accounts and `GET` for the transactions of one
account (second part). There is no other `POST`, also not the one that the API has for a balance. The API documents a transfer endpoint [V] (fact
`sb1.personal_client.documented_apis`); no option, type or function of this module names it. Whether a token itself can be limited to reading depends on the
scope [?] (fact `sb1.personal_client.api.login_scope`); while that fact is unknown, no login can start. The developer portal names no
scope and says that the tokens can be used to transfer money, so "read-only" is a property of this adapter and not of the token.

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

These are the invariants of the first part, and hold for the second one too where they speak of the whole adapter. Those of the second part are in § Invariants of
fetching.

- Read-only: never calls a transfer or payment endpoint, even though one is documented [V]. The only request of this part is a `POST` to `tokenUrl`.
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

T154 added these to the `src/config` schema (`src/config/SPEC.md` § SB1 route options). Owner values live in the private instance config; the values below are
synthetic. The limits are technical and not the bank's. The login uses `redirect_url`, `request_timeout_ms`, `bank_key` and `credentials_ref`; the second part uses
`max_retries`, `retry_backoff_ms`, `request_timeout_ms` and `profile`. T160 adds no config option.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `adapters.sb1` | object with the five fields below | absent | Settings of this route. Optional, so that an existing config stays valid; a command that needs it refuses the bank without it | the five examples below |
| `adapters.sb1.redirect_url` | URL by the rule of `adapters.enable_banking.redirect_url` | required in `adapters.sb1` | Where the bank sends the user back after the login; the same text as registered with the bank | `"https://app.example/consent/callback"` |
| `adapters.sb1.max_retries` | integer 0 to 10 | required in `adapters.sb1` | How often a `GET` is sent again after a network error or 5xx | `2` |
| `adapters.sb1.retry_backoff_ms` | integer 0 to 60000 | required in `adapters.sb1` | Wait before each of them | `1000` |
| `adapters.sb1.max_pages` | integer 1 to 1000 | required in `adapters.sb1` | No effect: the API turned out to have no pages (T160). It stays required, so that existing configs stay valid | `50` |
| `adapters.sb1.request_timeout_ms` | integer 1 to 600000 | required in `adapters.sb1` | Time limit of one request | `10000` |
| `banks[].bank_key` | text `^[A-Za-z0-9._-]{1,64}$`; refused for another adapter than `sb1` | absent | Names the bank within the group at the login. When the fact `sb1.personal_client.api.bank_parameter` names a parameter, a bank without it is refused at the login; when the fact is `none`, it is not sent | `"bank-x"` |
| `banks[].credentials_ref` (existing) | SecretRef | required | Names the secret with the client id and the client secret, one on each line (§ Client id and secret) | `"secret:bank-a"` |
| `banks[].profile` (existing) | id or null | required | null gives the default profile of this route. What that is, and what a profile of its own may have on this route, is in § Profiles | `null` |

**What that config task changed** (done in T154; the table is the plan as T133 made it). T135 changed nothing in `src/config`. The config task did, and one approved test
became wrong with it:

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
  tasks below. For linking, § Fetching has `Sb1Account`; code that links accounts waits until fetching is built.
- Done: login, tokens and HTTP client (T135, LT1 to LT12), the settings in the config (T154), and the specs of fetching (T160) and of
  parsing and profiles (T179).
- Built by T177: fetching. `createSb1Reader`, SF1 to SF12, and the comment on `max_pages` in `src/config/types.ts` (§ Acceptance criteria of
  fetching, Other text that this section makes wrong). `give` needs its list of accounts, so `give` can be built after it
  (`src/consent-command/SPEC.md` § Out of scope of § Login on the SB1 route). The function that builds `Sb1ReaderOptions` from facts and config belongs to the task of `give`.
- Built by T180: parsing and profiles. `parseTransactions`, `parseBalance` and `checkBank`, SP1 to SP11.
- Specified in T181 and built by T182: `src/ingest/SPEC.md` § Incomplete answer. The batch is imported, `importedTo` stays where it is, and the outcome of the run
  says so (§ Incomplete answers).
- Specified in T183 and built by T184: `src/ingest/SPEC.md` § SB1 route, a `BankRoute` on `Sb1Reader`. It settles the quota (with the table of § Requests and answers, Number of requests), which
  `overlap_days` the route needs (§ The day of a transaction), and what it does after `access-refused`.
- Specified in T185 and built by T186: `src/import-command/SPEC.md` § Banks on the SB1 route (IB1 to IB12). The import command imports these banks in the same run
  as those at the aggregator.
- Specified in T187: `src/reconcile/SPEC.md` § Balance check on the SB1 route. Which balance and which sign the profile names, why the default profile has no
  `balance_check`, and what the check says when the balance and the list differ. No code changes; the follow-up task for its tests is named there.
- Follow-up task: SB1 adapter: credit cards (spec). Only after the fact `sb1.personal_client.api.card_transactions` is checked: whether cards are listed, and how they are
  told apart from pension agreements. It does not hold up the other tasks.
- The runbook for the SB1 personal client, `docs/runbooks/sb1-personal-client.md`, with the form of the secret and the checks by hand: done by T188.

Not planned here:

- Payments and transfers of any kind; loans, which the API does not document [?].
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
- Those of the second part are in § Open questions of fetching, and those of the third part in § Open questions of parsing.

<a id="draft-fetching-and-parsing"></a>
<a id="fetching"></a>

## Fetching

Specified in T160, built by T177: `createSb1Reader`, SF1 to SF12. `Sb1Reader` lists the accounts, sends the requests for one account, and gives texts that the caller
stores before anything is parsed. It never parses a transaction: turning the stored texts into the shared types of `src/core/SPEC.md` § Adapter output types is the third
part (§ Parsing and profiles). Only to decide on one extra request it looks at the number and the days of the items (§ Cut lists).

The names of the API below are from the developer portal, read on 2026-12-29 [V] (facts `sb1.personal_client.api.*`), unless a label says otherwise.

### Types of fetching

```ts
import type { IsoDate } from "../../core/index.js";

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
  /** What was sent for the transactions (§ Types of cut lists). */
  readonly requests: Sb1RequestCount;
};

export type Sb1ReaderOptions = {
  readonly baseUrl: string;
  /** Value of the `accept` header. */
  readonly accept: string;
  /** Path and query of the request for the list of accounts. */
  readonly accountsRequest: string;
  /** Path and query of the request for transactions, with `{account}`, `{from}` and `{to}` where the values go. */
  readonly transactionsRequest: string;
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
    /** § Types of cut lists. */
    readonly othersMost?: number | null;
  }): Promise<AccountFetch>;
};

/** Throws `RangeError` for options that are not usable (§ Facts and options of the reader). */
export function createSb1Reader(
  deps: { readonly http: HttpClient; readonly sleep: (ms: number) => Promise<void>; readonly log?: (entry: Sb1LogEntry) => void },
  options: Sb1ReaderOptions,
): Sb1Reader;
```

### Requests and answers

**Requests.** The reader sends only `GET`, without a body, with the headers `accept` and `authorization: Bearer <accessToken>` and with `requestTimeoutMs`:

- **Accounts**: `baseUrl` + `accountsRequest`. The API has no `GET` for the balance of one account, so this request also gives the balance.
- **Transactions**: `baseUrl` + `transactionsRequest`. `{account}`, `{from}` and `{to}` are replaced by the account key and the two days as `YYYY-MM-DD`, each
  encoded with `encodeURIComponent`. No number of items is asked for, because no value is known to work (§ Cut lists).

**Checks before a request.** An access token is usable as in § Login and tokens, Token answer. An account key is usable when it is a text of 1 to 512 characters
from `!` to `~`. `listAccounts` gives `access-refused` for a token that is not usable. `fetchAccount` checks in this order, and each failure gives its error for
both parts and sends nothing: the token (`access-refused`); the window (`invalid-window` when a day is not a real date `YYYY-MM-DD`, or `from` is after `to`);
the account key (`invalid-link`).

**`listAccounts`.** The body is an object with a list `accounts`. A body that is not JSON gives `invalid-response` "json"; one without the list, or in which two
entries have the same usable `key`, gives "shape". Each entry is judged in this order:

1. It is not an object, or its `key` is not a usable account key: left out and counted in `accountsWithoutKey`.
2. Its `owner` is not an object: left out and counted in `accountsWithoutOwner`. Credit cards and pension agreements have no `owner`, and their key does not
   work in the other requests of the Accounts API. Whether it works for transactions is unknown [?] (fact `sb1.personal_client.api.card_transactions`), and an
   empty list would look like a card without purchases. So this route refuses them until that is checked (§ Out of scope). Of `owner` only this is looked at;
   nothing in it is read.
3. Else it is an account of the list. That covers accounts in NOK and in another currency, BSU and ASK accounts, as far as `accountsRequest` asks for them.

The members of an account:

- `currency` is `currencyCode` when it matches `^[A-Z]{3}$`, else null. An account in another currency is listed, so that the caller can say why it cannot be linked.
- `name` is `name`: characters of the Unicode categories C, Zl and Zp are removed, the rest is trimmed and cut to 40 code points. Empty or not a text gives null.
- `numberEnd` is the last 4 characters of `accountNumber`, after white space and dots are removed, when the rest is 8 to 64 characters from `[A-Za-z0-9]`; else
  null.
- `matchKey` equals `accountKey` when `accountKeyStable` is true, else null. The user then confirms each link again after a new login (T134).

`incomplete` is true when the body has errors (next paragraph). The accounts that did arrive are given all the same.

**Errors in an answer.** An answer with status 200 can lack items and say so in `errors`. A body *has errors* unless its `errors` is absent, null or an empty
list. Every other value counts, also a text, because the examples of the API show both a list and a text. What it holds is never read, logged or returned.

**`fetchAccount`.** First the transactions, then the balance, and then at most one request for a longer period (§ Cut lists, Requests).

- Transactions: the body must be JSON (else "json"). Nothing else in it changes the result or the stored body: a list with `errors`, a cut list and a body of another
  shape are stored too, and are judged only when they are parsed (§ Incomplete answers). So nothing that arrived is lost. Only to decide on the longer period, the reader
  looks at the errors of this answer, and at the number and the days of its items.
- Balance: the list of accounts is asked for. The body gives "json" or "shape" as in `listAccounts`, except that only the entries whose `key` is the account key
  are looked at: none gives `account-not-listed`, two or more give "shape". `errors` do not matter here when the account is there, and neither does its `owner`.
  A body that is JSON but nested too deeply to be read gives "json" for the balance too.
- After `access-refused` for the transactions the balance gets the same error without a request. After any other error the balance is still asked for.

**Errors of a `GET`.** Each answer is mapped in this order: a transport failure gives `network`; 2xx is read as above; 429 gives `rate-limited`, with
`retryAfterSeconds` as in § Errors and retries; 401 gives `access-refused`; 5xx gives `server-error`; every other status, also 403, 404 and 3xx, gives
`client-error` with that status and `code` null. A `GET` is sent again after `network` or `server-error`, at most `maxRetries` times, each time after
`sleep(retryBackoffMs)`. `attempts` is the number of requests sent. No other error is tried again, and no redirect is followed. The request for the longer period is
mapped in the same way, but it is never sent again (§ Cut lists, Requests).

**Number of requests.** The quota is counted for each API [L] (fact `sb1.personal_client.api.request_limits`), and Accounts and Transactions are two of them:

| Call | Accounts API | Transactions API |
|---|---|---|
| `listAccounts` | 1, at most `maxRetries` + 1 | 0 |
| `fetchAccount` | 1, at most `maxRetries` + 1 | 1 or 2, at most the higher of `maxRetries` + 1 and 2, the longer period included |

So one round over *n* accounts sends at most *n* × (`maxRetries` + 1) requests to each API, or 2 × *n* to the Transactions API when `maxRetries` is 0. The reader counts
only within one call and does not wait; keeping within the quota is the task of the caller.

<a id="what-is-stored"></a>

### What is stored

- **`pages`** has one text, in the form of § What is stored for a cut list. It holds the body exactly as received, the days of the window, and the two numbers that can
  show that the list is whole. They are kept with the answer, because it can be parsed days later. There are no further pages: the API has no request for them.
- **`body`** of a balance is made from the one entry of the account: `{"balance":<b>,"availableBalance":<a>,"currencyCode":<c>}`, without white space. `<b>` and
  `<a>` are the number exactly as it is written in the answer, or `null` when it is not a JSON number. `<c>` is `currencyCode` as a JSON text when it matches
  `^[A-Z]{3}$`, else `null`. Nothing else of the answer is kept: no other account, no name, number or key, and nothing about the holder.
- The stored transactions hold what the bank gives about each of them, also the other party. The store encrypts raw answers (ADR 0011).

<a id="incomplete-answers"></a>

### Incomplete answers

An answer with status 200 can lack items. Fetching stores it all the same, and sends no request for the rest. These rules bind every part that uses a stored answer:

- An answer with transactions **does not count as complete** when it has errors (§ Requests and answers, Errors in an answer), or when its list was not shown to be whole
  (§ Cut lists). The API gives no sign of its own for a cut. Both can be seen in the stored text alone, also days later.
- Its items may be imported, but the caller must not count its window as imported, and no stored item is marked as vanished because of it. How the parser tells the caller
  is in § What the parser says of an incomplete answer; what the caller does with it is in `src/ingest/SPEC.md` § Incomplete answer.
- An account that is missing from the list of accounts gives `account-not-listed` and no balance. It never means that the account is closed or that the balance is 0.
- What this cannot show is in § What "shown" means: it rests on two assumptions about the server [U].

<a id="reader-options"></a>

### Facts and options of the reader

The rules of § Options and facts hold here too. The caller builds the options with `sb1ReaderOptions` of `src/consent-command/SPEC.md` (T178). While a needed fact is
unknown, nothing is fetched. The ids start with `sb1.personal_client.`. **No fact in this table must be checked before fetching is built**: the tests use
invented options and answers.

| Fact | Option or rule | Form | While it is unknown |
|---|---|---|---|
| `api.base_url` [V] | `baseUrl` | an https origin | nothing is fetched |
| `api.accept_header` [V] | `accept` | the value of the header | nothing is fetched |
| `api.accounts_request`, `api.transactions_request` [V] | `accountsRequest`, `transactionsRequest` | a request as below | nothing is fetched |
| `api.account_id_stable` [?] | `accountKeyStable` | true only for `yes` | false; no refusal |
| `api.request_limits` [L] | how often the route in `src/ingest` may fetch (`src/ingest/SPEC.md` § SB1 route, Quota) | description | no option; no refusal |

The options `maxRetries`, `retryBackoffMs` and `requestTimeoutMs` are the fields of `adapters.sb1` in the config. The facts `api.balance_request` and `api.row_limit` [?] are
no longer used: no code reads them, and nothing waits for them.

- `baseUrl` has `https:`, no user name or password, and equals its `URL.origin`.
- `accept` is 1 to 256 characters from space to `~`.
- Both **requests** start with exactly one `/` and have no `#`, `\`, white space, or segment `.` or `..` in the path. `accountsRequest` has at most one `?` and no
  brace. `transactionsRequest` has exactly one `?`, after it `{account}`, `{from}` and `{to}` exactly once each and no other brace, and no parameter `rowLimit`.
- `requestTimeoutMs` is a safe integer ≥ 1; `maxRetries` and `retryBackoffMs` are safe integers ≥ 0.
- `createSb1Reader` throws a `RangeError` with a fixed text when an option does not have its form. The text holds none of the options.

### Acceptance criteria of fetching

Tests use a stand-in for the HTTP client that records requests, a fake `sleep`, and invented tokens, keys and answers. No test sends a request outside the machine.

- [ ] SF1 **Options.** `createSb1Reader` throws a `RangeError` for each option of G1, with a text that holds none of the options, and accepts the setup.
- [ ] SF2 **Requests.** `listAccounts` sends exactly the request of G2, and `fetchAccount` exactly the two of G2 in that order for an empty list (CL2 and CL3 have the
      longer period): method, address, headers, `body` null and `timeoutMs`. An account key with `&`, `=`, `/`, `{from}` and `$&` comes back unchanged from the query.
- [ ] SF3 **Refused before a request.** Each case of G3 gives the named error, for both parts in `fetchAccount`, and no request is sent. When several apply, the
      order is token, window, link.
- [ ] SF4 **List of accounts.** `listAccounts` gives the accounts and counts of G4, with `matchKey` null, or equal to `accountKey` when `accountKeyStable` is true.
- [ ] SF5 **Wrong or incomplete list.** Each body of G5 gives the named error, or the accounts with the named `incomplete`.
- [ ] SF6 **Stored transactions.** `pages` has exactly the one text of G6, with the body unchanged, also for a body with `errors`, and for one
      without a list `transactions`. A body that is not JSON gives "json". The result has the `accountId` and `window` of the request.
- [ ] SF7 **Stored balance.** `body` is exactly the text of G7. With markers in every other member of the entry, in its `owner`, in another account and beside the
      list, the result holds no marker.
- [ ] SF8 **No balance.** Each answer of G8 gives the named error for the balance, and the transactions stay `ok`.
- [ ] SF9 **Errors of a `GET`.** Each answer of G9 gives the named result, for `listAccounts` and for both parts of `fetchAccount`, with the named number of requests
      and calls of `sleep`. The `code` of `client-error` is null also for a body with an `error` of `OAuthErrorCode`.
- [ ] SF10 **The two parts.** After `access-refused` for the transactions no second request is sent, and the balance has the same error. After every other error of
      G9 the balance is still asked for. For any answers, `fetchAccount` sends at most `maxRetries` + 1 requests for the balance, and for transactions at most the higher
      of `maxRetries` + 1 and 2. `listAccounts` sends at most `maxRetries` + 1 in all.
- [ ] SF11 **Secrecy.** With markers as access token, account key, account id, and in every field and header of an answer, no error holds a marker, and each log
      entry has exactly the four keys of `Sb1LogEntry` and holds none. There is one entry per request; `op` is "accounts" for `listAccounts`, and "transactions" and
      "balance" for the two parts of `fetchAccount`; `attempt` counts from 1 for each part. The request for the longer period has an entry of its own, with `op`
      "transactions" and `attempt` 1 (CL9).
- [ ] SF12 **Wiring.** `index.ts` also exports `createSb1Reader` and the types of § Types of fetching, and no other new name; read together with CL9. The rules of LT12 on imports, `node:fs`
      and the global `fetch` hold for the new files. No request is a `POST`. Every fixture carries `"_synthetic": true`.

**Approved tests that change.** The tests phase of fetching changes only these, in `src/adapters/sb1`:

| Test | Change |
|---|---|
| `sb1.wiring.test.ts`, the two tests under "LT12 exports" | the lists of names grow by the names of SF12, beside the names that LT12 allows |
| `sb1.invariants.test.ts`, the set `TECHNICAL` | may grow by the lengths that this section names (4, 8, 40, 64, 256 and 512), if `data/` has the same number |

`Sb1LogEntry` stays as it is. The tests of `max_pages` in `src/config` (SO2 to SO6, SO11 and SO12) stay right, because its validation does not change.

**Other text that this section makes wrong:**

| Place | What is wrong | Repair |
|---|---|---|
| `src/config/SPEC.md`: the comment on `max_pages` in § SB1 route options, and its row in § Config options | "Most transaction pages per account and fetch", but the API has no pages | done in T160: no effect, still required, same validation |
| `src/config/types.ts`: the comment on `Sb1Config.max_pages` | the same text | the code task of fetching (T177) copies the new comment from that SPEC. Only the comment changes; the goal of that task names this file |
| `src/consent-command/SPEC.md` § Open questions of this section: whether an account keeps its id | it said that the spec of fetching must settle this | done in T160: it says what happens while the fact is unknown, as § Open questions of fetching does |
| LT12: "exports the names of the code block in § Adapter interface and no other" | fetching adds names | from T177 on, LT12 is read together with SF12: those names, the names of SF12, and no other. SP11 and CL9 add theirs later |

### Invariants of fetching

- Every request of the reader is a `GET`, for the accounts or the transactions.
- Access tokens, account keys and answers are never logged and never in an error.
- For any list of accounts, the stored balance holds nothing but the three members of the one entry, and each number in it is the text of the answer.
- For any body that is JSON, the stored transactions hold that body unchanged, in the text of § What is stored for a cut list.
- For any answers, `fetchAccount` sends at most `maxRetries` + 1 requests for the balance, and for transactions at most the higher of `maxRetries` + 1 and 2, the extra
  request included.

### Synthetic examples of fetching

Every value is invented. Setup: `baseUrl` `https://api.example`, `accept` `application/json`, `accountsRequest` `/syn/accounts?all=true`, `transactionsRequest`
`/syn/transactions?account={account}&from={from}&to={to}`, `accountKeyStable` false, `maxRetries` 2, `retryBackoffMs` 1000, `requestTimeoutMs` 10000,
access token `AT-1`, link `{accountId: "acc-001", accountKey: "key/1="}`, window `2026-03-01` to `2026-03-31`.

`ENTRY` is `{"key":"key/1=","name":"Example Account","accountNumber":"0000.00.01234","owner":{"name":"HOLDER-SYNTH"},"currencyCode":"NOK","balance":1500.00,"availableBalance":-20.5}`.

| # | Input | Expected |
|---|---|---|
| G1 options | `baseUrl` `http://api.example`, `https://api.example/`, `https://u@api.example`; `accept` empty, or with a line break; `accountsRequest` `//other.example/x`, `/syn/../x`, with `#`, with `{account}`; `transactionsRequest` without `{to}`, with `{account}` twice, with `{page}`, with `{account}` before the `?`, with `&rowLimit=9`; `maxRetries` −1, `NaN`; `requestTimeoutMs` 0 | `RangeError` for each |
| G2 requests | `listAccounts` / `fetchAccount` with an empty list | `GET https://api.example/syn/accounts?all=true` / `GET https://api.example/syn/transactions?account=key%2F1%3D&from=2026-03-01&to=2026-03-31`, then the first one again. Headers `accept: application/json` and `authorization: Bearer AT-1` |
| G3 refused | token empty, or `A T` / `from` `2026-04-01` with `to` `2026-03-31`; `to` `2026-02-30` / account key empty, with a space, or of 513 characters / token empty and `from` after `to` | `access-refused` / `invalid-window` / `invalid-link` / `access-refused` |
| G4 list | `ENTRY` with `name` `" Example\u0007  Account "`; `{"key":"k-2","owner":{},"currencyCode":"EUR","accountNumber":"1234"}`; `{"key":"k-3","currencyCode":"NOK"}` (no owner); `{"key":"k 4","owner":{}}`; `{"key":42,"owner":{}}`; `7` | two accounts: `key/1=`, `NOK`, `Example  Account`, `1234`; and `k-2`, `EUR`, name and number end null. `accountsWithoutOwner` 1, `accountsWithoutKey` 3, `incomplete` false |
| G5 wrong or incomplete | `<html>` / `[]`, `{}`, `{"accounts":{}}`, two entries with the key `k-2` / `{"accounts":[]}` / `{"accounts":[],"errors":X}` with `X` null or `[]` / with `X` `["E"]`, `"E"`, `""`, `{}` or `0` | "json" / "shape" for the four / no accounts, `incomplete` false / the same / `incomplete` true |
| G6 stored transactions | body `{"transactions":[] , "errors":"E"}` / `[1.50]` | for each `{"longer":null,"others":null,"lists":[{"as":"first","from":"2026-03-01","to":"2026-03-31","answer":` + body + `}]}`, with the spaces of the body |
| G7 stored balance | `{"accounts":[7,{"key":"k-2"},ENTRY],"errors":["E"]}` / the same, where `ENTRY` has no `owner`, `"balance":"1500.00"`, `"availableBalance":1e3` and `"currencyCode":"kr"` | `{"balance":1500.00,"availableBalance":-20.5,"currencyCode":"NOK"}` / `{"balance":null,"availableBalance":1e3,"currencyCode":null}` |
| G8 no balance | `{"accounts":[]}`, also with `errors` / `ENTRY` twice / `{}` / `<html>` | `account-not-listed` / "shape" / "shape" / "json" |
| G9 errors | 503, 503, then 200 / 503 three times / no connection three times / no answer in time, then 401 / 429 with `retry-after: 60` / 429 / 401 / 403, 404, 302 | ok, 3 requests, 2 sleeps of 1000 / `server-error` 503, `attempts` 3 / `network` "network", `attempts` 3 / `access-refused`, 2 requests, 1 sleep / `rate-limited` 60, 1 request / `rate-limited` null, 1 request / `access-refused`, 1 request / `client-error` with that status, 1 request |

### Out of scope of fetching

- Parsing, profiles, the day of a transaction and the sign of an amount (§ Parsing and profiles).
- Credit cards and pension agreements, until the fact `sb1.personal_client.api.card_transactions` is checked (§ Out of scope, follow-up task).
- Asking for the details of a transaction, for its booking date or anything else: one request for each item, against the quota.
- Dividing a window whose list may have been cut: a follow-up of § Cut lists. Until that is built such an answer is incomplete.
- Asking for the list of accounts once for several accounts. It would save requests; the route in `src/ingest` can ask for it when the quota turns out too small.
- History before the first window, the export to CSV, and loans.

### Open questions of fetching

None of these holds up building fetching. The user of the app checks them by hand, outside this repository, and reports the rule and never the data.

- How many items the API gives in one answer [?] (fact `sb1.personal_client.api.row_limit`). Nothing waits for it: § Cut lists does without it, and has its own open
  questions.
- `sb1.personal_client.api.card_transactions` [?]: whether the key of a credit card works in the request for transactions. Until then cards are left out of the list.
- Whether a normal account always has `owner` [L]. One without it is counted in `accountsWithoutOwner` and not offered, which the user would see.
- Whether an answer for an ordinary account can carry errors that concern only credit cards [?]. It would then always count as incomplete. If that is seen, a follow-up
  decides which codes may be ignored.
- Whether an account's key changes with a refresh or a login [?] (fact `sb1.personal_client.api.account_id_stable`). An old key gives `client-error` 404 [L] and
  `account-not-listed`, so the import fails and says so, and the user logs in and links again. This is checked by hand before the first import. If keys do change
  at a refresh, links work only until the next refresh, and a spec task must first find another way to recognise an account.
- How far back the history goes, whether both days of a window are included, and whether automatic calls are allowed [?] (facts
  `sb1.personal_client.api.transaction_pages` and `sb1.personal_client.api.request_limits`).

<a id="draft-parsing-and-profiles"></a>
<a id="parsing-and-profiles"></a>

## Parsing and profiles

Specified in T179, from the design that T160 left; built by T180. The first anchor above is an old name that a task file uses.

`parseTransactions` and `parseBalance` turn the texts of § What is stored into the shared types of `src/core/SPEC.md` § Adapter output types. `checkBank` gives the
profile of a bank. All three are pure: they send nothing, read no clock and store nothing.

### Types of parsing and profiles

```ts
import type { AccountBalance, FetchBatch } from "../../core/index.js";
import type { BankConfig, BankProfile } from "../../config/index.js";

/** Re-exported unchanged from core. */
export type { AccountBalance, FetchBatch, FetchedTransaction } from "../../core/index.js";

/** Why an answer does not count as complete. */
export type Sb1Incomplete = "errors" | "not-shown" | "skipped";

/** An item that was left out because it cannot be read with certainty. `index` counts from 0. */
export type SkippedItem = { readonly index: number; readonly reason: "status" | "amount" | "currency" | "date" };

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
  | { readonly kind: "unknown-field"; readonly profileId: string; readonly setting: string; readonly field: string }
  /** The setting needs a value that stays the same, and this one is not known to. */
  | { readonly kind: "unstable-field"; readonly profileId: string; readonly setting: string; readonly field: string };

/** The keys of `FetchedTransaction.fields` on this route, in this order (§ Parsing, Fields). */
export const SB1_FIELDS: readonly string[];
/** Ids of the API that are not in `fields`, and that a profile may not name: "transaction_id" and "non_unique_id", in this order. */
export const SB1_UNSTABLE_FIELDS: readonly string[];
/** Balances that a profile can name: "balance" and "availableBalance", in this order; the names of the API. */
export const SB1_BALANCE_TYPES: readonly string[];

/** The bank's own profile, or this route's default for `profile: null`; or the first setup error (§ Profiles). */
export function checkBank(
  bank: BankConfig,
  profiles: Readonly<Record<string, BankProfile>>,
  refreshTokenDays: number,
): Sb1Result<BankProfile, Sb1SetupError>;

/** What the caller knows from facts, and the parser cannot see in an answer. */
export type Sb1ParseRules = {
  /** True only when it is known that an answer lists every current pending item. */
  readonly pendingComplete: boolean;
};

/** Builds a batch from a stored answer. Of the profile it reads only `amount_sign`. Never throws. */
export function parseTransactions(
  raw: RawTransactions,
  rawRef: string,
  profile: BankProfile,
  rules: Sb1ParseRules,
): Sb1Result<ParsedTransactions, Sb1ParseError>;

/** The balance that the profile's `balance_type` names; "balance" when it names none. Never throws. */
export function parseBalance(raw: RawBalance, rawRef: string, profile: BankProfile): Sb1Result<AccountBalance, Sb1ParseError>;
```

<a id="parser-incomplete"></a>

### What the parser says of an incomplete answer

`parseTransactions` gives every item that it can read, and says in `incomplete`, in this order and each at most once, why the answer does not count as complete:

| Value | When | What may be missing |
|---|---|---|
| `errors` | the body in `answer` has errors (§ Requests and answers, Errors in an answer) | any item [?]: the text of the error is not used to tell which |
| `not-shown` | the body has no errors, and its list was not shown to be whole (§ Cut lists) | items beyond a limit of the server, or nothing; the API gives no sign of a cut |
| `skipped` | `skipped` is not empty | the items named there, which arrived but cannot be read with certainty |

- An incomplete answer has `batch.pendingComplete` false, whatever the rules say, so ingest never marks a stored item as vanished because of it
  (`src/ingest/SPEC.md` § Pending to booked, step 4).
- `FetchBatch` promises that every booked item of each covered day is there. An incomplete batch does not keep that promise. It may be imported: equal items are
  numbered from 0, so a later complete answer adds only what is missing. But the caller **must not count its window as imported**: the next fetch asks for the
  same days again, before the first complete answer only as far as `ingest.fetch.first_fetch_days` goes back (`src/ingest/SPEC.md` § Incomplete answer, built by T182).
- While every answer stays incomplete, that day stands still, and the alert "import stopped" follows (`src/alerts/SPEC.md` § Import that fails or stops). The user
  of the app is told, and what did arrive is stored.

<a id="parsing"></a>

### Parsing

**Shape.** `raw.pages` has exactly one text, else "shape". The text is JSON, else "json"; a text that is nested too deeply to be read gives "json" too. It has the form
of § What is stored for a cut list, with an `answer` that is an object with a list `transactions`. Any other form, and an item that is not an object, gives "shape"
(§ What the parser gives has the list). Other members of the text, of the entry in `lists`, of `answer` and of an item are ignored.

Each item is then judged in the order **status, amount, currency, date**. The first of them that cannot be read with certainty puts the item in `skipped`, with that
reason and its index. One such item never stops the others, and nothing about it is guessed or rounded.

**Status.** `bookingStatus` `BOOKED` [L] gives `booked`, and `PENDING` [V] gives `pending`, written exactly so. Everything else is skipped: the portal does not list
all values.

**Amount.** `amount` is a JSON number. Its text in the answer is read by core's `parseMoney`, so that it is never a floating-point value on the way. An absent amount
(the API marks it as optional), any other kind of value, and what `parseMoney` refuses, such as a third decimal, an exponent or a number out of range, is skipped.

**Sign.** The API has no field for the direction, and does not say which sign money out has [?] (fact `sb1.personal_client.api.amount_format`). With the profile's
`amount_sign` "debit_negative" the amount is as delivered, and with "debit_positive" it is turned around. Zero is `0`, never `-0`.

**Currency.** An item can have `currencyCode`, `accountCurrency` and `currencyAmount`, all optional. It is unknown in which currency `amount` is when the purchase and
the account have different ones [?], and only accounts in NOK are linked (`src/consent-command/SPEC.md`). So an item counts as NOK only when nothing in it speaks of
another currency; else it is skipped:

1. Of the two codes, null, absent and an empty text count as absent. At least one is there, and each one that is there is exactly `NOK`.
2. When `currencyCode` is absent, `currencyAmount` is absent or null. An amount in a currency that is not named could be of another one.

Beyond that `currencyAmount` is not read, and it is never used as the amount.

**Dates.** A date is a JSON number whose text in the answer has only digits: milliseconds since 1970-01-01T00:00:00Z. It gives the day of that instant in the zone
`Europe/Oslo`, whatever `sync.timezone` is, because the API counts days in Norwegian time. Any other kind of value counts as absent, and so does a day before
2000-01-01 or after 2099-12-31, which seconds taken for milliseconds would give, and a number too large for a date.

- `transactionDate` is the day of `date`, the day on which the transaction was performed. Without it the item is skipped.
- `bookingDate` of a booked item is the same day, and null for a pending one (§ The day of a transaction).

**Fields.** Every name of `SB1_FIELDS` is a key of `fields`, in the order of this table. A text is trimmed; anything that is not a text, or is empty, gives null.

| Key | Value |
|---|---|
| `status` | `bookingStatus` as delivered |
| `transaction_date` | the day of `date` |
| `value_date` | the day of `interestDate` by the rules above, or null; it never makes an item skipped |
| `amount` | the signed amount in øre, for example `"-12550"` |
| `currency` | `"NOK"` |
| `description` | `description` |
| `title` | `transactionTitle` |
| `creditor_name` | `remoteAccountName` when the signed amount is below 0; else null |
| `creditor_account` | `remoteAccountNumber` when the signed amount is below 0; else null |
| `debtor_name` | `remoteAccountName` when the signed amount is above 0; else null |
| `debtor_account` | `remoteAccountNumber` when the signed amount is above 0; else null |
| `type_code` | `typeCode` |

- `FetchedTransaction.description` is the field `description`, else `title`, else `""`.
- The names for the other party are those of the other route, because the payment detection of `src/loans/SPEC.md` and the rules of `src/planner-baseline/SPEC.md` read
  them. The API names only "the remote account"; the direction follows from the sign.
- `id` and `nonUniqueId` are not in `fields`. The id "is not persistent, and may change over sessions" [V], so with it every item would look changed at each fetch and
  give an event `booked-changed`. Whether `nonUniqueId` stays the same is unknown [?] (fact `sb1.personal_client.api.non_unique_id`). Both are in the stored answer.
- The list is settled before the first import: a later name changes the fingerprint of every stored item once (`src/ingest/SPEC.md` § Keys).

**Batch.** `window` is `raw.window`, and every transaction has `raw.accountId` and `rawRef`, in the order of the answer. An item whose day is outside the window stays
in the batch; what happens to it is a rule of ingest. `pendingComplete` is `rules.pendingComplete` when `incomplete` is empty, else false. The rule stays false while it
is unknown whether every pending item is listed [?] (§ Fact of the parser). A pending item is then flagged as old after `pending_stale_after_days`, and never marked as
vanished.

**Balance.** `parseBalance` reads a text of § What is stored. One that is not JSON, or is nested too deeply to be read, gives "json", and one that is not an object
"shape". Then, in this order:

- `currencyCode` other than `NOK`, also null or absent, gives `unsupported-currency`.
- The balance is the member that `balance_type` names, or `balance` when the profile has none. Absent, null or not a number gives `missing-balance-type` with that
  name.
- The number is read like an amount; what `parseMoney` refuses gives `invalid-amount`. The sign stays as delivered (`src/core/SPEC.md` § Adapter output types, Rules).
- `balanceType` is the name, and `referenceDate` is null: the API gives no date. `accountId` is `raw.accountId`.

Whether `balance` is the booked balance, and whether either of the two includes pending items, is unknown [?] (fact `sb1.personal_client.api.balance_fields`). That
is why the names of the API are used, and not "booked".

<a id="day-of-a-transaction"></a>

#### The day of a transaction

The list has no booking date; only the details of one transaction have it, which would cost one request for each item. So `bookingDate` is the day on which the
transaction was performed. The API also selects by that day, so a window asks for whole days of it. That is what the keys of ingest need: they number equal items
within one day (`src/ingest/SPEC.md` § Keys). By any other date, a day at the edge of a window would be only partly there. So `transaction_date` is the only
`booking_date_field` that this route accepts.

| Case | What follows |
|---|---|
| Pending on day 1, booked on day 3, `date` stays day 1 | The booked item has day 1. It is matched to the pending one, whose `transactionDate` is not after it, and becomes `booked` once |
| As above, but `date` becomes day 3 when it is booked [?] | Matched too, when `pending_match_window_days` covers the two days |
| As above, but `date` becomes a day before day 1 when it is booked [?] | Not matched: the booked item is new, and the pending one stays beside it, flagged as old after some days. The check by hand looks for this |
| `date` of an item that is already booked changes later [?] | A new key: the item is stored twice. The check by hand looks for this |
| Performed on day 1, first listed or booked on day 5 | Seen only if the window still covers day 1. `ingest.fetch.overlap_days` must be at least as long as that can take |
| The API leaves out the first or the last day of a window [?] | An `overlap_days` of 1 or more covers it |
| An item arrives whose day is outside the window [?] | Ingest leaves a booked one out until a window covers its day (`src/ingest/SPEC.md` § Pending to booked, step 1a) |

- An item counts in the month in which it was performed, also when the bank books it in the next one.
- The balance of the bank can count an item on a later day than this one. That alone gives no gap: the balance check goes by the answer that first lists the item as booked, not by its
  day. A gap opens only when the balance has the item at an earlier or later fetch than that one (`src/reconcile/SPEC.md` § Balance check on the SB1 route, corrected by T187).

<a id="profiles"></a>

### Profiles

`checkBank` gives the first error in this order, or the profile:

1. `bank.adapter` is not `"sb1"`: `wrong-adapter`.
2. `bank.profile` is null: the default profile below, and no further check. Not an own key of `profiles`: `profile-not-found`.
3. `booking_date_field` is not `transaction_date`: `unknown-field`.
4. `balance_type` is present and not in `SB1_BALANCE_TYPES`: `unknown-field`.
5. `stable_id_field` is present: `unstable-field`, whatever it names.
6. Each of `dedup_fields`, in the order of the list: in `SB1_UNSTABLE_FIELDS` gives `unstable-field`, else not in `SB1_FIELDS` gives `unknown-field`.

A valid profile is returned with all its settings unchanged; when it has no `balance_type`, the result has "balance" there. The profile that was passed in is not
changed.

**Config options.** This part adds none. These existing settings of `profiles.<id>` (`src/config/SPEC.md`) count on this route. The column "Default profile" is the
whole profile for `profile: null`; it has no other key. The examples are synthetic.

| Setting | Type | Default profile | What a profile of its own may have on this route | Example |
|---|---|---|---|---|
| `consent_days` | integer ≥ 1 | the argument `refreshTokenDays`, unchanged (fact `sb1.personal_client.refresh_token_lifetime`) | any; not used, because the end of the access comes from § Login and tokens | `20` |
| `dedup_fields` | list of texts | `["transaction_date", "amount"]` | names of `SB1_FIELDS`; it should keep `amount` | `["amount", "description"]` |
| `pending_has_stable_id` | boolean | `false` | only `false`: with `true` the config asks for a `stable_id_field`, which step 5 refuses | `false` |
| `stable_id_field` | text | absent | must be absent | absent |
| `pending_match` | object | absent | any; read by ingest | `{"window_days": 3}` |
| `amount_sign` | `debit_negative` or `debit_positive` | `"debit_negative"` [?], to be checked by hand before the first import | either | `"debit_positive"` |
| `booking_date_field` | text | `"transaction_date"` | only `transaction_date` | `"transaction_date"` |
| `balance_type` | text | `"balance"` | a name of `SB1_BALANCE_TYPES`, or absent | `"availableBalance"` |
| `balance_check` | object | absent, because the sign of a debt is unknown | any; only the balance check reads it, and it is set after the checks by hand of `src/reconcile/SPEC.md` § Balance check on the SB1 route | absent |

**Why no `stable_id_field`.** No id of this route is known to be stable [?]. With one, ingest gives all pending items with the same value one key, and books an item on a
pending one with the same value without looking at the amount (`src/ingest/SPEC.md` § Keys, and § Pending to booked, step 2.2). With a field such as `description` two
purchases would become one, and the sum would be wrong.

**Why the description is not in the default `dedup_fields`.** Whether a description stays the same when a list is fetched again is unknown [?]. Equal items of one day
are numbered, so with day and amount alone the number of booked items, and their sum, are right for every complete answer:

| What happens | With day and amount | With the description too |
|---|---|---|
| A description changes after the import | an event `booked-changed`; nothing twice | the item is stored twice, and the sum is wrong |
| Two different purchases of one amount on one day arrive together | both are kept, with their own texts | the same |
| The second of them arrives in a later answer | both are kept; one can carry the text and the other party of the other, with an event `booked-changed` | both are kept, with their own texts |

A wrong sum weighs more than a wrong text. A profile of its own can add `description`, before the first import: a later change of `dedup_fields` needs a migration
(`src/ingest/SPEC.md` § Out of scope).

### Fact of the parser

`sb1.personal_client.pending_transactions` [V] gives `rules.pendingComplete`: true only when the value begins with `yes, all`, which it does not now; else false, and
nothing is refused. The caller reads it, not the parser. No fact has to be checked before this part is built.

### Acceptance criteria of parsing

Tests use invented texts, profiles and banks. Nothing is sent.

- [ ] SP1 **Shape.** Each stored text of P1 gives the named `invalid-response`. An empty list gives an empty batch with `incomplete` and `skipped` empty. For any texts
      `parseTransactions` and `parseBalance` give a result and never throw.
- [ ] SP2 **Status.** The items of P2 give `booked`, `pending` or a skipped item with the reason "status".
- [ ] SP3 **Amount and sign.** The amounts of P3 give the named øre or a skipped item with the reason "amount". With `amount_sign` "debit_positive" each sign is
      turned around, and zero is `0` with both, never `-0`.
- [ ] SP4 **Currency.** The items of P4 give a transaction or a skipped item with the reason "currency".
- [ ] SP5 **Dates.** The dates of P5 give the named day in `transactionDate`, in `fields.transaction_date`, and in `bookingDate` for a booked item (null for a pending
      one), or a skipped item with the reason "date". An `interestDate` of the same values gives `value_date` or null, and never a skipped item. The result is the
      same with every `TZ` of the process.
- [ ] SP6 **Fields and description.** `fields` of P6 are exactly those named, with the keys of `SB1_FIELDS` in that order, and `description` is the text named. No value
      of `id` or `nonUniqueId` is anywhere in the result.
- [ ] SP7 **Incomplete.** The answers of P7 give the named `incomplete`, in the order of the type, and `batch.pendingComplete` is true only when `incomplete` is empty
      and `rules.pendingComplete` is true. An item with several faults is skipped once, with the first reason in the order status, amount, currency, date.
- [ ] SP8 **Batch.** `window`, `accountId` and `rawRef` are those passed in, the transactions are in the order of the answer, also one whose day is outside the window,
      and every item of the answer is either a transaction or in `skipped`. The same input gives a deep-equal result, and the input is not changed.
- [ ] SP9 **Balance.** `parseBalance` gives the results of P8, with the `accountId` and `rawRef` passed in. `amount_sign` changes none of them.
- [ ] SP10 **Profiles.** `checkBank` gives the results of P9, the first error in the order of § Profiles, and exactly the default profile for `profile: null`. The
      profiles that were passed in are not changed.
- [ ] SP11 **Secrecy and wiring.** With markers in every text of a stored answer, no error and no entry of `skipped` holds one. `index.ts` also exports the names of
      § Types of parsing and profiles, and no other new name; read together with CL9. The rules of LT12 on imports, `node:fs` and the global `fetch` hold for the new files. Every fixture
      carries `"_synthetic": true`.

**Approved tests that change.** The tests phase of the code task changes only these, in `src/adapters/sb1`:

| Test | Change |
|---|---|
| `sb1.wiring.test.ts`, the two tests under "LT12 exports" | the lists of names, and the titles that count or name them, grow by the names of SP11, beside those that LT12 and SF12 allow |
| `sb1.invariants.test.ts`, the set `TECHNICAL` | may grow by 2000, 2099 and 2100, the years at the edges of § Parsing, Dates, if `data/` has the same number |

From that task on, LT12 and SF12 are read together with SP11: the names of the three, and no other. From T201 on CL9 adds one more. No name in this module is written `bankId`, because the approved
test on BankID refuses it; that is why the setup errors say `bank`.

### Invariants of parsing

- An answer with errors, with a list that is not whole (§ Cut lists), or with an item that cannot be read never has an empty `incomplete`, and never `pendingComplete` true.
- The number of transactions plus the number of skipped items is the number of items in the answer.
- For any parsed transaction: it is `booked` exactly when `bookingDate` is not null; `bookingDate` is then `transactionDate`; `amount` is a safe integer; and
  `fields` has exactly the keys of `SB1_FIELDS`.
- For any amount with at most two decimals and within the range of `Money`, the øre are exact: `parseMoney` of the text in the answer, with the sign of the profile.
- For any two answers that differ only in the `id` and `nonUniqueId` of their items, the results are deep-equal.
- Parsing is pure: it does not depend on the clock, on `TZ` or on an option of the reader.
- Money is integer øre; no floating point for money.

### Synthetic examples of parsing and profiles

Setup: the window and account of § Synthetic examples of fetching, `rawRef` `raw-1`, the default profile, `rules.pendingComplete` true. A stored text is
`{"longer":100,"others":null,"lists":[{"as":"first","from":"2026-03-01","to":"2026-03-31","answer":{"transactions":[…]}}]}` unless the row says otherwise. `D1` stands for `1772406000000`, the milliseconds of `2026-03-01T23:00:00Z`, which is
midnight at the start of 2026-03-02 in Norway. In P2 to P5 each value is put in `ITEM`; "absent" takes the member out.

`ITEM` is `{"id":"ID-1","nonUniqueId":"NU-1","bookingStatus":"BOOKED","date":D1,"interestDate":D1,"amount":-125.50,"currencyCode":"NOK","description":" Example shop ","transactionTitle":"Purchase","remoteAccountName":"Example shop AS","remoteAccountNumber":"SYNTH-0002","typeCode":"SYN"}`.

| # | Input | Expected |
|---|---|---|
| P1 shape | `pages` `[]`, or two texts / `<html>`; the usual text where `answer` also has a list nested 100 000 levels deep / `[]`; `{"rowLimit":100,"answer":{"transactions":[]}}`, the old form; `longer` −1, 1.5, `"100"`; `"answer":[]`; `"answer":{}`; an item `7` | "shape" for both / "json" for both / "shape" for the eight |
| P2 status | `bookingStatus` `BOOKED` / `PENDING` / `booked`, `RESERVED`, null, absent, 7 | booked / pending / skipped "status" for the five |
| P3 amounts | `amount` −125.50 / 1000 / 0.1 / −0.0 / 12.345, 1e3, 99999999999999999, `"125.50"`, null, absent | −12550 / 100000 / 10 / 0 / skipped "amount" for the six |
| P4 currency | `currencyCode` and `accountCurrency`: `NOK`, absent / `NOK`, `NOK` / null, `NOK` / `""`, `NOK` / absent, absent / `EUR`, absent / `EUR`, `NOK` / `NOK`, `EUR` / 7, `NOK` / `nok`, absent | a transaction for the first four / skipped "currency" for the other six |
| P4 with `currencyAmount` | `currencyCode`, `accountCurrency` and `currencyAmount`: `NOK`, `NOK`, −125.50 / absent, `NOK`, null / absent, `NOK`, −11.00 | a transaction for the first two / skipped "currency" |
| P5 dates | the milliseconds of `2026-03-01T23:00:00Z` / one millisecond less / of `2026-06-30T22:00:00Z` / of `1999-12-31T23:00:00Z` / one less / of `2099-12-31T23:00:00Z` / the seconds of the first / `D1` with `.0` / `D1` as a text / `"2026-03-02"` / −1 / a number of 20 digits / null | 2026-03-02 / 2026-03-01 / 2026-07-01 / 2000-01-01 / skipped "date" for the other nine |
| P6 fields | `ITEM` / `ITEM` with `amount` 125.50 / with `amount` 0 / without `description` / without `description` and `transactionTitle` | `status` `BOOKED`, both dates `2026-03-02`, `amount` `-12550`, `currency` `NOK`, `description` `Example shop`, `title` `Purchase`, `creditor_name` `Example shop AS`, `creditor_account` `SYNTH-0002`, both debtor fields null, `type_code` `SYN`; description `Example shop` / `amount` `12550`, the two values are in the debtor fields, the creditor fields null / `amount` `0`, all four null / `fields.description` null, description `Purchase` / both fields null, description `""` |
| P7 incomplete | one `ITEM` / with `"errors":[]` / with `"errors":"E"` / `longer` 2 and two items / `longer` 2 and three / an item without `amount` and `date` / `"errors":["E"]` and an item with the status `X` / `longer` 1 and that item, without errors | `[]`, `pendingComplete` true / the same / `["errors"]` / `["not-shown"]` / `["not-shown"]` / `["skipped"]`, reason "amount" / `["errors","skipped"]` / `["not-shown","skipped"]`; `pendingComplete` false for the last six |
| P8 balance | the first text of G7; default profile / with `balance_type` "availableBalance" and "debit_positive" / with `"balance":null` / with `"balance":1e3` / `"currencyCode":"EUR"`, or null / `<html>` / `[]` | 150000, "balance", `referenceDate` null / −2050, "availableBalance", `referenceDate` null / `missing-balance-type` "balance" / `invalid-amount` / `unsupported-currency` / "json" / "shape" |
| P9 bank | adapter `enable-banking`, also with a profile that does not exist / profile `p9` or `constructor`, neither in `profiles` / `profile` null and 20 days | `wrong-adapter` / `profile-not-found` / the default profile with `consent_days` 20 |
| P9 settings, each in a profile that is valid without it | `booking_date_field` `booking_date`, or `value_date` / `balance_type` `booked` / `dedup_fields` `["entry_reference"]` / `dedup_fields` `["amount", "transaction_id"]`, or `["non_unique_id"]` / `pending_has_stable_id` true with `stable_id_field` `non_unique_id`, `description` or `entry_reference` | `unknown-field` for the first three / `unstable-field` for the last two; each with the id of the profile, the setting and the name that is refused |
| P9 order and result | `booking_date_field` `value_date` with `stable_id_field` `description` / `dedup_fields` `["entry_reference", "transaction_id"]` / a valid profile without `balance_type` / a profile with every value of the column "Example" in § Profiles | `unknown-field` for `booking_date_field` / `unknown-field` for `entry_reference` / the profile with `balance_type` "balance" / the profile unchanged |

### Out of scope of parsing

- Accounts in another currency than NOK, purchases whose amount may be in another currency, and currency conversion.
- Credit cards (§ Out of scope, follow-up task).
- What a caller does with an incomplete answer and a skipped item (`src/ingest/SPEC.md` § Incomplete answer and § SB1 route), and with `balance_check`
  (`src/reconcile/SPEC.md` § Balance check on the SB1 route).
- Checking an amount against the range of ingest (`src/ingest/SPEC.md` § Amounts), which ingest does itself.

### Open questions of parsing

None of these holds up building this part. They are checked by hand like those of fetching, before the first import; only the rule is reported, never the data.

- The sign of money out, and of a debt in a balance [?]. A wrong `amount_sign` turns every amount around, so this is checked first.
- `sb1.personal_client.api.non_unique_id` [?]: what `nonUniqueId` is, and whether it stays the same. If it does, a profile could use it; that is a change of this
  section, before the first import.
- Whether `date` changes when a pending item is booked, or later [?], and how long a purchase takes to be listed and booked (§ The day of a transaction).
- In which currency `amount` is when the purchase was in another one [?] (fact `sb1.personal_client.api.amount_format`). Such an item is skipped, so the answer stays
  incomplete while the window covers it.
- Which values `bookingStatus` has besides `PENDING` [V] and `BOOKED` [L] is unknown [?]. An item with another one is skipped, and the answer is then incomplete.
- Whether a large amount can come as a number with an exponent [?]. The item would be skipped, never read as a wrong amount.

<a id="cut-lists"></a>

## Cut lists

Specified in T190, built by T201, which is "the code task" below; § Out of scope of cut lists names what is left for later. This section says how the app finds out whether a list of transactions was
cut, without the fact `sb1.personal_client.api.row_limit`, for which the documentation gives no value [?]. The sections above already say what holds with it (the table "Approved text that changes").

**The rule above all others: a list never counts as complete when that was not shown.** Not shown means incomplete (`src/ingest/SPEC.md` § Incomplete answer): what arrived is
imported, and the imported day stays.

### What "shown" means

No request can show completeness without an assumption. These count here. None is documented [U]:

- **A1 One limit.** The server has one limit *L* of at least 1 item, the same for every request for transactions in one run of the import for one bank, whatever the account and the days.
- **A2 Cut by number only.** An answer without errors holds every item that the server has for the request at that moment, or exactly *L* of them when there are more. Which ones is not assumed.

A list with *n* items is **whole** when *n* < *M*, where *M* is a number of items that one answer has held, or 1 when that is higher. Proof: by A1 and A2 no answer has more than *L* items, so
*n* < *M* ≤ *L*, and a cut list has exactly *L*. Items that arrive or disappear between two requests change nothing in this, because each answer is judged by its own number.

What this cannot show: a limit that differs between requests or accounts, a cut by something else than the number (such as an age or a size), and a history that does not go back far enough. The
balance check can show a missing item later. It is never a reason to call a list complete.

### Assessment

| Way | Verdict | Why |
|---|---|---|
| Ask again for the two ends of the list, and look for a new item | not used | A new item shows a cut, or only that an item arrived. No new item shows nothing. With *L* = 3: ten items on one day (each request can give the same three); items on days 1, 5, 9 and 20 where the list has 1, 9 and 20 (the middle is never asked for); a server that ignores the days (the same list three times) |
| Ask for a **longer period** | used | One request. An answer with more items than the first list shows that the first list is whole. That list is one answer of one moment: nothing is joined, and no item can move out of sight. It holds even when the longer answer itself is cut or its days are read in another way, because only its number counts |
| A longer answer for **another account** | used only for a *close* list (below) | It needs A1 for all accounts, the weakest part of it. So it counts only where dividing can never help |
| Divide the window in two parts that are both whole | left to a follow-up | Right for each part. But the parts are asked for at different moments: an item that moves from the later part to the earlier one between the two requests can be in neither. So it needs more rules (§ Out of scope of cut lists, notes). And a list of one item, or of one day, can never be divided so |

**Close.** A list is *close* when it has at least one item, every item has a readable day (§ Parsing, Dates), and the last of these days is at most 2 days after the first. Parts of a window have to overlap
by two days (same notes), so one part would always hold all these items, and dividing could not help.

**Whole, in full.** A list with *n* items is whole when *n* < *M*, where *M* is the higher of 1 and the number of the longer period; or when it is close and *n* is below `others`, the highest number in an
answer for another account of the bank in the same run. So an empty list without errors is always whole (A1).

**An answer with errors is not judged.** A2 says nothing about it, and it is incomplete anyway, with the reason `errors`. So it costs no extra request and never has the reason `not-shown`.

### Requests

`fetchAccount` uses `transactionsRequest` **without a parameter `rowLimit`**, because no value is known to work. It sends:

1. **The first list**, for the window, with its retries as in § Requests and answers.
2. **The balance**, as before. It comes before the extra request, so that a fault in that one cannot cost the balance.
3. **The longer period**, from 366 days before `from`, to `to`: only when the first list has a list `transactions`, has no errors and is not whole yet, and the balance did not give `access-refused` or `rate-limited`.
   It is not sent for a `from` before `0001-01-01` either, because the day 366 days earlier could then not be written as `YYYY-MM-DD`.

The longer period is the only extra request. It is sent **once**, without a retry, and it takes the place of a retry that the first list did not need: one call sends at most `maxRetries` + 1 requests for
transactions, the extra one included, or 2 when `maxRetries` is 0. So when the first list came only with the last retry, no extra request is sent, and the list stays not shown until a later fetch. With
`maxRetries` 1, one retry is enough for that; with 2 or more there is room for one retry and the extra request.

**Faults in the extra request**: an error, or an answer that is not JSON, has no list `transactions` or has errors. That answer is not stored, and `longer` is null. The first list and the balance are kept, and the
list stays not shown. `requests.stoppedBy` has the error, which is `invalid-response` for an answer that is not JSON or has no list. It is null for an answer with errors, and for a `client-error`, because the
bank may refuse so long a period [?].

**Quota.** The limit is the one above, for each call. Nothing has to be counted over the accounts, because the most that a round can send does not rise. With *r* = `maxRetries` and *n* accounts:

| Round, requests for transactions | Before | Now |
|---|---|---|
| without a fault | *n* | at most 2 × *n* |
| at most, when no token is refused | *n* × (*r* + 1) | the same; 2 × *n* when *r* is 0 |
| at most, when tokens are refused | *n* × 2 × (*r* + 1) | the same; 3 × *n* when *r* is 0, because a call whose first list is refused sends nothing extra |

So 5 accounts with `max_retries` 2 still send at most 30, two such rounds within an hour at most the 60 that the bank normally allows [L], and every later account keeps its first list with all its retries. When the
quota is used up all the same, for example by another client, the extra request gets 429 and its list stays not shown. The next account then gets a 429 for its first list, and the route stops, as before.
Once the code task of T203 is built, the route stops already after the 429 to the extra request (`src/ingest/SPEC.md` § Numbers of other accounts).

**Time.** An extra request takes the place of a retry and has no wait before it. So the longest time after a stop signal (`src/import-command/SPEC.md` § Stop signal on the SB1 route) stays as it is, 124000 ms with the
values of the example; with `max_retries` 0 it is one `request_timeout_ms` longer. `TimeoutStopSec=` in `src/deployment/SPEC.md` still fits.

### What is stored for a cut list

`pages` still has exactly one text, and the parser sees nothing else. Its form is:

`{"longer":<n>,"others":<n>,"lists":[{"as":"first","from":"<day>","to":"<day>","answer":<body exactly as received>}]}`, without white space outside the body.

- `longer` is the number of items in the answer for the longer period, or `null`. That answer is not stored, because its other days are not imported. `others` is `othersMost`, or `null`.
- `lists` has exactly one entry: the first list, with the days of the window. It is a list, and the entry has `as`, so that dividing can add entries later and a text stored before that stays valid.
- **A text of the old form**, `{"rowLimit":<n>,"answer":<body>}`, gives "shape". None can exist: nothing was ever fetched while the row limit was unknown. So nothing is converted or deleted.

### What the parser gives

- **Shape.** Any other form gives "shape": `longer` or `others` that is not null or a safe integer ≥ 0 written with digits only; `lists` with no entry or more than one; another `as`; a day that is not a real date, or a
  `from` after `to`; days that are not those of `raw.window`; an `answer` that is not an object with a list `transactions` of objects.
- **Completeness is worked out again** from the text, by the rules above. The parser does not trust that the reader was right.
- **The batch and `skipped`** come from the first list only, as in § Parsing. So nothing of it is lost, no item counts twice, and no two lists are compared.
- **Reasons.** `not-shown` replaces `row-limit`: the list may have been cut. `errors` and `skipped` stay. The line of the import then has ` incomplete not-shown`. An answer with errors never has `not-shown`, so
  not all three reasons can come together any more: `errors` or `not-shown`, and with either also `skipped`.

### Types of cut lists

```ts
/** The same type as in § Types of parsing and profiles. */
export type Sb1Incomplete = "errors" | "not-shown" | "skipped";

/** What one call of `fetchAccount` sent for transactions. It holds numbers and an error only. */
export type Sb1RequestCount = {
  /** Requests for transactions, every try included. */
  readonly sent: number;
  /** The highest number of items in one answer without errors, the longer period included; null without such an answer. */
  readonly most: number | null;
  /** The error of the extra request (§ Requests, Faults), or null. */
  readonly stoppedBy: Sb1ReadError | null;
};

/** `fetchAccount` takes this beside `accessToken`, `link` and `window`. */
type ExtraMemberOfTheRequest = {
  /** The highest `most` of another account of the bank in this run. Absent or null: none. A safe integer >= 0, else RangeError. */
  readonly othersMost?: number | null;
};
```

`AccountFetch` also has `readonly requests: Sb1RequestCount`, which is `{ sent: 0, most: null, stoppedBy: null }` after a refusal before a request. `Sb1ReaderOptions` no longer has `rowLimit`. A wrong
`othersMost` is a mistake in the caller: `fetchAccount` rejects with the `RangeError`, whose text holds no value of the call, before its other checks. The code of the route in `src/ingest` does not change in the code task: it does not pass `othersMost` and does not use `requests` (§ Out of scope of cut lists).
What it does with both later is in `src/ingest/SPEC.md` § Numbers of other accounts (specified in T203).

### Acceptance criteria of cut lists

Tests use the stand-ins of § Acceptance criteria of fetching, and a fake server with a limit, a history, an order in which it cuts, and changes between requests. All values are invented.

- [ ] CL1 **Options and request.** `Sb1ReaderOptions` has no `rowLimit`, and no request has a parameter of that name; a `transactionsRequest` with one is still refused. With an `othersMost` of −1, 1.5 or `NaN`, `fetchAccount` rejects with a `RangeError` and sends nothing, also with an empty token.
- [ ] CL2 **Order.** `fetchAccount` sends the first list, the balance, and then at most the longer period, from 366 days before `from` to `to`.
- [ ] CL3 **No extra request** is sent for an empty list; a close list below `othersMost`; a list with errors; a body without a list `transactions`; a first list that failed; a balance with `access-refused` or `rate-limited`; a `from` before `0001-01-01`; and when the first list needed as many requests as one call may send (C7).
- [ ] CL4 **Faults.** For each error of a `GET`, and for an answer that is not JSON, has no list or has errors, the longer period is sent once, the first list and the balance stay as they were, `longer` is null, and `stoppedBy` is as in § Requests (null after a `client-error`).
- [ ] CL5 **Stored text.** `pages` has exactly the one text of § What is stored for a cut list, with the body unchanged. No item of the longer period is in the result. `requests` has the right numbers.
- [ ] CL6 **Parser, shape.** Each other form named in § What the parser gives, and a text of the old form, gives "shape". For any text the parser gives a result and never throws.
- [ ] CL7 **Parser, complete or not.** C1 to C8 give the named `incomplete`. An answer has `not-shown` exactly when it has no errors and its list is not whole. `pendingComplete` is false for every incomplete answer.
- [ ] CL8 **Facts.** With `api.row_limit` unknown, missing or of a wrong form, `sb1ReaderOptions` gives the options (Q5 and Q6, as changed below), `give` shows an address, and the import sends its requests. Each of the four facts that are still needed gives an error as before (SL14, as changed below).
- [ ] CL9 **Secrecy and wiring.** SF11 holds for the extra request, whose `op` is "transactions". `index.ts` also exports the type `Sb1RequestCount` and no other new name.
- [ ] CL10 **Invariants.** Property tests check all invariants below. Every fixture carries `"_synthetic": true`.

**Approved tests that change.** The tests phase of the code task changes only these, titles and comments included. The checks of the row limit itself go with that option. No other
check gets weaker: an account with items that gave a complete line before still gives one, because the fake bank now has older items. The one exception is the case with `max_retries` 1 and a 503, named below.

The fake bank `Sb1Bank` of `tests/helpers/import-command-sb1.ts` answers a request for transactions over more than 366 days with a list that has more items than that of the window, unless a test sets another answer. So an
account with items is complete, and it costs one request and one line `call transactions, status 200, attempt 1` more, after its balance. An account with an empty list, such as `acc-002`, or whose answer has errors costs none.

| Tests | Change |
|---|---|
| `src/adapters/sb1`: `sb1.reader.options`, `.types`, `.requests`, `.stored`, `.errors`, `.properties`, `.secrets`; `sb1.parse.types`, `.shape`, `.batch`, `.properties`, `.secrets` | no option and no parameter `rowLimit`; the new stored text, reason and member `requests`; the new bound on the requests for transactions. An answer with errors has no reason `not-shown` |
| `src/adapters/sb1/sb1.wiring.test.ts`; `sb1.invariants.test.ts` | the list of names with types has `Sb1RequestCount` (CL9); `TECHNICAL` may grow by 366 |
| `src/consent-command/sb1-reader-options.test.ts` | Q1: no row limit in the options or in the title. Q5 and Q6: the options of Q1, and no error. "Takes a row limit of 1 and one of 9 digits" goes, and the row limit leaves the list of wrong forms and the property on any texts. "Each fact" and "no error holds a part of the value" go over the four needed facts. "With two failing facts" counts 6 pairs, not 10 (SL14) |
| `src/consent-command/sb1-give.failures.test.ts` | nothing in the file itself. Its W14 comes from `tests/helpers/consent-sb1-give.ts`, which uses `api.base_url` |
| `src/import-command/run.sb1.examples.test.ts` | IX1, IX5 and "the same setup without bank-b": the new call line; IX1 also the list of requests. IX3: only the scope is unknown. IX4: the result of IX1. IX6: its calls are those without the new line, because the answer has errors. IX12: the new call line and four requests |
| `src/import-command/run.sb1.import.test.ts` | IB2 and IB3: the new call line, also where a second refresh comes between the accounts; the list of requests and periods, where `K-1` is also asked for from 2024-12-09. With `max_retries` 1 and one 503, `acc-001` is now `incomplete not-shown` and the code is 2 (C7). IB8, "each reason of a real answer": one answer with `errors skipped`, and one with `not-shown skipped` whose longer period has no more items |
| `src/import-command/run.sb1.codes.test.ts` | the new call line in the cases on `account-not-listed`, `not-linked`, `access-stored-invalid`, `consent-expired` for a part, and the end that passes after a refresh, where `SB1_CALLS.slice(0, 3)` becomes the first four. Every line with `done(` and every exit code stays |
| `src/import-command/run.sb1.two-banks.test.ts` | `OTHER_CALLS` and `expectOtherImported`: one more request for `bank-d`. In the first test five `GET`s for `bank-a`, and ten requests in all. The lines on stdout and the exit codes stay |
| `src/import-command/run.sb1.problems.test.ts` | the row limit leaves the list of wrong forms and the count in the comment; the case "with two causes" uses `api.base_url`; the new call line |
| `src/import-command/run.sb1.properties.test.ts` | "fact of the reader" uses `api.base_url`; `bank-d` gets four requests |
| `src/import-command/output.sb1.test.ts` | the name `not-shown`. Its list with all three reasons stays, because that function takes any list |
| `src/ingest/sb1-route.parse.test.ts`, `sb1-route.secrets.test.ts` | the new text and reason; "every reason at once" becomes one answer with `errors skipped` and one with `not-shown skipped` |
| the other `src/ingest/sb1-route.*.test.ts` | only where they write a stored text or a whole answer of the reader themselves: the days in the text, and `requests` |
| `tests/helpers/import-command-sb1.ts` | the fake bank as above; the facts without the row limit; `SB1_CALLS` with the new line for `acc-001`; `leaveResponse` with the days of its own window in the stored text, and `longer` 100, so that IX11 stays complete |
| `tests/helpers/consent-sb1.ts` | `api.row_limit` leaves `READER_NEEDED_KEYS`, which then has four facts, and the comment that counts them. A test can still add that fact to a facts file, for Q5, Q6, IX4 and CL8 |
| `tests/helpers`: `sb1-reader.ts`, `sb1-parse.ts` (`stored` takes `longer`, `others` and the days), `sb1-route.ts`, `consent-sb1-give.ts`, `import-command.ts` (the reasons in the form of a line); `fixtures/adapters/sb1/fetching.json`, `fixtures/consent-command/sb1.json` | the new options, facts, text, reason and member |

**These stay as they are**, and have to pass after the code task:

- The tests of T189, `src/reconcile/sb1-route.*.test.ts`, with BV1 to BV9 of `src/reconcile/SPEC.md`. `sb1-route.commands.test.ts` (BV5 to BV8) runs the real import through `tests/helpers/sb1-balance-chain.ts`, and expects
  complete lines and balances of later days that are compared. Both still hold: that helper, which stays too, sets only the answer for the window, and `Sb1Bank` answers for the longer period. In BV7 the answer of the
  third day has errors, so its line still ends in ` incomplete errors`, without a second reason. When one of these tests fails, the code task stops and reports it.
- The other tests of `src/adapters/sb1` and `src/consent-command`: they use an empty list, another part of the answer, or facts and options without looking at the row limit. Only the helpers and fixtures below them change.
- `src/import-command/run.sb1.secrets.test.ts`: "a complete import" still gives 0, by the fake bank. `entry.sb1.test.ts`: it sends no request for transactions.
- `src/ingest/incomplete-answer.*.test.ts`, and PX4 in `src/ingest/SPEC.md`: they use `row-limit` as an invented reason of a stand-in route.

No import list changes: the modules import what they import today.

**Approved text that changes.** The code task makes the earlier text in each of these places wrong. Its spec phase has changed them all, except the runbook in the last row, which T202 changes:

| Place | What holds instead |
|---|---|
| § Types of fetching, § Requests and answers, § What is stored, § Incomplete answers, § Facts and options of the reader, SF1, SF2, SF6, the setup of the examples, G1, G2, G6 | no `rowLimit` and no `&rowLimit=`; the new text of `pages`. The text of G6 is `{"longer":null,"others":null,"lists":[{"as":"first","from":"2026-03-01","to":"2026-03-31","answer":` + body + `}]}` |
| § Requests and answers, `fetchAccount`: "First the transactions, then the balance", and "Nothing else in it is checked" | the longer period can come after the balance. To decide on it, the reader looks at the errors of the first list, and at the number and the days of its items. That changes neither the stored body nor which result it gives: the answer is still judged when it is parsed |
| SF2, G2, SF11 | the two requests of G2 are those for an empty list (CL3). An extra request has its own log entry, with `op` "transactions" and `attempt` 1 (CL9) |
| § Requests and answers, Number of requests; the comment on `fetchAccount` ("Two requests, plus retries"); SF10; the last two invariants of fetching | for transactions at most the higher of `maxRetries` + 1 and 2, the extra request included. The body is stored unchanged in the text above, without a row limit |
| LT12, SF12 and SP11, the lists of names | they are read together with CL9 |
| § Open questions of fetching, the row limit | this section |
| § Types of parsing and profiles (`Sb1Incomplete`), § What the parser says of an incomplete answer, § Parsing (Shape), SP1, SP7, the first invariant of parsing, the setup of its examples, P1, P7 | `not-shown` in place of `row-limit`, and the shape above. In P1 to P7 the stored text has `longer` 100 and `others` null. In P7 "`rowLimit` 2" becomes `longer` 2. Its last row becomes two: with errors and an item with the status `X` `["errors","skipped"]`, and without errors, with that item and `longer` 1, `["not-shown","skipped"]` |
| `src/adapters/sb1/CLAUDE.md`, the three lines that name the row limit | what is stored with the answer, when an answer is never complete, and which facts arrive through options |
| `src/consent-command/SPEC.md` § Options of the reader: the row `rowLimit`, and "Nothing can be fetched while the row limit is unknown" | both go |
| the same file, the setup of Q1 to Q8, Q1, Q5 and Q6 | the setup has no `row_limit`, and Q1 gives the four values of the facts without `rowLimit`. Q5: `row_limit` is added as "unknown": as Q1. Q6: it is added as `0`, `03` or `1.5`: as Q1 |
| the same file, SL14: "each of the first five facts" | each of the first **four** facts. The fifth in the table is then `account_id_stable`, which is never an error (Q3). The rest of SL14 stays |
| the same file, W14 | the same with `api.base_url` "unknown" |
| the same file, its open questions: "Of the first five in § Options of the reader only `api.row_limit` is [?]. It stops `give` too" | none of the four needed facts is unknown, and none stops `give` |
| `src/import-command/SPEC.md` § One SB1 bank, With the facts of today; § Lines and exit codes of the SB1 route, the reasons; its open questions | the fact is not read; `not-shown` in place of `row-limit` |
| the same file, IB4: "IX3 and IX4 give the named lines" | only IX3 is a problem of step 2; IX4 is a usual import. The needed facts of the reader are four |
| the same file, "Not a test" below IB12: "once the two facts are known" | the condition goes: the login scope has a value, and the row limit is not needed. The try before first use stays |
| `src/import-command/SPEC.md` § Stop signal on the SB1 route | the formula holds for `max_retries` of at least 1. With 0 one `request_timeout_ms` is added |
| `src/import-command/SPEC.md` § Synthetic examples of the SB1 route: the setup, "SB1 calls", IX1, IX3 to IX6, IX11, IX12 | the facts have no row limit, and the bank has more, older items of `acc-001`, which are never imported. "SB1 calls" has one more `call transactions, status 200, attempt 1` after the first pair, and IX12 shows the first four lines. IX6 has the calls without that line. IX3 has only the scope unknown. In IX4 the row limit is unknown, and the result is that of IX1. In IX11 the stored answer has `longer` 100, and the result stays |
| `src/ingest/SPEC.md` § Quota (the table), § What is stored, and what is shown, § Parsing on the SB1 route, § Notes for the import command (the longest time), the setup of the examples of the SB1 route, RX3 | the numbers of § Requests above; the new text; `not-shown` in place of `row-limit`, in RX3 with `longer` 1 |
| `src/reconcile/SPEC.md` § Acceptance criteria on the SB1 route, the setup of BV5 to BV8 | nothing in BV5 to BV8. The setup says that the bank also has older items |
| `docs/runbooks/sb1-personal-client.md`: the status line ("while two facts are unknown"), the needed facts and the text below them, the reasons, and the question about the row limit | the login scope has a value, and the row limit is not needed. `not-shown` is explained: a quiet account can have it for long, and a `max_retries` of at least 2 leaves room for a retry and the extra request |

The fact `sb1.personal_client.api.row_limit` stays in `data/facts.json` as a record that the documentation has no value. No code reads it then, and a later facts session can take away its `next_check`.

### Invariants of cut lists

- For any items, any limit of at least 1, any order in which the fake server cuts, and any items that arrive, disappear or move between the requests: a list that counts as complete has every item of the window
  that the server held when it gave that list. This also holds for a server that ignores the days.
- An answer with errors, or a list that is not whole, never has an empty `incomplete`.
- For any answers, one call sends at most one extra request, and at most the higher of `maxRetries` + 1 and 2 requests for transactions in all.
- The batch has exactly the readable items of the first list, whatever the longer period gave.

### Synthetic examples of cut lists

Setup of § Synthetic examples of fetching, and `othersMost` null. The fake server gives at most 3 items. Days are in March 2026, and each item has another amount. "Requests" are those for transactions.

| # | Server | Expected |
|---|---|---|
| C1 empty | no item | complete, 1 request, `most` 0 |
| C2 ordinary | items on 5 and 12, and two in January | complete with 2 items, 2 requests, `longer` 3, `most` 3 |
| C3 one day | ten items on 9 | `["not-shown"]` with 3 items, 2 requests, `longer` 3 |
| C4 the middle | items on 1, 5, 9 and 20; the first list has 1, 9 and 20 | `["not-shown"]` with 3 items, 2 requests, `longer` 3 |
| C5 days ignored | items on 1, 5, 9, 20 and 25; every request gives 1, 9 and 20 | `["not-shown"]` with 3 items, 2 requests, `longer` 3 |
| C6 quiet | one item on 9, and none before; `othersMost` null / 3 / 1 | `["not-shown"]`, 2 requests / complete, 1 request / `["not-shown"]`, 2 requests |
| C7 retries | that of C2; the first list comes at once, with `maxRetries` 0 / after one 503, with 1 / after one 503, with 2 / after two 503, with 2 | complete, 2 requests / `["not-shown"]`, 2 requests / complete, 3 requests / `["not-shown"]`, 3 requests; `longer` is null for the second and the last |
| C8 errors | one item on 9, in an answer with `"errors":["E"]` | `["errors"]` with 1 item, 1 request, `longer` null, `most` null |

### Config options of cut lists

None is new, and none changes.

### Out of scope of cut lists

This section is the first part of the work, and it can be merged on its own: what it lacks makes a list `not-shown`, never complete. The rest is specified later, in this order:

- T201 builds this section, CL1 to CL10, in `src/adapters/sb1` and `src/consent-command`. T202 changes the runbook, because a feature task may not write it.
- T203 has specified how the route tells the reader how long the answers for other accounts were: `src/ingest/SPEC.md` § Numbers of other accounts. The code task is in § Out of scope of the SB1 route there. Until it is built the route
  passes no `othersMost`, so an account with few items, and none older, stays `not-shown`. Afterwards that holds for a close list that no busier account comes before, and for a list that is not close.
- Follow-up task: SB1 adapter: divide the window of a cut list, within the quota (spec). Until it is built, a list that no longer period and no other account shows to be whole stays `not-shown`.

**Notes for the spec about dividing.** T203 has settled the earlier note about other accounts. These were found while this section was written. They are not approved rules, and that spec checks them again [U]:

- *Quota.* Dividing needs more requests than unused retries leave, so it needs one number for all accounts of the bank. The route can count, because it knows all links. The number can come from the placeholder fact
  `sb1.personal_client.api.requests_per_hour` [?], which has only digits; while it is unknown no window is divided, and nothing is refused. With at most half of it for one run, two runs within an hour fit. Every later
  account has to keep its first list with all retries. Each request for a part adds at most `request_timeout_ms` to the time after a stop signal.
- *Parts.* Two parts have to overlap by two days. Each of these is then inside one of the parts and not at its edge, so a server that leaves out the first or last day of a period [?] leaves out no day between them. The
  shortest period that can be divided so has 4 days.
- *A move between two requests.* It is not enough that all parts are whole. Say that the earlier part is asked for, then an item moves from day 20 to day 3, and then the later part is asked for: the item is in neither.
  Asking again for every part except the last, and comparing the two answers, can show it. A comparison can use only the day and the signed amount: the id may change over sessions [V], and status and texts can change
  when an item is booked.
- *Joining.* For each day and amount, the items of the one list that has most of them: an item in two parts then counts once, look-alikes keep their number, and nothing of the first list is lost.

Not planned: looking for the row limit by requests to the bank; sending `rowLimit`; keeping the highest number of an earlier run, which would need a new stored field; asking for the list of accounts once for several
accounts; an item that can never be read (`src/ingest/SPEC.md` § Out of scope of an incomplete answer).

### Open questions of cut lists

None holds up the code.

- Whether A1 and A2 hold at the bank [U], above all whether all accounts have one limit. The user of the app compares one month of a busy account with the bank by hand.
- Whether the API takes a period of more than a year [?]. If not, no list with items is shown to be whole until a follow-up is built.
- `sb1.personal_client.api.requests_per_hour` [?]: the digits of the limit in `sb1.personal_client.api.request_limits`, by `pnpm task facts sb1.personal_client.api.requests_per_hour`. Only the follow-up about dividing needs it.
- An account with a close list and no older items stays incomplete until the code task of T203 is built and a busier account of the bank comes before it in the config (`src/ingest/SPEC.md` § Numbers of other accounts) [U: accepted].
  A list that a later item makes not close, without older items, waits for the follow-up about dividing. The alert "import stopped" can follow although nothing is missing.

