---
id: T151
title: "Docs: the runbook for monthly loan balances describes the loan command"
module: loan-command
type: chore
risk: security
spec: src/loan-command/SPEC.md#out-of-scope
allow_deps: false
depends_on: [T150]
paths:
  - docs/runbooks/monthly-loan-balances.md
  - src/loan-command/SPEC.md
  - src/loans/SPEC.md
created: 2026-12-29
source: roadmap G8
---
## Goal
The runbook for the monthly loan balances describes the command `pnpm finance:loans` that the app has today, as the first `Follow-up task:` line in `src/loan-command/SPEC.md` § Out of scope asks. Today it
still names a day of the month as a config option, a rate that is entered with a balance, and a page of the app, none of which exists (`src/loans/SPEC.md` § What the runbook leaves open). The two specs then
say that this is done. Documentation only: no rule, criterion, example, interface or code changes.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] The part "When" of `docs/runbooks/monthly-loan-balances.md` says: once a month, after the loan payments of that month have been booked. It says that the day is no config option and that nothing reminds the
      user of the app, and that `pnpm finance:loans show --show-amounts` shows the day of each loan's newest balance.
- [ ] Before the steps, the runbook says what is needed: a terminal that is not recorded, and `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` in the environment. It refers to `src/loan-command/SPEC.md` § Starting the
      command, and to § Check by hand there, which is done once before first use.
- [ ] The steps for a balance are in this order: read the debt and the day it applies to at the lender; `pnpm finance:loans enter <loan>`, with the `id` of the loan in the config and not its nickname; type the day
      as `YYYY-MM-DD`, or Enter for today; type the debt in kroner without a sign, for example `1234567,89`; read the summary; type `yes` to store it. It says that a day or an amount is never put in an argument.
- [ ] The runbook says which debt to enter: the one after the payments up to and including that day, without the interest that has run since the last payment when the lender shows both, and `0` for a loan that is
      paid off.
- [ ] The runbook says how a mistake is put right: the same day is entered again for a wrong amount, and `pnpm finance:loans withdraw <loan>` is for a wrong day or a wrong loan. The older entry stays in the store.
- [ ] A step says how to read the difference: it is entered minus forecast, so above 0 means more debt than the forecast. It is called large above `loans[].balance_tolerance_ore`, whose default 0 calls every
      difference large. The usual causes in the file today (a rate change, an extra payment, a missed payment) stay, and interest counted by day is added as a cause of a small difference.
- [ ] The runbook says that a rate is not entered with a balance: the user of the app changes `rate.value` of the loan in the private instance config, or has the fact checked when the loan follows a published series. It
      says that a loan that replaces another one gets a new `id`.
- [ ] For the end of the year, the runbook says to enter the balance of 31 December, that a balance dated in January is never used for it, and that no command compares the year with the pre-filled tax return yet. The
      sentence on what the tax return shows keeps its label [L].
- [ ] The first paragraph, the part "Where to read the balance" but for its line on the end of the year, and the part "Never do this on the development machine" stay as they are. The runbook names no page, no day of
      the month as an option and no nickname as what to type, and holds no real amount, lender, date of a person or path of a machine.
- [ ] In `src/loan-command/SPEC.md` § Out of scope, the `Follow-up task: Docs:` line becomes an entry that says it was done by T151. The other `Follow-up task:` line there stays, letter for letter.
- [ ] In `src/loans/SPEC.md`, § What the runbook leaves open keeps its heading and its three rules, and says that the runbook follows them since T151. The line in § Out of scope that names the chore for the runbook says that
      it was done by T151. The `Follow-up task:` lines there stay, letter for letter.
- [ ] Only the files in `paths:`, `docs/STATUS.md` and this task's files change, and `pnpm check` passes, apart from the tests that `docs/STATUS.md` lists as failing in the AI sandbox only.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** all four steps of the plan (commit "T151: runbook describes the loan command, specs say it is done").
- **Next step:** review and merge gate.
- **Failing checks:** `pnpm check` stops at `test` with 9 failures in B11 and B14 (`src/actual-sync`), which `docs/STATUS.md` lists as failing in the AI sandbox only. Typecheck, lint and format check passed before it; `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check`, run one by one, pass.
- **Files changed:** `docs/runbooks/monthly-loan-balances.md`, `src/loan-command/SPEC.md`, `src/loans/SPEC.md`, `docs/tasks/T151-loan-balances-runbook.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- What the runbook says today and what no longer fits. [V] (read in `docs/runbooks/monthly-loan-balances.md` and in `src/loans/SPEC.md` § What the runbook leaves open, 2026-12-29)
- The command, its questions and its lines are those of T146 and T150, which are merged. [V] (read in `src/loan-command/SPEC.md`)
- `docs/runbooks/README.md` still fits ("Once a month, for each loan"), so it is not in `paths:`. [V] (read there)
- The risk is security, because `src/loan-command` may not have risk normal. The task changes text only. [U]
- The payments on a loan and the comparison with the tax return come later. The tasks that build those commands bring the runbook in line again. [U]
- Plan: the line on the end of the year no longer refers to § Year-end check of `src/loans/SPEC.md`, because that section is still empty. [U: decision]
- Plan: the runbook also says that a first balance has no difference and that `no forecast` is not a match, so that neither is read as "it fits". [U: decision]
