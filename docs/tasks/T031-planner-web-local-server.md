---
id: T031
title: "Planner-web: implement the local server"
module: planner-web
type: feature
risk: security
spec: src/planner-web/SPEC.md#local-server
allow_deps: false
paths: []
created: 2026-12-16
---
## Goal
Implement the Local server section of `src/planner-web/SPEC.md` (approved in T007, amended in T026,
T029 and this task): the loopback-only page where the user of the app lists scenarios, builds them from
changes, edits budget values and compares each one with the baseline. Tests first, covering criteria
W1–W32, the invariants and examples X1–X30 with in-memory fakes of the store ports, then the
implementation. `main.ts` is not part of this task.
The page renders plain HTML forms without any script, and every number comes from `src/planner`.

## Acceptance criteria (copied from the approved SPEC section)
From `src/planner-web/SPEC.md` § Acceptance criteria (draft, awaiting spec gate):

Exports and boundaries
- [ ] W1 `src/planner-web/index.ts` exports exactly the names in § Local server. The boundary test
      sees imports only from the index files of `core`, `config` and `planner`, plus `node:http` and
      `node:crypto`. `node:http` appears only in `server.ts`. (`store`, `facts` and `tax` are for
      `main.ts`, which T031 does not add; test files may import them.) From `core` only types, `ore`,
      `ZERO`, `isNegative`, `parseMoney`, `toDecimalString`, `parsePercent`, `rateSign` and
      `rateToPercentString` are imported, so there is no money arithmetic. No `node:fs`, `node:net`,
      `node:https` or `node:child_process`, no global `fetch`, no `Math.random`, and no rate, limit or
      tax literal.

Network and headers
- [ ] W2 `startServer` with port 0 reports address `127.0.0.1` and serves a request sent there. A body
      over `MAX_BODY_BYTES` sent to the running server gets 413.
- [ ] W3 Host check: no header, another host, an allowed host on the wrong port and a name that
      resolves to loopback but is not listed each give 421 with no `set-cookie` and no planner data.
      The two loopback defaults and every configured host pass, in any letter case.
- [ ] W4 Every response, including 3xx, 4xx and 5xx, carries exactly the header values in the
      security table and never a `server` or `x-powered-by` header.

Access and sessions
- [ ] W5 `start()` calls `announce` once with `http://127.0.0.1:<port>/login?token=` and 43 base64url
      characters. The token never appears in a log entry or a page.
- [ ] W6 Login with the pending token gives 303 to `/` and a cookie with exactly the stated
      attributes (`Secure` exactly when `cookieSecure`), and announces a new, different token. Using the
      same token again, a wrong token, or no token gives 401 with no cookie and no new announcement.
- [ ] W7 Every route except `login` and `style` without a valid session gives 401 with no planner
      data. A request exactly `sessionIdleMinutes` after the last one passes, and 1 ms later gives 401;
      the session is then gone. `POST /logout` ends the session and clears the cookie.

Requests and CSRF
- [ ] W8 Each POST route without `csrf`, with a wrong `csrf`, with an `origin` that is not accepted or is
      `null`, or with `sec-fetch-site` `cross-site` or `same-site` gives 403. The repository spy then
      records no write.
- [ ] W9 A POST with another content type gives 415, a body of `MAX_BODY_BYTES + 1` gives 413, an
      unknown path gives 404, and a known path with the wrong method gives 405 with `Allow`. A request
      that fails several checks gets the status of the earliest check in the pipeline order.
- [ ] W10 No GET request calls `create`, `update` or `remove` (repository spy over every GET route).

Scenario operations
- [ ] W11 Create, rename, duplicate, delete (after its confirmation page), add a change of each of the
      10 kinds, delete a change, and move a change up and down each make the stated repository call
      with the stated document and answer 303 to the stated path. Added items get ids by the
      `new-<kind>-<k>` rule.
- [ ] W12 A write with a stale `revision` gives 409 and writes nothing. A successful write leaves the
      stored revision one higher. A missing or non-integer `revision` gives 422.
- [ ] W13 A bad field (a name or label that is empty or too long after trimming, money or percent that
      the input parsers reject, a negative amount, `term_months` 0, an unknown target id, an unknown
      kind, a move past either end) gives 422. The form comes back with the typed text escaped and one message per bad field, and
      nothing is written. No message contains the typed value.
- [ ] W14 The edits form locks the filled fields and unlocks the empty ones. It reads only the
      current categories, and drops edits for categories no longer in the plan.
- [ ] W15 When `create` answers `already-exists`, a new id is drawn; after `SCENARIO_ID_ATTEMPTS`
      failures the response is 500. A `storage` error gives 500 with the event `storage-error`.

Pages
- [ ] W16 No response body of any route, error pages included, contains `<script`, `<style`, a
      `style=` attribute, an `on…=` attribute or a URL with a scheme or a leading `//`. Every `href`,
      `src` and `action` starts with a single `/`.
- [ ] W17 A baseline label, a scenario name and a typed field containing `<>&"'` each appear only as
      entities.
- [ ] W18 The compare page shows every money value of `ScenarioEvaluation` in its `data-value`
      element with the text `formatMoney(value)` (or `-` for null). It marks edited lines, shows every
      lending check's status, reason when not null, limit, actual and sources with labels, shows the
      deduction or "unknown" with sources, and shows the disclaimer.
- [ ] W19 With the baseline `missing`, `unreadable`, `invalid-json`, or failing `parseBaseline`, the
      list page answers 200 with the stated message. The show page answers 200 with the message and
      no `data-value` element, and logs `baseline-error`. A planner error is shown with its kind.
      A scenario that fails `parseScenario` is listed as "Unreadable scenario" and can be deleted.

Formatting and parsing
- [ ] W20 Every formatting and input example below passes. For every Money `m`,
      `parseMoneyInput(formatMoney(m)` with the trailing U+00A0 `kr` removed`)` returns `m`.
- [ ] W21 The baseline example parses with `ok: true` to the matching `Plan`. A missing required key,
      an unknown key at each level, a `version` other than 1, both or neither of net and gross, a bad
      `term`, a negative, fractional or unsafe `_ore` value, a bad id, an empty label, a bad rate
      string and `_synthetic: false` each give an issue at its path. A document with three problems
      gives three issues. No message contains a value injected into any field.

Logging and config
- [ ] W22 Each `handle` call gives exactly one log entry with the method, route name, status and the event
      stated for that case. Distinctive values injected into the path, query, headers, cookie, body,
      baseline and scenarios never appear in any entry. An exception in a handler gives 500 and the
      event `internal-error` with no message.
- [ ] W23 `settingsFromConfig` maps every row of § Config options, defaults included. It returns null
      for a config without `planner_web`.

General
- [ ] W24 Every synthetic example below passes as a test. Every fixture carries `"_synthetic": true`.

Added by T031
- [ ] W25 On the running server (raw sockets in tests): a request without `host`, one with two `host`
      headers and one with an `expect` header other than `100-continue` are answered by the handler,
      with every security header; the first two get 421. A body over the limit on an unknown path
      gets 404, not 413. A malformed request line closes the socket with no response and no log entry.
      After `close()` resolves, a new connection is refused and no connection is left open.
- [ ] W26 Every response has `referrer-policy: same-origin`. A POST with `origin`
      `http://127.0.0.1:<port>`, `sec-fetch-site: same-origin` and a valid `csrf` succeeds.
- [ ] W27 With the baseline `missing`, and also with a planner error in the current changes: create,
      rename, duplicate, delete, change-delete and change-move succeed, without a call to the baseline
      source. change-add gives 422 and writes nothing, and change-form gives 200 without a change form.
      edits gives 422 with the baseline missing, and succeeds with only the planner error.
- [ ] W28 Each change kind is posted with exactly the fields in the change-form table. A missing
      required field, a negative rate, `card_percent` above 100 and an empty `table_number` give 422 for
      that field. A bad value in the card field that `card_method` does not choose is ignored.
- [ ] W29 The checks on an existing scenario run in the stated order: an unknown id with a bad
      `revision` gives 404, and a stale `revision` with a bad field gives 409.
- [ ] W30 When the planner throws `RangeError`, show answers 200 with "Amounts are too large to
      calculate", no `data-value` element, event null and the button that deletes the change. Any
      other exception gives 500 with the event `internal-error`.
- [ ] W31 An unreadable scenario (a rejected document, or a document with another id) is listed and
      shown as stated and can be deleted. Every other write on it gives 422 and writes nothing.
- [ ] W32 Login with a live session's cookie ends that session. Two sessions made by two logins
      without a cookie both work, and logging out of one leaves the other valid.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase, reopened for a dispute; the dispute is settled in the tests and waits
  for the tests gate. The implement phase is at step 1 of 7 (baseline parser, formatting, form input,
  settings and limits; commit `T031: baseline parser, formatting, settings and limits`).
- **Dispute settled:** it was right. In `planner-web.baseline-document.test.ts` the distinctive text was a
  valid label, so no correct parser could refuse it. The text is now 108 code units, which is refused as a
  label and at every other path. All 190 tests in the file pass on the current parser.
- **Second wrong test found and changed:** `planner-web.errors.test.ts`, W30, RangeError case. It deleted
  one of two costs of the largest amount and then expected results, but one such cost plus the baseline's
  fixed costs still throws `RangeError` [V: local run of the planner 2026-12-16]. It now deletes both.
- **Checked against the SPEC in this session:** `baseline-document`, `errors`, `examples` (X1-X30),
  `form-errors`, `writes` and the helpers `tests/helpers/planner-web.ts` and `tests/helpers/html.ts`. The
  planner errors that W19 sets up and the ten posted changes were run against the real planner [V: local
  run 2026-12-16].
- **Not checked again:** `access`, `requests`, `pages`, `logging`, `properties` and `server`. No test that
  needs the handler or the server has run against working code, so more disputes are possible there.
- **Code came first** (reopened gate): no stub was written, and `index.ts` and `types.ts` are unchanged.
- **Next step:** after the tests gate, a fresh implement session starts at step 2 of
  `docs/tasks/T031-plan.md`. `createPlannerWeb` and `startServer` are still stubs in `index.ts`. Write
  files with their full path: the guard refuses relative names after `cd`. Do not use the JSON reporter
  of vitest without an output file outside the repository: it makes `.vitest/`, which blocks the gate.
- **Failing checks:** every test that needs the handler or the server fails on the stubs, and one `exports`
  test fails because `server.ts` does not exist yet. `formatting`, `config` and `baseline-document` pass,
  and so do the type check, `pnpm fixtures:check` and lint for the module. `pnpm check` has not been run.
- **Test files** in `src/planner-web/`; except for the three that pass, they fail because the functions
  are stubs:
  - `planner-web.exports.test.ts`: W1
  - `planner-web.formatting.test.ts`: W20 and the round-trip invariant
  - `planner-web.baseline-document.test.ts`: W21
  - `planner-web.config.test.ts`: W23
  - `planner-web.access.test.ts`: W3, W5, W6, W7, W32
  - `planner-web.requests.test.ts`: W4, W8, W9, W10, W26
  - `planner-web.writes.test.ts`: W11, W12, W14, W15, W28, W29
  - `planner-web.form-errors.test.ts`: W13, W28
  - `planner-web.pages.test.ts`: W16, W17, W18 and the list and compare pages
  - `planner-web.errors.test.ts`: W19, W27, W30, W31
  - `planner-web.logging.test.ts`: W22
  - `planner-web.examples.test.ts`: W24 (X1–X30)
  - `planner-web.server.test.ts`: W2, W25 and the request timeout, on real loopback sockets
  - `planner-web.properties.test.ts`: the other invariants
- **Not covered by a test:** comparison in constant time, which is for the code and security reviews.
- **Files changed** in this session: `src/planner-web/planner-web.baseline-document.test.ts`,
  `src/planner-web/planner-web.errors.test.ts`, this task file and `docs/STATUS.md`. In the implement
  phase: `src/planner-web/baseline.ts`, `src/planner-web/format.ts`,
  `src/planner-web/limits.ts`, `src/planner-web/rules.ts`, `src/planner-web/settings.ts`,
  `src/planner-web/index.ts`, `docs/tasks/T031-planner-web-local-server.md`, `docs/STATUS.md`. In the tests phase, besides the test
  files: `src/planner-web/index.ts`, `src/planner-web/types.ts`,
  `fixtures/planner-web/baseline-b.json`, `fixtures/planner-web/baseline-example.json`,
  `tests/helpers/html.ts`, `tests/helpers/planner-web.ts`, `tests/helpers/raw-http.ts`.
- SPEC-QUESTION: are the constants of `limits.ts` exported from `index.ts`? Tested as not exported.
- SPEC-QUESTION: which path does a net income with a `card` get in `parseBaseline`? Tested only as an
  issue at or below that income.
- SPEC-QUESTION: what does "naming the field" mean for a form error? Tested as a word of the form
  field's name in a line of text that the page without the error does not have.

## Decisions and assumptions (with labels)
- From the plan phase (details in the plan, D1–D18):
  - A Node server that stops reading at the body limit still delivered its whole answer in 800 of 800
    tries, and `closeAllConnections()` closed idle, kept-alive and half-sent connections [V: local run
    2026-12-16, Node 26].
  - `connectionsCheckingInterval` is set to `REQUEST_TIMEOUT_MS`, so a slow request is closed after 10 to
    20 s instead of up to 40 s [U: decision]; both slow requests closed after 20 s with no response
    [V: local run 2026-12-16, Node 26].
  - The card percent range is checked on core's canonical percent string, because W1 does not allow
    `compareRates` [U: decision].
  - Planner's id, label and card percent rules are repeated in this module, because planner does not
    export them [V: `src/planner/index.ts`].
  - A baseline `payment_ore` of 0 is left to the planner, and an existing borrower with id `new` is not
    offered in the `set-borrower` form [U: decision].
- From the tests phase:
  - The distinctive text in the W21 message test is longer than a label may be, so one value is refused
    at every path [U: decision].
  - `budget.savings.pastAverage` is always null, so its cell is expected with the text `-`, as the SPEC
    says for every null money value [L].
  - The HTML reader in the tests needs an end tag for every element that is not void; the SPEC does not
    say so [U: decision].
  - Node's `http` server can do what W25 asks: a request without `host`, with two `host` headers or with
    an unknown `expect` can reach the handler [V: local run 2026-12-16, Node 26].
  - With `requestTimeout` and `headersTimeout` at 10 s and no other setting, Node's `http` server ends a
    slow request after about 30 s and answers 408, unless a `clientError` listener destroys the socket
    [V: local run 2026-12-16, Node 26].
  - The timeout test allows up to 45 s, and fails if the socket closes before the 10 s are over (with
    100 ms of slack) [U: decision].
- Module, type and spec anchor inferred from the title and the SPEC; `risk: security` as in T007:
  network listener, access token, sessions and CSRF. The module does no money arithmetic [L].
- No new dependency: `node:http` and `node:crypto` for the server, fast-check (an existing dev
  dependency) for the property tests [L].
- The code it builds on is merged: `src/planner` (T026, T029), the store ports `openStore` and
  `createBaselineSource` (T015), the `planner` and `planner_web` config sections (T014) and
  `rateToPercentString` (T013) [V: `src/*/index.ts`, `src/config/types.ts`].
- Posted names and labels are trimmed before the planner's length rule applies (W13) [V: SPEC § Routes].
- Settled in the spec phase:
  - `main.ts` and resolving `secret:<name>` references go to a follow-up task; T031 delivers the
    handler, the server, the pages and the parsers [V: decision, owner chose]. Until then no command
    starts the page.
  - `referrer-policy` becomes `same-origin` [V: decision, owner chose]. With `no-referrer`, browsers
    send `origin: null` on form posts [L], which the CSRF check refuses.
  - A broken baseline or change does not block repairs: create, rename, duplicate, delete, and
    removing and moving changes always work [V: decision, owner chose].
  - `startServer` makes no response of its own: it passes at most `MAX_BODY_BYTES + 1` body bytes on,
    and the handler answers 413. This replaces "`startServer` answers 413 itself", which skipped the
    pipeline order, the log entry and possibly the headers [U: decision].
  - `settingsFromConfig` returns null without a `planner_web` section, because the config type makes it
    optional [V: `src/config/types.ts`].
  - W1 also allows core's `ore`, `ZERO`, `isNegative` and `rateSign`: `parseBaseline` has to build
    Money from integer øre, and the forms refuse negative values [U: decision].
  - Added because the approved text left them open: the fields per change kind, the order of checks on
    an existing scenario, unreadable scenarios, the `RangeError` message, the `data-value` path of
    lending checks, and which page a 422 renders [U: decision].
  - The text that described T013, T014 and T015 as future work is updated [V: SPEC].
- The `node:http` behaviour behind W25 is [L]: it was not checked by running code in this phase. The
  tests phase confirms it on the running server.
- Out of scope: building the baseline from stored data, TLS, any proxy or VPN setup, and script in the
  page [V: SPEC § Out of scope].
