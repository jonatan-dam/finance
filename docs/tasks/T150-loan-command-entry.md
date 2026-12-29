---
id: T150
title: "Loan command: entry file and script"
module: loan-command
type: feature
risk: security
spec: src/loan-command/SPEC.md#entry-file
allow_deps: false
depends_on: [T145, T146, T149]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
The user of the app can enter, withdraw and show the balances of the loans with `pnpm finance:loans`. The spec phase first writes § Entry file in `src/loan-command/SPEC.md`: the steps of `main.ts`, what it may
import and use, and the check by hand. It follows § Entry file of `src/check-command/SPEC.md` and, for the questions and the stop signals, that of `src/consent-command/SPEC.md`. `main.ts` only gives
`runLoanCommand` (T146) the parts of the real process, with the questions of `src/terminal` (T149), and `package.json` gets the script. This is a follow-up task in § Out of scope there.

In scope:
- The start checks of the other commands: `--disable-sigusr1` (ADR 0017) and the environment variables that make Node.js write lines of its own.
- Every field of `LoanCommandIo` from the real process. `ask` shows what is typed. Amounts are shown only when stdout is certainly a terminal, and questions are asked only when stdin and stdout both are.
- Stop signals: one during a question ends it and stores nothing, and one after the `yes` leaves the entry stored completely or not at all, as § Stop signal says. The section also says what a signal does
  during `show` and while the files are loaded.
- The exit code, output that arrives whole, and a closed output that never ends the process halfway.
- Which approved tests of LC1 leave out `main.ts`, and nothing more than that.
- At most 12 acceptance criteria, with examples. Tests run the program with synthetic data in temporary directories.

Not in this task:
- Any change to what `runLoanCommand` does, asks, prints or stores (LC1 to LC12).
- `docs/runbooks/monthly-loan-balances.md`. It must be brought in line with the command, but no phase of this task may write it. The spec phase gives it a `Follow-up task:` line of its own, a chore, in
  § Out of scope.
- Showing the payments on a loan, and the year-end check. Each has a spec task of its own later.
- A service or a timer that starts the command, a reminder, a page, and any new dependency or config field.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The script is named `finance:loans`, as `src/loan-command/SPEC.md` § Out of scope says [U].
- The runbook is a task of its own, because only a chore that names the file may change it [U].

## Before first use
- The check by hand of § Entry file, in a real terminal and with an invented config and store: enter a balance, stop during a question, withdraw the balance, and see that typing works as usual in the shell
  afterwards.
