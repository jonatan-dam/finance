---
id: T044
title: "Planner page: summary band, editable budget and collapsible tables"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#scenario-page
allow_deps: false
paths: []
created: 2026-12-18
---
## Goal
First half of the new scenario page layout (T043, part 2). A summary band at the top shows available, not
allocated (or shortfall), income after tax, fixed costs and debt costs, each with its difference from the
baseline. Below it come the changes and the editable budget, where each empty field shows the suggested
amount without filling it in. The full tables move into collapsible sections. The page works on narrow
screens and in light and dark mode, and all forms still work without scripts.

Not in this task:
- Follow-up task: Planner page: scenario bars and lending check badges (server-drawn baseline and scenario
  bars; lending checks with a status badge and a limit line).
- Follow-up task: Planner page: live updates in the new scenario layout.

## Acceptance criteria (copied from the approved SPEC section)
`src/planner-web/SPEC.md` (§ Scenario page, Layout, and examples V1 to V11; W53 is amended there too)
- [ ] W72 With an evaluation, the parts of the compare page come in the order of § Layout. W18 still
      holds: each `data-value` path is on the page at most once, with the same text as before.
- [ ] W73 The band has the five figures in the stated order, each with its heading, caption and two
      `data-summary` elements. The amounts have the text `formatKroner(value)` and the differences
      `formatKronerDifference(value)` of the planner's exact values, a negative `available` included.
      A scenario with no changes and no edits shows `No change` five times.
- [ ] W74 Each of the six rows of the table for the second figure gives its heading, amount, difference
      and caption (examples V1 and V3 to V7).
- [ ] W75 The band's elements and attributes, apart from `data-summary`, are the same for a rise, a fall
      and no change. With a baseline error, a planner error or amounts too large, the page has no
      `data-summary`, and the error stands before "Changes". A refused write (422) shows the stored
      scenario's band.
- [ ] W76 In the edits form, an input has the stated `placeholder` exactly when the page has an evaluation
      and the line is not edited. The `value` of an unlocked line is empty, apart from typed text after a
      refused write (W77). With a planner error, no input has a `placeholder`.
- [ ] W77 Posting the edits form as the page rendered it leaves the stored edits unchanged, also when
      every field is empty. After a refused `edits` post, each input has the typed text as `value`, and a
      locked line that was emptied has no `placeholder` (example V9).
- [ ] W78 The three full tables each stand in a `details` with the stated `summary` and `aria-label`. No
      `details` on the page has `open`, and none contains a `form`, an `input` or an element with class
      `errors`.
- [ ] W79 Each lending check has one `details` with the stated `summary`, for each of the four statuses
      and for a check that only one side has. Inside are the status, reason, limit, actual and sources
      as before (W18).
- [ ] W80 Every `table` on the compare page is inside a `.table-scroll` element. The stylesheet gives
      `.table-scroll` and `[data-preview-body]` `overflow-x: auto`, and no rule has a `width` or
      `min-width` in `px`.
- [ ] W81 The stylesheet defines the eight colour properties for light and dark mode, and uses no literal
      colour anywhere else. The stated contrast ratios hold, calculated in the test from those values.
- [ ] W82 The compare page has the same forms as before, with the same actions and field names, the same
      one script element and the same preview panel. `CLIENT_FILES`, the CSP and the exports of
      `index.ts` do not change.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests, done. Waits for the owner's approval at the tests gate.
- **Done:** tests for W72 to W82, V1 to V11 and the three T044 invariants. Commit: "T044: hand-off tests".
  No interface stubs: the SPEC adds no exported name or type. No approved test changed.
  - `planner-web.layout.test.ts`: W72 (order, unique `data-value`), W73 (band), W74 (the six rows, with V1 and
    V3 to V7, and a shortfall of 30 øre), W75 (same markup for every sign, errors, 422), W78 (full tables),
    W79 (lending checks), W80 (the page part), W82 (forms, script, panel, CSP).
  - `planner-web.suggestions.test.ts`: W76 (placeholders, text above the form) and W77 (posting as rendered,
    typed text after a refused post).
  - `planner-web.stylesheet.test.ts`: W80 (the stylesheet part) and W81 (colours, contrast).
  - `planner-web.layout-examples.test.ts`: V1 to V3 and V8 to V11, with the amounts written out.
  - `planner-web.layout-properties.test.ts`: the three T044 invariants, with a fixed seed.
- Proof: 101 tests in 5 files pass with the throwaway implementation. Shown to fail: 79 on the stubs, 22 on
  26 deliberate faults, 0 by the type check only. Not checked (names that existed before): 0.
- **Not in the new tests:** for W82, approved tests already cover the exports (W1) and that `CLIENT_FILES`
  matches `client/` (W47). That `client/` itself does not change is for the review to see in the diff. For
  W79, a check that only the baseline has cannot be reached: only added loans have a check of their own.
- **Next step:** after approval, the plan phase.
- **Failing checks:** `pnpm test`: the new tests that need the layout fail until it is implemented, as
  intended. Type check, lint and `fixtures:check` pass. `pnpm format:check` found nothing to fix in 404 files,
  but reported an error on `.mcp.json`, a sandbox placeholder it may not read; it is not in the repository.
- **Files changed:** the five test files above in `src/planner-web/`, `tests/helpers/planner-web-layout.ts`,
  `tests/helpers/css.ts`, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
Decided by the owner:
- Scope is the parts in the title, with the page order, narrow screens and light and dark mode for them.
  Bars and lending badges are a separate follow-up task [V: decision, owner, 2026-12-18].
- When one side has money left and the other a shortfall, the "not allocated or shortfall" figure shows the
  planner's `difference.available`, labelled as the change in available money
  [V: decision, owner, 2026-12-18].
- Differences have no colours; the sign and the text carry the meaning [V: decision, owner, 2026-12-18].

- A suggestion is the empty field's `placeholder`. The columns "In the scenario" and "Past average" stay
  [V: decision, owner, 2026-12-18].
- The three full tables start closed [V: decision, owner, 2026-12-18].
- Each lending check is a closed section with both sides' status in its summary line
  [V: decision, owner, 2026-12-18].
- On narrow screens, wide tables scroll inside their own box [V: decision, owner, 2026-12-18].

Settled in the spec phase:
- 11 criteria, so no further split [U: decision].
- Module, type, risk and dependencies are the same as in T043 [U].
- Every figure and difference in the band is a field the planner already gives, so `src/planner` does not
  change and the page does no arithmetic [V: `src/planner/types.ts`, read 2026-12-18].
- The band uses whole kroner; the full tables keep øre [U: decision].
- When the baseline has a shortfall and the scenario neither a shortfall nor money left, the figure shows
  "Shortfall 0 kr" with the fall. "Not allocated, No change" would hide the improvement [U: decision].
- A locked line has no suggestion, since the planner gives only the locked value there
  [V: `src/planner/types.ts`, `BudgetLine`].
- The band marks its figures with `data-summary`, so each `data-value` stays unique [U: decision].
- Light and dark mode follow the browser, without a switch [U: decision]. The contrast levels are WCAG 2 AA
  from memory, not re-checked [L].
- The stylesheet is shared, so the other pages get the colours too; their markup stays [U: decision].
- Collapsible sections are plain `details` and the layout is plain CSS in the one stylesheet, so ADR 0013
  and the CSP stay as they are [L].
- The preview panel and the charts keep working as they are. Until the live-updates task, the band and the
  suggestions change only when the page loads; the text above the form says so [U: decision].
- T043's open question is settled: W53 now names `formatKroner` for the deduction. The approved tests and the
  code already do this [V: `docs/tasks/T043-plan.md`, open questions].

Settled in the tests phase:
- Each figure of the band stands in an element of its own, with its heading first and no text but the stated
  parts. The tests leave the element names and the other class names open [U: decision].
- "Not allocated" and "Shortfall" are compared for the same markup each on its own, since W75 speaks of the
  sign of the difference only [U: decision].
- `baselineDocument` in `tests/helpers/planner-web-layout.ts` repeats a private function of the approved
  `planner-web.preview-properties.test.ts`, so that this file did not have to change [U: decision].
