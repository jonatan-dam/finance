# Plan: T135 SB1 adapter: login, tokens and HTTP client

Source: `src/adapters/sb1/SPEC.md` § Adapter interface, § Login and tokens, § Options and facts and § Invariants; LT1 to LT12, examples L1 to L12. Nothing from its
§ Draft: fetching and parsing. Approved tests, frozen: the eleven `sb1.*.test.ts` files in `src/adapters/sb1`, `tests/helpers/sb1.ts` and
`fixtures/adapters/sb1/login.json`.

State at plan time [V] (local run, 2026-12-28): 463 tests in 11 files, 450 fail on the stubs and 13 pass. `pnpm typecheck` and ESLint on the module and the helper
pass. `types.ts` already has all types of the SPEC.

Main idea: reading an answer and computing the ends is pure (step 3), sending is one function that can send only once (step 4), and the login object joins them
(step 5). `src/adapters/enable-banking` has the same kind of code and is the pattern to follow, but nothing is imported from it: adapters never import each other.

## Steps (at most 7)
1. HTTP client: new file `src/adapters/sb1/http-client.ts`; `index.ts` exports from it. Done when `sb1.http-client.test.ts` is green.
   - The same code as `src/adapters/enable-banking/http-client.ts`, with the types of this module: `MAX_RESPONSE_BYTES = 16_777_216`, one call of `send`,
     `redirect: "manual"`, one timer over the answer and its body, bytes counted while reading, the reader cancelled above the limit.
   - Only the flag that the timer sets decides `timeout`; the name of an error is never looked at. A caught error is dropped unread.
2. Client id and secret: new file `src/adapters/sb1/client.ts`; `index.ts` exports from it. Done when `sb1.client.test.ts` is green.
   - One pattern over the whole text, without flags: `^([!-~]{1,1024})\r?\n([!-~]{1,1024})(?:\r?\n)?$`. Tried on the line-break cases of the test [V].
   - The two values live only in the closures of `clientId` and `clientSecret`: no property, no class field. The error is only `{ kind: "invalid-credentials" }`.
3. Token answer and ends, pure: new files `src/adapters/sb1/json.ts` and `src/adapters/sb1/token-answer.ts`. Done when `pnpm typecheck` passes; step 5 makes its
   tests green.
   - `json.ts`: `parseJson` (a value instead of a throw), `isObject` and `get` (own properties only), as in the other adapter. No other helper.
   - `readTokenAnswer(body, refreshEndField)` gives `invalid-response` "json" or "shape", or the access token, the refresh token or null, and the two numbers of
     seconds or null. A usable token is `^[!-~]{1,8192}$`. `refresh_token` absent, null and `""` give null. `token_type` is absent, null or `bearer` in any capitals.
   - A number of seconds counts when `Number.isInteger` and ≥ 0; anything else is null and never an error.
   - `endOf(start, latest, seconds)`, all in milliseconds: the smaller of `latest` and `start` + seconds × 1000, on numbers. Make the `Date` only from the result, so
     that `1e300` never becomes an invalid `Date`.
4. One POST and its errors: new file `src/adapters/sb1/token-request.ts`. Done when `pnpm typecheck` passes; step 5 makes its tests green.
   - It builds the request of § Login and tokens from a list of form fields. Headers in lower case; with "body" the id and secret are the last two fields; with
     "basic" they are form-encoded one by one, joined with `:`, then base64 of the UTF-8 text, and not in the body. There is no loop and no retry.
   - Form encoding of one value: `new URLSearchParams([["", value]]).toString()` without its first `=`. Never `encodeURIComponent`, which leaves other characters.
   - After the answer, one log entry as a new object with exactly `op`, `method`, `status` (null on a transport failure) and `attempt` 1.
   - Mapping in the order of § Errors and retries: transport failure, 2xx (gives the body), 429, another 4xx with an `error` in `grantRefusedCodes`, 5xx, all others.
     The caller passes in the kind of a refused grant: `code-refused` or `consent-expired`.
   - `code` of `client-error` is taken from a constant list of the six `OAuthErrorCode` values with `find`, never the text of the answer. `retry-after`: digits only and
     a safe integer, else null.
   - Constants with names for the status classes and 429, as in `src/adapters/enable-banking/transport.ts`.
5. The login: new file `src/adapters/sb1/login.ts`; `index.ts` exports `createSb1Login` from it. Done when all 463 tests of the module are green and
   `pnpm check:fast` passes.
   - `createSb1Login` first copies the options into constants, then checks those copies, and uses only them afterwards. So an options object that a caller changes later
     cannot bring in an address that was not checked.
   - An address: no `?` or `#` in the text, `URL.parse` gives a URL, `https:`, `username` and `password` empty, and `href` equal to the text. A lifetime:
     `Number.isInteger` and ≥ 1. A `RangeError` with a fixed text, without `cause`. Do not use `new URL`, because its error holds the address.
   - `loginUrl`: `authorizeUrl`, `?` and one `URLSearchParams` with the parameters in the order of the SPEC. Compare `bankParameter` only with null.
   - `exchangeCode`, `async`: `state-mismatch` when `expectedState` is empty or differs, by `timingSafeEqual` on two SHA-256 digests as in the other adapter; then
     `code-refused` for an empty code; only then the clock and the request.
   - `refreshTokens`, `async`, so that a throw is a rejection: read `refreshTokenUntil.getTime()` once at the start and throw the `RangeError` when it is NaN. The
     result is a new `Date`, not the one that was passed in.
   - `now()` is read once, after these checks and directly before the request. Units of time are named constants: 60 000, 1000 and 86 400 000 milliseconds.
   - Latest end of the refresh token: `t` + `refreshTokenDays` after an exchange, and after a refresh only with another token and `refreshRollsForward`; else the end
     passed in. Then `endOf` with the seconds of `refreshEndField`.
   - `saveFirst`: true after an exchange; after a refresh when the answer has a token other than the one sent. An exchange without a refresh token gives "shape".
6. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `index.ts` holds only named exports: no stub, no star export, the 16 names of the SPEC.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC, `types.ts`, other module or `package.json`.

## Files to touch
- `src/adapters/sb1/http-client.ts` (new): `createHttpClient`, `MAX_RESPONSE_BYTES`.
- `src/adapters/sb1/client.ts` (new): `createClient`.
- `src/adapters/sb1/json.ts` (new): three small readers over parsed JSON.
- `src/adapters/sb1/token-answer.ts` (new): the rules of a token answer, and the end of a token.
- `src/adapters/sb1/token-request.ts` (new): the one POST, its log entry and its errors.
- `src/adapters/sb1/login.ts` (new): the checks of the options and `createSb1Login`.
- `src/adapters/sb1/index.ts`: named exports in place of the stubs.
- `docs/tasks/T135-sb1-adapter-login-tokens.md` (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] LT1 Address, L1 and L2, special characters, no request: met by step 5, checked by `src/adapters/sb1/sb1.requests.test.ts`.
- [ ] LT2 Exchange, L3, and refused before a request: met by steps 4 and 5, checked by `src/adapters/sb1/sb1.requests.test.ts`.
- [ ] LT3 Refresh, L4, also after `refreshTokenUntil`: met by steps 4 and 5, checked by `src/adapters/sb1/sb1.requests.test.ts`.
- [ ] LT4 Token answer, L9 and L10: met by steps 3 and 5, checked by `src/adapters/sb1/sb1.tokens.test.ts`.
- [ ] LT5 Ends, L5 to L8, from the `now()` before the request: met by steps 3 and 5, checked by `src/adapters/sb1/sb1.tokens.test.ts`.
- [ ] LT6 New or same refresh token, `saveFirst`: met by steps 3 and 5, checked by `src/adapters/sb1/sb1.tokens.test.ts`.
- [ ] LT7 Errors of a POST, L11: met by step 4, checked by `src/adapters/sb1/sb1.errors.test.ts`.
- [ ] LT8 No second POST: met by step 4, checked by `src/adapters/sb1/sb1.errors.test.ts`.
- [ ] LT9 Client, L12, and printing shows nothing: met by step 2, checked by `src/adapters/sb1/sb1.client.test.ts`.
- [ ] LT10 HTTP client, also with the real `fetch` on localhost: met by step 1, checked by `src/adapters/sb1/sb1.http-client.test.ts`.
- [ ] LT11 Secrecy of errors and log entries: met by steps 4 and 5, checked by `src/adapters/sb1/sb1.secrets.test.ts`.
- [ ] LT12 Wiring: met by step 5 (options, invalid `Date`) and steps 1 to 5 (exports, imports, no global `fetch`), checked by
      `src/adapters/sb1/sb1.options.test.ts`, `src/adapters/sb1/sb1.wiring.test.ts`, `src/adapters/sb1/sb1.types.test.ts` with `pnpm typecheck`, and
      `pnpm fixtures:check`.
- [ ] § Invariants of the SPEC, for any answer, and what the code may hold: met by steps 1 to 5, checked by `src/adapters/sb1/sb1.properties.test.ts` and
      `src/adapters/sb1/sb1.invariants.test.ts`.

## Risks
- A new refresh token that is lost ends the access. So nothing in an answer to a refresh but an unusable token or token type refuses it: a strange number of seconds
  counts as absent (step 3). A `log` that throws would lose it as well; the SPEC has no rule for that, and the callers' logs must not throw. [U]
- Secrets in errors: every error is a new object with a fixed kind; no caught error is passed on, and no message is built from a value. LT9, LT11 and LT12 test it.
- Constant time of the comparison of `state` cannot be tested by behaviour; the security review looks at `login.ts` for it.
- The invariants test reads the source: no number in the code may equal a value in `data/`, except units, counts, statuses and lengths. The lifetimes come
  only from the options. It also refuses names with "bank" directly followed by "id"; `bankParameter` is allowed.
- The names of OAuth 2.0 are those of RFC 6749 [L]; whether the bank uses them is [?] and is settled before first use. No criterion waits for it, and nothing calls the
  code yet.
- A lifetime so large that a `Date` cannot hold it gives an invalid end. The SPEC sets no upper limit, and the options come from checked facts. [U]
- The HTTP client stops at the time limit through the abort signal, so it relies on `send` to follow that signal, as the real `fetch` does. The client of the other
  adapter works the same way.
- `json.ts` and `http-client.ts` repeat code of the other adapter on purpose (SPEC § HTTP client). Do not move it to `core` in this task.
- The SPEC says at its top "Nothing is built yet". That sentence is out of date after this task; the next spec task of this module changes it.
- In the AI sandbox only [L] (seen in earlier tasks): `format:check` reports an empty placeholder file (not run for this plan), and B11 and B14 of `src/actual-sync`
  fail (9 tests, seen in the run for this plan). Never stage a placeholder; add files by name.
- No new dependency: `node:crypto`, `URL`, `URLSearchParams` and `Buffer` are enough.

## Open questions
None

## Check commands
- After step 1: `pnpm exec vitest run src/adapters/sb1/sb1.http-client.test.ts`. After step 2: the same with `sb1.client.test.ts`.
- `pnpm typecheck` after steps 3 and 4.
- After step 5: `pnpm exec vitest run src/adapters/sb1`, then `pnpm check:fast`. Before that, `pnpm check:fast` and so the Stop hook fail: do steps 1 to 5 in one
  session.
- `pnpm check` before `/end-session`. It stops at the first part that fails; then run the later parts too, and report each result.
