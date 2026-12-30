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
X1 to X10 are in § Synthetic examples of `src/loan-command/SPEC.md`. LC1 to LC12, LE1 to LE12 and LY1 to LY12 still hold, as amended there.

- [ ] LR1 (amends LC1 and LY1) `src/loan-command/index.ts` exports no new name. The module's source files import only what § Imports and disk allows with the changes of § Payments and § Year-end check: of `src/loans` only the eight named functions and types. No new dependency.
      The test-writer changes the approved tests of "Approved tests that change (T166)" below, only as stated there.
- [ ] LR2 (amends the usage message of LC2 and LY2) Each of these `args` gives 1, the new usage line and nothing on `out`, with and without a terminal and with `FINANCE_CONFIG` unset: `["year-end"]`, `["year-end", "2030"]`, `["year-end", "loan-y"]`, `["year-end", "loan-y", "2030"]`, `["year-end", "30", "loan-y"]`,
      `["year-end", "02030", "loan-y"]`, `["year-end", "0000", "loan-y"]`, `["year-end", "२०३०", "loan-y"]`, `["year-end", "2030", ""]`, `["year-end", "2030", "-x"]`, `["year-end", "2030", "loan-y", "loan-y"]`, `["year-end", "2030", "loan-y", "--show-amounts"]`, `["Year-end", "2030", "loan-y"]`, and
      `["year-end", <marker>, "loan-y"]`, whose marker is in no line. With `interactive` false, `year-end 2030 loan-y` gives 1 and `year-end needs a terminal`, also with both environment variables unset, and no store file has been made.
- [ ] LR3 Start: X9 gives the stated refusals. An unset `FINANCE_CONFIG`, a config that is not valid, a missing facts file, an unset `FINANCE_SECRETS_DIR`, another key than that of the existing store, and a stored balance of a loan in the group that is not valid or cannot be opened each give 1, their message and nothing on
      `out`, and `ask` is not called. When two steps would fail, the message is that of the first; with two loans whose balances cannot be read, it names the first in the arguments. A balance that is not valid of a loan outside the group changes nothing.
- [ ] LR4 Comparison: X1 and X2 give exactly the stated prompts, lines and code 0: both differences 0; and two loans in the order of the arguments, not of the config, with one difference above 0 and one below.
- [ ] LR5 A figure that is not there: X3 gives the stated lines and code 0. With only the first or only the second answer empty, the other comparison is as in X1. An answer of only spaces counts as empty. The answers `0` and `0` give `tax return 0.00 kr` and the app's amounts as differences.
- [ ] LR6 Ending: `1.234`, `-100` and `kr 100` at either question give the message for the amount three times, then `nothing was compared`, nothing on `out` and code 2; two unusable answers and then a usable one go on. Null from `ask` at each question, and `stopped()` true before and after each question, also after the last answer, give
      `nothing was compared`, nothing on `out` and code 2. A `stopped()` that turns true after it was read as false after the last answer changes nothing.
- [ ] LR7 Gaps: X4 and X7 give the stated lines and code 0: each of the five gaps, in the order of the table, `with gaps` in the comparison, and an interest that is unknown with its gaps. X7 with the record y0 has the gap `no payment for` with the 12 payment days of 2030 in one line.
- [ ] LR8 Unknown amounts: X5 and X6 give the stated lines and codes 0 and 2. X6 is the same with an imported day that is not valid, with a record that cannot be opened, and with an exception from the store. Without `loan-y` in the arguments, X6 has code 0 and only the lines of `loan-c` and its group.
- [ ] LR9 Fees, rates and later records: X8 gives the stated lines and code 0. X1 with the last balance on 2030-12-20 and the December payment on 2030-12-22 has `loan-y: debt 12000.00 kr, balance on 2030-12-20, later records up to 31 December 1`.
- [ ] LR10 Calls, with the store and the functions of `src/ingest` and `src/loans` observed: `list` is called once for each loan in the group and for no other; each account that a configured loan names is read once, first its imported day and then its records; `ask` is first called after the last read; `checkLoanYear` is called once,
      after the last answer. A record without a KID, which also fits a configured loan outside the group in part, is in `unclear records` of the loan in the group; a record that fits only the loan outside the group completely is not. A sum outside the safe range (X9) gives its one line and code 2.
- [ ] LR11 Privacy and failures: with distinctive markers in the record ids, the descriptions, every value of `fields`, the account ids, the nicknames, the lenders and the three matchers, no marker is in a line on `out` or `err` in X1 to X9 and with an unexpected error. An answer with a marker, which is not usable, is in no line on `out` or `err`. In X1 with the debt typed as `12 345,60`, no line holds that text, `12345.60` is on `out` only in `tax return 12345.60 kr`, and it is not on `err`. An exception from `now`, `ask` or
      `stopped`, and a `TypeError` from a function of `src/loans`, give `unexpected error`, 1 and nothing on `out`, and their text is in no line. An exception from `out` changes neither the code nor the other lines. After every run each row of the store is unchanged, and the store file is closed.
- [ ] LR12 Whole command and properties: the terminal copy gives X10. SIGTERM at each of its two prompts gives code 2, `nothing was compared` as the only line on stderr, and a stdout that ends with that prompt and one line break. The repository's own `main.ts`, started with pipes, gives `year-end needs a terminal`, code 1 and an empty stdout.
      Property tests (fast-check) check every T166 invariant below.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase in progress. About half of the criteria have their tests; the proof has not been run yet.
- **Done:** commit "T167: hand-off tests".
  - The four changes of "Approved tests that change (T166)", only as stated there. No stub is needed: `index.ts` and `types.ts` get no new API.
  - `tests/helpers/loan-year-end.ts`: the prompts, the messages, the worlds and lines of X1 to X8 and the sum of X9, `yearEnd` (one run, with the checks after it) and `expectExample`.
  - `src/loan-command/year-end.lines.test.ts`, 19 tests: LR4, LR5, LR7, LR8 (without the exception from the store), LR9, and the sum outside the safe range of LR10. All pass with an implementation that follows the SPEC.
  - `src/loan-command/loan-command.exports.test.ts`: LR1.
- **Next step:** write the other tests with `tests/helpers/loan-year-end.ts`, then the proof. `.scratch/` is still there, with `bash .scratch/try.sh pnpm -s --config.verify-deps-before-run=false exec vitest run <file>` to run a test file.
  1. `year-end.start.test.ts`: LR2, LR3 and the refusals of X9, with X1 at `now` 2030-12-31T23:00:00Z. Follow `payments.start.test.ts`; the order of the steps is config, loans, year, facts, secrets, store, balances.
  2. `year-end.ending.test.ts`: LR6, and from LR11 the exceptions of `now`, `ask`, `stopped` and `out`. Follow `ending.test.ts`.
  3. `year-end.calls.test.ts`: LR10, from LR8 the exception from the store, and from LR11 a `TypeError` of each function of `src/loans`. Follow the mocks in `payments.calls.test.ts`.
  4. `year-end.privacy.test.ts`: LR11 with `marked` and `PRIVATE` of `tests/helpers/loan-payments.ts`, the answer with a marker, and the debt typed as `12 345,60`.
  5. `year-end.entry.test.ts`: LR12 and X10, with `startInTerminal`, `untilPrompt`, `writeInput` and `outcomeOf` of `tests/helpers/loan-entry.ts`; `now` of the terminal copy is in 2030.
  6. `year-end.properties.test.ts`: every T166 invariant. The generators of `payments` stand in `payments.properties.test.ts`, which may not change: copy them into a new helper file. Years 2029 and 2030, a `now` after them, and amounts from 0 to 10¹² øre.
  7. `.scratch/broken.json` for tests that already pass on the present code, `pnpm test:prove`, `pnpm typecheck`, `pnpm lint`, `pnpm fixtures:check`; then the `Proof:` line here.
- **Failing checks:** `pnpm test`: the tests that compare `USAGE`, the import list and the lines of `year-end` fail until the command is built, as intended. `pnpm test:prove` was not run. `pnpm typecheck`, eslint and biome on the changed files, and `pnpm fixtures:check` pass.
- **Files changed:** `tests/helpers/loan-year-end.ts`, `tests/helpers/loan-command.ts`, `src/loan-command/year-end.lines.test.ts`, `src/loan-command/payments.start.test.ts`, `src/loan-command/loan-command.exports.test.ts`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The section is approved (T166), so the spec phase only copies LR1 to LR12 and corrects what no longer fits the code. [U]
- X1 to X10 were not run. [V] (`src/loan-command/SPEC.md` § Synthetic examples) The tests phase confirms them with the functions of `src/loans`, and stops if one differs.
- `LoanCommandIo`, the entry file, the config and the facts need no change. [V] (`src/loan-command/SPEC.md` § Year-end check)
- What the tax return holds is not confirmed: the facts `tax.return.loan_figures`, `tax.return.loan_interest_basis` and `tax.return.joint_loans` are [?]. It does not hold up the code, because no line claims anything about it. [V] (`src/loan-command/SPEC.md` § Questions of `year-end`)
- 12 criteria, not split: the questions, the reading and the lines cannot be used without each other (decided in T166). [U]
- The risk is money: the command shows debt, interest and differences. The privacy rules of the module hold too. [U]

Decided in the spec phase, in an unattended run:
- § Year-end check fits the code that was merged since: the signature, results and errors of `checkLoanYear`, the reading in `src/loan-command/payment-accounts.ts` and `payments.ts`, the questions of `enter`, and the approved tests and helper that the section names. [V] (read in the code and the tests) No rule, criterion, invariant or example was changed.
- X1 to X10, X7 with the record y0 and the second case of LR9 were followed by hand through the code of `src/loans`, and no difference was found. They were still not run, so they stay [L] until the tests phase. [L]
- Only wording changed in the two specs and the module's `CLAUDE.md`: they now say that T167 builds the command, and § Out of scope no longer lists it as a follow-up. The two chores for the runbook stay there (T168 and T169). [U]

Decided in the tests phase, in an unattended run:
- X1 to X8, X7 with the record y0, the sum of X9 and the second case of LR9 were run with the functions of `src/loans`, and none differs from the SPEC. [V] (`src/loan-command/year-end.lines.test.ts`) The refusals of X9, and X10, were not run yet. [L]
- The session stopped at its estimated context limit, before the proof, so that a fresh session writes the other half. [U]

## Before first use
- With the user's own data, outside this repository: compare one year with the tax return, for each pair of figures that it shows, and check that the named loans are the right group (also in the task file of T153). Never by an AI session.
