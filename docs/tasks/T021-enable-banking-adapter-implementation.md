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
- **Phase and state:** tests phase done; awaiting the tests gate. `.vitest/` is removed. Earlier,
  tests sessions ended in a hand-off restart because the runner's tests postcondition "the working tree is not clean
  afterwards" (`scripts/task.mjs`) fails on the untracked `.vitest/json/output.json`. An earlier tests
  session made that JSON test report by mistake (`vitest.config.ts` does not write it). This role
  may not delete it. The owner must run `rm -r .vitest` and could add `.vitest/` to `.gitignore`.
  Spec phase done earlier (SPEC amendment for A4–A7, A24, X26–X30; commit "T021: hand-off spec").
- **Done (seventh tests session, 2026-12-13):** another restart cause: the runner's tests postcondition
  compares against HEAD at the start of the phase run (`scripts/task.mjs`, `base`), so a session that
  changes no test file fails with "no test file was added or changed". The sixth session changed none.
  This session found a real gap and filled it: A16 for the pure parsers (a stored page or balances body
  that is not JSON gives `invalid-response` "json"; one without the `transactions` or `balances`
  array gives "shape"; an empty transactions array is valid). Six tests added to `eb.parse.test.ts`.
  Checked: `pnpm typecheck` PASS, module 260 tests, 249 fail ("not implemented" or the empty field
  lists), 11 pass (static and fixture checks), `pnpm fixtures:check` PASS.
- **Done (sixth tests session, 2026-12-13):** `.vitest/` is gone now; this session did not make it
  again. Checked again: `pnpm typecheck` PASS, 243 adapter tests fail ("not implemented", or the two
  empty field lists), `pnpm fixtures:check` PASS. No test or stub changed. The tests gate can run.
- **Done (fifth tests session, 2026-12-13):** found the cause of the restarts (above). No test or stub
  changed. Commit "T021: hand-off tests".
- **Done (tests phase, earlier sessions):** interface stubs in `src/adapters/enable-banking/index.ts`
  (every function throws "not implemented"; `ENABLE_BANKING_FIELDS` and `UNSTABLE_FIELDS` empty) and
  `types.ts` (the SPEC's types). No implementation was on the branch (step 1a does not apply).
  Shared test helpers in `tests/helpers/enable-banking.ts`: fake `HttpClient` that records requests,
  fake clock and sleep, log collector, RSA key pair made at test time, synthetic item and page builders.
  Fixture `fixtures/adapters/enable-banking/shared-setup.json` (the SPEC's shared setup, `"_synthetic": true`).
  An earlier tests session wrote the helpers, stubs and the first four test files but ended without a
  hand-off; this session checked their coverage and failure reasons, added the other five files,
  and ran the checks.
- **Test files** (pnpm typecheck PASS; 260 tests, 249 fail, 11 pass):
  - `eb.signing.test.ts`: A1, A2, X1. Fails: "not implemented".
  - `eb.consent.test.ts`: A4, A5, A6, X19, X20, X26, X27, X28. Fails: "not implemented".
  - `eb.fetch.test.ts`: A3, A7, A8, A9, A13, A15, X10, X11, X12, X17, X29. Fails: "not implemented".
  - `eb.errors.test.ts`: A10, A11, A12, A14, A16, X13, X14, X15, X16, X18. Fails: "not implemented".
  - `eb.secrets.test.ts`: A17, X25 (31 scenarios across every I/O error kind; no secret, JWT or
    signature in any log entry or error). Fails: "not implemented".
  - `eb.parse.test.ts`: A18–A24, X2–X9, X21, X22, X30, and A16 for the parsers (json and shape on
    stored bodies). Fails: "not implemented".
  - `eb.parse.properties.test.ts`: the parsing invariants (booked ⇔ bookingDate ≠ null, integer
    amount, exact `fields` keys, sign rule, pure and clock-independent, balance sign as delivered),
    fast-check with the fixed seed from the helpers. Fails: "not implemented".
  - `eb.setup.test.ts`: A25 (checkBank order of § Profiles), A26 (consentValidUntil), X23, X24, and
    the two field lists. Fails: "not implemented", and the two lists fail on a wrong value (empty).
  - `eb.boundaries.test.ts`: A27 (static: imports only core and config, no fs, no global fetch; run
    time: no node:fs call and no global fetch while every operation runs) and A28 (every module
    fixture has `"_synthetic": true`). The run-time tests fail: "not implemented". The 11 static
    and fixture checks pass already: they guard the stubs as well as the later implementation.
- SPEC-QUESTION: § Parsing says "the `remittance_information` strings joined with one space,
  trimmed", but X2 (`["COFFEE"," SHOP 1 "]` → "COFFEE SHOP 1") needs each string trimmed before the
  join. Is each string trimmed first, or is inner whitespace collapsed? The tests assert X2 as given,
  plus only cases where both readings agree.
- SPEC-QUESTION: which `index` does `invalid-amount` carry for a bad balance amount? The tests check
  only the kind for balances.
- SPEC-QUESTION: which values do `fields.status` (the code as delivered or the mapped status) and
  `fields.remittance_information` (an array in the source) hold? The tests do not assert them.
- SPEC-QUESTION: does `fetchAccounts` check the shape of a transactions page or balances body (for
  example a JSON array instead of an object), or only `parseTransactions`/`parseBalances`? The tests
  assert "shape" only in the parsers, and a `transactions` value that is not an array counts as missing.
- **Next step:** the owner runs the tests gate (`pnpm task approve T021 tests`). A new tests session
  only passes the runner if it changes a test file, so do not start one without a reason. Then the plan phase (the plan
  decides whether the shared types move to `src/core`).
- **Failing checks:** the new tests fail as intended. The third and fourth sessions checked again:
  `pnpm typecheck` PASS, 243 fail on "not implemented" or the empty field lists, and there are no
  type, syntax or import errors. `pnpm fixtures:check` PASS. `pnpm public:check` failed only on
  `.vitest/json/output.json`, which is now gone (sixth session).
- **Files changed:** src/adapters/enable-banking/{index.ts, types.ts, eb.*.test.ts},
  tests/helpers/enable-banking.ts, fixtures/adapters/enable-banking/shared-setup.json,
  docs/tasks/T021-enable-banking-adapter-implementation.md, docs/STATUS.md
- No open TEST-DISPUTE or SCOPE lines; four SPEC-QUESTION lines above.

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
