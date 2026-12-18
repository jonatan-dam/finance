---
id: T043
title: "Planner page: new scenario layout, whole kroner and signed differences"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#scenario-page
allow_deps: false
paths: []
created: 2026-12-18
---
## Goal
Redesign the scenario page. A summary band at the top shows available, not allocated (or shortfall),
income after tax, fixed costs and debt costs, each with its difference from the baseline. Below it are
the changes, the editable budget with the suggestion shown in each empty field, baseline and scenario
bars, and lending checks with a pass, fail or not applicable badge and a limit line. Full tables sit in
collapsible sections.

Amounts are shown in whole kroner, and differences carry a sign, or "No change" at zero. Stored and
calculated values stay in integer øre. The layout works on narrow screens and in light and dark mode.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Module, type, risk, dependencies and goal are as the owner stated them [V: decision, owner, 2026-12-18].
- The "scenario page" is the compare page of `src/planner-web/SPEC.md` § Pages [L].
- The anchor `scenario-page` does not exist yet; the spec phase adds it and amends § Pages, § Display
  formatting and form input, and § Interactive pages (T039), with their criteria and examples [U].
- Collapsible sections can be plain `details` elements and the layout plain CSS in the one stylesheet, so
  ADR 0013 and the CSP stay as they are: no inline style, no outside URL [U].
- The server keeps making every display string, and the scripts show only those strings [V: ADR 0013].

For the spec phase to settle:
- Rounding to whole kroner: the rule for half a krone and for negative amounts, done with integer
  arithmetic. Core has a helper that rounds to a multiple of øre [V: `src/core/SPEC.md`] [?].
- Whether a difference is rounded from the exact øre difference or taken between the two rounded amounts.
  With the first, the shown amounts may not add up by 1 kr [?].
- Whether a difference that is not zero but rounds to 0 kr shows "No change" [?].
- Whether the full tables also show whole kroner, or keep øre [?].
- A saved edit must not change because of display rounding: the form should keep the exact value the user
  of the app typed, øre included [U].
- The status `unknown` exists next to `pass`, `fail` and `not-applicable` [V: `src/planner-web/SPEC.md`]. It
  needs its own badge, so that it is never shown as one of the other three [U].
- Today the bars are drawn by the script only, in the preview panel. Whether the new bars and limit lines
  also show without scripts, and whether the preview updates the summary band and replaces the separate
  panel, is open [?]. The forms must keep working without scripts [V: ADR 0013].
- Results on the list page are in the mockup note in `docs/STATUS.md` but not in the goal, so they are out
  of scope here [U].
