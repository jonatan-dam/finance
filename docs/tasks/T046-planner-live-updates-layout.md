---
id: T046
title: "Planner page: live updates in the new scenario layout"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#scenario-page
allow_deps: false
paths: []
created: 2026-12-18
---
## Goal
Last part of the new scenario page layout (follows T043 to T045). While the user of the app edits the budget
on the scenario page, every result on the page that an edit can change updates in place: the second figure of
the summary band, the budget bars, the suggestions and the table "Budget a month". The page then shows
clearly that the results are not saved yet. The separate preview panel goes away on this page. Nothing is
written until the user saves, and without scripts the page and its forms work as before.

The lending checks and the interest deduction were in the first version of this goal. A budget edit never
changes them, so they are not redrawn (see "Decisions and assumptions").

Not in this task:
- The forms for adding a change: they keep their preview panel and its charts.
- Saving from the script (autosave).

## Acceptance criteria (copied from the approved SPEC section)
Full text in `src/planner-web/SPEC.md` § Acceptance criteria, Live updates (T046). "The page after saving" is
the compare page the server sends after `edits` is posted with the same fields.

Page and answers
- [ ] W92 With an evaluation, also after a refused write, the compare page has the stated markup, with marks
      and bar `hidden` and message and bar text empty. Without an evaluation it has none of it and no script.
      There is no `#preview` in either case.
- [ ] W93 `data-baseline` is 64 lower-case hex digits, equal for equal baselines, different after a change to
      an amount, label, id or the order of the categories, and never logged.
- [ ] W94 Only a `preview-edits` result has `live`. Its texts, paths, positions, headings, order and `edited`
      values are those of the live parts of the page after saving, and its `baseline` is that page's
      `data-baseline` (T1 to T3).
- [ ] W95 `live.saved` is true exactly when saving the same fields would leave the stored edits unchanged
      (T4 to T6).
- [ ] W96 Outside the live parts, the input values and the revision fields, the pages before and after saving
      any valid edits are equal, lending checks and deduction included.

Client
- [ ] W97 At the start, exactly one POST with the form's fields and no GET. Nothing is shown until the answer,
      and nothing changes when the answer is `saved`.
- [ ] W98 "Updating…" at the first changed field, one POST 300 ms after the last change. An event that changes
      no field does nothing. An answer after a later change or request is ignored (T7).
- [ ] W99 After an unsaved answer, the four live parts equal those of the page after saving, also when rows come
      or go, with the stated marks, bar and message.
- [ ] W100 After a `saved` answer and after each answer without new results, the live parts equal those the
      server sent, with the stated marks, bar, message and field errors (T6, T8, T9).
- [ ] W101 Inputs stay the same elements with the typed values, each `details` stays as the user left it, and
      everything else is as the server sent it. Only answer texts, fixed texts and listed attributes are set.

Stylesheet and the other pages
- [ ] W102 The stylesheet has the stated rules for the bar, the marks and `html`; nothing with `hidden` is shown.
- [ ] W103 The change-form page is unchanged (W56 to W61), every form works by a plain post (W62), and no
      request of the live updates writes (W51).

Amended: W49, W56, W82 and W91, and the text above the edits form (T044). Tests for these need to change in
the tests phase.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests (gate reopened by a dispute), done. Plan steps 1 to 4 are written. Steps 5, 6 and 7
  (the client and the full check) are not started.
- **Done** in this session (commit `T046: hand-off tests`): the dispute about P10 "edits" in
  `planner-web.preview-properties.test.ts` was right, and the test is changed. Its helper took the texts in `live`
  for `WireAmount`s, but the invariant (T039, T043) is only about `WireAmount`s.
  - For `preview-edits`, P10 now leaves the key `live` out of the `WireAmount` check. For `preview-change` nothing
    is left out, so a `live` there still fails (W94). P10 also checks that a result has amounts to check.
  - No cover is lost: `planner-web.live-properties.test.ts` compares all of `live` with the page after saving.
  - No other test changed.
- **Next step:** owner: the tests gate. Then implement plan step 5 (shared client code), 6 and 7.
- **Design for step 6, not written yet:** keep the server's own content and `live` in one "view" type (figure and
  bar elements, text and placeholder per line, text and `edited` per cell). Build the whole view before the first
  change to the page, then put it in with one function. The shape helpers in `client/render.ts` need an export.
  Scripts that write files are refused by the guard: use the file tools, with few large edits.
- **Proof of the changed test file** (`pnpm test:prove`, 2026-12-18, since the last implement commit):
  Proof: 15 tests in 1 files pass on the existing code. Shown to fail: 0 on the stubs, 13 on 4 deliberate faults, 0 by the type check only. Not checked (names that existed before): 2.
- **Proof of all tests of the task**, from the first tests phase (2026-12-18, not repeated):
  Proof: 342 tests in 8 files pass with the throwaway implementation. Shown to fail: 111 on the stubs, 36 on 9 deliberate faults, 0 by the type check only. Not checked (names that existed before): 195.
- **Tests** (commits `T046: hand-off tests`), by test file in `src/planner-web/`:
  - `planner-web.live.test.ts`: W92 to W96 (T1 to T6, T9, T10).
  - `planner-web.live-client.test.ts`: W97 to W101, the "no writes" part of W103, W56 for the new form (T1 to T10).
  - `planner-web.live-properties.test.ts`: the three invariants (T046), and W95 and W96 over generated input.
  - `planner-web.stylesheet.test.ts`: W102.
  - Amended: `planner-web.preview-pages.test.ts` (W49, and W103 for the change-form page),
    `planner-web.layout.test.ts` (W72, W82), `planner-web.bars.test.ts` (W91),
    `planner-web.suggestions.test.ts` (the text above the form).
  - No stubs: the exports do not change. The test helpers have their own copy of the wire types.
- **Failing checks:** `pnpm test src/planner-web` (run 2026-12-18): 54 tests fail and 1299 pass. 52 are in
  `planner-web.live-client.test.ts` and 2 in `planner-web.live-properties.test.ts`, which need the client (step 6).
  `pnpm typecheck`, `pnpm lint` and `pnpm fixtures:check` pass. `pnpm check:fast` and `pnpm check` were not run.
- **Files changed** in this session: `src/planner-web/planner-web.preview-properties.test.ts`, `docs/STATUS.md`,
  this file. In the implement phase so far, in `src/planner-web/`: `wire.ts`, `bars.ts`, `summary.ts`,
  `compare.ts`, `pages.ts`, `html.ts`, `style.ts`, `preview.ts`, `preview-wire.ts`, `live.ts` (new),
  `fingerprint.ts` (new).
- SPEC-QUESTION: the message of a refused write already has `role="alert"`, while the SPEC calls the new message
  the page's only live region. The tests allow the alert and no other `role="status"` or `aria-live` [U].
- SPEC-QUESTION: the "normal font size" of a mark is tested as `font-size: 1rem` [U].
- SPEC-QUESTION: the SPEC does not list what makes a `live` invalid. The tests use a missing or null `live`,
  missing parts, and a line or table cell that the page does not have [U].

## Decisions and assumptions (with labels)
Decided by the owner when the task was created [V: decision, owner, 2026-12-18]:
- The results update where they stand, marked "Not saved yet", and the scenario page has no separate preview
  panel. This settles the proposal that T043 left open.
- The collapsed parts update too, so that saved and unsaved amounts are never mixed on the page.
- The change forms keep the preview panel as it is.

Decided by the owner in the spec session [V: decision, owner, 2026-12-18]:
- Only the parts an edit can change update, with a guard for a changed baseline file.
- Without new results the page goes back to the saved results and says why.
- "Not saved yet" stands at the form, at each updated part, and in a slim bar at the bottom of the window with
  "Not allocated" or "Shortfall". The bar has no save button.
- "Updating…" from the first change; no mark when the typed amounts equal the saved ones; rows come and go as
  after a save; opened sections and the cursor stay; one short message per update for screen readers.
- No warning about unsaved amounts when leaving the page (possible follow-up task).

Found in the code:
- A budget edit changes only the scenario's savings, categories, "Not allocated" and "Shortfall", and their
  differences [V: `src/planner/evaluate.ts`, `budget.ts` and `lending.ts`, read 2026-12-18]. W96 tests it.
- The baseline file is read for each request, so it can differ from the one the page was made from. A changed
  scenario is already refused by its revision [V: `src/planner-web/preview.ts`, read 2026-12-18].

Decided in the SPEC, for the owner to check [U: decision]:
- No live updates on a page without an evaluation (planner error), also where an edit could solve the error.
  The preview panel did show results there; now they come after saving.
- The wording of the marks and messages, and "Same as the saved amounts." at the form after typing the stored
  amounts again.
- `preview-edits` keeps its earlier fields next to the new `live`, so its existing criteria stay valid.
- The server sends the bar positions as ready texts, so the rules for bars are in one place.
- 12 criteria, so no split.

Assumptions:
- Module, type, risk and dependencies are the same as in T043 to T045 [U].
- `src/planner` does not change: it already gives every figure [V: `src/planner/evaluate.ts`, read 2026-12-18].

Decided in the plan [U: decision]:
- The server makes the live parts as `WireLive` data first; the page is drawn from it and the answer sends it.
- The fingerprint's written form is JSON with the fields of each type in a fixed order, written out by hand. A
  rate is written as its exact percent text, since it holds bigints [V: `src/core/rate.ts`, read 2026-12-18].
- The client checks for a changed baseline before it looks for elements the page does not have, so a new
  category in the baseline file gives the message about the baseline.
- An answer with fewer lines than the page has is not valid, so the parts are never mixed.
- `ElementLike` gets `children`; `DocumentLike` does not change.

Decided in the implementation [U: decision]:
- If the planner gave no difference for a category, `budgetCells` leaves that cell out, and the page shows an empty
  cell as before. It is never shown as "No change".
- The mark in the bar has its margin on the other side (`.live-bar .live-mark`), since text follows it there.
- Deviation from the plan: the return type of `resultResponse` in `preview-wire.ts` is now only the `result`
  answer, so that `live` can be added with type checking. Its behaviour does not change.
