---
id: T216
title: "Planner web: enter investments by hand"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#investment-forms
allow_deps: false
depends_on: [T137, T138, T214, T215]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
The user of the app enters funds, holdings, purchases, sales, payouts and current values by hand on the local server. Each form has a page of its own, linked from the two investment pages, and one form saves a sale in full together
with its value of 0. `src/planner-web/SPEC.md` § Investment forms (T215) says all of this, with W151 to W161. It builds on the two pages of T214, on `createInvestmentDocument` and `readInvestments` of
`src/investments` (T138) and on `add` of `investmentEntries` (T137). ADR 0010, ADR 0013 and ADR 0023 hold unchanged.

In scope:
- The GET and POST routes of § Form routes, with their names in the log and the links from the overview and the fund page.
- The seven forms with their fields, notes and hidden fields, and the ids that the server makes.
- Reading the typed days and amounts, the steps of § Saving in their order, and the answer and text of each failure.
- The function `today` in `PlannerWebDeps`, which `run.ts` passes.
- The criteria W151 to W161, the examples K1 to K23 and the invariants marked T215.
- The approved tests and helpers that § Acceptance criteria › Investment forms names, and no other.
- The lines that say these forms are not built yet or call them a follow-up: in `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md` and § Out of scope of `src/investments/SPEC.md`.

Not in this task:
- Correcting, withdrawing and bringing back entries (T217 completes the spec). Nothing of § Draft: correcting and withdrawing investment entries is built, and no page has a link or a text about it.
- Bringing in a file, a larger request body, and the runbook.
- A change to the rules for entries or to how a figure is computed: that is `src/investments`.
- A change to `parseMoneyInput` or to the forms of the scenarios.
- A new script, config option or dependency, and any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The spec phase copies W151 to W161 from § Investment forms, which was approved with T215. It changes the SPEC only where a name or number no longer fits the code. [U]
- One task for all seven forms: they share the routes, the steps of a POST and the messages, and 11 criteria are within the limit of 12. [U]
- The risk is money, because amounts are read and stored. The forms also write, so the task needs the security pass that ADR 0023 asks for. [U]
- No decision of the owner is needed: ADR 0023 already lets the page save these entries through the store, and there is no new host, port, secret or dependency. [V] (`docs/adr/0023-investment-overview-entered-data.md`)

## Before first use
- "Manual check for T215" in `src/planner-web/SPEC.md`, in a current browser with `pnpm finance:demo`.
- Enter own figures only when correcting and withdrawing is built too.
