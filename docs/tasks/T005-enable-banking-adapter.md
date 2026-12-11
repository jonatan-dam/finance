---
id: T005
title: Enable Banking adapter (spec)
module: adapters/enable-banking
type: spec-only
risk: security
spec: src/adapters/enable-banking/SPEC.md#adapter-interface
allow_deps: false
paths: []
created: 2026-12-06
---
## Goal

Write `src/adapters/enable-banking/SPEC.md`: the bank-agnostic adapter interface, request signing
with the app key held only on the production machine, consent handling, read-only scope, error and
rate-limit behaviour, and the profile schema for bank quirks. No code.

## Acceptance criteria (copied from the approved SPEC section)

Tests use an injected fake `HttpClient` that records requests, a fake clock and sleep, and an RSA key
pair generated at test time. No test touches the network.

- [ ] A1 Every request has `Authorization: Bearer <jwt>`. The JWT verifies with the test public key under RS256, and its header is exactly `{"alg":"RS256","typ":"JWT","kid":<signer.keyId>}`. Its claims are exactly `iss`, `aud`, `iat`, `exp`, from options and the fake clock, with `exp − iat = jwtLifetimeSeconds`.
- [ ] A2 Within one method call, every request (retries included) carries the same token. Two calls with the clock advanced make tokens with different `iat`.
- [ ] A3 Every request URL starts with `options.baseUrl`. Across all operations the only method and path pairs sent are `POST /auth`, `POST /sessions`, `GET /sessions/{id}`, `DELETE /sessions/{id}`, `GET /accounts/{uid}/transactions` and `GET /accounts/{uid}/balances`.
- [ ] A4 `startAuthorization` sends one `POST /auth` containing the bank, country, `validUntil`, redirect URL and state, and returns the answer's `url`. The body requests no payment scope.
- [ ] A5 `completeAuthorization` with `state ≠ expectedState` returns `state-mismatch` and sends no request. With equal states it sends one `POST /sessions` and returns `sessionId`, `validUntil` and the accounts' uid and currency.
- [ ] A6 `sessionStatus` and `revokeSession` send one `GET` and one `DELETE` to `/sessions/{id}` respectively, with the id percent-encoded.
- [ ] A7 `fetchAccounts` follows `continuation_key` until a page has none. The second and later requests carry the previous key, and `pages` holds the bodies in request order.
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
- [ ] A24 `parseBalances` returns the first balance whose `balance_type` equals the profile's, with a signed øre amount and its reference date. None returns `missing-balance-type`.
- [ ] A25 `checkBank` returns `wrong-adapter`, `profile-required`, `profile-not-found`, `missing-profile-setting`, `unknown-field` and `unstable-field` for their cases, in the order given in §Profiles. A valid bank returns its profile unchanged.
- [ ] A26 `consentValidUntil(now, d, max)` returns `now + d × 24 h` when `d ≤ max`, and `consent-too-long` when `d > max`.
- [ ] A27 The module imports only `src/core/index.ts` and `src/config/index.ts` (boundary test). It has no disk access and does not use the global `fetch`.
- [ ] A28 Every synthetic example below passes as a test, and every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)

- **Phase and state:** spec written; done, awaiting the spec gate (`pnpm task approve T005 spec`).
- **Done:** owner interview (3 rounds, 11 questions). SPEC sections Adapter interface (signing, consent,
  fetching, errors and retries, parsing) and Profiles, acceptance criteria A1–A28, invariants,
  examples X1–X25, config options, out of scope and open questions. Module CLAUDE.md invariants
  updated. 8 placeholder facts `enable_banking.api.*` and `enable_banking.access_limit_unit` added.
  Follow-up task T011 (config fields) created. Commit "T005: hand-off spec".
- **Next step:** owner runs `pnpm task facts` for the new `enable_banking.api.*` facts, then the spec
  gate. The tests phase must build fixtures on the checked API shapes.
- **Failing checks:** none (`pnpm public:check` PASS).
- **Files changed:** src/adapters/enable-banking/SPEC.md, src/adapters/enable-banking/CLAUDE.md,
  data/facts.json, docs/tasks/T005-enable-banking-adapter.md, docs/tasks/T011-config-enable-banking.md,
  docs/STATUS.md
- SPEC-QUESTION: API response shapes and JWT claims are [U] until facts `enable_banking.api.*` are checked.

## Decisions and assumptions (with labels)

- Bank-agnostic; quirks are instance-config profiles, not code (ADR 0003).
- Requests are signed with the app owner's own RSA key [V]; the key never touches the development
  machine.
- A Mock ASPSP test bank exists [V] but needs an account. Decided: tests use a fake HTTP client,
  synthetic fixtures and a key pair generated at test time; no network in tests or CI. A Mock ASPSP
  smoke test is a later, opt-in task.
- Consent length per bank [?]; PSD2 allows up to 180 days [V]. `consentValidUntil` refuses
  `consent_days` above the PSD2 maximum instead of clamping.
- Consent is two adapter steps (`startAuthorization`, `completeAuthorization`). The browser, redirect
  endpoint, `state` making and uid-to-account linking belong to the composition root.
  `completeAuthorization` checks `state` itself before any request.
- Raw first: fetching returns raw bodies; `parseTransactions` / `parseBalances` are pure, so ingest can
  store raw responses before parsing.
- Per-account results. A consent-expired answer fails the remaining accounts of the call without
  requests; other failures stay per account and per part (transactions, balances).
- Retries: only GET, only after network or 5xx, at most `max_retries` with a fixed backoff. Rate-limit
  answers (429 or a bank-limit code) are never retried. POST/DELETE are never retried.
- The adapter is stateless; the daily fetch limit is enforced by the ingest schedule.
- The caller passes an explicit whole-day window; the adapter follows pagination to the end, bounded
  by `max_pages` and a repeated-key check.
- A bank on this route must name a profile (no default profile). A profile that names
  `transaction_id` in `stable_id_field` or `dedup_fields` is refused (`unstable-field`) [V, fact
  `enable_banking.pending_id_stable_on_booking`].
- NOK accounts only: another currency yields `unsupported-currency` for that account.
- Balances are returned; the profile's new `balance_type` picks the type, and a missing type is an
  error, never a guess.
- Items with a status other than BOOK/PDNG are skipped and reported, not errors [L].
- Sign: `credit_debit_indicator` wins; `amount_sign` applies only when the indicator is absent [L].
- API shapes (paths, field names, JWT claims, error body) are [U] until facts
  `enable_banking.api.*` are checked; the adapter takes fact values through options.
- Config follow-up: `banks[].aspsp`, `profiles.<id>.balance_type`, `adapters.enable_banking.*` go into
  the config schema in task T011.
- Shared types `FetchedTransaction`, `FetchBatch`, `AccountBalance` (and `IsoDate`) move to
  `src/core` in the implementation task [L].
