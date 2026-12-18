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
on the scenario page, every result on the page updates in place: the summary band, the budget bars, the
suggestions, the lending badges and bars, the full tables and the interest deduction. The page then shows
clearly that the results are not saved yet. The separate preview panel goes away on this page. Nothing is
written until the user saves, and without scripts the page and its forms work as before.

Not in this task:
- The forms for adding a change: they keep their preview panel and its charts.
- Saving from the script (autosave).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, in progress. Nothing is written in the SPEC yet. The first round of questions was
  asked and is not answered.
- **Done:** read the task, the SPEC, ADR 0013 and the code of the page, the preview routes, the client and the
  planner's lending checks. The finding and the proposals are under "Decisions and assumptions".
- **Next step:** ask the owner the five questions below again, as they stand, with the finding first. Then
  write the SPEC section, the acceptance criteria and the examples.
- **Failing checks:** none known; no check was run, since only this file and `docs/STATUS.md` changed.
- **Files changed:** this file, `docs/STATUS.md`.

Questions for the owner, round 1 (the suggested answer is in brackets):
1. What updates: (a) only the parts an edit can change, with a guard for a changed baseline file, or
   (b) everything, also the parts an edit never changes? [a]
2. What shows when there are no new results (invalid field, failed request, ended session, scenario changed
   elsewhere): (a) the saved results again, with a message that says so, or (b) the last unsaved results,
   greyed out and marked "Out of date"? [a]
3. Where "Not saved yet" shows: (a) at the form and at the heading of each updated part, (b) also in a slim
   bar at the bottom of the window with "Not allocated" or "Shortfall", since the summary can be off screen
   while typing, or (c) as b, with a "Save amounts" button in the bar? [b]
4. Is this right: "Updating…" from the first keystroke until the answer; the mark goes away when the typed
   amounts equal the saved ones, however they are written; rows come and go as after a save, and the bars
   rescale; opened sections stay open and the cursor stays in its field; screen readers hear one short
   message per update, with the text of the bar? [yes]
5. Is it fine to leave out a warning about losing unsaved amounts when leaving the page or using another form
   on it, as today, with a possible follow-up task? [yes]

## Decisions and assumptions (with labels)
Decided by the owner when the task was created [V: decision, owner, 2026-12-18]:
- The results update where they stand, marked "Not saved yet", and the scenario page has no separate preview
  panel. This settles the proposal that T043 left open.
- The collapsed parts update too, so that saved and unsaved amounts are never mixed on the page.
- The change forms keep the preview panel as it is.

Assumptions:
- Module, type, risk and dependencies are the same as in T043 to T045 [U].
- The server keeps making every display string, and the scripts show only those strings [V: ADR 0013].
- The wire format probably needs more fields, since it was made for the preview panel [L]. The shared client
  code must still serve the change forms.
- The planner already gives every figure on the page, so `src/planner` should not need to change [L].

Found in the spec phase:
- A budget edit changes only, on the scenario side: savings, the categories (amount, "edited", suggestion), "Not
  allocated", "Shortfall", and their differences. So on the page it can change the summary band's second
  figure, the budget bars, the edits form's suggestions and "In the scenario", and the table "Budget a month".
  It never changes available money, incomes, fixed costs, debts, the lending checks (they use past averages) or
  the deduction [V: `src/planner/lending.ts`, read 2026-12-18; L: `src/planner/evaluate.ts` and `budget.ts`,
  searched only].
- The baseline file is read fresh for each request, so it can differ from the one the page was made from. A
  changed scenario is already refused by its revision [V: `src/planner-web/preview.ts`, read 2026-12-18].

Proposed for the SPEC, not decided [U]:
- Main invariant: after a live update, the results on the page equal those of the page the server would make
  after saving the same edits.
- The page carries a fingerprint of the baseline and the answer carries it too. When they differ, the page
  shows no new results and asks the user to save or reload.
- The answer says whether the typed edits differ from the stored ones, compared as exact amounts by the server.
  The client never decides this itself.
- The client sends one request when the page loads, with the form's fields, so that text the browser put back
  or a refused write left in the form is never shown next to saved results without a message.
- The client keeps the server's own elements, so that it can put the saved results back without a request.
- The `evaluation` route, the preview panel and its charts stay for the change forms.

For the spec phase:
- What the page shows when a field is invalid, the request fails, the session has ended or the scenario was
  changed elsewhere, so that old results are never taken for current ones [?].
- What happens to rows that exist only before or only after an edit, such as "Shortfall", and to sections the
  user has opened [?].
- How screen readers are told about an update [?].
- `src/planner-web/SPEC.md` § Out of scope excludes updating the page's own tables in place (T039), and the
  text above the edits form says that suggestions are updated on save (T044). Both need to change.
- If the criteria are too many for one task, propose a split [U].
