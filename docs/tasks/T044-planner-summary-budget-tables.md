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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Decided by the owner:
- Scope is the parts in the title, with the page order, narrow screens and light and dark mode for them.
  Bars and lending badges are a separate follow-up task [V: decision, owner, 2026-12-18].
- When one side has money left and the other a shortfall, the "not allocated or shortfall" figure shows the
  planner's `difference.available`, labelled as the change in available money
  [V: decision, owner, 2026-12-18].
- Differences have no colours; the sign and the text carry the meaning [V: decision, owner, 2026-12-18].

Assumptions, for the spec phase to confirm:
- Module, type, risk and dependencies are the same as in T043 [U].
- The band uses `formatKroner` and `formatKronerDifference`; the full tables keep øre [U].
- Every figure and difference in the band is a field the planner already gives, so `src/planner` does not
  change and the page does no arithmetic [L: `src/planner/types.ts`, read 2026-12-18].
- A suggestion in an empty field is a hint, never the field's value: saving the form without typing must
  not lock any amount. How it is shown (`placeholder` or text beside the field) is open [?].
- Collapsible sections are plain `details` elements and the layout is plain CSS in the one stylesheet, so
  ADR 0013 and the CSP stay as they are [U]. Which sections start open is open [?].
- The lending checks keep today's content in this task. A failed or unknown check must not be hidden in a
  closed section without a visible sign [U].
- The compare page's `data-value` elements stay unique if the band repeats a value that is also in a table;
  the spec says how the band's figures are marked [?].
- The preview panel and the charts keep working as they are until the live-updates task [U].
