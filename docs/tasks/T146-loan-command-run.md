---
id: T146
title: "Loan command: enter, withdraw and show loan balances"
module: loan-command
type: feature
risk: security
spec: src/loan-command/SPEC.md#loan-command
allow_deps: false
depends_on: [T128, T142, T143, T144]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
Build the function behind the loan command, as `src/loan-command/SPEC.md` § Loan command (T144) describes it. `runLoanCommand` reads the config, the facts and the two store secrets and opens the store.
With `show` it prints one line per loan about the newest balance and its difference from the forecast, with amounts only on request and in a terminal. With `enter` and `withdraw` it asks its questions,
shows a summary and stores one entry after the answer `yes`. It builds on `loanBalances` of an open store (T128) and on `createLoanBalance`, `readLoanBalances` and `compareLoanBalances` (T143). This is
the follow-up task for LC1 to LC12 in § Out of scope there.

In scope:
- `runLoanCommand` and the type `LoanCommandIo` in `src/loan-command/index.ts`, and the internal functions `parseKroner` and `dayIn`.
- The criteria LC1 to LC12, the examples K1 to K16 and a property test for each invariant. Everything from the process is injected, so the tests use a stand-in for the questions, a real store in a
  temporary directory and synthetic data.
- The entry of `src/loan-command/start.ts` in the approved test of SR1, which LC1 names. The test-writer makes that change.

Not in this task:
- The entry file, the script `finance:loans`, moving the terminal questions of the consent command to a module of their own, and the runbook. Until then nothing starts the function.
- Showing the payments on a loan, and the year-end check.
- Any change to what an entry holds, which one counts or how it is compared, and to the behaviour of `src/store`, `src/loans`, `src/config`, `src/facts` or `src/secret-refs`.
- A list of all balances, a page, a reminder and an alert.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is approved (T144), so the spec phase only copies LC1 to LC12 and corrects what no longer fits the code [U].
- The line about loan balances after a restore (T145) is needed before the command is used, not before this function, so this task does not wait for it [U].
