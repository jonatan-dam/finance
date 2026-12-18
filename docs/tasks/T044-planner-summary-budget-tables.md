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
- **Phase and state:** merge gate: status written as merged.
- **Done:** all 5 plan steps. Commits: "T044: colours for light and dark mode, and boxes that scroll",
  "T044: summary band with five figures", "T044: new order of the compare page, collapsible tables and
  suggestions".
- **For the review:** `client/`, `client-files.ts`, `index.ts`, `src/planner` and the tests are not in the
  diff (W82). No test covers a lending check that only the baseline has, since the planner cannot give one;
  see `status` in `lendingSection` in `compare.ts`. The pages were not looked at in a browser [U].
- **Next step:** the review of the branch.
- **Failing checks:** none. `pnpm check` ran through to its last part, with 6417 tests passing. In the
  sandbox, `pnpm format:check` still prints "Permission denied" for the placeholder `.mcp.json`.
- **Files changed:** `src/planner-web/style.ts`, `src/planner-web/compare.ts`, `src/planner-web/summary.ts`
  (new), this file, `docs/STATUS.md`.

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

Settled in the plan phase:
- The summary band gets a file of its own, `src/planner-web/summary.ts`, since `compare.ts` is already long. It
  is internal, so the exports do not change [U: decision].
- `--limit` is near the text colour, not red: the limit line is drawn over the chart's bars, and red has a
  contrast of only about 1.1 to the blue bar [V: calculated 2026-12-18]. The colour values are in the plan
  [U: decision].
- `pnpm test <file>` runs one file; with `--` before the name, the whole suite runs [V: run 2026-12-18].

Settled in the implement phase:
- Plan steps 2 and 4 both change only `compare.ts` and are in one commit, after the one for the band (step 3).
  The content follows the plan [U: decision].
