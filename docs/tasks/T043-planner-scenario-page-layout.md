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
Part 1 of 3 of the scenario page redesign (split in the spec phase). On today's page and preview:
amounts in the preview, the charts and the edits form's overview are shown in whole kroner. Differences
carry a sign, or "No change" at zero. The full tables, the change descriptions and the input fields keep
øre. The planner gives two more differences, for available and not allocated. Stored and calculated
values stay in integer øre.

Follow-up tasks (not created yet):
- Follow-up task: Planner page: new scenario layout. A summary band shows available, not allocated (or
  shortfall), income after tax, fixed costs and debt costs, each with its difference from the baseline.
  Below it are the changes, the editable budget with the suggestion shown in each empty field, baseline
  and scenario bars, and lending checks with a pass, fail or not applicable badge and a limit line. Full
  tables sit in collapsible sections. It works on narrow screens and in light and dark mode.
- Follow-up task: Planner page: live updates in the new scenario layout.

## Acceptance criteria (copied from the approved SPEC section)

`src/planner/SPEC.md`
- [ ] P37 `difference.available` and `difference.unallocated` equal the scenario's minus the baseline's
      `budget.available` and `budget.unallocated`, in øre, for a rise, a fall and no change (examples
      E33 and E34). No other field of `ScenarioEvaluation` changes.
- [ ] P38 The two difference identities hold as property tests over generated plans, scenarios
      and edits, shortfalls and plans without categories included.

`src/planner-web/SPEC.md` (W18 and W53, examples X9, Z3 and Z4, and two invariants are amended there)
- [ ] W63 `formatKroner`, `formatMoneyDifference` and `formatKronerDifference` are exported from
      `index.ts` and give every result in the T043 formatting table, exactly, U+00A0 included. W1's list
      of names imported from `core` is unchanged.
- [ ] W64 For every Money `m` where core's `roundTo(m, 100, "half-away-from-zero")` does not throw,
      `formatKroner(m)` is `formatMoney` of that rounded amount without its `,00`. For the largest and the
      smallest safe integer it gives the text in the table and does not throw.
- [ ] W65 For every Money `m`: both difference functions give `No change` exactly when `m` is 0;
      `formatKronerDifference(m)` is `Under 1 kr` exactly when `m` is from 1 to 49 or from −49 to −1 øre;
      every other text starts with `+` when `m` is positive and with `-` when it is negative.
- [ ] W66 On the compare page, every `data-value` element of the sides `baseline` and `scenario` has the
      text `formatMoney(value)`, and every one of `difference` has `formatMoneyDifference(value)`; a
      difference of 30 øre shows `+0,30 kr`, not `Under 1 kr`. A scenario with no changes and no edits
      shows `No change` in every `difference` element.
- [ ] W67 The rows "Available" and "Not allocated" have the elements `difference.available` and
      `difference.unallocated` with the planner's values. Rows of single incomes and debts, past
      averages, limits and actuals still have an empty difference cell.
- [ ] W68 In the edits form, "In the scenario" and "Past average" show `formatKroner`, while a locked
      amount with øre fills its input with the øre. Posting the form with the values the page filled in
      leaves the stored edits unchanged.
- [ ] W69 The descriptions of the changes show the typed amounts with øre, as before T043.
- [ ] W70 In a `result`, every `ore` is the planner's exact value, and every `text` is `formatKroner(ore)`,
      or `formatKronerDifference(ore)` for a row's `difference`, or `-` for null. This holds for the rows,
      the lending limits and actuals, and the deduction.
- [ ] W71 Given such a `result`, the preview table and the chart titles show those texts unchanged,
      `No change` and `Under 1 kr` included, and the bars are drawn from the exact `ore`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, done; waits for the owner's approval.
- **Done:** interview answered; SPEC section `scenario-page` (T043) written, with amendments to § Pages,
  § Display formatting, § Wire format and § Rows; the planner SPEC has P37, P38, E33 and E34.
- **Next step:** after the approval, the plan phase. It covers two modules: `src/planner` (types and
  `differenceOf`) and `src/planner-web` (`format.ts`, `index.ts`, `compare.ts`, `preview-wire.ts`, and the
  comments in `wire.ts`). `client/` should need no change, since it shows the server's texts as they are [L].
- **Failing checks:** none (no checks run; only documents changed).
- **Files changed:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`, `src/planner/SPEC.md`,
  `docs/tasks/T043-planner-scenario-page-layout.md`, `docs/STATUS.md`.

For the tests phase: existing tests that expect the old texts or the exact fields of `Difference` need
the amended values (W18, W53, X9, Z3, Z4).

## Decisions and assumptions (with labels)
- Module, type, risk, dependencies and goal are as the owner stated them [V: decision, owner, 2026-12-18].
- The "scenario page" is the compare page of `src/planner-web/SPEC.md` § Pages [L].
- The server keeps making every display string, and the scripts show only those strings [V: ADR 0013].

Settled in the spec phase:
- Split in three: amounts (this task, 11 criteria), then the new layout, then live updates in it. The full
  goal would give about 18 criteria [V: decision, owner, 2026-12-18].
- Whole kroner: the nearest krone, half a krone away from zero. A difference is rounded from the exact øre
  difference, so a row can look 1 kr off [V: decision, owner, 2026-12-18].
- A difference that is not zero but rounds to 0 kr shows "Under 1 kr", so "No change" always means exactly
  equal [V: decision, owner, 2026-12-18].
- The full tables and the change descriptions keep øre, and so do the input fields. The edits form's
  overview, the preview and the charts use whole kroner [V: decision, owner, 2026-12-18].
- The interest deduction uses whole kroner on the page too. The planner already rounds it to whole
  kroner [V: `src/planner/SPEC.md`], so nothing is lost [U: decision].
- Signs are `+` (U+002B) and `-` (U+002D), as `formatMoney` already uses for negative amounts [U: decision].
- An amount that is not a difference and is below half a krone shows as `0 kr` [U: decision].
- `formatKroner` works on the decimal string and not with core's `roundTo`, which throws at the edge of
  the safe range [V: `src/core/SPEC.md`]; a page must not fail there [U: decision].

For the two follow-up tasks:
- Collapsible sections can be plain `details` elements and the layout plain CSS in the one stylesheet, so
  ADR 0013 and the CSP stay as they are: no inline style, no outside URL [U].
- The lending status `unknown` needs its own badge, so that it is never shown as one of the other three [U].
- Which difference the "not allocated or shortfall" figure shows when the two sides differ in kind, and
  any colour for differences [?].
- Live updates. Proposed, not answered: the server draws everything, bars included, and the scripts update
  it in place, marked "Not saved yet", without a separate preview panel [?]. The forms must keep working
  without scripts [V: ADR 0013].
- Results on the list page are in no part of the split [U].
