---
id: T039
title: "Planner web: first-party scripts, live recalculation and charts (ADR 0013)"
module: planner-web
type: feature
risk: security
spec: src/planner-web/SPEC.md#interactive-pages
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal
Make the planner page interactive as ADR 0013 allows: the app serves its own script files from its own
origin, the scripts send form input to same-origin JSON endpoints and show the planner's answer while
the user of the app types, and SVG charts drawn by the app's own code compare a scenario with the
baseline. The server keeps all money arithmetic and sends display strings next to integer øre; the
forms keep working without scripts. The spec phase adds a new section to `src/planner-web/SPEC.md`
(anchor `interactive-pages`) and amends the parts that say the page runs no script.

## Acceptance criteria (copied from the approved SPEC section)
From `src/planner-web/SPEC.md` § Acceptance criteria. Amended: W1 (imports of `build-client.ts`,
`client-files.ts` and `client/`), W4 (the T039 CSP, on script and JSON routes too) and W16 (the one
script element). New, § Interactive pages (T039):

Script files and build
- [ ] W46 GET `/client/planner.js` without a session gives 200, `text/javascript; charset=utf-8`, and
      exactly `CLIENT_FILES["planner.js"]`, with the route `client-script`. Every name in `CLIENT_FILES`
      is served. `/client/other.js`, `/client/Planner.js`, `/client/../x.js` and `/client/planner.js/`
      give 404, and a POST gives 405.
- [ ] W47 Running the generator in memory gives exactly the committed `client-files.ts`, and two runs
      give the same text. `CLIENT_FILES` has one entry for each file in `client/`, and every entry
      parses as an ES module. `package.json` has `build:client` as stated, and no new dependency.
- [ ] W48 No client source file and no `CLIENT_FILES` entry contains `innerHTML`, `outerHTML`,
      `insertAdjacentHTML`, `document.write`, `eval`, the identifier `Function`, `.style`, `"style"`, an
      assignment to an `on…` property, `localStorage`, `sessionStorage`, `indexedDB`, `XMLHttpRequest`,
      `WebSocket`, `sendBeacon`, `postMessage`, `import(`, `location`, `.submit(`, `https:`, or a
      string that starts with `//`. The one `http:` is the SVG namespace
      `http://www.w3.org/2000/svg`, in `client/dom.ts` only.

Pages
- [ ] W49 The compare page (with a readable scenario and a loaded baseline) and the change-form page
      (when it shows a form) each have the script element once, in `<head>`, and the panel with
      `hidden` and its `data-preview-source`. Their forms have the stated `data-preview`. The list page,
      the confirmation page, 401 and error pages, a compare page with a baseline error or for an
      unreadable scenario, and a change-form page without a form have neither.

JSON routes
- [ ] W50 For each JSON route, the answer is JSON with the stated status and `refused` reason in each
      of these cases: no session (401); for POST, a valid `csrf` field but no `x-csrf-token`, a wrong
      header, a refused `origin`, `sec-fetch-site` `cross-site` (403, event `csrf-refused`), another
      content type (415) and a body over the limit (413). On `evaluation`, `sec-fetch-site:
      cross-site` gives 403. A bad Host still gives the HTML 421.
- [ ] W51 No request to a route of § Interactive pages calls `create`, `update` or `remove`
      (repository spy), and the stored revision and document are unchanged afterwards.
- [ ] W52 Each row of the handler table gives its status and body. An unknown id with a bad `revision`
      gives 404, and a stale `revision` with a bad field gives 409.
- [ ] W53 For the same scenario and the same fields, every `text` in a `preview-edits` result equals
      the compare page's `data-value` text for the same side and key after `edits` is posted with
      those fields. The same holds for `preview-change` against `change-add`, including the new item's
      id. The rows come in the stated order with the stated headings and `inBudgetChart`. A
      difference is null exactly where `Difference` has no field, and `edited` matches `data-edited`.
- [ ] W54 The messages in `field-errors` equal the messages the form shows for the same input, one
      per bad field, and none of them contains the typed value.
- [ ] W55 Each request to a route of this section gives one log entry with its route name, status and
      event. Values injected into the path, headers, body, baseline and scenarios never appear in it.

Client
- [ ] W56 Without `#preview`, the client sends no request. With it, the client removes `hidden` and
      sends one GET to `data-preview-source`. A source or `data-preview` value that does not start with
      a single `/` (`//x.example`, `http://x.example`, `x`) gives no request.
- [ ] W57 Input events at 0, 100 and 200 ms give exactly one POST, at 500 ms, to the form's
      `data-preview`. Its body is the form's fields, form-encoded, and `x-csrf-token` is the value
      of the `csrf` field. The options are `credentials: "same-origin"`, `cache: "no-store"` and
      `redirect: "error"`.
- [ ] W58 When two answers arrive in reverse order, the panel shows the later request's answer and
      ignores the earlier one.
- [ ] W59 A `result` gives one table row per `WireRow`, with exactly its texts, an "edited" note where
      `edited` is true, and the deduction line ("unknown" when null). Every text node in the panel is
      a string from the response or one of the fixed texts of § Interactive pages. Every attribute the
      client sets is in the stated list.
- [ ] W60 `field-errors` gives a message only after the inputs the user has typed in or changed,
      and the next answer removes them. Each `refused` reason, `planner-error`, `baseline-error`, an
      answer that is not JSON, and a rejected `fetch` each show the stated text and remove the table
      and the charts.
- [ ] W61 The budget chart has one group per row with `inBudgetChart`, with two bars that carry
      `data-key`, `data-side` and the stated `<title>`. The lending chart has groups in the stated order,
      bars and `limit` lines only where `actual` and `limit` are both non-null, and the status texts.
      Each `svg` has `role="img"` and its `aria-label`. Bar `x` and `width` follow § Charts, Scale
      (examples Z13 to Z15).

Without scripts
- [ ] W62 Every other acceptance criterion of § Local server and § Startup still passes, as amended
      here. In particular, every form of W11 works by a plain form post.

## Progress / hand-off (written by /end-session)
### Implement phase, session 2 (current; the notes below are history)
- **Phase and state:** implement done. All 7 plan steps done; `pnpm check` passes. Ready for review
  and the security pass.
- **Done:** "T039: client scripts, preview panel, charts and regenerated client-files.ts" (steps 5 to 7),
  "T039: record client implementation decisions". W46 to W61 and Z1 to Z16 pass (896 module tests).
  W47 checked by command: two generator runs give the same file, one entry per `client/*.ts`, every
  entry parses as an ES module (`vm.SourceTextModule`), `package.json` unchanged against `main`. W48
  grep over `client/` and `client-files.ts` gives nothing; the only `http:` is `SVG_NS` in `client/dom.ts`.
- **Next step:** `/review-task T039`, then `/security-pass T039`. Before merge the owner adds the
  `build:client` script line and checks the pages in a browser with `pnpm finance:demo`.
- **Failing checks:** none.
- **Files changed:** `src/planner-web/client/{dom,render,charts,index,planner,types}.ts`,
  `src/planner-web/client-files.ts`, `src/planner-web/style.ts`, this file, `docs/STATUS.md`.
- SCOPE (still open): the owner adds `"build:client": "node src/planner-web/build-client.ts"` to
  `package.json`; W47/W48 have no approved test (a follow-up tests-only task could add one).
- SPEC-QUESTION (still open): wording of the deduction line's label ("Interest deduction a year:") and
  the table's first column header ("Figure"), both [U].

### Implement phase, session 1 (history)
- **Phase and state:** implement in progress. Plan steps 1 to 4 are done; steps 5 to 7 are left.
- **Done:** "T039: client build generator and generated client-files.ts" (step 1), "T039: script route,
  JSON preview routes and the T039 CSP" (steps 2 and 3), "T039: preview panel, data-preview forms and the
  client script element" (step 4). W46 (apart from planner.js), W49 to W55 pass; nothing earlier broke.
- **Next step:** plan step 5: `client/dom.ts`, `client/render.ts`, `client/index.ts` (`startPlannerClient`),
  then step 6 (`client/charts.ts`, `client/planner.ts`), then run `node src/planner-web/build-client.ts`
  (step 7) and the W47/W48 commands of the plan, then `pnpm check`.
- **Failing checks:** `pnpm exec vitest run src/planner-web`: 52 fail, all expected until steps 5 and 6:
  46 in `planner-web.client.test.ts` ("not implemented"), 3 in `planner-web.exports.test.ts` (no
  `client/planner.ts`), 3 in `planner-web.preview-routes.test.ts` (no `planner.js` in `CLIENT_FILES`).
  `pnpm typecheck`, eslint and biome pass on the module.
- **Files changed:** `src/planner-web/{build-client,client-files,wire,preview,preview-wire,types,routes,
  scenarios,handler,compare,pages,html,style}.ts`, this file.
- Tip: `pnpm test -- <file>` runs the whole suite here; use `pnpm -s exec vitest run <file>`. The guard
  refuses writes to `$TMPDIR`, and shell heredocs with quotes are refused; use the Edit tool.
- SCOPE (still open): the owner adds `"build:client": "node src/planner-web/build-client.ts"` to
  `package.json`; W47/W48 have no approved test (plan step 7 checks them by command).
- SPEC-QUESTION (still open): wording of the deduction line's label and the table's first column header.

### Plan phase (history)
- **Phase and state:** plan done (`docs/tasks/T039-plan.md`, 7 steps), waiting for the owner's plan gate.
- **Done:** wrote the plan. Commit: "T039: hand-off plan".
- **Next step:** the owner answers the two SCOPE questions below, then runs
  `pnpm task approve T039 plan`. The implement phase follows the plan's steps 1 to 7.
- **Failing checks:** the approved T039 tests fail as intended (no implementation yet). Nothing else run.
- **Files changed:** `docs/tasks/T039-plan.md`, this file, `docs/STATUS.md`.
- SCOPE: the implementer cannot write the `build:client` line in `package.json`
  (`.claude/roles.json` allows `package.json` only with `allow_deps: true`). The owner adds
  `"build:client": "node src/planner-web/build-client.ts"`, or changes the task so the guard allows it.
- SCOPE: W47 and W48 have no approved test (the tests gate passed before the static test and the
  property tests below were written). The plan checks them by command in step 7. Proposal: a follow-up
  tests-only task adds the W47/W48 static test and the property tests.
- SPEC-QUESTION (open, from the tests phase): the deduction line's label and the table's first column
  header are not worded in the SPEC. The plan uses "Interest deduction a year:" and "Figure" [U].
- The tests sessions' "Remaining" and "Next steps" lists below are closed by the tests gate; what is
  left of them is the SCOPE item above.

### Tests phase, session 2 (supersedes the session 1 "Failing checks" and steps 1, 2 and 4 below)
- **Phase and state:** tests phase in progress, NOT finished. `pnpm typecheck` passes, and eslint passes
  on every new or changed test file. Session 1's type error and 24 lint errors are fixed.
- **Done:** commit "T039: hand-off tests (session 2)" holds the stubs, helpers and test files below.
- **Next step:** do the "Remaining" items in order, starting with the W49 negatives.
- **Failing checks:** the new tests fail as intended. Every existing planner-web header check fails
  because the T039 CSP is expected. `pnpm fixtures:check` passes.
- **Files changed:** `src/planner-web/client/{index,types}.ts`,
  `src/planner-web/planner-web.{client,preview-routes,preview-pages,exports,pages}.test.ts`,
  `tests/helpers/{fake-dom,planner-web-client,planner-web}.ts`, this file, `docs/STATUS.md`.
- **Test files and why they fail now:**
  - `planner-web.client.test.ts` (W56–W61, Z13–Z16): 46/46 fail with "not implemented".
  - `planner-web.preview-routes.test.ts` (W46, W50–W55, Z1–Z12): 89/89 fail (404 for the new routes,
    or "client-files.ts exports CLIENT_FILES"). The bad-Host, unknown-path and log-injection tests
    first check that the new route answers JSON, so they fail for the right reason too.
  - `planner-web.preview-pages.test.ts` (W49): the 4 positive tests fail (no script, no panel). The 8
    negative tests (list, confirmation, 401, 404/405, baseline error, unreadable, change form without a
    form) pass today. They guard the "neither" half of W49. Next session: make them fail for the right
    reason, or record them as accepted guards.
  - `planner-web.exports.test.ts`: W1 amended. client-files.ts is skipped by the regex import and
    fetch checks (it holds JS as strings). Math.round is allowed only in client/ and client-files.ts,
    and build-client.ts gets its imports. New T039 block: 5 tests fail (no client/planner.ts,
    client-files.ts or build-client.ts yet). Browser globals are found with the type checker.
  - `tests/helpers/planner-web.ts`: `SECURITY_HEADERS` has the T039 CSP (W4), so every existing
    header check fails until the implementation. `expectSafePage` allows only `CLIENT_SCRIPT` once in
    `head` (W16). The W16 tour test in `planner-web.pages.test.ts` allows that one string.
- **Remaining:** (1) the W49 negatives above; (2) the W47/W48 static test (step 3 below); (3) the property
  tests (step 5 below); (4) run the whole `src/planner-web` suite and list which earlier tests now fail
  because of the CSP. (5) Commit: nothing from the tests phase is committed yet. Stage files by name.
  The sandbox leaves placeholder files (.bashrc, .mcp.json and others) untracked in the root. Never
  stage them.
- Decision [U, test-writer, 2026-12-17]: "only client/planner.ts refers to the browser globals" is
  checked within client/ only. Server files keep the old rule (no global fetch). routes.ts and
  handler.ts already use the Node global URLSearchParams.

### Tests phase, session 1
- **Phase and state (tests, session 1):** tests phase in progress, NOT finished. A fresh tests session continues.
- **Failing checks:** the pre-commit lint rejected the test files (24 eslint errors: unused imports DISCLAIMER and FIXED_TEXTS in the client test, `void env` in the client stub, this-alias and void-arrow rules in fake-dom.ts, two assertions in planner-web-client.ts, and the ev.value type error below). So the code is NOT committed: it is left uncommitted in the working tree (client/index.ts, client/types.ts, the two new test files, the two new helpers). Run `pnpm -s lint` first. Also `pnpm typecheck` fails in `src/planner-web/planner-web.preview-routes.test.ts` around
  line 615–625 (test "the rows come in the stated order..."): replace `ev.baseline`, `ev.scenario`,
  `ev.difference` with `ev.value.…` (the `ev.ok` guard is already there). Nothing else known.
- **Written so far:**
  - Stubs: `src/planner-web/client/index.ts` (`startPlannerClient` throws "not implemented";
    `PREVIEW_DELAY_MS` 300, `CHART_UNITS` 1000) and `src/planner-web/client/types.ts` (structural
    `DocumentLike`, `ElementLike`, `EventLike`, `FormLike`, `FetchInitLike`, `ResponseLike`, `ClientEnv`).
  - `tests/helpers/fake-dom.ts`: fake DOM (sealed elements, attribute log, selectors), fake clock, fake fetch.
  - `tests/helpers/planner-web-client.ts`: wire types copied from the SPEC, fixed texts, synthetic `result()`,
    fake compare page, chart and table readers, `expectOnlyAllowedTexts`.
  - `src/planner-web/planner-web.client.test.ts`: W56–W61, Z13–Z16. All 46 fail with "not implemented".
  - `src/planner-web/planner-web.preview-routes.test.ts`: W46 (Z1, Z2), W50–W55 (Z3–Z12). Not run yet
    (type error above). W46 loads `client-files.ts` by a computed import and fails with
    "client-files.ts exports CLIENT_FILES" until it exists.
- **Next steps (remaining work):**
  1. Fix the type error, run both test files, check each fails for the right reason.
  2. W49 pages test (script element once in `<head>`, panel, `data-preview`; negative pages).
  3. W47/W48 static test: generator drift, one entry per client file, `node --check --input-type=module`
     on each entry (checked: works on stdin), `package.json` `build:client`, the forbidden-token scan,
     `http:` only as the SVG namespace in `client/dom.ts`.
  4. Amend W1 in `planner-web.exports.test.ts` (build-client.ts imports; client-files.ts imports nothing;
     client/ imports; browser globals only in client/planner.ts; allow `fetch(` and `Math.round` in
     client/ and client-files.ts). Amend `tests/helpers/planner-web.ts`: T039 CSP in `SECURITY_HEADERS`
     (W4), and `expectSafePage` allows the one script element (W16).
  5. Property tests (fast-check): latest answer wins over any answer order; chart geometry
     (0..CHART_UNITS, monotonic, x(0), max at CHART_UNITS); texts and attributes; same-origin paths;
     no write from JSON routes; W53 texts for random edits.
- Decisions [U, test-writer, 2026-12-17]:
  - `RouteName` is not extended in the stub: an exhaustive `Record` in `scenarios.ts` stops type-checking.
    The implementation adds the four names; the tests compare log entries untyped.
  - The structural DOM types live in `client/types.ts`, re-exported by `client/index.ts`. The plan may move
    them to `client/dom.ts`. Reading of W1: client files may import types from `./<name>.js` too.
  - Requests set `content-type: application/x-www-form-urlencoded` (a string body would otherwise be
    `text/plain`, which the server refuses with 415).
  - Generator contract still to fix in the W47 test: `build-client.ts` exports a pure function from
    client sources to the text of `client-files.ts`, and importing it writes nothing.
- SPEC-QUESTION: the deduction line's label and the table's first column header are not worded in
  § Interactive pages; the test allows up to two such word-only text nodes.
- SPEC-QUESTION: W1 says client files import types "only from ../wire.js", but the shared structural
  interfaces in `client/dom.ts` must be imported by other client files. Is a type import from
  `./<name>.js` allowed?
- SPEC-QUESTION: how is the generator run "in memory" (W47)? Its export is not in the SPEC.

### Spec phase
- **Phase and state:** spec done. It is a draft, waiting for the owner's spec gate.
- **Done:** wrote § Interactive pages in `src/planner-web/SPEC.md`: the wire format, the routes, the
  client scripts, the charts and the constants. Added W46–W62 and Z1–Z16, amended W1, W4 and W16,
  updated the CSP, the invariants, out of scope and the open questions, and fixed the stale T032
  status line. Updated the module's CLAUDE.md. Accepted ADR 0013 by owner decision and recorded the
  build and test choices in it. Commit: "T039: hand-off spec".
- **Next step:** the owner runs `pnpm task approve T039 spec`, or rejects with a reason. Then the
  tests phase follows.
- **Failing checks:** none (`pnpm public:check` and `pnpm format:check` pass).
- **Files changed:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`,
  `docs/adr/0013-interactive-local-pages.md`, `docs/tasks/T039-planner-web-scripts-charts.md`,
  `docs/STATUS.md`.
- SCOPE: the implementation also edits `package.json` (the `build:client` script), and the task's
  `paths` must allow that.

## Decisions and assumptions (with labels)
- Module, type and spec anchor inferred from the title and ADR 0013; the anchor does not exist yet and
  is added in the spec phase [U].
- `risk: security`: a wider CSP, first-party script and new JSON endpoints with session cookie and a
  CSRF token in a header need a security pass (ADR 0013 Consequences) [V: `docs/adr/0013-interactive-local-pages.md`].
  Amounts are shown, but the server does all money arithmetic, so the task adds none of its own [L].
- Scope is the budget planner only. Loans, tax and status pages wait for modules not built yet, and
  a rename or split of `src/planner-web` is left to a later task [V: ADR 0013].
- No new dependency and no UI framework; how the scripts are built from TypeScript with tools already
  in the repository is settled in the spec phase [V: ADR 0013]. Whether the existing tools are enough
  is unknown [?].
- ADR 0013 is accepted as of 2026-12-17, by owner decision in the spec session. The ADR now records
  the build, test, request-format and CSP choices below [V: decision, owner].
- T032 is merged (PR #84), so it does not block this task. Only its SPEC status line was stale. The
  status line is updated in this spec change [V: git log].
- Spec-session decisions, all the owner's choices from the offered defaults [V: decision, owner, 2026-12-17]:
  - Live preview on the edits form and on every change form. It never writes, and saving stays the
    form's button.
  - Two charts: budget lines (baseline against scenario) and lending checks (actual against limit).
    Charts are drawn by the script only. Without scripts, the tables stay the full view.
  - One preview panel on the compare page and the change-form page. The compare page's own tables
    are not rewritten.
  - The JSON routes take the form's fields form-encoded, with CSRF in `x-csrf-token`, and answer JSON.
  - `PREVIEW_DELAY_MS` is 300. Only the latest answer is shown. A stale revision shows a reload message.
  - The CSP adds `require-trusted-types-for 'script'; trusted-types 'none'`.
  - Browser code is TypeScript in `client/`. It is stripped to JavaScript by `pnpm build:client` into a
    committed `client-files.ts` with a drift test, and tested with a hand-written fake DOM in Vitest.
    A browser check with `pnpm finance:demo` is manual.
- Change from what the owner approved in round 1 [L]: the client code does not use the DOM library
  types in a separate tsconfig. Vitest tests import client files, and `tsc` checks imported files
  under the root config, which has no DOM types. So `client/dom.ts` declares small structural
  interfaces instead. That keeps one `pnpm typecheck`, and the interfaces leave out `innerHTML` and
  similar members by construction.
- Served as same-origin ES modules (`/client/<name>.js`, `type="module"`), so no bundler is needed:
  relative `./<name>.js` imports resolve to the same route [L].
- The script scales integer øre to SVG geometry with floating-point division. That is display geometry,
  never shown as a number and never money arithmetic. All shown amounts are the server's strings
  [L: reading of ADR 0002 and ADR 0013].
- Which tool strips the types (`node:module` `stripTypeScriptTypes` or the pinned `typescript`) is left to
  the plan; both are in the repository [U]. `stripTypeScriptTypes` exists in Node 26.13.1, checked
  locally on 2026-12-17; its stability level was not checked [U]. Settled in the plan: the pinned
  `typescript` (`transpileModule`), because `stripTypeScriptTypes` prints an ExperimentalWarning on
  Node 26.13.1 [V: run locally 2026-12-17]. `build-client.ts` exports a pure `buildClientFiles` and
  writes only under `import.meta.main`, since W1 forbids `process.` in the module [U, planner].
- The planner gives a one-month snapshot, so charts over time are out of scope [V: `src/planner/SPEC.md`].
- No new public fact is needed: both constants are interface timing and geometry.
- Implementer decisions [U, implementer, 2026-12-17]:
  - `client-files.ts` starts with `// biome-ignore-all format: ...` so that Biome leaves the generated
    strings alone; `biome ci` passes on it (checked). No layout mimicry in the generator.
  - `RouteMatch` carries the script name as `file` (not `name`, which is the route name).
  - `WireFieldError.message` is the form's rule text alone (e.g. "must be ..."), without the
    `<field>: ` prefix the error list shows; W54 checks that the page line contains it.
  - A `parseScenario` issue path is mapped to its form field (`changes.N.annualRate` to `rate`,
    `edits.categories.X` to `category.X`, and so on) in `preview.ts`.
  - A storage `RepositoryError` on a JSON route gives 500 `refused` `internal` with event
    `storage-error`, like the HTML routes' event.
  - `preview.ts` re-parses the serialised scenario itself instead of exporting `checkedDocument`,
    so the evaluated scenario is exactly what would be read back after saving.
  - The panel sits right after the "Edit the budget" section on the compare page, and after the
    change form on the change-form page. `DISCLAIMER` and `previewPanel` live in `pages.ts`.
  - Session 2 (client): the client checks the answer's shape (`asPreviewResponse` in `render.ts`) and
    shows "Preview not available." for any answer that is not JSON or not of the stated shape. It builds
    the new panel body first and swaps it in with one `replaceChildren`.
  - A `field-errors` answer replaces the table and the charts with the fields message too (the SPEC
    names the removal only for behaviour 7); a stale table next to an error message would mislead.
  - Paths are accepted only if they match `^/(?![/\\])[\w\-./]*$`: one slash, never two, never a
    backslash (browsers treat `/\` like `//`), no scheme, no query.
  - The CSRF header value is the `value` attribute of the form's `csrf` input, found by comparing
    `getAttribute("name")`, so no selector is built from page text.
  - `CHART_UNITS` lives in `client/charts.ts` and is re-exported by `client/index.ts`. Chart text and
    bar heights derive from it (`BAR = CHART_UNITS / 40`), so no loose size literal hits the W1 check.
  - The deduction line is `<p class="deduction"><strong>label</strong><span>text</span></p>` (the text
    must be its own text node for W59); the stylesheet adds a gap and a font size for chart text.
  - A source comment in `client/types.ts` (tests phase) named `innerHTML` and `style`; reworded so the
    W48 grep over `client/` is clean. Types unchanged.
