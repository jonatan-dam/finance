---
id: T021
title: Enable Banking adapter tests and implementation
module: adapters/enable-banking
type: feature
risk: security
spec: src/adapters/enable-banking/SPEC.md#adapter-interface
allow_deps: false
paths: []
created: 2026-12-13
---
## Goal
Implement the Enable Banking adapter specified in `src/adapters/enable-banking/SPEC.md` (§Adapter
interface, §Profiles), approved at the T005 spec gate (`docs/tasks/T005-enable-banking-adapter.md`).
Tests first from acceptance criteria A1–A28 and the synthetic examples, using recorded-shape
synthetic responses through an injected fake HTTP client, a fake clock and sleep, and an RSA key pair
generated at test time; then the implementation, through the normal tests, plan and implement gates.
No test touches the network.

## Acceptance criteria (copied from the approved SPEC section)

From `src/adapters/enable-banking/SPEC.md` §Acceptance criteria → "Adapter interface (T005)". A1–A28
were approved at the T005 gate; A4–A7 and A24 are amended in T021 (draft, awaiting spec gate). The
synthetic examples X1–X30 (X26–X30 new in T021) are part of A28.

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

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done. All 7 plan steps are complete and `pnpm check` passes.
  The task is ready for review (`/review-task`, `/security-pass`) and the next runner gate.
- **Done (implement session, 2026-12-13):** commits "T021: field lists and setup checks",
  "T021: pure transaction and balance parsers", "T021: request token and HTTP transport with retries
  and error mapping", "T021: consent operations, account fetch and public re-exports". The stubs and
  the eslint-disable line are gone; `index.ts` holds only re-exports. Approved tests, helpers and
  fixtures were not touched.
- **Next step:** the runner moves the task to review. Follow-ups: move the shared types to core
  (needs SPEC changes); sync the SPEC status line (the T021 amendment still says draft); a SPEC
  wording pass for the SPEC-QUESTIONs below.
- **Failing checks:** none. Module tests: 9 files, 288 passed (parametrised cases counted).
- **Files changed:** src/adapters/enable-banking/fields.ts, setup.ts, json.ts, parse.ts, jwt.ts,
  transport.ts, adapter.ts, index.ts; docs/tasks/T021-enable-banking-adapter-implementation.md;
  docs/STATUS.md
- SPEC-QUESTION (still open in the SPEC wording, implemented as the plan's [L] decisions): how the
  description handles blank strings; what `fields.status` and `fields.remittance_information` hold;
  which index a balance `invalid-amount` carries; which shape checks `fetchAccounts` makes.
- SPEC-QUESTION: HTTP statuses outside 2xx/4xx/5xx are mapped to `client-error` and not retried [U].
- SCOPE: moving the shared types to `src/core` is a follow-up task [L].
- Earlier phases: spec ("T021: hand-off spec"), tests (seven sessions, 260 tests on stubs), plan
  ("T021: hand-off plan", 7 steps).

## Decisions and assumptions (with labels)
- Owner brief (2026-12-13): feature, module adapters/enable-banking, risk security, no new
  dependencies unless the task explicitly allows one (it does not).
- Criteria A1–A28 come from the SPEC section approved under T005 [V].
- The task also parses amounts into integer øre (A19–A22, A24), so the reviewer checks money
  handling too [L].
- Facts are read by id. The `enable_banking.api.*` facts are [V]; fixtures follow the checked API
  shapes. No literal limits or endpoints in code: they come in through options from facts or config.
- `enable_banking.access_limit_unit` and `enable_banking.consent_length_per_bank`: use their current
  labels. While either is [?], behaviour treats it as unknown: no assumed access limit and no assumed
  consent length. At task creation `access_limit_unit` is [?] and `consent_length_per_bank` is [V]
  (check again before the tests phase).
- Shared types (`FetchedTransaction`, `FetchBatch`, `AccountBalance`, `IsoDate`) may move to
  `src/core` here, as T005 noted [L]; the plan phase decides.
- The config fields the adapter reads are expected from T011 [L]; check before the tests phase.
- No new dependency: JWT signing uses Node's built-in crypto [U]; if that proves insufficient, stop
  and ask rather than add one.
- Synthetic fixtures only, each with `"_synthetic": true`. No credentials of any kind: no real keys,
  tokens or account data.
- Out of scope: a Mock ASPSP smoke test (later, opt-in task).
- Spec phase (2026-12-13): the facts were checked before the tests phase. `enable_banking.api.*` are [V]
  (checked 2026-12-12); `consent_length_per_bank` is [V] (2026-12-13); `access_limit_unit` and
  `pending_date_range` are still [?]. Neither of the two [?] facts changes adapter behaviour: the
  adapter is stateless, and the window coverage of pending items is an ingest question.
- T011 is merged: `AspspConfig`, `EnableBankingConfig`, `BankConfig.aspsp` and
  `BankProfile.balance_type` are exported by `src/config` [V, `src/config/types.ts`].
- SPEC amendment from the checked facts, without a decision needed [V]: the `POST /auth` and
  `POST /sessions` field names; a `null` `continuation_key` ends paging; the error code is in the
  body's `error` field; `kid` is the aggregator's application id (the `Signer.keyId`).
- `iat`/`exp` are whole seconds (RFC 7519 NumericDate); the API does not state the unit [L].
- `validUntil` is sent as `Date.toISOString()` (millisecond form, `Z`) [L]; the API takes a date-time.
- Owner decisions at the spec interview (2026-12-13), all app requirements:
  - Accounts without a `uid` in the `POST /sessions` answer are left out and counted in
    `ConsentSession.accountsWithoutUid`.
  - `SessionStatus` gains `status` (as delivered); `active` is true only for `AUTHORIZED`.
  - Balances keep the sign as delivered; `amount_sign` applies only to transactions.
  - The per-bank consent maximum is set by hand as the profile's `consent_days`; no `GET /aspsps` in
    the adapter, which keeps the six endpoints of A3.
  - `psu_type` is always `"personal"`; no config option.
  - The `amount_sign` fallback stays for transactions without an indicator, although the API marks
    the indicator as required.
- The `GET /sessions/{id}` answer is assumed to carry the end date at `access.valid_until`, as the
  `POST /sessions` answer does [L].
- No new config options and no new facts needed.
- Plan phase (2026-12-13), details in `docs/tasks/T021-plan.md` § Decisions:
  - Shared types stay in the adapter's `types.ts` for T021; the move to core is a follow-up [L].
  - The four SPEC-QUESTIONs are answered as implementation decisions [L]. The nested source paths of
    the creditor, debtor, balance-after and exchange-rate fields are [U], as the SPEC says.
  - HTTP statuses outside 2xx/4xx/5xx map to `client-error`, not retried [U].
  - The constant-time state compare uses `node:crypto`, which the boundary test allows [V,
    `tests/helpers/boundaries.ts`]. Zero amounts use core `negate`/`abs` to avoid `-0` [V, `src/core/money.ts`].
- Implement phase (2026-12-13): the plan was followed with its file layout. These details were not
  in the plan. They were decided here, and no approved test covers them either way:
  - Date fields count only as valid `YYYY-MM-DD` calendar dates (after trimming). Any other form
    counts as absent, so a date that is needed gives `missing-date` [L].
  - A `credit_debit_indicator` that is neither `DBIT`, `CRDT` nor blank gives `invalid-amount` with
    the item index; it does not fall back to `amount_sign` [L].
  - An item whose `status` is not a string, or a transaction or balance amount whose `currency` is
    not a string, gives `invalid-response` "shape" [L].
  - `revokeSession` does not read the 2xx body, so an empty 204 answer is a success (A16's JSON test
    leaves DELETE out) [L].
  - In the `POST /sessions` answer, an account with a uid but no string `currency` gives "shape".
    A non-object entry counts as an account without a uid [L].
  - `fetchAccounts` with no links makes no token and sends no request [L].
  - `parse.ts` stops at the first item error with a file-private exception class that it catches
    itself; no exception leaves the parsers [L].
