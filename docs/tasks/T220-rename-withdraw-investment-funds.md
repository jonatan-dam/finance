---
id: T220
title: "Planner web: rename, withdraw and bring back funds"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#withdrawing-funds
allow_deps: false
depends_on: [T137, T138, T214, T216, T218, T219]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
The user of the app changes the name or the group of a fund, withdraws a fund, and brings a withdrawn fund back, on the local server. A withdrawal is saved only from a page that shows how many entries will no longer count with the fund.
Without this a fund that was entered by mistake, or with a wrong name or group, stays so in the overview and in how the value is divided. `src/planner-web/SPEC.md` § Renaming, withdrawing and bringing back a fund (T219) says all of this,
with W172 to W182. It builds on the forms and the steps of a POST of T216 and T218, on `createInvestmentDocument` and `readInvestments` of `src/investments` (T138) and on `add` of `investmentEntries` (T137).
ADR 0010, ADR 0013 and ADR 0023 hold unchanged.

In scope:
- The GET and POST routes of § Fund routes, with their names in the log, the two links on the fund page, and the part "Withdrawn funds" of the overview.
- The forms of § Fund fields, filled in with what counts now, or for a withdrawn fund with what its newest document with content holds.
- The steps of § Saving a fund in their order, and the status, event and text of each failure.
- The page of § Withdrawing a fund with its lines and note, and § Bringing back a fund, also when another fund has the name by now.
- The criteria W172 to W182, the examples L25 to L40 and the invariants marked T219.
- The approved tests and helpers that § Acceptance criteria › Renaming, withdrawing and bringing back a fund names, and no other.
- The lines that say these forms are not built yet or call them a follow-up: in `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md` and § Out of scope of `src/investments/SPEC.md`.

Not in this task:
- Bringing in a file (T221 writes its spec), a larger request body, and the runbook.
- Joining two funds, moving all entries of a fund to another one at once, a page that shows the entries of a withdrawn fund, and renaming a group in all its funds at once.
- Deleting or rewriting a stored fund or entry. A new name, a withdrawal and bringing back are new documents (ADR 0023).
- A change to the rules for entries, to what counts or to how a figure is computed: that is `src/investments`.
- A change to what the forms of T216 and T218 do.
- A new script, config option, dependency or field of `PlannerWebDeps`, and any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Before first use
- "Manual check for T219" in `src/planner-web/SPEC.md`: rename, withdraw and bring back a fund in a current browser with `pnpm finance:demo`, which has invented entries only.

## Decisions and assumptions (with labels)
- T219 settled the section with eleven criteria for one code task, so the spec phase here only checks that it still fits the code and copies W172 to W182. [V] (`src/planner-web/SPEC.md` § Acceptance criteria › Renaming, withdrawing and
  bringing back a fund)
- The risk is money, because a fund that is withdrawn or brought back changes every total. The forms also write, so the security pass that ADR 0023 asks for is needed too. [V] (`src/planner-web/SPEC.md` § Out of scope)
- No decision of the owner is needed: no new port, host, secret, dependency or config option, and nothing stored is deleted or changed. [V] (`src/planner-web/SPEC.md` § Renaming, withdrawing and bringing back a fund)
