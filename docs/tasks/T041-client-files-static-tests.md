---
id: T041
title: "Planner web: tests for the generated client files and forbidden tokens"
module: planner-web
type: chore
risk: security
spec: src/planner-web/SPEC.md#interactive-pages
allow_deps: false
paths:
  - src/planner-web/planner-web.client-files.test.ts
created: 2026-12-18
---
## Goal
Add the static tests for criteria W47 and W48 of `src/planner-web/SPEC.md`, which T039 checked only by
hand. One new test file proves that the committed `client-files.ts` is exactly what the generator gives
for the sources in `client/`, and that neither the sources nor the generated JavaScript use a forbidden
token. Drift or an unsafe browser API then fails `pnpm check` and CI. Tests only: no change to behaviour,
the SPEC, existing tests or dependencies.

## Acceptance criteria
All in the new file `src/planner-web/planner-web.client-files.test.ts`. The SPEC text of W47 and W48 is the
authority; these items say how it is tested.

W47, generated files
- [ ] G1 `buildClientFiles(readClientSources())` equals the committed text of `client-files.ts`, character
      for character. On a difference, the failure message says to run `pnpm build:client`.
- [ ] G2 Two generator runs give the same text, also when the sources are passed in another key order.
      The tests write no file in the repository.
- [ ] G3 The keys of `CLIENT_FILES` are exactly the names of the `.ts` files in `client/`, listed from the
      directory by the test itself, with `.js` for `.ts`.
- [ ] G4 Every `CLIENT_FILES` entry parses as an ES module. A deliberately broken synthetic source is
      refused by the same check.
- [ ] G5 `package.json` has `build:client` exactly as the SPEC states it.

W48, forbidden tokens
- [ ] F1 No file in `client/` and no `CLIENT_FILES` entry contains a token of the W48 list, an assignment
      to an `on…` property, or a string that starts with `//`. A failure names the file and the token.
- [ ] F2 `http:` occurs once in the sources, as the SVG namespace in `client/dom.ts`, and once in
      `CLIENT_FILES`, as the same namespace in `dom.js`.
- [ ] F3 The scan can fail: for each rule of F1, a short synthetic snippet that breaks it is reported, and
      a harmless near miss (such as a comparison with an `on…` property, or a `//` comment) is not.

Whole task
- [ ] C1 `pnpm check` passes, and the task's diff holds only the new test file, this file and
      `docs/STATUS.md`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan done (2026-12-18), ready for the plan gate. No test or code written.
- **Done:** `docs/tasks/T041-plan.md`, 5 steps (commit "T041: hand-off plan").
- **Next step:** the owner reads the plan. Then an ad-hoc session on this branch starts at plan step 1.
  Do not continue with `pnpm task`: its implement phase would abort on the new test file
  [V: `scripts/task.mjs`].
- **Failing checks:** none known; `pnpm check` was not run, as only documents changed.
- **Files changed:** `docs/tasks/T041-plan.md`, `docs/tasks/T041-client-files-static-tests.md`,
  `docs/STATUS.md`.
- **Open question for the gate:** C1 does not name the plan file. The plan counts it as one of the task's
  own documents [U].
- **Not verified:** `node --input-type=module --check` with the text on standard input (G4) [U]; the plan
  has a fallback.

How to run it: in an ad-hoc session (no role, outside `pnpm task`) on a task branch, then
`/review-task T041` and `/security-pass T041`. Do not start it with `pnpm task next`; see the first
decision.

## Decisions and assumptions (with labels)
- Route: the runner has no path for a task that only adds tests for existing code. The tests gate refuses
  new tests that pass, and for a chore the implement phase aborts when a `*.test.ts` file changes after the
  plan gate [V: `scripts/task.mjs`, `postcondition`]. The task is therefore a chore done in an ad-hoc
  session [V: owner, 2026-12-18].
- Scope: W47 and W48 only. The property tests T039 left unwritten (answer order, chart geometry, texts and
  attributes, same-origin paths, no write from the JSON routes) are a follow-up [V: owner, 2026-12-18].
- Risk `security`: the W48 rules are part of the page's script protection [U].
- The tests are expected to pass at once, because T039 checked both criteria by command [V: T039 Progress].
  F3 and the broken source in G4 show that they can fail. If a test finds a real deviation, stop and report
  it; do not change the source or weaken the test.
- `build-client.ts` already exports `buildClientFiles` and `readClientSources`, and writes only when run as
  the main file, so the tests can import it [V: code read].
- "No new dependency" (W47) is checked in review from the diff, not by a test that pins the dependency
  list [U].
- The parse check should use what is already installed, such as `node --check` with module input or the
  pinned `typescript` [U]. Plan: Node's own parser in a child process, because the pinned `typescript`
  reports no error for `with (a) b;`, a top-level `return` or a double `let` [V: run locally 2026-12-18].
- The scan reads the values of `CLIENT_FILES`, not the text of `client-files.ts`, where quotes are escaped
  and `"style"` would be missed [V: code read].
- Forbidden tokens are plain substrings, comments included; only `Function` is a whole word [U: the plan's
  reading of W48].
