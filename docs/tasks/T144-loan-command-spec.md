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
T144 writes no code. The task that builds `runLoanCommand` meets these criteria of `src/loan-command/SPEC.md`. K1 to K16 are examples there.

- [ ] LC1 `src/loan-command/index.ts` exports exactly `runLoanCommand` and the type `LoanCommandIo`. A test that reads the module's source files finds only the
      imports that § Imports and disk allows, `start.ts` as the only one that imports `src/secret-refs`, and no global `process`, `fetch` or timer. `package.json` has no
      new dependency. The test-writer adds `src/loan-command/start.ts` to the list in the approved test of SR1
      (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included.
- [ ] LC2 Each of these `args` gives 1, the usage line and nothing on `out`, with and without a terminal and with `FINANCE_CONFIG` unset: `[]`, `["show", "x"]`,
      `["--show-amounts"]`, `["--show-amounts", "show"]`, `["show", "--show-amounts", "--show-amounts"]`, `["enter"]`, `["enter", ""]`, `["enter", "-x"]`, `["enter", "loan-c", "100"]`,
      `["withdraw"]`, `["Enter", "loan-c"]`, and an argument with a marker, which is in no line.
- [ ] LC3 `show --show-amounts` with `stdoutIsTerminal` false, and `enter` and `withdraw` with `interactive` false, give 1 and their message, also with both environment variables unset.
      With a valid setup no store file has been made and `ask` was not called. Plain `show` gives the same lines and code with both values of both fields.
- [ ] LC4 Each failure of steps 3 to 8 of § Start of a command gives 1, its message and nothing on `out`, asks nothing and leaves the stored entries as they are: an unset `FINANCE_CONFIG`; a
      config that is not valid; K11 and K12; a missing facts file and one that is not valid (`show` and `enter`; `withdraw` works with both); an unset `FINANCE_SECRETS_DIR`; a missing store key; another key than that of the existing store; a stored entry that
      is not valid; one that cannot be opened. When two steps would fail, the message is that of the first. The store file is closed afterwards.
- [ ] LC5 `show`: K1, K3 and K4 without the option give the stated lines and code 0. Each of these gives `no forecast` with its `<reason>` and code 0: `rate-unavailable` with
      `unknown-series`, `no-period`, `unknown-value` and `unit-mismatch`; `invalid-input, annualRate` (a negative fact); `term-ended`; `payment-too-low`; and `invalid-terms, termMonths` (more months left than
      `max_schedule_rows`).
- [ ] LC6 `show --show-amounts`: K2 to K4 give exactly the stated lines, the rate lines with a config rate, a fact with its label and a rate that is carried on. Each line of plain `show` is the
      beginning of the loan's first line with the option.
- [ ] LC7 K14: one loan with `out-of-range`, `stored-invalid` or `storage` gives its `error` line and code 2, and the other loans have the lines they have without it, in config order. K15 gives its line and 0
      with `FINANCE_SECRETS_DIR` unset and without a facts file, and makes no store file. Entries of a loan that is not in the config change no line.
- [ ] LC8 Amounts: `parseKroner` gives the stated øre or null for each case of K16. In a command, each null gives the message and the question again, and an answer with a marker is in no line.
- [ ] LC9 Days: K9 gives today in `sync.timezone` for an empty answer. `2030-2-10`, `10.02.2030`, `2030-02-30`, `20300210`, and for `withdraw` an empty answer, give the message for the form; the day after today gives the message for a day after today; for
      `withdraw` a day without a balance, or one that was withdrawn, gives its own. `dayIn` throws a `RangeError` without the value for an invalid `Date` and an unknown time zone.
- [ ] LC10 `enter`: K5, K7, K9 and K13 give the stated prompts, lines and code, and the store then holds exactly one entry more, the stated document. When `ask` is called for the confirmation, the whole summary has been written and nothing has
      been stored. A summary with `no forecast` or `out-of-range` can still be confirmed. A write lock on the store during `add` gives `not stored: storage` and 2.
- [ ] LC11 `withdraw`: K8 gives the stated prompts, lines, document and code, and `show` afterwards no longer counts that balance. Entering the day again after that makes a balance count for it.
- [ ] LC12 Ending and properties: K6, K10, null from `ask` at each question, `stopped()` true before and after each question, and the confirmations `y`, `YES`, `no` and an empty one give `nothing was stored` and 2, and store nothing. An exception from
      `now`, `ask`, `stopped` and, during the summary, `out` gives `unexpected error` and 1, stores nothing, and its text is in no line. Property tests (fast-check) check every invariant below.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, done; waits for the spec gate.
- **Done:** `src/loan-command/SPEC.md` (new): the function `runLoanCommand` with `show`, `enter` and `withdraw`, its start, questions, lines, failures and exit codes, LC1 to LC12, invariants, examples K1 to K16,
  § Out of scope with the later pieces in order. `src/loan-command/CLAUDE.md` (new). SR1 and the import list of `src/secret-refs` name `src/loan-command/start.ts`; `src/loans/SPEC.md` § Out of scope and
  § What the runbook leaves open point to the new SPEC. Commit: `T144: hand-off spec`.
- **Repaired after round 1 of the spec gate (S8):** the Decisions now name the loosened criterion SR1 and give the reason. The SPEC did not change.
- **Next step:** the spec gate. Then the follow-up tasks in the order of `src/loan-command/SPEC.md` § Out of scope, the line in the output of the restore command first.
- **Failing checks:** none known. Types, lint and tests were not run: no code changed. The comparisons with a forecast in K1 to K3, K5 to K7 and K14 were computed with the functions of `src/loans`, in memory;
  the lines around them, and the other examples, were worked out by hand from the rules.
- **Files changed:** `src/loan-command/SPEC.md`, `src/loan-command/CLAUDE.md`, `src/secret-refs/SPEC.md`, `src/secret-refs/CLAUDE.md`, `src/loans/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- A command in a module of its own, and not a page: T127 decided this. ADR 0013 allows a page for it later, with the same functions. [U]
- Spec first, because the module has no SPEC. The function and the entry file are tasks of their own, as for the import and backup commands, so that each stays within 12 criteria. [U]
- The risk is security: the command reads the store secrets, writes to the store and shows private amounts. The amounts themselves are checked and compared in `src/loans` (T143, risk money). [U]
- The way to ask a question in the terminal exists in `src/consent-command`, but it is internal to that module. The spec phase decides whether it is shared through an `index.ts` or written
  again, without a new dependency. [U]
- The command changes nothing in how secrets are stored and opens no host or port. If the spec phase finds that it must, that is a question for the owner. [U]
- Nothing the command prints or stores goes to Actual Budget. [U]

Decided in the spec phase, without an interview:
- 12 criteria for the function, so it is one code task. [U]
- Three commands, `show`, `enter <loan>` and `withdraw <loan>`, one loan at a time. The loan id is an argument, because it is a configured id and not private; the day and the amount are only asked for. [U]
- `show` without its option has no amount, day, rate or fact id, as in `src/check-command/SPEC.md`. `--show-amounts` adds them, and only in a terminal. So the day of the newest balance is shown with the option. [U]
- `show` takes the last balance of the list as the newest and reads no clock, so a balance with a day after today is not hidden. `latestLoanBalance` is therefore not used. [U]
- Before the confirmation, `enter` shows the comparison as if the balance were stored. Entries cannot be deleted, so a typing error is best seen before it is stored. [U]
- Only `yes` stores, as in the consent command for a changed link. [U]
- A point or a comma is only a decimal sign, with exactly two decimals. Groups are written with spaces. What can be read in two ways is refused and asked again, at most 3 answers for each question. [U]
- A day is written `YYYY-MM-DD`; Enter means today for `enter`, and nothing for `withdraw`. [U]
- The command compares only the balance before and the balance itself, which by the invariants of T127 gives the same element as the whole list. So an amount that is out of range elsewhere does not block the
  newest balance or a new entry. [V] (read in `src/loans/SPEC.md` § Invariants)
- That a comparison can throw `RangeError` for a very large balance was tried with the functions of `src/loans`. It is a result `out-of-range` here, not a failed command. [L]
- A large difference and `no forecast` give exit code 0; only an `error` line gives 2. With the default tolerance 0, another code would come nearly every time. [U]
- A facts file that cannot be read refuses `show` and `enter`, but not `withdraw`, which needs no fact. [U]
- A loan with a stored entry that is not valid gets no new entry, because the list would stay unreadable. [U]
- The terminal questions are shared: `terminal.ts` of the consent command moves to a module of its own in a task before the entry file. A second copy would double code that handles pastes and stop signals, and an export from
  the consent command would load the code for the aggregator here. The function gets `ask` injected and does not depend on this. [U]
- A typed amount is visible, so that it can be checked. [U]
- The approved criterion SR1 of `src/secret-refs/SPEC.md` is loosened: one more file, `src/loan-command/start.ts`, may import the secrets module. Reason: the command is a composition root that opens the
  store itself, so it needs the path and the key of the store from the secrets directory, and SR1 lists by name every file that may read them. It is the same amendment as T090 and T118 made for the check
  and backup commands. It stays as narrow as theirs: one fixed file, which LC1 checks, and the rest of SR1 is unchanged. How secrets are stored does not change. [U]
- No other approved criterion was removed or loosened. In `src/loans/SPEC.md` § Out of scope, the lines for T143, T144 and the code of this command now say what is done and point to
  `src/loan-command/SPEC.md` § Out of scope, which lists the later pieces. These were follow-up lines, not criteria. [V] (read in the diff against `main`)
- No fact, config option or ADR was added. No decision reserved for the owner came up. [U]
- The texts of the lines and questions are the proposals of this spec; the user of the app has not seen them. [U]
