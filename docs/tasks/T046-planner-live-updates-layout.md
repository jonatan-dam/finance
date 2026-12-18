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
Not started.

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

For the spec phase:
- What the page shows when a field is invalid, the request fails, the session has ended or the scenario was
  changed elsewhere, so that old results are never taken for current ones [?].
- What happens to rows that exist only before or only after an edit, such as "Shortfall", and to sections the
  user has opened [?].
- How screen readers are told about an update [?].
- `src/planner-web/SPEC.md` § Out of scope excludes updating the page's own tables in place (T039), and the
  text above the edits form says that suggestions are updated on save (T044). Both need to change.
- If the criteria are too many for one task, propose a split [U].
