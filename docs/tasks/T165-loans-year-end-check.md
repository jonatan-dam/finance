---
id: T165
title: "Loans: compare a year's debt and interest with the pre-filled tax return"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#year-end-check
allow_deps: false
depends_on: [T143, T147, T153]
paths: []
created: 2026-12-30
source: roadmap G8
---
## Goal
Build the pure function `checkLoanYear` of `src/loans/SPEC.md` § Year-end check (T153). For a year and a group of loans it compares the entered debt at the end of the year and the estimated interest of the year with
the two figures that the user of the app reads in the pre-filled tax return. Every difference is app − tax return, an unknown amount is null and never 0, and every reason to doubt the interest is a named gap. It
builds on `yearEndLoanBalance` (T143) and on `totalLoanPayments`, `missingLoanPayments` and `resolveLoanRate`. Nothing calls it until the loan command shows the check.

In scope:
- The function and its eight types, exported from `src/loans/index.ts`, and the criteria YC1 to YC12 with the examples YE1 to YE28 and the T153 invariants.
- The two approved tests that "Approved tests that change (T153)" names, only as stated there.

Not in this task:
- Reading the store or the records, asking for the figures and showing the result: the loan command does that later (T166 is its spec).
- Storing the figures or the result, a config field for the lender or for a share of a loan, and a limit above which a difference is called large.
- Any change to how a balance counts, or to how payments are found, divided, missed and added up.
- The tax effect of the interest (roadmap G11).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is approved (T153), so the spec phase only copies YC1 to YC12 and corrects what no longer fits the code. [U]
- The facts `tax.return.loan_figures`, `tax.return.loan_interest_basis` and `tax.return.joint_loans` stay [?]: they were read on 2026-12-29 and not confirmed by a second check. [V] (`docs/facts-log.md`) No rule of the
  section depends on them, so they do not hold up this task.
- The spec phase compares those readings with the table in § The differences, as `docs/STATUS.md` asks. A reading that is one of the cases there changes nothing. The table keeps its [?] labels as long as the facts do. [U]
- YE1 to YE28 were worked out by hand and not run. [L] (task file of T153) The tests phase confirms them with the existing functions, and stops if one differs.
- It does not wait for T164: the function takes all data as arguments, and the two tasks change different modules. [U]
- The risk is money, although `src/loans` may have tasks with normal risk: the function compares amounts of debt and interest. [U]
