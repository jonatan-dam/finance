# Plan: T021 Enable Banking adapter tests and implementation

Spec: `src/adapters/enable-banking/SPEC.md` §Adapter interface, §Profiles (T005, T021 amendment; spec and
tests gates passed). Approved tests: `src/adapters/enable-banking/eb.*.test.ts` (9 files, 260 tests) and
`tests/helpers/enable-banking.ts`. These are frozen. No new dependency (`allow_deps: false`).

Module layout (own flat files only: the A27 boundary test allows `./x.js`, `../../core/index.js`,
`../../config/index.js` and `node:` built-ins outside its forbidden list):

| File | Holds |
|---|---|
| `types.ts` | unchanged (SPEC types) |
| `fields.ts` | `ENABLE_BANKING_FIELDS`, `UNSTABLE_FIELDS` |
| `setup.ts` | `checkBank`, `consentValidUntil` |
| `json.ts` | small total readers over `unknown` (`parseJson`, `isObject`, `str`, `strOrNull`) shared by parse and adapter |
| `parse.ts` | `parseTransactions`, `parseBalances` |
| `jwt.ts` | `makeToken(signer, options, now)` |
| `transport.ts` | one HTTP exchange with retries, response mapping, log entries |
| `adapter.ts` | `createEnableBankingAdapter` (consent operations, `fetchAccounts`) |
| `index.ts` | re-exports only; stubs and the eslint-disable line removed |

## Steps (at most 7)

1. **Field lists and setup checks**: `fields.ts`, `setup.ts`, `index.ts`. Fill the two lists as the SPEC
   gives them (`UNSTABLE_FIELDS = ["transaction_id"]`). `checkBank` returns the first error in the
   §Profiles order (wrong-adapter, profile-required/not-found, missing `balance_type`, then
   `booking_date_field`, `stable_id_field`, `dedup_fields` in list order against the lists, then the
   `booking_date_field` date-field rule) and the profile object unchanged on success.
   `consentValidUntil` adds `consentDays × MS_PER_DAY` (a named unit constant, not a limit) and returns
   `consent-too-long` when `consentDays > maxDays`. `index.ts` re-exports these; the other stubs stay.
   Done when `pnpm test -- src/adapters/enable-banking/eb.setup.test.ts` passes.
2. **Pure parsers**: `json.ts`, `parse.ts`, `index.ts`. `parseTransactions` walks pages in order with
   one index across pages: per page `JSON.parse` failure → `invalid-response` "json"; not an object or
   no `transactions` array → "shape". Per item: status map (BOOK/PDNG, else `skipped`), currency
   exactly `"NOK"` else `unsupported-currency`, amount via core `parseMoney` (its strict grammar and
   two-decimal limit give `invalid-amount` with the index), sign rule with core `abs`/`negate` (no `-0`),
   dates and the fallback order, description, `fields` with every key of `ENABLE_BANKING_FIELDS`.
   `parseBalances`: json/shape checks, first entry with the profile's `balance_type`, sign as delivered,
   `referenceDate` or null, `missing-balance-type`. Both pure: no clock, no I/O.
   Done when `eb.parse.test.ts` and `eb.parse.properties.test.ts` pass.
3. **JWT and transport**: `jwt.ts`, `transport.ts`. `makeToken`: header and claims serialised in the
   SPEC's key order, base64url without padding (`Buffer#toString("base64url")`), `iat =
   floor(now()/1000)`, `exp = iat + jwtLifetimeSeconds`, signing input as UTF-8 bytes, signature from
   `signer.sign`. `send(op, method, url, pathTemplate, body, token)`: builds the `HttpRequest`
   (`Authorization: Bearer`, `content-type: application/json` when there is a body,
   `timeoutMs = requestTimeoutMs`), logs one `EbLogEntry` per attempt with exactly the five keys, maps
   the result in the SPEC order (transport → `network`; 2xx → parsed JSON or `invalid-response` "json";
   429 or code in `rateLimitedCodes` → `rate-limited` with `retry-after` read by `/^\d+$/`; code in
   `consentExpiredCodes` → `consent-expired`; other 4xx → `client-error` with the body's `error` string
   or null; 5xx → `server-error`). Only GET is retried, only after `network` or `server-error`, with
   `sleep(retryBackoffMs)` before each retry, at most `maxRetries` retries; `attempts` reported.
   Errors and log entries never hold a body, token, id, code, state or uid.
   Done when `pnpm typecheck` passes (behaviour is tested through steps 4 and 5).
4. **Consent operations**: `adapter.ts`, `index.ts`. `createEnableBankingAdapter` with
   `startAuthorization` (body keys `access.valid_until` = `validUntil.toISOString()`, `aspsp`, `state`,
   `redirect_url`, `psu_type: "personal"`; answer `url` must be a string, else "shape"),
   `completeAuthorization` (state compared in constant time before any signing or request:
   SHA-256 of both with `node:crypto` `createHash` and `timingSafeEqual`; then `POST /sessions`
   `{"code"}`; `session_id`, `access.valid_until` (a parseable date) and the `accounts` array required;
   accounts without a non-empty string `uid` counted in `accountsWithoutUid`), `sessionStatus`
   (`status` as delivered, `active` only for `"AUTHORIZED"`, `validUntil`), `revokeSession` (DELETE,
   returns null). Ids go in the path with `encodeURIComponent`. One token per method call, made after
   the no-request checks. Done when `eb.consent.test.ts` and `eb.signing.test.ts` pass.
5. **fetchAccounts**: `adapter.ts`. Window check first (`from > to` → `invalid-window` for every link,
   no token, no request). One token for the whole call. Per link in order: transactions with
   `URLSearchParams` (`date_from`, `date_to`, then `continuation_key` from page 2), loop check before
   the page-limit check, no request beyond page `maxPages`; then balances. After a `consent-expired`
   from either part, every later part of this and later links gets `consent-expired` with no request;
   earlier results are kept. Other failures stay per part. Done when `eb.fetch.test.ts`,
   `eb.errors.test.ts` and `eb.secrets.test.ts` pass.
6. **Wiring and boundaries**: `index.ts`. Only re-exports remain; remove the stubs and the
   `eslint-disable` line. Done when `pnpm test -- src/adapters/enable-banking` shows 260 of 260 passing,
   including `eb.boundaries.test.ts`, and `pnpm lint` is clean for the module.
7. **Full check and hand-off**: run `pnpm check`; record the decisions below (labelled) and the
   follow-ups in the task's Progress, then `/end-session`. Done when `pnpm check` passes.

## Files to touch
- `src/adapters/enable-banking/fields.ts` (new): the two field lists.
- `src/adapters/enable-banking/setup.ts` (new): `checkBank`, `consentValidUntil`.
- `src/adapters/enable-banking/json.ts` (new): total JSON readers.
- `src/adapters/enable-banking/parse.ts` (new): `parseTransactions`, `parseBalances`.
- `src/adapters/enable-banking/jwt.ts` (new): token creation.
- `src/adapters/enable-banking/transport.ts` (new): request, retry, mapping, logging.
- `src/adapters/enable-banking/adapter.ts` (new): `createEnableBankingAdapter`.
- `src/adapters/enable-banking/index.ts`: stubs replaced by re-exports.
- `docs/tasks/T021-enable-banking-adapter-implementation.md` (Progress), `docs/STATUS.md`.
- Not touched: `types.ts` (stays as is), the approved tests and helpers, any SPEC, `src/core`,
  `src/ingest`, `src/config`.

## Acceptance criteria
- [ ] A1 JWT header, claims, RS256: step 3, 4; `eb.signing.test.ts`
- [ ] A2 one token per call, new `iat` per call: steps 3–5; `eb.signing.test.ts`
- [ ] A3 base URL and the six method/path pairs: steps 4, 5; `eb.fetch.test.ts`, `eb.consent.test.ts`
- [ ] A4 `POST /auth` body, returns `url`: step 4; `eb.consent.test.ts` (X26)
- [ ] A5 state check, `POST /sessions`, accounts without uid, shape: step 4; `eb.consent.test.ts` (X20, X27)
- [ ] A6 session GET/DELETE, encoding, status/active: step 4; `eb.consent.test.ts` (X28)
- [ ] A7 continuation keys and query parameters: step 5; `eb.fetch.test.ts` (X10, X29)
- [ ] A8 pagination loop and limit: step 5; `eb.fetch.test.ts` (X11, X12)
- [ ] A9 invalid window, no request: step 5; `eb.fetch.test.ts`
- [ ] A10 GET retries and attempts: step 3; `eb.errors.test.ts` (X13, X14)
- [ ] A11 POST/DELETE never retried: step 3; `eb.errors.test.ts` (X19)
- [ ] A12 rate limit and `retry-after`: step 3; `eb.errors.test.ts` (X15, X16)
- [ ] A13 consent-expired propagation: step 5; `eb.fetch.test.ts` (X17)
- [ ] A14 other 4xx → client-error: step 3; `eb.errors.test.ts` (X18)
- [ ] A15 per-part failures: step 5; `eb.fetch.test.ts`
- [ ] A16 json/shape: steps 2–5; `eb.errors.test.ts`, `eb.parse.test.ts`
- [ ] A17 no secret in logs or errors: steps 3–5; `eb.secrets.test.ts` (X25)
- [ ] A18 status mapping and `skipped`: step 2; `eb.parse.test.ts` (X9)
- [ ] A19 sign rule: step 2; `eb.parse.test.ts`, `eb.parse.properties.test.ts` (X2–X4)
- [ ] A20 invalid amount, currency: step 2; `eb.parse.test.ts` (X5, X6)
- [ ] A21 dates: step 2; `eb.parse.test.ts` (X7, X8)
- [ ] A22 fields and description: step 2; `eb.parse.test.ts`, `eb.parse.properties.test.ts`
- [ ] A23 batch, `rawRef`, determinism: step 2; `eb.parse.test.ts`, `eb.parse.properties.test.ts`
- [ ] A24 balances: step 2; `eb.parse.test.ts` (X21, X22, X30)
- [ ] A25 `checkBank` order: step 1; `eb.setup.test.ts` (X24)
- [ ] A26 `consentValidUntil`: step 1; `eb.setup.test.ts` (X23)
- [ ] A27 boundaries, no fs, no global fetch: steps 1–6; `eb.boundaries.test.ts`
- [ ] A28 synthetic examples and fixtures: steps 1–6; all module tests, `pnpm fixtures:check`

## Decisions (implementer follows these; record them in Progress)
- **Shared types stay in the adapter** [L]. The SPEC's open question says moving `FetchedTransaction`,
  `FetchBatch`, `AccountBalance` and `IsoDate` to `src/core` touches the core, config and ingest SPECs.
  That needs a spec gate, and this phase may not change a SPEC. `types.ts` stays structurally equal to
  `src/ingest/types.ts`. Follow-up task: move them to core with the SPEC changes.
- **Description** (SPEC-QUESTION 1) [L]: trim each `remittance_information` string, drop the blank
  ones, join with one space. X2 needs this, and it gives the same result as the other reading in
  every other test. Non-string entries are ignored. A SPEC wording fix is a follow-up.
- **`fields` values** (SPEC-QUESTION 3) [L]: `status` is the code as delivered (`"BOOK"`, `"PDNG"`);
  `remittance_information` is the description, or null when it is "". `amount` is the signed øre
  integer string; `currency` is `transaction_amount.currency`. Nested source paths, all [U] as the SPEC
  says: `creditor_name` ← `creditor.name`, `debtor_name` ← `debtor.name`, `creditor_account` /
  `debtor_account` ← the account object's `iban`, else `other.identification`;
  `balance_after_transaction` ← `balance_after_transaction.amount` in signed øre as delivered, null
  when absent, `invalid-amount` with the item index when present and not parseable;
  `exchange_rate` ← `exchange_rate.exchange_rate`; `instructed_amount` / `instructed_currency` ←
  `exchange_rate.instructed_amount.amount` / `.currency` as delivered. Only string values are read;
  any other type gives null.
- **Balance `invalid-amount` index** (SPEC-QUESTION 2) [L]: the entry's index in the `balances` array.
  A balance in a currency other than NOK gives `unsupported-currency`.
- **Shape checks in `fetchAccounts`** (SPEC-QUESTION 4) [L]: the fetch reads only `continuation_key`.
  A transactions page that is JSON but not an object, or whose key is neither a string, null nor
  absent, gives `invalid-response` "shape". The `transactions` array and the balances body's content
  are checked only by the parsers. The balances body gets only the JSON check.
- **Statuses outside 2xx, 4xx and 5xx** (1xx, 3xx; the client never follows redirects) [U]: the SPEC
  does not list them. Map them to `client-error` with the status and the body's code; not retried.
  Raise it as a SPEC-QUESTION.
- **Dates in answers**: `access.valid_until` must be a string that `Date.parse` accepts; otherwise
  "shape" [L]. Account `currency` must be a string; otherwise "shape" [L].

## Risks
- `-0` money: negating a zero amount with `0 - x` or unary minus gives `-0`, and `toBe(0)` fails on it.
  Use core's `negate`/`abs`, which normalise [V, `src/core/money.ts`].
- Secret leaks through error objects or exceptions: never build an error from a body, a URL or a caught
  exception message. `JSON.parse` sits in a try/catch that returns only `{detail: "json"}`. Log entries
  are object literals with the five keys and fixed path templates (`/sessions/:id`,
  `/accounts/:uid/transactions`, `/accounts/:uid/balances`). Checked by `eb.secrets.test.ts`.
- `node:crypto` for the constant-time compare: the boundary test allows `node:` built-ins except its
  forbidden list, which does not include `node:crypto` [V, `tests/helpers/boundaries.ts`]. The adapter
  never signs with it. Signing stays in the injected `Signer`.
- No literals: retry counts, backoff, page limit, timeouts, base URL, claims and error codes all come
  through `EbOptions`. `MS_PER_DAY` and the ms→s factor are unit conversions, not rates or limits [L].
- The `GET /sessions/{id}` end date at `access.valid_until` is [L] (SPEC open question); the tests
  follow the SPEC.
- Session size: about 700 lines of code across 7 files. If the context limit is near after step 2,
  hand off. Steps 3–5 continue in a fresh session (the parsers and the I/O part are independent).
- Status lines: the SPEC still says the T021 amendment is "draft, awaiting spec gate", though the
  spec gate passed. That goes to a status-sync chore, not this task (the SPEC is not changed here).

## Check commands
- `pnpm test -- src/adapters/enable-banking/<file>` per step; `pnpm check:fast` after each step.
- `pnpm typecheck` after step 3; `pnpm test -- src/adapters/enable-banking` after step 6.
- `pnpm check` before `/end-session` (types, lint, all tests, golden, fixtures, secrets, public:check).
