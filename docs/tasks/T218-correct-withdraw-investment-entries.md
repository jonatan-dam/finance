---
id: T218
title: "Planner web: correct and withdraw investment entries"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#correcting-investments
allow_deps: false
depends_on: [T137, T138, T214, T216, T217]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
The user of the app corrects or withdraws an opening, a movement or a value on the local server, from links in the tables of the fund page. A withdrawal is saved only from a page that shows what will no longer count.
Without this a wrong entry stays in every figure of the overview. `src/planner-web/SPEC.md` § Correcting and withdrawing investments (T217) says all of this, with W162 to W171. It builds on the forms and the steps of a POST of T216,
on `createInvestmentDocument` and `readInvestments` of `src/investments` (T138) and on `add` of `investmentEntries` (T137). ADR 0010, ADR 0013 and ADR 0023 hold unchanged.

In scope:
- The GET and POST routes of § Correction routes, with their names in the log, and the column "Change" with its two links in the three tables of the fund page.
- The corrections of § Correction fields, filled in with what counts now, and the withdrawal pages of § Withdrawing an entry, with the note about a value of 0 on the day of a sale.
- The documents of § What each correction saves, also a value that moves to another fund or day and needs two documents in one call of `add`.
- The steps of § Saving a correction in their order, and the status, event and text of each failure.
- The criteria W162 to W171, the examples L1 to L24 and the invariants marked T217.
- The approved tests and helpers that § Acceptance criteria › Correcting and withdrawing investments names, and no other.
- The lines that say these forms are not built yet or call them a follow-up: in `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md` and § Out of scope of `src/investments/SPEC.md`.

Not in this task:
- Renaming, withdrawing and bringing back a fund (T219 completes the spec). Nothing of § Draft: renaming, withdrawing and bringing back a fund is built, and no page has a link or a text about it.
- Bringing in a file, a larger request body, and the runbook.
- A list of corrected or withdrawn entries, bringing back a single withdrawn entry, and correcting several entries at once.
- Deleting or rewriting a stored entry. A correction or a withdrawal is a new entry (ADR 0023).
- A change to the rules for entries, to what counts or to how a figure is computed: that is `src/investments`.
- A change to what the forms of T216 do.
- A new script, config option, dependency or field of `PlannerWebDeps`, and any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Before first use
- "Manual check for T217" in `src/planner-web/SPEC.md`: correct and withdraw an entry of each kind in a current browser with `pnpm finance:demo`, which has invented entries only.

## Decisions and assumptions (with labels)
- T217 settled the section with ten criteria for one code task, so the spec phase here only checks that it still fits the code and copies W162 to W171. [V] (`src/planner-web/SPEC.md` § Acceptance criteria › Correcting and withdrawing
  investments)
- The risk is money, because corrected amounts are read and stored. The forms also write, so the security pass that ADR 0023 asks for is needed too. [V] (`src/planner-web/SPEC.md` § Out of scope)
- The entries do not need the forms for funds, so this task can be merged on its own. [V] (`src/planner-web/SPEC.md` § Correcting and withdrawing investments)
- No decision of the owner is needed: no new port, host, secret, dependency or config option, and nothing stored is deleted or changed. [V] (same section)
