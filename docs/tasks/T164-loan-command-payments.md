---
id: T164
title: "Loan command: show the payments on each loan"
module: loan-command
type: feature
risk: money
spec: src/loan-command/SPEC.md#payments
allow_deps: false
depends_on: [T147, T150, T152]
paths: []
created: 2026-12-30
source: roadmap G8
---
## Goal
Build the command `payments` of `src/loan-command/SPEC.md` § Payments (T152). Afterwards `pnpm finance:loans payments` shows for each loan how many payments the rules in the config recognised in the stored
records, which records are unclear and why, and how many payment days have no payment. With `--show-amounts`, in a terminal only, it adds days, amounts, the estimated parts and the totals of each year. It joins
`storedImportedTo` and `storedRecords` of `src/ingest` with the four functions of payment detection in `src/loans` (T147), which nothing calls yet, and computes no amount itself.

In scope:
- The criteria LY1 to LY12, with the examples V1 to V9 and the T152 invariants.
- The new usage message, and the approved tests and helper that "Approved tests that change (T152)" names, only as stated there.

Not in this task:
- Any change to the output of `show`, `enter` and `withdraw`, to `LoanCommandIo` or to the entry file.
- Any change to how payments are found, divided, missed or added up (`src/loans`), to the detection rules in the config, or to a stored record.
- An argument for one loan or a range of days, giving an unclear record to a loan by hand, an alert and a page.
- The lines about `payments` in `docs/runbooks/monthly-loan-balances.md` (a chore of its own, § Out of scope), and the year-end check (T165, T166).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is approved (T152), so the spec phase only copies LY1 to LY12 and corrects what no longer fits the code. [U]
- V1 to V9 were worked out by hand and not run. [L] (`src/loan-command/SPEC.md` § Synthetic examples) The tests phase confirms them with the functions of `src/loans`, and stops if one differs.
- `src/loan-command` may import the index file of `src/ingest` for this command, only the two functions and types that § Payments names. [V] (`src/loan-command/CLAUDE.md`)
- Whether a bank delivers the payment reference is not known [?]. It does not hold up the code: the unclear lines name the rule that was not found. [U]
- The risk is money: the command shows amounts and an estimate of interest. [U]

## Before first use
- With the user's own data, outside this repository: check that the payments on each configured loan are recognised, above all with a `kid` rule, and that no other record is shown as one. Never by an AI session.
