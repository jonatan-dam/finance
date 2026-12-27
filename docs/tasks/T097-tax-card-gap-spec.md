---
id: T097
title: "Tax: gap between the tax card's interest and the expected interest (spec)"
module: tax
type: spec-only
risk: money
spec: src/tax/SPEC.md#tax-card-gap
allow_deps: false
depends_on: [T096]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
Write § Tax-card gap of `src/tax/SPEC.md`, in place of its "TBD" lines. The app compares the deductible interest that the tax card counts
on with the interest that the user of the app expects for the year, and gives the difference in yearly tax in øre. `src/alerts/SPEC.md`
then says when that gap is an alert, with the threshold `alerts.tax_card_gap_ore`. It builds on T096 (the form of an alert and how it is
sent once), on `tax.expected_interest_ore` of the config and on the tax data in `data/tax/`. `docs/runbooks/tax-card-check.md` describes
the check from the side of the user. No code.

In scope:
- The types and the pure function that computes the gap: its inputs, the rate it reads, the rounding, the direction (withheld too much
  or too little), the outcome when a value is missing or unknown, and the wrong input. At most 12 acceptance criteria, with invariants
  and synthetic examples.
- § Tax-card gap of `src/alerts/SPEC.md`: when a gap is an alert, the key that names one condition, and the fixed text without amounts.
- The config field for the interest that the tax card counts on, which does not exist yet. The spec describes it, and a follow-up task of
  the module `config` adds it.
- § Config options, § Out of scope and § Open questions of both specs for this part, `src/tax/CLAUDE.md` and `src/alerts/CLAUDE.md`. Each
  piece of later work gets its own `Follow-up task:` line, in the order in which the pieces must be built.
- `docs/runbooks/tax-card-check.md` describes a tax projection that is not built. The spec names the lines that no longer fit in a
  `Follow-up task:` line; this task does not change the runbook.

Not in this task:
- Code.
- § Projection, and the withholding of T003. The gap needs only the interest and the rate on ordinary income.
- Computing the expected interest from the configured loans, unless the spec shows that the gap cannot be specified without it.
- Reading a tax card from Skatteetaten or changing one. Its services are closed to private people.
- Any new or changed tax value. A value that is missing is a fact to be checked, and is written as unknown until then.
- Sending an alert.

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/tax/SPEC.md` (TG) and `src/alerts/SPEC.md` (TA), § Acceptance criteria. This task has no code; the tasks that
build the functions meet the criteria.

- [ ] TG1 Exports `taxCardGap` and two types next to the Withholding names; same rules for imports, I/O and literals; no new dependency.
- [ ] TG2 The gap is (expected − card) × rate, exact, rounded once toward zero to øre; above 0 is too much withheld; never −0.
- [ ] TG3 The rate of the configured zone; an unknown rate of the other zone has no effect.
- [ ] TG4 A null amount gives `unknown` with its reason; 0 is a known amount.
- [ ] TG5 Missing file, proposal, unknown rate and unknown or absent scope fact give `unknown`; the first reason in the order is returned.
- [ ] TG6 A gap carries the year, both amounts and three sources; an unknown result carries the year.
- [ ] TG7 A wrong amount throws `RangeError` without the value, also when the gap would be unknown.
- [ ] TG8 The examples G1 to G20.
- [ ] TA1 Exports `taxCardAlerts`; imports only `src/core` and types of `src/tax` more than AL1 allows.
- [ ] TA2 An alert above the threshold or below its negative; none at or between the limits, or for `unknown`; `over` is empty.
- [ ] TA3 The exact key and texts, no year or amount in a text; a new year or amount gives a new key, a new gap or threshold does not.
- [ ] TA4 A wrong threshold throws `RangeError` without the value; the examples T1 to T10.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** § Tax-card gap of `src/tax/SPEC.md` (TG1 to TG8, invariants, G1 to G20, config options, later work, open questions) and of
  `src/alerts/SPEC.md` (TA1 to TA4, invariants, T1 to T10, what the alert command does with it); both `CLAUDE.md` files. Commit:
  `T097: hand-off spec`.
- **Next step:** the spec gate. After the merge, a task for the first `Follow-up task:` line in `src/alerts/SPEC.md` § Out of scope, and
  one for the config field in `src/tax/SPEC.md` § Out of scope.
- **Failing checks:** none (`pnpm check:fast`: types pass, no test is affected; `pnpm public:check` passes). `pnpm check` was not run by
  hand.
- **Files changed:** `src/tax/SPEC.md`, `src/tax/CLAUDE.md`, `src/alerts/SPEC.md`, `src/alerts/CLAUDE.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- One task for both sections, because the alert section is short once the gap is specified. The criteria of the two together stay within
  12; otherwise the alert section gets its own `Follow-up task:` line. [U]
- The full yearly projection is not needed for this goal, so it stays "TBD". [U]

Read from the specs and the data, to keep:
- The tax card estimates interest from the income year two years earlier times a factor (facts `tax.card.interest_factor.2025` and
  `tax.card.interest_factor.2026` [V]). `data/facts.json` has no such fact for 2027. [V]
- Interest is deducted from ordinary income only (fact `tax.interest_deduction.scope` [V]). The rate is in `data/tax/<year>.json` under
  `ordinary_income`, with a separate one for the zone that `tax.finnmark_zone` names. [V]
- `tax.expected_interest_ore` is Money or null, where null means unknown. No field holds the interest that the tax card counts on. [V]
- `alerts.tax_card_gap_ore` is a yearly gap in withholding, so it is compared with tax and not with interest. [V]
- `src/planner` already estimates the change in tax from a change in interest and gives `unknown` when the rate or the scope is unknown
  (`interestDeduction` in `src/planner/evaluate.ts`). `src/tax` must not import it. [V]

Decided in the spec phase, without an interview:
- The proposals below are used, with the refinements that follow. [U]
- `taxCardGap` takes the fields of the config section `tax` directly, so no mapping function is needed. It returns a signed gap: above 0
  means that too much is withheld. [U]
- The gap is rounded toward zero, as in the estimate of `src/planner`, but to whole øre and not to whole kroner. Both directions then
  round alike, and the gap is never overstated. [U]
- A tax file that is a proposal gives `unknown`, as for the withholding in the same module. The planner's estimate does use a proposal; an
  alert should not. [U]
- The new field is `tax.card_interest_ore`, optional and null by default, so an existing instance config still loads. [U]
- An amount of 0 is known, and null is unknown. [U]
- The key has the year and the two amounts, but not the direction, because the amounts decide it. It holds amounts in plain digits; keys are
  only in the sealed list of the store and are never sent, printed or logged. [U]
- `over` stays empty, so a gap for amounts that were reported before is not reported again. [U]
- `unknown` gives no alert. The check command has to name it, and to show the amounts with `--show-amounts`, because the text of the alert
  points there. That is a follow-up task of its own, before the alert is built. [U]
- `src/alerts` may import types from `src/tax`, as it does from `src/reconcile`. The alert command calls `taxCardGap`. [U]
- The text names the direction and no amount. [U]
- 12 criteria for the two sections together, so no split. No ADR and no new fact: the function does not depend on how a tax card shows its
  interest, which is an open question in the SPEC. [U]
- Three steps of `docs/runbooks/tax-card-check.md` no longer fit; a `Follow-up task:` line in `src/tax/SPEC.md` names them. [V]

Proposed for the spec phase (settled above):
- The user of the app types the tax card's interest estimate from the card into the instance config, with the income year it belongs to
  given by `tax.income_year`. The app does not compute it with the factor, so no 2027 factor is needed. [U]
- The gap is the difference between the two interest amounts times the rate on ordinary income, computed exactly and rounded once. A gap
  equal to the threshold is not an alert, as with the tolerance of the balance check. Both directions are alerts, with different
  texts. [U]
- When either interest amount is missing, or the rate is unknown, the result is "unknown" with the reason. It is never reported as no
  gap. [U]
- One alert per income year, direction and pair of interest amounts, so that a changed card or a new estimate can alert again. The key
  must not show an amount outside the encrypted store. [U]
