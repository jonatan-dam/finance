---
id: T110
title: "Planner page: warn about unsaved amounts on the scenario page"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#live-updates-t046
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G6
---
## Goal
When the user of the app has typed amounts in the edits form of the scenario page and has not saved them, the browser asks before
those amounts are lost: when the user leaves the page, reloads or closes it, or uses another form or link on it. Saving with the
form's own button never gives the warning, and neither does a page without unsaved amounts. `src/planner-web/SPEC.md` § Out of scope
(T046) names this as a possible follow-up task, and roadmap G6 now asks for it. It builds on the states of § Scenario page, Live
updates. The spec phase adds the rules and criteria there first and changes the line in § Out of scope.

The spec phase settles:
- In which of the states of § Live updates the warning is on, also while an answer is awaited, after an answer without new results,
  and for text that a refused write or the browser left in the form. The client never compares amounts itself: whether edits are
  saved stays the server's answer.
- What happens when the saving is refused or the page comes back from the browser's history.
- Which additions the injected `ClientEnv` and its types need, so that only `client/planner.ts` refers to browser globals.

Not in this task:
- Saving from the script (autosave), keeping typed amounts in browser storage, and a save button in the bar.
- A warning on the change forms, on the other pages, or on a page without scripts or without live updates.
- A text of the app's own in the browser's dialog, and any change to the security headers, the routes or the wire format.
- Tests in a real browser: the repository has none, and a tool for it would be a new dependency.

## Acceptance criteria (copied from the approved SPEC section)
From `src/planner-web/SPEC.md` § Acceptance criteria, Unsaved amounts (T110). A "leaving" is one call of the leave listener with a fake
event. It "asks" when the client called `preventDefault()` and set `returnValue` to `true`, and "does not ask" when it did neither.

- [ ] W107 On a compare page with live updates the client calls `addLeaveListener` exactly once, when it starts.
      On the change-form page, on a compare page without an evaluation, and where W56 says that no request is
      sent, it never does.
- [ ] W108 A page that nobody typed in does not ask before the first answer, nor after a first answer with
      `live.saved` true.
- [ ] W109 From the first event that changes a field, a leaving asks: before the request is sent, while an answer
      is awaited, and after an ignored answer, also one with `live.saved` true. An event that changes no field
      leaves the warning as it was.
- [ ] W110 After a shown `result` with `live.saved` true, a leaving does not ask, also when `live.baseline` is
      another one or `live` names an element the page does not have. After one with `live.saved` false it asks,
      in the same three cases.
- [ ] W111 After each other shown answer in the table of § Live updates, a leaving asks: `field-errors`,
      `planner-error`, `baseline-error`, each `refused` reason, an answer that is not JSON, a failed request and
      a `result` without a valid `live`. This also holds when it is the first answer.
- [ ] W112 On the page of a refused `edits` post (422), and on a page where the browser left other text in the
      form, a leaving asks after the first answer, without any event in the form.
- [ ] W113 After a `submit` event of the edits form the next leaving does not ask, in each state of § Live
      updates. The leaving after that one asks when the warning is on. A field change between the `submit` and
      the leaving makes that leaving ask. A `submit` event of any other form of the page changes nothing.
- [ ] W114 Two leavings in a row with the warning on both ask. A leaving, asked or not, sends no request and
      changes nothing on the page, and an answer that arrives after it is shown as usual.
- [ ] W115 `beforeunload` is in `client/planner.ts` and in no other client file. The compare page's markup, the
      security headers, the routes, the wire format and the exports of `index.ts` are as before T110, and
      W46 to W48 and W92 to W103 still hold.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan, done; the plan is ready for the plan gate.
- **Done:** `docs/tasks/T110-plan.md`, 4 steps, no open questions. Commit "T110: hand-off plan". Before it, the tests phase wrote the tests,
  the shared test helpers and the interface stub. Commit "T110: hand-off tests". Test files:
  - `src/planner-web/planner-web.unsaved.test.ts` (new): W107 to W115 and the examples R1 to R10. Its test of the entry file runs
    `client/planner.ts` with fake browser globals. For W115, the unchanged markup, headers, routes, wire format, exports, W46 to W48
    and W92 to W103 are covered by the existing tests of those criteria, which are not changed.
  - `src/planner-web/planner-web.unsaved-properties.test.ts` (new): the two (T110) invariants, over generated sequences.
  - `src/planner-web/planner-web.exports.test.ts`: W1, `addEventListener` added to the list of browser globals.
  - Helpers: `tests/helpers/fake-dom.ts` (`FakeLeave`, and `submit` in `fire`), `tests/helpers/planner-web-live.ts` (`startOn`),
    `tests/helpers/planner-web-client.ts`.
- **Proof:** 116 tests in 3 files pass with the throwaway implementation. Shown to fail: 93 on the stubs, 8 on 18 deliberate faults,
  0 by the type check only. Not checked (names that existed before): 15. Slow (over 1 s): the two property tests (1.8 s and 2.1 s),
  each with a time limit of 30 s.
- **Next step:** after the gate, the implement phase: start with step 1 of the plan, and do steps 1 to 3 in one session.
- **Failing checks:** `pnpm exec vitest run src/planner-web`: 93 of 1465 tests, all new tests of this task on the stubs, as intended.
  `pnpm typecheck` and `pnpm public:check` pass. Not run in the plan phase: lint and the other modules' tests. The tests phase reported 9
  failing tests in `src/actual-sync/create-client.download.test.ts` and `create-client.offline-budget.test.ts`, which fail in the same way
  on `main` in the AI sandbox; the cause was not looked into [?].
- **Files changed:** in the plan phase `docs/tasks/T110-plan.md`, `docs/tasks/T110-planner-unsaved-warning.md` and `docs/STATUS.md`. In the
  tests phase the test files and helpers above, `src/planner-web/client/types.ts` and `src/planner-web/client/index.ts` (types only).

## Decisions and assumptions (with labels)
- The first version of the page left the warning out on purpose, as a possible follow-up task (T046). Roadmap G6 now asks for it, so
  this is no change against a decision of the owner. [V: `docs/ROADMAP.md` G6, read 2026-12-27]
- The browser's own dialog for leaving a page is enough, and covers the other forms and links too, because each of them loads a new
  page. Its text is the browser's. [L]
- When it is not known whether the typed amounts are saved, a warning too many is better than lost amounts. [U]
- `risk: money`, as in T046: the task changes the code that shows whether amounts are saved, though it computes none. [U]
- Nine acceptance criteria, so the task is not split. [U]
- The warning is on from the first change of a field and after every shown answer, except a `result` whose `live.saved` is true. That
  also holds for a first answer that says nothing about saving (for example a failed request), so an untouched page can then ask. [U]
- Before the first answer an untouched page does not ask. Text that a refused write left there is not covered for that short time;
  otherwise every page would ask when a link is followed quickly. [U]
- `live.saved` counts also when the baseline has changed or the answer does not fit the page: it compares only stored and typed edits.
  [V: `src/planner-web/SPEC.md` § Live updates, `WireLive`, read 2026-12-27]
- A `submit` of the edits form excuses one leaving only, and a field change ends that. So a stopped saving does not turn the warning
  off for good. [U]
- After a refused saving the new page decides with its own first request. A 401, 403, 409 or 413 page has no form; the typed text is
  then not on it, as before this task. [U]
- A page shown again from the browser's memory keeps its state and is not checked again; after a saving it may ask once too often. [U]
- `ClientEnv` gets one function, `addLeaveListener`, and the type `LeaveEventLike`. The listener stays for the life of the page: adding
  and removing it would need more state for no gain, since pages are `no-store`. [U]
- The client sets `returnValue` as well as calling `preventDefault()`, for browsers that need it. [L]
- In the stub `addLeaveListener` is optional, because `client/planner.ts` does not pass it yet and the type check must pass. T035 did
  the same with a new field. [U]
- Plan: the warning is worked out from the answer itself, not from the state the page shows, since "no new results" covers both saved and
  unsaved amounts. [U]
- ADR 0013 is not changed: the script still never saves, navigates or uses browser storage. [V: ADR 0013, read 2026-12-27]

## Before first use
- With `pnpm finance:demo` (synthetic data only) in a browser: type an amount and then leave the page, reload it, and use another form
  on it. The browser asks each time. Save the amount: it does not ask. All steps: `src/planner-web/SPEC.md`, "Manual check for T110".
