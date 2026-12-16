# Plan: T031 Planner-web: implement the local server

Spec: `src/planner-web/SPEC.md` § Local server, criteria W1–W32, § Invariants, examples X1–X30. The tests
exist (14 files, 637 failing on the stubs [V: Progress]) and are frozen, with `tests/helpers/html.ts`,
`tests/helpers/planner-web.ts`, `tests/helpers/raw-http.ts` and `fixtures/planner-web/`.

## Design (decisions for the implementer)

Source rules from the W1 test:
- D1 No numeric literal, or string that is only a number, may equal a value in `data/`. Today that bans 4,
  5, 7, 22, 25, 30, 46, 90 and 180 among others; 3 and 10 are allowed, and 0, 1, 2, 8, 16, 100 and the
  HTTP statuses are free [V: run 2026-12-16]. Use named regex groups or destructuring, not `match[4]`.
- D2 The test strips comments but keeps strings, so no string may hold `console.`, `process.` or
  `fetch(`. The 401 text is "Open the access link printed on the server console to sign in." The stripper
  does not know regex literals: write quotes in a regex as `\x22` and `\x27`.
- D3 From core only the names in W1. A card percent is 0 to 100 when `rateSign(r) >= 0` and
  `rateToPercentString(r)` is `"100"` or has at most two digits before the `.`. The string is canonical and
  exact [V: core SPEC R4], so this is no arithmetic. Used for forms and for the baseline.
- D4 Planner does not export its id and label rules, so `rules.ts` repeats them: `^[a-z0-9][a-z0-9-]{0,63}$`
  and 1 to 100 UTF-16 code units [V: planner SPEC, plan validation rule 1].

Baseline and text:
- D5 `parseBaseline` uses small field readers that push issues and return undefined, built like
  `src/planner/document.ts`. That file is internal to planner, so copy the pattern, do not import it. Fixed
  messages only. The `net-or-gross` rule looks at which keys are present, not at their values: exactly
  `net_monthly_ore`, or exactly `gross_monthly_ore` with `card`; anything else is one issue at
  `incomes[i]`. A `payment_ore` of 0 passes here and the planner reports `positive-payment` [U: decision].
- D6 Text reaches a page only through one tagged template, `html`, that escapes every interpolated string and
  passes its own `Html` type unchanged. No other file joins markup. The test's HTML reader needs an end tag
  for every element that is not void, lower-case names and double quotes.

Handler:
- D7 One pipeline function runs the six checks in SPEC order and returns response, route, event. A wrapper
  adds the security headers, logs once and turns an exception into 500 `internal-error`. It keeps the
  session it found, so 403, 413, 415 and 500 pages after the session check still have the logout form.
  A 303 also has the HTML `content-type`.
- D8 Sessions are a list, and tokens, session ids and CSRF tokens are compared with `timingSafeEqual` after
  a length check; go through every session without stopping early. The lengths are public.
- D9 The `RangeError` catch is one helper around `applyChanges` and `evaluateScenario` only. Pass
  `deps.context` on untouched: a test makes reading `context.data` throw.
- D10 One function loads the state of a scenario page (baseline, plan after changes, evaluation) and gives
  the `baseline-error` event. A refused write that already read the baseline passes its state on, so the
  baseline is read and evaluated at most once per request. Successful repairs never read it.
- D11 Order in `change-add`: `get`, `revision` shape, stored revision, readable document, baseline, current
  changes, `kind`, fields. In `change-form`: `get`, `kind` (404), readable document, baseline, current
  changes.

Pages:
- D12 Each `data-value` sits on a `<span>` in its own `<td>` and occurs once. The word "edited" follows in
  the same `<td>`. The edits form shows amounts and averages as plain text without `data-value`.
- D13 Each lending check is its own `<section>`: a heading with rule and subject, then a table with the rows
  status, reason, limit, actual and sources. The test reads the smallest element that has the rule's name,
  so that name must not be repeated inside the rows.
- D14 A form error is its own block element, `<field name>: <rule>`, and no label line changes. A rule text
  must not name another field. Selects get an empty first option. For `set-borrower`, an existing borrower
  with id `new` is not offered, because `new` always means a new one [U: decision].
- D15 A planner error is written as key and value pairs, nested errors included, such as `change: 0`. The
  one Money value (`highestBasis`) goes through `formatMoney`.

Server [V: tried on Node 26.13.1, 2026-12-16]:
- D16 `createServer` with `requireHostHeader: false`, `requestTimeout`, `headersTimeout` and
  `connectionsCheckingInterval`, all three at `REQUEST_TIMEOUT_MS`. Slow requests then closed after 20 s
  with no bytes sent. `checkExpectation` uses the same listener as `request`; `clientError` destroys the
  socket. Count `host` in `rawHeaders` and drop it when there are two.
- D17 At `MAX_BODY_BYTES + 1` bytes stop reading, call the handler and answer with `connection: close`. The
  answer arrived whole in 800 of 800 tries, also with up to 1 MB sent. A request that ends early never
  reaches the handler; listen for `error` on it. If `handle` rejects, destroy the socket.
- D18 `close()` calls `server.close` and `server.closeAllConnections()`.

## Steps (at most 7)

1. Pure functions: `limits.ts`, `rules.ts`, `format.ts`, `settings.ts`, `baseline.ts`, `index.ts`. Done when
   the `formatting`, `baseline-document` and `config` tests pass and, in `exports`, only the `server.ts`
   check fails.
2. Markup, routes, sessions, pipeline, list page and `create`: `html.ts`, `style.ts`, `routes.ts`,
   `sessions.ts`, `handler.ts`, `pages.ts`, `scenarios.ts`, `index.ts`. Routes that are not written yet
   throw, which gives 500. Done when `access` passes except the test over every route, and in `requests`
   the W9 tests pass except the one with a query string on the compare page.
3. Socket server: `server.ts`, `index.ts`. Done when `server` and `exports` pass; run `server` three times.
4. Compare page with evaluation, lending, deduction, changes, forms, and baseline and planner errors, plus
   the delete confirmation page: `state.ts`, `compare.ts`, `describe.ts`, `pages.ts`, `scenarios.ts`. Done
   when the W18 blocks of `pages` and the W19 blocks of `errors` pass. The first W30 test also deletes a
   change, so it passes in step 5.
5. Writes without change forms (`rename`, `duplicate`, `delete`, `change-delete`, `change-move`, `edits`) and
   their 409, 422 and 500 pages: `scenarios.ts`, `pages.ts`, `compare.ts`. Done when W12, W14, W15 and the
   delete and move blocks of `writes` pass for these routes, and the name, move and edits blocks of
   `form-errors` pass.
6. Change forms and `change-add` for the 10 kinds, with new ids: `change-fields.ts`, `scenarios.ts`,
   `pages.ts`. Done when all 14 test files pass.
7. Full check and hand-off: `pnpm check` green, unused code removed, the stub comment and eslint-disable gone
   from `index.ts`, Progress and `docs/STATUS.md` updated, `/end-session T031`. Done when the marker is
   printed.

This is a large change for one session. Each step ends in a state that can be handed off: if the context
limit comes near, run `/end-session` at a step boundary and let a fresh session take the next step. The
best places are after steps 3 and 5.

## Files to touch

All in `src/planner-web/`, new unless noted:
- `index.ts` (exists): stubs replaced by re-exports of exactly the names in W1.
- `limits.ts`: the six constants of SPEC § Constants, as plain literals. Not exported from `index.ts`.
- `rules.ts`: id, label and card percent rules, `ok` and `fail`.
- `format.ts`: `formatMoney`, `formatPercent`, `parseMoneyInput`, `parsePercentInput`.
- `settings.ts`: `settingsFromConfig`.
- `baseline.ts`: `parseBaseline`.
- `html.ts`: escaping template and page shell. `style.ts`: the stylesheet, without `url(` or `@import`.
- `routes.ts`: route table, matching, `Allow`.
- `sessions.ts`: pending token, sessions, constant-time comparison, cookies.
- `handler.ts`: `createPlannerWeb`, pipeline, headers, logging.
- `state.ts`: baseline and evaluation for a scenario page, `RangeError` helper.
- `scenarios.ts`: the work of each scenario route.
- `change-fields.ts`: fields per kind, parsing, targets, new ids.
- `describe.ts`: text for changes, baseline errors and planner errors.
- `pages.ts`: list, confirmation, change form and error pages. `compare.ts`: compare page.
- `server.ts`: `startServer`, the only file that imports `node:http`.

Also `docs/tasks/T031-planner-web-local-server.md` and `docs/STATUS.md` for the hand-off. Not touched:
`types.ts`, the SPEC, every test, `tests/helpers/`, `fixtures/`, `data/`, other modules.

## Acceptance criteria

Test files are `src/planner-web/planner-web.<name>.test.ts`; only `<name>` is given.

- [ ] W1 exports and boundaries: met by steps 1–6, checked by `exports`
- [ ] W2 port 0, loopback, 413 on the socket: met by step 3, checked by `server`
- [ ] W3 Host check: met by step 2, checked by `access`
- [ ] W4 headers on every response: met by steps 2–6, checked by `requests`
- [ ] W5 access link, token never shown: met by steps 2–6, checked by `access`
- [ ] W6 login: met by step 2, checked by `access`
- [ ] W7 sessions, idle limit, logout: met by step 2, checked by `access`
- [ ] W8 CSRF on every POST route: met by steps 2, 5 and 6, checked by `requests`
- [ ] W9 415, 413, 404, 405 and the order of checks: met by step 2, checked by `requests`
- [ ] W10 no GET writes: met by steps 2, 4 and 6, checked by `requests`, `properties`
- [ ] W11 scenario operations: met by steps 2, 5 and 6, checked by `writes`
- [ ] W12 revisions: met by steps 5 and 6, checked by `writes`, `properties`
- [ ] W13 bad fields: met by steps 2, 5 and 6, checked by `form-errors`
- [ ] W14 edits: met by step 5, checked by `writes`
- [ ] W15 id attempts and storage errors: met by steps 2, 5 and 6, checked by `writes`
- [ ] W16 no script, style or outside URL: met by steps 2–6, checked by `pages`, `properties`
- [ ] W17 escaping: met by steps 2, 4 and 6, checked by `pages`, `properties`
- [ ] W18 compare page values: met by step 4, checked by `pages`, `properties`
- [ ] W19 baseline and planner errors: met by steps 2 and 4, checked by `errors`
- [ ] W20 formatting and input: met by step 1, checked by `formatting`
- [ ] W21 baseline document: met by step 1, checked by `baseline-document`
- [ ] W22 logging: met by steps 2–6, checked by `logging`, `properties`
- [ ] W23 settings: met by step 1, checked by `config`
- [ ] W24 examples, synthetic fixtures: met by step 6, checked by `examples`, `pnpm fixtures:check`
- [ ] W25 raw requests and `close()`: met by step 3, checked by `server`
- [ ] W26 `same-origin` and a post from the page: met by steps 2, 5 and 6, checked by `requests`
- [ ] W27 repairs: met by steps 2, 5 and 6, checked by `errors`
- [ ] W28 fields per kind: met by step 6, checked by `writes`, `form-errors`
- [ ] W29 order of checks on a scenario: met by steps 5 and 6, checked by `writes`
- [ ] W30 `RangeError` and other exceptions: met by steps 2, 4 and 5, checked by `errors`
- [ ] W31 unreadable scenarios: met by steps 2, 4, 5 and 6, checked by `errors`
- [ ] W32 several sessions: met by step 2, checked by `access`

## Risks

- The tests have never run against working code [V: Progress]. If one contradicts the SPEC, stop and write
  `TEST-DISPUTE:` in Progress. Do not edit it or bend the code to it. Reading all 14 files against the SPEC
  for this plan found no contradiction [L].
- Many tests go through the list page (`signIn`) or a tour of every route, so steps 2 to 5 leave whole files
  red. Judge a step by the named blocks, with `-t`.
- Constant-time comparison has no test. D8 is for the code and security reviews.
- Three SPEC questions are open in the task file. The plan follows the approved tests: `limits.ts` is not
  exported, net income with a `card` is an issue at the income, and an error names its form field. A
  different answer changes one line each [U].
- Stopping in the middle of a body makes the kernel reset the connection, and a client could lose the
  answer. It did not happen on loopback in 800 tries [V: run 2026-12-16]; through a proxy it is [U].
- With D16 a slow request is closed after 10 to 20 s, not at exactly 10 s. The SPEC gives only the two
  timeouts, so the interval is a choice within it [U: decision].
- Property tests: 60 runs of a full compare page and 200 of a write, with a 5 s default limit. Not measured
  [U]. If one is slow, look for a second evaluation in a request (D10). Never raise a timeout.
- `rules.ts` and `baseline.ts` repeat rules and a reader pattern of planner. Sharing them needs a change to
  planner's public API, so it is a possible follow-up, not part of T031.
- No new dependency, no config change, no rate in code. No command starts the page until the follow-up
  task adds `main.ts` [V: SPEC].

## Check commands

- `pnpm test src/planner-web/planner-web.<name>.test.ts` for the step's tests, without `--`: with it the whole
  suite has run before [V: T026 plan]. `server` takes 20 to 40 s.
- `pnpm check:fast` after each step. It stays red until step 6 because of the routes still missing.
  `pnpm typecheck` and `pnpm lint` must pass at every step.
- `pnpm check` before `/end-session`. In the sandbox `pnpm format:check` may end with a permission error on
  `.mcp.json` [V: Progress]; then run `pnpm exec biome ci src/planner-web` and say so in Progress.
