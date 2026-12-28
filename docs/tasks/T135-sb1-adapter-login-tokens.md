---
id: T135
title: "SB1 adapter: login, tokens and HTTP client"
module: adapters/sb1
type: feature
risk: security
spec: src/adapters/sb1/SPEC.md#adapter-interface
allow_deps: false
depends_on: [T133, T134]
paths: []
created: 2026-12-28
source: roadmap G10
---
## Goal
Build the first block of criteria of `src/adapters/sb1/SPEC.md` (T133): login, tokens and HTTP client. Afterwards the adapter makes the address for the login, checks `state`, exchanges the code
for tokens and refreshes them, and reads the client id and the client secret from the text of a secret. Everything from outside is injected, and tokens are only passed in and out as
values. The login of the consent command (T134) and later the import command call it; nothing calls it yet.

In scope:
- The exports, types, error kinds and options that the first block names, in `src/adapters/sb1/index.ts`, in place of the placeholder.
- Tests with a stand-in for the HTTP client, and with a server on localhost where the SPEC asks for the real one. Every token, code and id in them is invented.

Not in this task:
- The list of accounts, balances, transactions, parsing and the default profile (the second block of criteria, a later task).
- The config fields of the route, storing a token, and any command.
- Any call to the real API, also not to try something out.

## Acceptance criteria (copied from the approved SPEC section)
The examples L1 to L12 are in `src/adapters/sb1/SPEC.md` § Synthetic examples. Tests use a stand-in for the HTTP client that records requests, a fake clock, and invented tokens, codes and
ids. No test sends a request outside the machine.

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

## Before first use
No check by hand is needed for this task, since nothing calls the code yet. Before the first login, these have to be known:
- The facts in the rows marked "first use" of § Options and facts in `src/adapters/sb1/SPEC.md`, all [?]: `pnpm task facts <fact-id>`. Six of them hold up the login by themselves
  (`sb1.personal_client.api.authorize_url`, `.token_url`, `.client_authentication`, `.login_scope`, `.bank_parameter`, `.grant_refused_codes`).
- Three are descriptions that no code checks: `sb1.personal_client.api.login_request`, `.token_answer` and `.error_responses`. When a checked fact differs from the names of
  RFC 6749 or from the rules for errors, the SPEC and the code change first.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement, done; steps 1 to 6 of the plan are built and committed.
- **Done:** login, token exchange, refresh, client credentials and HTTP client. Commits: `T135: HTTP client and client credentials` (steps 1 and 2) and
  `T135: login, token exchange and refresh` (steps 3 to 5). All 463 tests in `src/adapters/sb1` pass. No test, helper, fixture, SPEC, `types.ts` or `package.json` was changed.
- **Next step:** the code review and the security review of the branch. The security review looks at the comparison of `state` in `src/adapters/sb1/login.ts`, which no test can judge.
- **Failing checks:** `pnpm check` does not pass as a whole in the AI sandbox, so its parts were run one by one, `pnpm test` in two halves and `pnpm test:tools` by folder. Two fail:
  - `pnpm test`: 9 tests in `src/actual-sync` fail (B11, B14), 14685 pass. Earlier tasks saw the 9 fail only in the AI sandbox [L]; this task changes nothing there.
  - `pnpm format:check`: one error, "Permission denied" on `.mcp.json`, a placeholder of the sandbox that is not in the repository [L]. It names no other file.
  - Typecheck, lint, the tools tests (474), golden, fixtures, secrets and public check pass.
- **Files changed:** `src/adapters/sb1/index.ts`, `src/adapters/sb1/http-client.ts`, `src/adapters/sb1/client.ts`, `src/adapters/sb1/json.ts`, `src/adapters/sb1/token-answer.ts`,
  `src/adapters/sb1/token-request.ts`, `src/adapters/sb1/login.ts`, `docs/tasks/T135-sb1-adapter-login-tokens.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The section stays that of T133, with 12 criteria, so the task is not split. T134 asks for no change to the adapter: its calls, errors and ends of tokens are those of the SPEC. [V] (read
  in `src/consent-command/SPEC.md` § Login on the SB1 route on 2026-12-28)
- An address holds no `?` or `#` anywhere, also not at its end. `URL` shows an empty query for such an address, so a check on its parts would let it pass, and the login address would
  then have `??`. [L] (tried on Node.js 26.13.1 on 2026-12-28)
- A number of seconds is judged by its value: `240.0` counts, `240.5` does not, and `1e300` changes nothing. [U]
- No criterion waits for a fact that is [?]. The names of parameters and fields are those of the standard for OAuth 2.0 (RFC 6749) [L: not read again], as T133 decided. That is the rule
  of the approved SPEC and not a guess about the bank; whether the bank uses them is [?], and settled before first use.
- `createHttpClient` is built although the consent command passes in the client of the other adapter (T134). The goal of this task names it, and adapters never import each other. [U]
- It comes after T134, because that section decides what the caller needs from a refresh, and so may ask for a small change to the adapter's SPEC. [U]
- The adapter gets addresses and lifetimes as options from the caller, so tests need no checked fact. A field name or a rule of an answer that is still [?] in the
  facts is not guessed: if a criterion of this block cannot be built without it, the task ends as blocked and names the fact. [U]
- Fetching and parsing get their task when the facts about the answers are checked. [U]
- No package is needed: `node:crypto`, `URL` and an injected `fetch` are enough, as in `src/adapters/enable-banking`. [L]
- The stub of `MAX_RESPONSE_BYTES` is 0, so that its test fails until the value of the SPEC is there. [U]
- The tests compare the headers of a request exactly, with names in lower case, as § Login and tokens writes them. [U]
- The SPEC gives no upper limit for a lifetime, so no test uses one that is too large for a `Date`. The caller takes the lifetimes from checked facts. [U]
- Constant time of the comparison of `state` cannot be tested by behaviour. The tests cover states of other lengths, in characters and in bytes; the review checks the rest. [U]
- The literal test compares the numbers in the code with those in `data/`, and with the two lifetimes in seconds and milliseconds. Left out are 0 to 9, 100, units of time, HTTP statuses and
  the lengths that the SPEC names, and the 10 of `parseInt(text, 10)`; so a value from `data/` that equals one of these is not found by the test, and the review looks at it. [U]
- The test for bank names finds a text with "bank" joined to another word or a number, and any comparison written directly on `bankParameter`. A name without "bank" in it is not found that
  way, and a list of names is not written into a public test; the properties show that any bank parameter gives the same behaviour, and the review looks at the rest. [U]
- The import test also refuses the built-ins for processes and the network, not only `node:fs`: `src/adapters/sb1/CLAUDE.md` allows network only through the injected client. [U]
- Steps 3 to 5 of the plan are one commit instead of three: the files of steps 3 and 4 are used, and tested, only through step 5. [U]
- A `log` that throws makes an exchange or a refresh reject after the request, and a new refresh token is then lost. The SPEC has no rule for it; the callers' logs must not throw. [U]
- The checks of the runner need no real login. The first login with the user's own access is a check by hand of the later command, on the machine where the app is installed. [U]
