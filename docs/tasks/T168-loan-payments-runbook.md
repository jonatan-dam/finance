---
id: T168
title: "Docs: the runbook for monthly loan balances describes the payments command"
module: loan-command
type: chore
risk: security
spec: src/loan-command/SPEC.md#payments
allow_deps: false
depends_on: [T151, T164]
paths:
  - docs/runbooks/monthly-loan-balances.md
  - src/loan-command/SPEC.md
created: 2026-12-30
source: roadmap G8
---
## Goal
The runbook for the monthly loan balances describes `pnpm finance:loans payments`, which T164 built, as the `Follow-up task:` line for it in `src/loan-command/SPEC.md` § Out of scope asks: when to run it, how to
read its lines, and what to do with an unclear record or a missing payment day. The SPEC then says that this is done. Documentation only: no rule, criterion, example, interface or code changes.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] `docs/runbooks/monthly-loan-balances.md` has a new part about the payments, after the part "Correcting a mistake". It says to run `pnpm finance:loans payments --show-amounts` once a month after an import that covers the payment day of each loan, and again after a rule in
      `loans[].detection` was changed. It says that the command only reads, and that the option needs a terminal.
- [ ] The part says what the loan line counts: payments, returns, unclear records and payment days without a payment. It says that plain `payments` shows neither amounts nor days, and that `records from … to …`, with the option, shows which days the stored records cover.
- [ ] The part says that `payments unknown, not imported` means that nothing is known about the payments, not that there are none, that `missing unknown` is not 0, and that a year with `(in part)` is not covered completely.
- [ ] The part says that fee, interest and principal are an estimate from an entered balance, that the lender's own statement decides, and that `no estimate` comes with its reason.
- [ ] For an unclear record the part follows `src/loan-command/SPEC.md` § Unclear records and missing payments: it is found at the bank by its day and amount, in the account that `detection.from_account` of the loan names. With `<matcher> not found`, that field of `loans[].detection` is corrected or removed when the
      record is a payment on the loan, and the part says what removing it costs. With `every rule fits, also <loan>`, each loan needs a rule of its own, for example its `kid`.
- [ ] For a missing payment day the part says to look at the unclear records near that day first, because one record can show in both numbers. Without one, no payment was made or a rule differs from what the bank delivers.
- [ ] The part says that rules are changed in the private instance config only, and that a changed rule also holds for older records from the next run on, because nothing is stored.
- [ ] The part says that a line with `error` gives exit code 2 and that unclear records and missing payment days do not. It does not repeat the tables of the SPEC but refers to § Payments there.
- [ ] The other parts of the runbook stay as they are, letter for letter, also the sentence that no command compares the year with the tax return yet. The new text holds no real amount, lender, account number, payment reference, date of a person or path of a machine.
- [ ] In `src/loan-command/SPEC.md` § Out of scope, the `Follow-up task: Docs:` line about the payments command becomes an entry that says it was done by T168. Nothing else in that file changes.
- [ ] Only the files in `paths:`, `docs/STATUS.md` and this task's files change, and `pnpm check` passes, apart from the tests that `docs/STATUS.md` lists as failing in the AI sandbox only.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** the new part of the runbook and the entry in the SPEC, with the plan's text unchanged (commit "T168: hand-off implement").
- **Next step:** review and merge gate.
- **Failing checks:** `pnpm check` stops at the tests with only the B11 and B14 tests failing, which `docs/STATUS.md` lists as failing in the AI sandbox only. The steps after it that could run one by one (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) pass, as do `typecheck` and `lint`. `format:check` exits 0 but reports a permission error on a sandbox placeholder file.
- **Files changed:** `docs/runbooks/monthly-loan-balances.md`, `src/loan-command/SPEC.md`, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- T167 was merged before this task, so `year-end` now has code and the runbook's sentence that no command compares the year yet is out of date. It stays, as the criterion says; T169 replaces it. [V] (`docs/STATUS.md`)
- The new part also says that a payment day is called missing only about half a month later, and that a removed rule can give another loan's payments to this one. [V] (`src/loans/SPEC.md` § Missing payments, § How a matcher compares)
- The command and its lines are those of T164, which is merged. [V] (`docs/STATUS.md`, `src/loan-command/SPEC.md` § Payments)
- Once a month, after an import, is a proposal for when to run it: the SPEC leaves the time to the runbook. [U]
- The runbook recommends the form with amounts, because a record can only be found at the bank by its day and amount. [U]
- The step for the end of the year is a chore of its own (T169), because `year-end` has no code yet. [V] (`src/loan-command/SPEC.md` § Out of scope)
- The risk is security, because `src/loan-command` may not have risk normal. The task changes text only. [U]
