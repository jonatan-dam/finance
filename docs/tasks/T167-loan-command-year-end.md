---
id: T167
title: "Loan command: compare a year with the pre-filled tax return"
module: loan-command
type: feature
risk: money
spec: src/loan-command/SPEC.md#year-end-check
allow_deps: false
depends_on: [T164, T165, T166]
paths: []
created: 2026-12-30
source: roadmap G8
---
## Goal
Build the command `year-end` of `src/loan-command/SPEC.md` § Year-end check (T166). Afterwards `pnpm finance:loans year-end <year> <loan> ...` asks in a terminal for the debt and the interest that the pre-filled
tax return shows for these loans together, and puts them next to the app's own amounts, with the difference, every gap, the fees and the rates. It reads the balances and the records as `payments` does (T164), calls
`checkLoanYear` of `src/loans` (T165), which nothing calls yet, computes no amount itself and stores nothing.

In scope:
- The criteria LR1 to LR12, with the examples X1 to X10 and the T166 invariants.
- The new usage message, and the approved tests and helper that "Approved tests that change (T166)" names, only as stated there.
- The words "no code yet" about `year-end` in the module's SPEC and `CLAUDE.md`, and its `Follow-up task:` line in § Out of scope.

Not in this task:
- Any change to the output of `show`, `enter`, `withdraw` and `payments`, to `LoanCommandIo` or to the entry file.
- Any change to `checkLoanYear`, to how a balance counts, or to how payments are found, divided and added up (`src/loans`).
- Storing the figures or the result, reading the tax return from a file or from Skatteetaten, a config field for a lender or a share, and a proposal for the group.
- The lines about `payments` and `year-end` in `docs/runbooks/monthly-loan-balances.md` (T168 and T169).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is approved (T166), so the spec phase only copies LR1 to LR12 and corrects what no longer fits the code. [U]
- X1 to X10 were not run. [V] (`src/loan-command/SPEC.md` § Synthetic examples) The tests phase confirms them with the functions of `src/loans`, and stops if one differs.
- `LoanCommandIo`, the entry file, the config and the facts need no change. [V] (`src/loan-command/SPEC.md` § Year-end check)
- What the tax return holds is not confirmed: the facts `tax.return.loan_figures`, `tax.return.loan_interest_basis` and `tax.return.joint_loans` are [?]. It does not hold up the code, because no line claims anything about it. [V] (`src/loan-command/SPEC.md` § Questions of `year-end`)
- 12 criteria, not split: the questions, the reading and the lines cannot be used without each other (decided in T166). [U]
- The risk is money: the command shows debt, interest and differences. The privacy rules of the module hold too. [U]

## Before first use
- With the user's own data, outside this repository: compare one year with the tax return, for each pair of figures that it shows, and check that the named loans are the right group (also in the task file of T153). Never by an AI session.
