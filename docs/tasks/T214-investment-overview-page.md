---
id: T214
title: "Planner web: the page for the investment overview"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#investments
allow_deps: false
depends_on: [T137, T138, T141]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
The local server shows the investment overview of the funds that the user of the app entered: `/investments` with the total, each fund and how the value is divided, and `/investments/funds/<fund id>` with one fund and
its entries that count. Each shows what was paid in, the value, its day and the gain or loss, and a figure that is not known has its reason as text. `src/planner-web/SPEC.md` § Investments (T141) says all of this, with
W116 to W127. It builds on `investmentEntries` of the store (T137) and on `readInvestments` and `investmentOverview` (T138).

In scope:
- The port `InvestmentEntryRepository` in the dependencies of the page, and the store's own one that `run.ts` passes on.
- The two routes with their checks, the answer for each error, and the log event `investments-error`.
- Both pages with their figures, reasons, marks, tables and bars, and the link on the list page.
- The demo with invented entries, from the new file `fixtures/planner-web/investments-example.json`.
- The criteria W116 to W127, the examples J1 to J9 and the invariants marked T141.
- The approved tests that § Acceptance criteria › Investments names, and no other. That list is from 2026-12-28. The spec phase compares it with the tests as they are after T174 and T176, and corrects the list in the
  SPEC where a name or number no longer fits.
- The lines that call this page a follow-up, in § Out of scope of `src/planner-web/SPEC.md` and of `src/investments/SPEC.md`.

Not in this task:
- Forms to enter, correct or withdraw an entry (T215 specifies them), and bringing in a file. The pages have no empty place for them and no text about them.
- A change to how a figure is computed: that is `src/investments`, and this module only formats.
- A script for these pages, a new config option, and a figure about investments on the list page.
- A change to the access token, the sessions, the security headers or the address on which the page listens.
- Out-of-date lines elsewhere in the SPEC, about stored data and card balances.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section was approved with T141, so the spec phase only checks it against the code of today and chooses nothing again. If a rule turns out to be wrong, it names the change. [U]
- None of these pages exists in the code yet, and no other task file builds them. [V] (searched in `src/planner-web` and `docs/tasks`, 2027-01-02)
- All of W116 to W127 stay in one task: they are 12, the most that one task may have. [V] (`src/planner-web/SPEC.md` § Acceptance criteria)
- The risk is money, because amounts and shares are shown. A feature with this risk also gets the security pass that ADR 0023 asks for. [V] (`docs/ai-workflow.md` § Task phases)
- No open fact and no decision of the owner is needed: ADR 0023 is accepted, and there is no new host, port, secret or dependency. [V] (`docs/adr/0023-investment-overview-entered-data.md`)

## Before first use
- "Manual check for T141" in `src/planner-web/SPEC.md`: both pages in a current browser with `pnpm finance:demo`, at 360 CSS pixels and at full width, in light and dark mode.
