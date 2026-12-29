---
id: T153
title: "Loans: year-end check against the pre-filled tax return (spec)"
module: loans
type: spec-only
risk: money
spec: src/loans/SPEC.md#year-end-check
allow_deps: false
depends_on: [T143, T147, T152]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
Write the section § Year-end check of `src/loans/SPEC.md`, which today says only "TBD". It says how the debt at the end of a year and the interest of that year are compared with the two figures that the user of the app reads in the
pre-filled tax return. It builds on `yearEndLoanBalance` (§ Monthly balances) and on `totalLoanPayments` and `missingLoanPayments` (§ Payment detection) of the same SPEC. This is the last part of roadmap G8 without an approved
section. No code.

In scope:
- One or more pure functions with their types. All data comes in as arguments: the loan or loans, the year, the entered balances, the divided payments, the unclear records, the days that the stored records cover, and the figures
  from the tax return.
- The figures from the tax return: which ones, their form and limits, and what happens when the user of the app has only one of the two. How they reach the function: typed at each check or kept, and why.
- One figure for several loans: the tax return shows the figures for each lender [L], while the config has loans. How two loans at one lender are compared with one figure, without naming a lender in the code.
- The debt: the entered balance that counts for 31 December against the figure. When no balance counts, the debt is unknown, with its reason. It is never taken from the forecast, and never from a balance dated in January.
- The interest: the estimated interest of the payments in the calendar year against the figure. Which conditions make the estimate incomplete (`undivided`, `returned`, `unclear`, a missing payment, records that do not cover the
  whole year, a loan whose account cannot be read), how the result names each of them, and when the interest is unknown instead of incomplete.
- Whether the interest in the tax return follows the day of payment or the period that it is for, which is an open question [?] of this SPEC, and whether it holds fees. The section says how each answer would show in the difference,
  and claims neither.
- A loan that the user of the app shares with somebody else: the config has no field for a share, so a figure can be only a part of the loan. The result never hides this.
- The differences, with a sign that is stated once and agrees with § Comparison rules, and whether a difference can be called large. No threshold as a literal in code.
- What the result carries, so that it can never be read as final: that the interest is an estimate, the day of the balance that was used, and the label of the rates when they come from facts.
- The thrown errors, what may be shown or logged, and the known limits.
- At most 12 acceptance criteria, with invariants and synthetic examples. If the functions need more, the SPEC divides them over two follow-up tasks with at most 12 each.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built: the functions, the part of the loan command that asks for the figures and shows the result (spec, then code), and the
  step for the end of the year in `docs/runbooks/monthly-loan-balances.md`. The two `Follow-up task:` lines there that name this spec become one entry of T153.

Not in this task:
- Code, and the arguments, questions and lines of the command.
- Any change to how a balance counts, or to how payments are found, divided and added up.
- Reading the tax return from a file or from Skatteetaten, and filing or correcting one.
- The tax effect of the interest and the projection of the year's tax, which belong to roadmap G11.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is empty today, and both parts of § Out of scope of `src/loans/SPEC.md` name this spec as a follow-up. [V] (read there)
- The pre-filled tax return shows the debt at the end of the year and the year's interest for each lender. [L] (`docs/research/public-summary.md` § 3) Its exact form is unknown. [?] (`src/loans/SPEC.md` § Open questions)
- The spec session has no web access and does not fill these gaps from memory. A public rule that it needs and that no file in `data/` states becomes a fact with the label [?], the value "unknown" and a check date of the day it is
  added. [U]
- Recommended for the figures: typed at each check and not stored. The comparison then needs no new table and no migration, and the tax return stays the place where the figures are kept. [U]
- The config has no field for a share of a loan and none for the lender. [V] (searched in `src/config/SPEC.md`) The section decides whether the first version needs one, and names it with its form and default if so. [U]
- The functions belong to `src/loans`, which does no I/O here, as for the monthly balances and the payments. The loan command joins the parts. [U]
- The task waits for T152, because that spec settles how the command says that payments are unknown, unclear or missing, and the year-end check has to name the same cases. [U]
- The check is for information. It changes no entered balance, no record and no config value. [U]
