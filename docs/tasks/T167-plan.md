# Plan: T167 Loan command: compare a year with the pre-filled tax return

Source: `src/loan-command/SPEC.md` § Year-end check, LR1 to LR12, the T166 invariants and X1 to X10. Approved tests, frozen: every `*.test.ts` in `src/loan-command/`, and
everything in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-30): in `src/loan-command`, 156 of 611 tests fail, in 11 files: all 129 tests of the seven `year-end.*.test.ts`; 26 that compare `USAGE`, in
`start.refusals.test.ts` (17), `payments.start.test.ts` (8) and `entry.start.test.ts` (1); and the test of used functions in `loan-command.exports.test.ts`. `pnpm typecheck` and `pnpm lint`
pass.

## Steps (at most 7)
1. Share what `payments` and `show` already have, without a change in behaviour: `payment-accounts.ts`, `payments.ts`, `lines.ts`. Done when `pnpm typecheck` and `pnpm lint` pass and the tests that passed in
   `payments.*.test.ts` and `show.test.ts` still pass.
   - Move `accountOf` and `findPayments` from `payments.ts` to `payment-accounts.ts` and export them. Both commands then search in the same way: all configured loans whose account was read, in config order.
   - In `lines.ts`, take the text `<percent> %, config` or `<percent> %, fact <factId> [<label>]` out of `rateLine` into an exported function of a `ResolvedRate`. `rateLine` uses it, and its output stays the same.
2. The lines: new file `src/loan-command/year-end-lines.ts`, pure. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 5.
   - Input: the year as it was typed (a string) and the `LoanYearCheck`. Output: all lines in the order of § Lines of `year-end`. One more function gives `year <yyyy>: error, out-of-range`.
   - Order: the group line; for each loan the debt, the interest, the gaps and the rates; then the comparison of the debt and that of the interest.
   - `check.debt.loans` and `check.interest.loans` are both in the order of the group. Pair them, and throw when one is missing.
   - A null amount of the app gives `unknown`, a null figure `not given`, and a null difference `no difference`: never 0. `recordsAfter` null is `unknown`.
   - ` with gaps` only when the estimate is an amount and `complete` is false.
   - Amounts only through `amountText`. A `switch` over each `kind` and `reason`, without a default, so that the type checker finds a missing case.
3. The start: `start.ts`, `output.ts`. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 5.
   - `startYearEnd(io, year, loanIds)` does steps 3 to 8 of § Start of `year-end`, in that order: config; every loan of the arguments; the year; facts; secrets and store.
   - The year: `now()` once, `dayIn(now, sync.timezone)`, and over only when today is later than `<yyyy>-12-31`, compared as text. An exception is not caught here.
   - It gives all configured loans (config order), the group (order of the arguments), the facts and the store.
   - `output.ts`: the two prompts, `the year is not over`, `nothing was compared`, and the message for the amount without a loan id, which `amountLine` then uses after its prefix. `needsTerminalLine` also takes `year-end`.
4. The command: new file `src/loan-command/year-end.ts`. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 5.
   - Before the questions: `readStored` for each loan of the group in the order of the arguments, and the first failure refuses with `unreadableLine`. Then `readAccounts` with all configured loans.
   - The two questions, with `askUntilUsable` and `parseKroner`. `askUntilUsable` gives null for "ended", and a figure that is not there is null too. So `check` returns an object that holds the figure, for example
     `{ figure: null }` for an empty answer. Null from `askUntilUsable` gives `nothing was compared` on `err` and 2.
   - After the last answer: `findPayments` once; `divideLoanPayments` for each loan of the group whose account was read, with its balances and all `payments`; `checkLoanYear` once, with the year as a number.
   - `payments` of each `LoanYearInput`: `read` with the divisions, the whole list `unclear` and `days` = `covered`; `not-imported` for a null account; `not-readable` for either error.
   - One `try` around `divideLoanPayments` and `checkLoanYear` only: a `RangeError` gives the one line `out-of-range` and 2, anything else is thrown on. `findPayments` and the making of the lines are outside it.
   - `ok: false` from `checkLoanYear` cannot happen after `parseKroner`. If it does, throw a fixed text: an unexpected error.
   - All lines are made before the first `out` of the run. The code is 2 when an interest has the reason `not-readable`, else 0.
5. Arguments, usage and wiring: `arguments.ts`, `output.ts`, `command.ts`, `types.ts`. Done when `pnpm test src/loan-command` is green and `pnpm check:fast` passes.
   - `arguments.ts`: the kind `year-end` with the year as text and the loan ids. The year is exactly four digits 0 to 9 and not `0000`; one or more loans, each `isLoan`, none twice.
   - `output.ts`: `USAGE` is the text of § Year-end check, "What it changes".
   - `command.ts`: refuse without `interactive` before anything is read, then `perform` with `startYearEnd` and the command of step 4, so that the store is closed whatever happens.
   - Comments only: `interactive` in `types.ts` and `runLoanCommand` in `command.ts` also name `year-end`, as the SPEC asks.
6. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part. Then run the later parts separately and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, SPEC, fact, `package.json` or `main.ts`, and nothing in `src/loans` or `src/ingest`.

## Files to touch
- `src/loan-command/year-end.ts` (new): the balances, the questions, the calls of `src/loans`, the output and the exit code.
- `src/loan-command/year-end-lines.ts` (new): the result of `checkLoanYear` as lines.
- `src/loan-command/payment-accounts.ts`, `src/loan-command/payments.ts`: `accountOf` and `findPayments` move from the second to the first.
- `src/loan-command/lines.ts`: the text of a rate as a function of its own.
- `src/loan-command/start.ts`: `startYearEnd`.
- `src/loan-command/output.ts`: the prompts, the messages and the usage message.
- `src/loan-command/arguments.ts`: the form of `year-end`.
- `src/loan-command/command.ts`: runs `year-end`.
- `src/loan-command/types.ts`: one comment.
- `docs/tasks/T167-loan-command-year-end.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `index.ts`, `main.ts`, `show.ts`, `change.ts`, `balances.ts`, `questions.ts`, `amount.ts`, `day.ts` and `limits.ts` of the module, `src/loans`, `src/ingest`, `src/store`, `src/config`, `data/`,
`package.json`, the runbook, every SPEC, and every test file and helper. The words "no code yet" and the `Follow-up task:` line were already corrected in the spec phase [V] (`git diff main`).

## Acceptance criteria
LR1 to LR12 as in the task file. The test files are in `src/loan-command/`.
- [ ] LR1 No new export, only the allowed imports, no new dependency: met by steps 1 to 5, checked by `loan-command.exports.test.ts` and `git diff` on `package.json`.
- [ ] LR2 Arguments, usage and terminal: met by step 5, checked by `year-end.start.test.ts`, `payments.start.test.ts`, `start.refusals.test.ts` and `entry.start.test.ts`.
- [ ] LR3 Start and its order: met by steps 3 and 4, checked by `year-end.start.test.ts`.
- [ ] LR4 Comparison, X1 and X2: met by steps 2 to 5, checked by `year-end.lines.test.ts`.
- [ ] LR5 A figure that is not there, X3: met by steps 2 and 4, checked by `year-end.lines.test.ts`.
- [ ] LR6 Ending: met by step 4, checked by `year-end.ending.test.ts`.
- [ ] LR7 Gaps, X4 and X7: met by steps 2 and 4, checked by `year-end.lines.test.ts`.
- [ ] LR8 Unknown amounts, X5 and X6: met by steps 2 and 4, checked by `year-end.lines.test.ts` and `year-end.calls.test.ts`.
- [ ] LR9 Fees, rates and later records, X8: met by steps 1 and 2, checked by `year-end.lines.test.ts`.
- [ ] LR10 Order and number of calls, and the sum outside the safe range: met by steps 1 and 4, checked by `year-end.calls.test.ts` and `year-end.lines.test.ts`.
- [ ] LR11 Privacy and failures: met by steps 2 to 5, checked by `year-end.privacy.test.ts`, `year-end.ending.test.ts` and `year-end.calls.test.ts`.
- [ ] LR12 Whole command and invariants: met by steps 1 to 5, checked by `year-end.entry.test.ts` and `year-end.properties.test.ts`.
- [ ] LC1 to LC12, LE1 to LE12 and LY1 to LY12 still hold: checked by the other test files of the module.

## Risks
- Money: an unknown amount shown as 0, or a sum made twice. Every amount comes from `checkLoanYear` and is only formatted; the module adds and subtracts no øre. The number of gaps is the only count.
- "Ended" and "not there" are both null in the simplest code, so an empty answer would end the command. Step 4 keeps them apart; LR5 and LR6 check both.
- A `try` that is too wide would hide an unexpected error as `out-of-range`. It holds only the two calls named in step 4. The tests throw a `TypeError` and a `RangeError` from each function, and expect `unexpected error` for a
  `RangeError` from `findLoanPayments`.
- Step 1 changes code of `payments` and `show`, which must keep their output. It only moves code, and their approved tests check the lines and the calls. The other way, a copy of the search, could later drift apart from `payments`.
- Privacy: the records and the accounts are in reach of `year-end.ts`. Only `year-end-lines.ts` makes lines of the result, and it gets only the `LoanYearCheck`, which holds no record and no account. No message on `err` takes a
  typed answer.
- A stop signal after the last answer: `askOnce` reads `stopped()` after each answer, and nothing reads it later. That is what the SPEC asks, so no further check may be added.
- What the figures of the tax return hold is not known [?] (`tax.return.loan_figures`, `tax.return.loan_interest_basis`, `tax.return.joint_loans`). No line claims anything about it, so it does not hold up the code.
- `src/loan-command/CLAUDE.md` still says that the import test "follows in the tests phase of T167". That is out of date but harmless, and no part of this task.
- No new dependency, fact, config option or host; no rate, limit or tax value.
- Only in the AI sandbox [L] (from the plan of T164, not run again for this plan): 9 tests in `src/actual-sync` fail (`create-client.offline-budget.test.ts` and `create-client.download.test.ts`). This task does not change that
  module. The sandbox also leaves placeholder files, so stage files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` and `pnpm lint` after steps 1 to 4; after step 1 also `pnpm test src/loan-command/payments src/loan-command/show`, where only the 8 usage tests of `payments.start.test.ts` may fail.
- `pnpm test src/loan-command` and `pnpm check:fast` after step 5 (they cannot pass earlier). Leave out `--` before the path: with it, `pnpm test` runs all test files.
- `pnpm check` before `/end-session`.
