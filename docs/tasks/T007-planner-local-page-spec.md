---
id: T007
title: Local planner page (spec)
module: planner-web
type: spec-only
risk: security
spec: src/planner-web/SPEC.md#local-server
allow_deps: false
paths: []
created: 2026-12-07
---
## Goal

Create `src/planner-web/SPEC.md` and `src/planner-web/CLAUDE.md` for a small local page where the user
of the app builds scenarios, edits suggested budget values and compares them with the baseline (ADR
0007). It covers the HTTP routes, the page's behaviour and the security rules. All numbers come from
`src/planner` (T006). No code.

## Acceptance criteria (copied from the approved SPEC section)

From `src/planner-web/SPEC.md` §Acceptance criteria → "Local server (T007)" (draft, awaiting spec gate):

Exports and boundaries
- [ ] W1 `src/planner-web/index.ts` exports exactly the names in § Local server. The boundary test
      sees imports only from the index files of `core`, `config`, `facts`, `tax`, `planner` and
      `store`, plus `node:http` and `node:crypto`. `node:http` appears only in `server.ts`, and
      `store`, `facts` and `tax` only in `main.ts`. From `core` only types, `parseMoney`, `toDecimalString`,
      `parsePercent` and T013's percent string are imported, so there is no money arithmetic. No
      `node:fs`, `node:net`, `node:https` or `node:child_process`, no global `fetch`, no `Math.random`,
      and no rate, limit or tax literal.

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
- [ ] W13 A bad field (empty or too-long name, money or percent that the input parsers reject, a
      negative amount, `term_months` 0, an unknown target id, an unknown kind, a move past either end)
      gives 422. The form comes back with the typed text escaped and one message per bad field, and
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
      lending check's status, limit, actual and sources with labels, shows the deduction or "unknown"
      with sources, and shows the disclaimer.
- [ ] W19 With the baseline `missing`, `unreadable`, `invalid-json`, or failing `parseBaseline`, the
      list page answers 200 with the stated message. The show page answers 200 with the message and
      no `data-value` element, and logs `baseline-error`. A planner error is shown with its kind.
      A scenario that fails `parseScenario` is listed as "Unreadable scenario" and can be deleted.

Formatting and parsing
- [ ] W20 Every example in "Formatting and input" below passes. For every Money `m`,
      `parseMoneyInput(formatMoney(m)` with the trailing U+00A0 `kr` removed`)` returns `m`.
- [ ] W21 The baseline example parses with `ok: true` to the matching `Plan`. A missing required key,
      an unknown key at each level, a `version` other than 1, both or neither of net and gross, a bad
      `term`, a negative, fractional or unsafe `_ore` value, a bad id, an empty label, a bad rate
      string and `_synthetic: false` each give an issue at its path. A document with three problems
      gives three issues. No message contains a value injected into any field.

Logging and config
- [ ] W22 Each request gives exactly one log entry with the method, route name, status and the event
      stated for that case. Distinctive values injected into the path, query, headers, cookie, body,
      baseline and scenarios never appear in any entry. An exception in a handler gives 500 and the
      event `internal-error` with no message.
- [ ] W23 `settingsFromConfig` maps every row of § Config options, defaults included.

General
- [ ] W24 Every synthetic example below passes as a test. Every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)

- **Phase and state:** spec done, awaiting spec gate (owner: `pnpm task approve T007 spec`).
- **Done:** owner interview (3 rounds). Wrote `src/planner-web/SPEC.md` § Local server (API, request
  pipeline, sessions, routes, pages, logging, baseline document v1, formatting, W1–W24, invariants,
  examples, config, out of scope, open questions) and `src/planner-web/CLAUDE.md`. Added ADR 0010
  (proposed). Widened T014 with the `planner_web` config section and created T015 for the store
  ports. Commit: "T007: hand-off spec".
- **Next step:** at the spec gate, the owner approves or rejects. After approval, accept ADR 0007 and
  ADR 0010 and set the SPEC status line. The tests and implementation task for planner-web can start
  after T013 and T014, using in-memory fakes for the T015 ports.
- **Failing checks:** none (`pnpm public:check` PASS).
- **Files changed:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`,
  `docs/adr/0010-planner-page-access.md`, `docs/tasks/T007-planner-local-page-spec.md`,
  `docs/tasks/T014-config-planner-options.md`, `docs/tasks/T015-store-scenarios-baseline.md`,
  `docs/STATUS.md`.
- No new facts were needed, since the page uses no rates or limits.

## Decisions and assumptions (with labels)

- Served by `node:http`, bound to 127.0.0.1 only, with no framework, CDN or new dependency (ADR 0007,
  proposed; ADR 0010, proposed).
- Amends the I/O boundary in ADR 0003: the only new network I/O, inbound and local only.
- Rendering: server-side HTML forms (POST, redirect, GET) with no script at all. The CSP is
  `default-src 'none'` plus `'self'` for styles, images and form actions [U: decision, owner chose].
- Remote access from another device is set up outside the app (a port forward or proxy over the VPN,
  in the private instance setup). The config only lists extra accepted Host values (ADR 0010)
  [U: decision, owner chose].
- Login: a single-use access token is made at start and printed to stdout. Using it creates an
  in-memory session (`HttpOnly`, `SameSite=Strict` cookie) and prints a new pending link. Sessions
  end after a configurable idle time and on restart (ADR 0010) [U: decision, owner chose].
- Baseline: a plain, read-only JSON document (version 1, the planner's `Plan` shape) in the
  instance's private data directory, read through store. Building it from stored transactions is a
  later task. A missing or bad baseline shows an error page while the server keeps running
  [U: decision, owner chose].
- Scope: one scenario at a time against the baseline. Create, rename, duplicate and delete scenarios;
  add, delete and reorder changes; lock and unlock budget values [U: decision, owner chose].
- Scenarios are saved encrypted through store, with a revision check that refuses stale writes (409)
  [U: decision, owner chose]. The store side is follow-up task T015.
- Display: English UI with Norwegian number format (`12 600,00 kr`), exact to the øre, made by
  string operations on core's `toDecimalString`. No money arithmetic in the page
  [U: decision, owner chose].
- The page talks to store through ports (`ScenarioRepository`, `BaselineSource`) defined in this SPEC,
  so its tests and code can start before T015, using in-memory fakes [U: decision].
- Protocol limits (body size, timeouts, token size) are named constants, not config [U: decision].
- The `planner_web` config section is added by T014, whose scope this task widens.
- Depends on T006 (planner), T013 (rate percent string), T014 (config) and T015 (store ports).
