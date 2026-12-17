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
  locally on 2026-12-17; its stability level was not checked [U].
- The planner gives a one-month snapshot, so charts over time are out of scope [V: `src/planner/SPEC.md`].
- No new public fact is needed: both constants are interface timing and geometry.
