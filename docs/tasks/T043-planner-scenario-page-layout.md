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
- **Phase and state:** spec, in progress. The reading is done and interview round 1 was asked; no answers
  are in yet. The SPEC is unchanged.
- **Done:** read the module SPEC, the planner types, ADR 0013 and the page and preview code (findings below).
- **Next step:** ask the owner round 1 again (below), then write the SPEC section `scenario-page`. Do not
  treat a proposal as a decision until the owner has answered.
- **Failing checks:** none (no checks run; only documents changed).
- **Files changed:** `docs/tasks/T043-planner-scenario-page-layout.md`, `docs/STATUS.md`.

Findings:
- The planner's `Difference` has no field for `available` or `unallocated`, and the page does no money
  arithmetic. The summary band needs both, so `src/planner` (SPEC, types, code, tests) needs two new fields.
- The full goal gives about 18 acceptance criteria (estimate), above the limit of about 12 for a split.
- To amend in the SPEC: § Pages (compare: the text is exactly `formatMoney`), § Display formatting, § Wire
  format (`text`), § Charts, criteria W1 (names imported from core, if `roundTo` is used), W18, W20, W49,
  W53, W59 and W61, the invariants about `formatMoney`, and examples X9, X10, X29, Z3 and Z4.
- The edits form is filled by `formatAmount`, which keeps øre, so a saved edit is safe if that stays.

Round 1, each with the proposed default:
1. Split. Proposed: three parts. T043 keeps whole kroner, signed differences and the two planner fields, on
   today's page and preview; then the new layout; then live updates in that layout. Or two parts (amounts
   with layout, then live updates), or no split.
2. Rounding. Proposed: nearest krone, half away from zero, also for negative amounts. A difference is
   rounded from the exact øre difference, so a row can look 1 kr off.
3. A difference that is not zero but rounds to 0 kr. Proposed: "Under 1 kr", so that "No change" always
   means exactly equal. Or "No change".
4. Full tables. Proposed: keep øre there, with signed differences, and whole kroner everywhere else. Or
   whole kroner everywhere except the edit fields.
5. Behaviour while typing. Proposed: the server draws everything, bars included, and scripts update it in
   place, marked "Not saved yet", without a separate preview panel. Or keep the separate panel.

For round 2, not asked yet: which difference the "not allocated or shortfall" figure shows when the two
sides differ in kind; the sign character and any colour for differences; whether amounts in the change
descriptions keep øre; the wording and look of the `unknown` badge.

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
