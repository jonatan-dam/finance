---
id: T144
title: "Loan command: enter and show loan balances (spec)"
module: loan-command
type: spec-only
risk: security
spec: src/loan-command/SPEC.md#loan-command
allow_deps: false
depends_on: [T128, T143]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
Create `src/loan-command/SPEC.md` and `src/loan-command/CLAUDE.md` for the command with which the user of the app enters the balance of each loan once a month and sees how it differs from
the forecast. Roadmap G8 asks for both, and `src/loans/SPEC.md` § Out of scope (Monthly balances) names this module. The command is a composition root like `src/check-command`: it reads the
config, the facts and the store secrets, opens the store, and calls `loanBalances` (`src/store/SPEC.md` § Loan balances) and the functions of `src/loans/SPEC.md` § Monthly balances (T143).
It computes no amount itself. No code.

In scope:
- The function behind the command, with everything from the process injected, the time and the questions in the terminal included: the order of a start, the arguments, the failures and the exit
  codes.
- Entering a balance: which loan, the day it applies to, and the amount in kroner, asked for in the terminal so that it is not in the shell history. How an amount and a day are
  written, what happens with an amount that can be read in two ways, and what the user confirms before anything is stored. Today's date is the calendar day in `sync.timezone`.
- Withdrawing a day that was entered by mistake, and entering a day again. The command says that the older entry stays in the store.
- Showing the balances: the newest one of each loan with its day, and the difference from the forecast for each kind of result, `first` and `no-forecast` with its reason included.
  Whether a difference is large, and which rate the forecast used with its label. What is shown without amounts, and which option shows them and only in a terminal, as in
  `src/check-command/SPEC.md`.
- Stored entries that are not valid or cannot be opened, a config without loans, and a loan that is no longer in the config.
- What may be printed or logged: never a secret, and never a value that was entered in an error message.
- At most 12 acceptance criteria for the function, with invariants and synthetic examples. If it needs more, the section is divided over two code tasks.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built: the line about loan balances in the output of the restore command
  (`src/store/SPEC.md` § Out of scope, T128; needed before this command is used), the function, the entry file with its script and the change to `docs/runbooks/monthly-loan-balances.md`, and
  showing the payments (after the functions of LP1 to LP12).
- Small matching changes in other specs and `CLAUDE.md` files, only where they list who may import a module or read a secret, for example `src/secret-refs` (SR1).

Not in this task:
- Code, the script in `package.json`, and the text of the runbook.
- The steps of the entry file and the checks by hand: they belong to the task that builds the entry file.
- Payments on a loan, the year-end check, a page, a reminder and an alert.
- Any change to what an entry holds, which one counts or how it is compared, and to the tables of the store.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- A command in a module of its own, and not a page: T127 decided this. ADR 0013 allows a page for it later, with the same functions. [U]
- Spec first, because the module has no SPEC. The function and the entry file are tasks of their own, as for the import and backup commands, so that each stays within 12 criteria. [U]
- The risk is security: the command reads the store secrets, writes to the store and shows private amounts. The amounts themselves are checked and compared in `src/loans` (T143, risk money). [U]
- The way to ask a question in the terminal exists in `src/consent-command`, but it is internal to that module. The spec phase decides whether it is shared through an `index.ts` or written
  again, without a new dependency. [U]
- The command changes nothing in how secrets are stored and opens no host or port. If the spec phase finds that it must, that is a question for the owner. [U]
- Nothing the command prints or stores goes to Actual Budget. [U]
