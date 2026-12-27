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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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

Proposed for the spec phase:
- The user of the app types the tax card's interest estimate from the card into the instance config, with the income year it belongs to
  given by `tax.income_year`. The app does not compute it with the factor, so no 2027 factor is needed. [U]
- The gap is the difference between the two interest amounts times the rate on ordinary income, computed exactly and rounded once. A gap
  equal to the threshold is not an alert, as with the tolerance of the balance check. Both directions are alerts, with different
  texts. [U]
- When either interest amount is missing, or the rate is unknown, the result is "unknown" with the reason. It is never reported as no
  gap. [U]
- One alert per income year, direction and pair of interest amounts, so that a changed card or a new estimate can alert again. The key
  must not show an amount outside the encrypted store. [U]
