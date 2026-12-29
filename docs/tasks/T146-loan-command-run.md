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
From `src/loan-command/SPEC.md` § Acceptance criteria. K1 to K16 are examples there, and "every invariant below" means its § Invariants.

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
- **Phase and state:** implement phase done; all 6 steps of the plan are built.
- **Done:** `runLoanCommand` with `show`, `enter` and `withdraw`. Commits: `T146: read a typed amount and the day in the time zone`, `T146: start of the loan command, its messages and the comparison`,
  `T146: show, enter and withdraw`, `T146: runLoanCommand`.
- **Next step:** review and security pass, then the merge gate.
- **Failing checks:** `pnpm test`, and so `pnpm check`, inside the AI sandbox only: 9 tests of B11 and B14 in `src/actual-sync` fail there, as before this task (15 442 pass). All tests of `src/loan-command` and
  `src/secret-refs` pass. The other parts of `pnpm check` were run one by one and pass: types, lint, format, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check`.
- **Files changed:** in `src/loan-command/`: `amount.ts`, `arguments.ts`, `balances.ts`, `change.ts`, `command.ts`, `day.ts`, `index.ts`, `limits.ts`, `lines.ts`, `output.ts`, `questions.ts`, `show.ts`, `start.ts`;
  `docs/STATUS.md`, this file.
- **Not covered by a test:** "no new dependency" of LC1. Checked in the diff: `package.json`, the lockfile, the tests, the helpers and other modules are unchanged since the tests phase.

## Decisions and assumptions (with labels)
- The section is approved (T144), so the spec phase only copies LC1 to LC12 and corrects what no longer fits the code [U].
- The line about loan balances after a restore (T145) is needed before the command is used, not before this function, so this task does not wait for it [U].

Decided in the spec phase, without an interview:
- The section was compared with the merged code of `src/loans`, `src/store`, `src/config`, `src/facts`, `src/secret-refs` and `src/core`: the names, types, error kinds and forms of ids that it uses exist as it says. No rule,
  criterion, invariant or example changed; only the lines that said that the function has no code or no task. [V] (read in the code and in the diff against `main`)
- The comparisons in K1 to K3, K5 to K7 and K14, the eight kinds of `no forecast` of LC5 and the accepted amounts and the limit of K16 were computed again with the merged functions, in memory: all are as stated. The words around
  them are checked by the tests. [L]
- 12 criteria, so the task is not split. They are about one function, and T144 already split off the entry file and the shared terminal questions. [U]
- The open questions of the SPEC do not block the function; the recommended answer of each is the behaviour that the SPEC describes. [U]
- No fact, config option, dependency or ADR was added, and no decision reserved for the owner came up. The change to the approved test of SR1 was decided in T144. [U]

Decided in the tests phase:
- `parseKroner` and `dayIn` are internal, so they have no stub: their tests load `amount.ts` and `day.ts` when they run, as the tests of the consent command do for `terminal.ts`. [U]
- The rules of § Failures and step 7 that a real store cannot show (an exception from `list`, `add` or `close`, and the key that is overwritten) are tested with a layer around the real `openStore`. [U]

Decided in the plan phase:
- When `stopped()` is already true before a question, `ask` is not called. The SPEC only says that it counts as null from `ask`, and the tests accept both; this was the recommendation of the tests phase. [U]
- The busy timeout of the store is 1 000 ms and `maxScenarioBytes` is 262 144, as in the consent command. The SPEC leaves both to the plan. [U]

Decided in the implement phase:
- The commits group the files by what they import, with `command.ts` and `index.ts` last, instead of one commit per plan step, so that each commit passes the type check. The files are those of the plan. [U]
