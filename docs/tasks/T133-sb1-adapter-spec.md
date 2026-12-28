---
id: T133
title: "SB1 adapter: login, tokens, fetching and parsing (spec)"
module: adapters/sb1
type: spec-only
risk: security
spec: src/adapters/sb1/SPEC.md#adapter-interface
allow_deps: false
depends_on: []
paths: []
created: 2026-12-28
source: roadmap G10
---
## Goal
Write `src/adapters/sb1/SPEC.md`, which is a draft with "TBD" parts, and bring `src/adapters/sb1/CLAUDE.md` in line with it. The adapter is the second access
route of ADR 0003: it reads accounts, balances and transactions through the personal-client API, with a login that the user of the app does in a browser.
It has the same three parts as `src/adapters/enable-banking/SPEC.md` (setup checks, calls that return raw answers, pure parsing) and gives the shared types of
`src/core/SPEC.md` § Adapter output types. Roadmap G10 asks for an approved SPEC first. No code.

In scope:
- The login (OAuth, authorization code): the address that the user opens, the check of `state`, the exchange of the code, and the refresh of the access token. What a
  token answer holds, when each token ends, and what happens when an answer to a refresh has a new refresh token and when it has none.
- Tokens go in and out as values. The adapter stores nothing, and its result says which token the caller must save before the next step.
- The client id and the client secret: the form of the text behind `banks[].credentials_ref`, and how it is refused without being repeated.
- The list of accounts, with what the user needs to recognise an account once, and an id with which it is found again. Then the balances and transactions
  of one account for a window of days, with pages if the API has them.
- Parsing: status, sign, amount in øre without floating point, dates, currency, and the names in `FetchedTransaction.fields`. The default profile for a bank with
  `profile: null`, which `src/ingest/SPEC.md` § Config options leaves to this SPEC, and the checks of a bank's own profile.
- Errors as data, retries, time and size limits and the HTTP client, no redirect followed, and a log line that holds no token, code, id or body.
- Read-only: the only paths that the adapter can call, as a closed list. A transfer endpoint is documented and is never called.
- The facts that the adapter needs and that `data/facts.json` does not have yet, each with the label [?], the value "unknown" and a check date of the day it is added, so that
  they are checked before the code is written. The section says for each fact which criteria cannot be built without it.
- The config fields of the route under `adapters`, with form, limits and defaults, as a table. A config task builds them.
- Acceptance criteria in two blocks of at most 12 each: login, tokens and HTTP client (T135), and fetching and parsing (a later task). With invariants and synthetic examples.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built: login and stored access (T134, spec), the first code block (T135), the config
  fields, fetching and parsing, the route in `src/ingest`, the import command, the balance check, and the runbook `docs/runbooks/sb1-personal-client.md`.

Not in this task:
- Code, and the config fields themselves.
- The command for the login, and where tokens are stored (T134).
- Changes to the import run, the due rule, or the dedup rules of `src/ingest`.
- Loans, cards that the API does not document, and payments of any kind.

## Acceptance criteria (copied from the approved SPEC section)
These are the criteria of the first part of the adapter: login, tokens and HTTP client. T135 builds them; this task itself has no code. The examples L1 to L12
are in the SPEC, § Synthetic examples. Fetching and parsing has no criteria here: it is a draft, for a follow-up spec task (see Decisions).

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
      name, a query or a fragment, and for a lifetime of 0, −1 or 1.5. An invalid `Date` as `refreshTokenUntil` makes `refreshTokens` reject with a
      `RangeError` without a request. The module imports only `core`, `config`, its own files and `node:` built-ins, never `node:fs`, and does not use the
      global `fetch`. `index.ts` exports the names of the code block in § Adapter interface and no other. Every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** the task is split after the runner's check of its size. `src/adapters/sb1/SPEC.md` now specifies login, tokens and HTTP client (LT1 to LT12, 12 criteria);
  fetching and parsing is a draft at its end, marked as not approved and without criteria, with two follow-up tasks (spec, then code) in § Out of scope. The lines
  about this adapter in its `CLAUDE.md` and in the SPECs of ingest and the import command agree with that. From the session before: 24 facts
  `sb1.personal_client.api.*` with the label [?], four of them (`authorize_url`, `token_url`, `bank_parameter`, `base_url`) set back to placeholders after round 1 of the gate.
- **This session, for round 2 of the gate (S6):** § Config options of the SPEC said that no approved result becomes wrong. That was not true. It now has a table of every
  place in `src/config` that the follow-up config task changes, with the approved type test of E12, which fails once `AdaptersConfig` has `sb1`. § Out of scope also
  names the `no-route` rules and tests that the follow-up task for the import command changes. No rule or criterion of T135 changed. Commit: `T133: hand-off spec`.
- **Cause of the refusal in round 1:** no spec session gave the four values. The runner's own fact step did (commit `T133: check facts`, two checks, `docs/facts-log.md` 2026-12-28).
  `unblock` in `scripts/task.mjs` then keeps only some keys of the task's automatic state, and `facts`, the record of that step, is not one of them, so the gate took the
  values for unchecked ones. A role session cannot repair the runner. It can happen again to any task that is unblocked after its fact step.
- **Next step:** the spec gate, then T134. The runner does not check the four facts again by itself before 2027-06-28, because it tried them on 2026-12-28. Before first
  use, and best after the merge: `pnpm task facts sb1.personal_client.api.authorize_url sb1.personal_client.api.token_url sb1.personal_client.api.bank_parameter sb1.personal_client.api.base_url`.
  Until then `docs/facts-log.md` says that they have a value and `data/facts.json` says that they are unknown; the second one counts.
- **Failing checks:** `pnpm test`: 9 tests of B11 and B14 (`src/actual-sync`) fail, as they do inside the AI sandbox (`docs/STATUS.md`); the other 13490 pass. Every other part
  of `pnpm check` was run by itself and passes.
- **Files changed:** `src/adapters/sb1/SPEC.md`, `src/adapters/sb1/CLAUDE.md`, `src/ingest/SPEC.md`, `src/import-command/SPEC.md`, `data/facts.json`, `docs/STATUS.md`,
  this file.

## Decisions and assumptions (with labels)
- The route and its folder are decided. ADR 0003 names `src/adapters/sb1` and allows network I/O there, and roadmap G10 asks for it, so the API's host is part of the goal
  and no new decision. [V] (read in `docs/adr/0003-bank-agnostic-adapters.md` and `docs/ROADMAP.md`)
- The host and every path come from facts, through options, as `baseUrl` does for the aggregator. [U]
- The access token lasts 10 minutes and the refresh token 30 days. [V] (facts `sb1.personal_client.access_token_lifetime` and `refresh_token_lifetime`) Whether a refresh gives a
  new period is unknown [?] (fact `sb1.personal_client.refresh_rolls_forward`): the SPEC must be right in both cases and never assume a longer period.
- No fact holds the addresses of the login, the paths or the field names of an answer yet. [V] (searched in `data/facts.json`) The spec session has no web access. It must
  not fill them in from memory: they are written as [?] facts, and rules that depend on them are marked.
- The publisher's public tutorials can be read, and the developer portal cannot without a login. [V] (`docs/facts-log.md`, 2026-12-13) A detail that no public source gives
  is checked by hand by the user of the app, as the goal says for pending items.
- Pending items: the SPEC gives rules for an answer with them and for one without them, because it is unknown whether they are delivered. [?]
  (fact `sb1.personal_client.pending_transactions`)
- Adapters never import each other, so the HTTP client of the other adapter cannot be used from here. The spec phase chooses between one of its own and another way
  within the import rules; recommended is one of its own, with the same limits. [U]
- If the login needs to name the bank within the group, that name is a config value and never stands in code, a fixture or the SPEC. [V] (ADR 0003, no bank-specific branch)
- No test environment is known [?] (fact `sb1.personal_client.sandbox`), so all tests use invented answers. [U]
- The risk is security: the module handles tokens and a client secret and makes network calls. [U]

Decided in the spec phase, without an interview. What concerns the reader, parsing, the profile, `pendingComplete`, `matchKey` and 401 is now part of the draft, and
the follow-up spec task can still change it:
- Two objects in place of one adapter: `Sb1Login` sends only `POST` to the token address, and `Sb1Reader` only `GET` and never has the client secret. Read-only then
  follows from the form, and each block can be built and tested on its own. [U]
- Split after the runner's check of the size (24 criteria, at most 12). This task keeps login, tokens and HTTP client (LT1 to LT12). Fetching and parsing goes to
  a follow-up spec task. This differs from the goal, which asks for two blocks of criteria: the second one depends on facts that are still [?], and could not
  be built from this SPEC anyway. [U]
- The criteria RD1 to RD12 of the last session were never approved, and are removed from the SPEC and from this file. The rules, types and examples for them stay in
  the SPEC as a draft that is marked as not approved, because T134 needs to see what is planned for an account, and the follow-up task starts from it. [U]
- The 24 new facts stay in `data/facts.json`, also those of the second part: they must be checked before its spec task can start. [U]
- Four of them had a value from the runner's fact step and are set back to "unknown" and [?], as the spec gate asked, although two checks had confirmed them. T135 needs no
  checked fact, so nothing waits for them before first use. [U]
- The types of requests, transport errors and log entries keep the values for reading ("GET", three `op` names), so that the second part changes no approved type. [U]
- The login follows the names of RFC 6749. [L] (not read again in this session) A checked fact that differs changes the SPEC before first use. So T135 needs no checked fact
  to be built, only invented options; first use waits for the facts. [U]
- Names in the answers for the second part are written as `‹name›` in the draft, not guessed. That part is built after the facts are checked and the names stand in the SPEC. [U]
- The end of the access counts from the last login, unless a fact says that a refresh gives a new period. An end in an answer can only make it earlier. [U]
- A `POST` is never sent twice, also not a refresh after a lost answer: the bank may have replaced the token. A table says for each error what is known about the old one. [U]
- An unusable period in a token answer never refuses the answer, because a new refresh token would be lost with it. [U]
- 401 on a read is `access-refused` and not `consent-expired`: the caller refreshes first, and only a refused refresh means a new login. [U]
- An error holds a code only from the closed list of RFC 6749, so that no other text of an answer can reach a line of output. [U]
- Default profile: recognised by booking date, amount and description, with the bank's id refused until a fact says that it stays the same. It is settled before the
  first import, because a later change needs a migration. [U]
- `pendingComplete` stays false until a fact says that an answer lists every pending item. A pending item is then flagged as old, not marked as vanished. [U]
- `matchKey` is null until a fact says that an account's id stays the same after a new login. A hash of the account number was not chosen: so few numbers are possible that
  it can be turned back. [U]
- `adapters.sb1` is optional in the config, so that existing configs stay valid; its fields are required and have upper limits. The limits are technical. [U]
- The config task makes one approved test wrong: the type test of E12 in `src/config/config.enable-banking-types.test.ts`, which allows only `enable_banking` in
  `AdaptersConfig`. [V] (read in the test) That task changes it in its own spec and tests phases; T135 does not touch `src/config`. § Config options of the SPEC lists every
  place. A type of its own beside `AdaptersConfig` was not chosen: the settings of both routes belong in one place. [U]
- One fact per value that code reads, with only the value in it, as for `enable_banking.api.jwt_issuer`; one descriptive fact per answer. [U]
- No ADR: ADR 0003 decides the route, and ADR 0012 the secret. Storing a refresh token is for T134. [U]
- `docs/runbooks/sb1-personal-client.md` cannot be changed in this phase; its follow-up task is in § Out of scope of the SPEC. [V] (role rules)

Before first use (by the user of the app, on the machine where the app is installed): check by hand what no public source gives, above all whether pending items are delivered
and whether the access can be renewed without a login.
