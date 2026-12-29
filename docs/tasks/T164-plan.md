# Plan: T164 Loan command: show the payments on each loan

Source: `src/loan-command/SPEC.md` § Payments, LY1 to LY12, the T152 invariants and V1 to V9. Approved tests, frozen: every `*.test.ts` in `src/loan-command/`, and
everything in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-30): in `src/loan-command`, 109 of 482 tests fail, in 9 files: the six `payments.*.test.ts`, the test of used functions in
`loan-command.exports.test.ts`, LC2 in `start.refusals.test.ts` and one usage test in `entry.start.test.ts`. `pnpm typecheck` and `pnpm lint` pass.

## Steps (at most 7)
1. Reading the accounts: new file `src/loan-command/payment-accounts.ts`. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 4.
   - One function takes the store and the loans and gives a map from account id to its result: `not-imported`, an error with a `ReadFailure` (the type in
     `balances.ts`), or the records with the imported day and the covered days.
   - Distinct `detection.from_account` values in the order of the loans, one after the other and never in parallel. `storedImportedTo` first; `storedRecords` only
     when that gave a day.
   - The `try` holds only these two calls: an exception is `storage`. The error kind `stored-invalid` stays, and every other kind is `storage`.
   - Covered days: `from` is the smallest `bookingDate` of the `booked` records, compared as text; `to` is the imported day. Null when there is no such record or
     `from` is after `to`.
2. The lines: new file `src/loan-command/payment-lines.ts`, pure. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 4.
   - It defines the report of one loan, which is its input: `not-imported`, account error, balances error, `out-of-range`, or the numbers (divisions, the loan's
     unclear records, missing days or null, covered days or null, imported day, and for each year its totals, its missing number or null, and whether it is in part).
   - A line is either text for both forms with an `added` part for the option, or a line for the option only. So plain `payments` cannot print an amount or a day by
     mistake, as in `lines.ts`. One function picks the lines of a form.
   - Order for a loan with numbers: loan line; years; payments and returns; missing days; then each unclear line, followed by its records.
   - Unclear records are grouped by `<why>` alone (LY7): the text made from this loan's `notFound`, or `every rule fits`. Other candidates never split a group.
   - After `<why>` comes `, also <loan>` for each other candidate of any record in the group: each loan once, by loan id in UTF-16 order, which is the order of the
     candidates (see Open questions).
   - Amounts only through `amountText` of `lines.ts`. Missing days that are null print `unknown`, never 0.
3. The command: new file `src/loan-command/payments.ts`. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 4.
   - Order: all accounts (step 1); `findLoanPayments` once, with the loans whose account was read, in config order, and all their records in one list; then each of
     these loans: `readStored`, `divideLoanPayments`, `missingLoanPayments` only with covered days, `totalLoanPayments` once for each year.
   - A loan whose balances cannot be read is still in the call of `findLoanPayments`.
   - One `try` for each loan, around the last three functions only: a `RangeError` gives `out-of-range`, anything else is thrown on. `findLoanPayments` and
     `readStored` are outside it.
   - Years: the first four characters of the day of the loan's payments, returns, unclear records and missing days, never of a `dueDay`. In part, unless the covered
     days start on or before 1 January and end after 31 December.
   - The totals are computed in both forms, so that both give the same code (V7). All lines are made before the first `out`. The code is 2 when a report is one of
     the three errors, else 0.
4. Arguments, usage and wiring: `arguments.ts`, `output.ts`, `command.ts`, `start.ts`. Done when `pnpm test src/loan-command` is green and `pnpm check:fast` passes.
   - `arguments.ts`: the kind `payments` with `amounts`; `show` and `payments` share one case.
   - `output.ts`: `USAGE` is the text of § Payments, "What it changes".
   - `command.ts`: `runShow` also takes the work to do (`show` or `payments`), so both share the check of the terminal, `startShow`, `no loan is configured` and the
     closing of the store.
   - `start.ts`: only the comments of `startShow` and `ShowReady` also name `payments`.
5. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part. Then run the later parts separately and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, SPEC, fact or `package.json`, and nothing in `src/loans` or `src/ingest`.

## Files to touch
- `src/loan-command/payment-accounts.ts` (new): the imported day, the records and the covered days of each account.
- `src/loan-command/payment-lines.ts` (new): the report of one loan as lines.
- `src/loan-command/payments.ts` (new): the calls of `src/loans`, the years, the output and the exit code.
- `src/loan-command/arguments.ts`: the two forms of `payments`.
- `src/loan-command/output.ts`: the usage message.
- `src/loan-command/command.ts`: runs `payments`.
- `src/loan-command/start.ts`: comments only.
- `docs/tasks/T164-loan-command-payments.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `index.ts`, `types.ts`, `main.ts`, `show.ts`, `change.ts`, `lines.ts` and `balances.ts` of the module, every SPEC and module `CLAUDE.md`, `src/loans`, `src/ingest`, `src/store`,
`src/config`, `data/`, `package.json`, the runbook, and every test file and helper.

## Acceptance criteria
LY1 to LY12 as in the task file. The test files are in `src/loan-command/`.
- [ ] LY1 No new export, only the allowed imports, no new dependency: met by steps 1 to 4, checked by `loan-command.exports.test.ts` and `git diff` on `package.json`.
- [ ] LY2 Arguments, usage and terminal: met by step 4, checked by `payments.start.test.ts`, `start.refusals.test.ts` and `entry.start.test.ts`.
- [ ] LY3 Start: met by step 4, checked by `payments.start.test.ts`.
- [ ] LY4 V1: met by steps 1 to 4, checked by `payments.lines.test.ts`.
- [ ] LY5 V2, and no stored balances: met by steps 2 to 4, checked by `payments.lines.test.ts`.
- [ ] LY6 Accounts that were not imported or cannot be read: met by steps 1 to 4, checked by `payments.lines.test.ts` and `payments.calls.test.ts`.
- [ ] LY7 Unclear records and covered days: met by steps 1 and 2, checked by `payments.lines.test.ts`.
- [ ] LY8 Order and number of calls: met by steps 1 and 3, checked by `payments.calls.test.ts`.
- [ ] LY9 One loan with an error: met by step 3, checked by `payments.lines.test.ts` and `payments.calls.test.ts`.
- [ ] LY10 Years: met by steps 2 and 3, checked by `payments.lines.test.ts`.
- [ ] LY11 Privacy: met by steps 2 and 3, checked by `payments.privacy.test.ts` and `payments.calls.test.ts`.
- [ ] LY12 Whole command, exceptions and invariants: met by steps 1 to 4, checked by `payments.entry.test.ts`, `payments.calls.test.ts` and `payments.properties.test.ts`.
- [ ] LC1 to LC12 and LE1 to LE12 still hold: checked by the other test files of the module.

## Risks
- Money: an estimate could be shown as a fact, or a sum computed twice. Every amount comes from a result of `src/loans` and is only formatted; the module adds up
  no øre. Counting records and days is the only arithmetic.
- An import at the same time could make a payment look missing. The order of step 1 prevents it, and `payments.calls.test.ts` imports between the two reads.
- A `try` that is too wide would hide an unexpected error as `storage` or `out-of-range`. Both are kept to the calls named in steps 1 and 3; the tests throw a
  `TypeError` from each function of `src/loans`.
- Privacy: `LoanPayment` and `UnclearLoanRecord` hold account and record ids. Only `payment-lines.ts` builds lines, so the review has one file to read for this.
- The index file of `src/ingest` also loads the code of the aggregator adapter. The command calls none of it, and the SPEC allows this import. The start of
  `main.ts` can get a little slower [U]; the entry tests show whether their time limits still hold.
- `src/loan-command/CLAUDE.md` still says that the import test "follows in the tests phase of T164". That is out of date but harmless, and no part of this task.
- A shared unclear line can name a loan that is a candidate for only some of its records, and neither form shows for which (see Open questions). The number and
  `<why>` are still right. Telling them apart would change LY7, so it needs a spec task.
- No approved test has such a group with a fixed expected line, and the coding role writes no test, so this one line is not proven by a run [U]. The mitigation is
  reading: the code review compares the grouping in `payment-lines.ts` with step 2 and this example. `loan-c` has `payee_account` and `kid`; `loan-q` has the same
  `payee_account` and `payee_name_contains`. Two payments to that account have no KID, one without a creditor name and one with another name. Expected for `loan-c`:
  `loan-c: unclear 2, kid not found, also loan-q`. A test of it belongs to a later task with a tests phase.
- Whether a bank delivers the payment reference is not known [?]. It does not hold up the code.
- No new dependency, fact, config option or host; no rate, limit or tax value.
- Only in the AI sandbox [L] (also in the hand-off of T156): 9 tests in `src/actual-sync` fail (`create-client.offline-budget.test.ts` and
  `create-client.download.test.ts`). They fail on this branch too, which does not change that module [V] (local run, 2026-12-30). The sandbox also leaves
  placeholder files, so stage files by name.

## Open questions
- Two unclear records of a loan have the same `<why>`, but only one of them has another loan as a candidate too. They share one line (LY7). Which loans does that
  line name after `also`? The SPEC says "for each other candidate" but not of which record, and no test decides it. Recommended: every other candidate of any record
  in the group, each once, in the order of the candidates. Then the line hides no loan, and the order of the stored records changes nothing. Step 2 is written this
  way. [U]

## Check commands
- `pnpm typecheck` and `pnpm lint` after steps 1 to 3; `pnpm test src/loan-command` and `pnpm check:fast` after step 4 (it cannot pass earlier).
- Leave out `--` before the path: with it, `pnpm test` ran all 566 test files.
- `pnpm check` before `/end-session`.
