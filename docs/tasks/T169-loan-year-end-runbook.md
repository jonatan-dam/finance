---
id: T169
title: "Docs: the runbook for monthly loan balances describes the year-end check"
module: loan-command
type: chore
risk: security
spec: src/loan-command/SPEC.md#year-end-check
allow_deps: false
depends_on: [T167, T168]
paths:
  - docs/runbooks/monthly-loan-balances.md
  - docs/runbooks/README.md
  - src/loan-command/SPEC.md
  - src/loans/SPEC.md
created: 2026-12-30
source: roadmap G8
---
## Goal
The runbook for the monthly loan balances describes how the debt at the end of a year and the interest of that year are compared with the pre-filled tax return, with `pnpm finance:loans year-end` (T167). The
`Follow-up task:` line for it in `src/loan-command/SPEC.md` § Out of scope says what the step holds. The two specs then say that this is done. Documentation only: no rule, criterion, example, interface or code
changes.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] `docs/runbooks/monthly-loan-balances.md` has a new part for the end of the year, with these steps in this order: enter the balance of 31 December of each loan; wait until an import covers the needed days; find out which loans one pair of figures in the tax return is for; run
      `pnpm finance:loans year-end <year> <loan> ...` once for each pair; read the lines.
- [ ] The part says that the records have to reach past 31 December, so that an import in the first days of January is often too early, and that a `gap, records from … to …, needed from … to …` line names the days.
- [ ] The part says that the loans in the arguments are the group that one pair of figures is for, by their `id` in the config, that the command never completes a group, and that a loan missing in it or one too many shows as a difference of about its size.
- [ ] The part says how the two questions are answered: in kroner without a sign, or Enter when the figure is not there, which is not the same as `0`. It says that a figure is never put in an argument, that nothing is stored, and that a mistyped figure is put right by running the command again.
- [ ] The part says how to read the result: a difference is app minus tax return, no difference is called large or fine by the command, the interest is an estimate also without a gap, and the amounts are of whole loans.
- [ ] The part names what each kind of gap means and what helps: records that do not cover the days, a payment day without a payment, unclear records, payments without an estimate, and returns. For the second and third it refers to the part about the payments. It says that `debt unknown` is
      solved by entering the balance of 31 December, also later, and `interest unknown, not imported` by an import, and that a payment day without a payment is no fault when it was really not paid.
- [ ] The part names the usual causes of a difference from the table in `src/loans/SPEC.md` § The differences, each with its label [?] as it stands there, and interest counted by day with [L]. It claims nothing else about what the tax return holds, and does not say which side is right.
- [ ] In the part "Where to read the balance", the words that no command compares the year yet are replaced by a reference to the new part. The sentence on what the tax return shows keeps its label [L]. The other parts stay as they are, letter for letter.
- [ ] The row of this runbook in `docs/runbooks/README.md` also names the end of the year. The other rows stay as they are.
- [ ] In `src/loan-command/SPEC.md` § Out of scope, the `Follow-up task: Docs:` line about the year-end check becomes an entry that says it was done by T169. In `src/loans/SPEC.md` § Out of scope, the entry about T166 says that the code was built by T167 and the step in the runbook was done by T169. Nothing else
      in these two files changes.
- [ ] The new text holds no real amount, lender, account number, date of a person or path of a machine. Only the files in `paths:`, `docs/STATUS.md` and this task's files change, and `pnpm check` passes, apart from the tests that `docs/STATUS.md` lists as failing in the AI sandbox only.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** all 4 steps of `docs/tasks/T169-plan.md`, with the text of the plan (commit "T169: runbook describes the year-end check").
- **Next step:** review and merge gate.
- **Failing checks:** `pnpm check` stops at `test`, where only B11 and B14 fail (9 tests), which fail in the AI sandbox only. `typecheck`, `lint` and `format:check` run before it and passed; `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` were run by themselves and pass.
- **Files changed:** `docs/runbooks/monthly-loan-balances.md`, `docs/runbooks/README.md`, `src/loan-command/SPEC.md`, `src/loans/SPEC.md`, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The task waits for T167, because the runbook describes only what the app has, and for T168, because both change the same file and the new part refers to the part about the payments. [U]
- What the tax return holds is not confirmed: the facts `tax.return.loan_figures`, `tax.return.loan_interest_basis` and `tax.return.joint_loans` are [?]. If one of them has another label when this task runs, the runbook keeps to what `src/loans/SPEC.md` § The differences says then. [U]
- `docs/runbooks/README.md` says "Once a month, for each loan" for this runbook, which no longer covers a step once a year. [V] (read there)
- The risk is security, because `src/loan-command` may not have risk normal. The task changes text only. [U]
- The new part comes after "Checking the payments", because it refers back to its parts on unclear records and missing payment days. [U]
- `docs/facts-log.md` has unconfirmed readings of 2026-12-29 for the three facts. The runbook does not use them; it follows the table in `src/loans/SPEC.md` § The differences. [U]
- The entry about T166 in `src/loans/SPEC.md` § Out of scope already says that T167 built the code, so only its last sentence changes. [V] (read there)
- The text also explains `later records`, `no-estimate`, the exit code and what helps after a return, which the criteria do not ask for. [V] (`src/loans/SPEC.md` § Year-end check and § Division rules, `src/loan-command/SPEC.md` § Year-end check)
