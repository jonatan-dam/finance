---
id: T100
title: "Tax: compute the tax-card gap"
module: tax
type: feature
risk: money
spec: src/tax/SPEC.md#tax-card-gap
allow_deps: false
depends_on: [T097, T099]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The app can compute how much yearly tax the tax card withholds too much or too little, because it counts on another amount of deductible
interest than the user of the app expects. When an amount, the tax file or a rate is missing, the result is unknown with a reason, never
a gap of 0. This builds § Tax-card gap of `src/tax/SPEC.md` (TG1 to TG8, approved in T097): the pure function `taxCardGap` and its two
types. It is the second follow-up task of the tax-card gap in § Out of scope there, and builds on the field `tax.card_interest_ore`
(T099) and on the tax data that `src/facts` loads.

Not in this task:
- Showing the gap in the check command, and the alert for it (`src/alerts/SPEC.md` § Tax-card gap). Each has its own follow-up task.
- § Projection, and a change to the behaviour of the withholding of T003.
- A new or changed tax value or fact.
- The runbook `docs/runbooks/tax-card-check.md`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The SPEC section is approved and complete, with 8 criteria, so the spec phase only copies them and corrects lines that say that nothing
  is built yet or that the config field does not exist. [U]
- `src/tax/withholding.exports.test.ts` lists every exported function, so the tests phase adds `taxCardGap` there, as § Out of scope of the
  SPEC says. [V] (read there)
- The tests use the synthetic tax file for 2030 with the invented rates of the examples G1 to G20, never a real rate as a literal. [U]
