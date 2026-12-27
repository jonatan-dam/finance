# Plan: T114 Push command: show how Actual's balance compares with the bank's

Source: `src/push-command/SPEC.md` § Balance in Actual ("In the push command", "Lines", "Exit code"), § Arguments, § Order of a command,
§ Output, § Exit codes, § Entry file (step 5), BA8 to BA12 and D11 to D21. Approved tests, frozen: every `*.test.ts`, `tests/helpers/` and
`fixtures/push-command/`.

State at plan time [V] (local run, 2026-12-27): `src/push-command` has 409 tests in 24 files; 150 fail, in 14 files. Two of them are in
`push-command.entry-start.test.ts`, which the tests phase did not change: they use the new usage message through the helper `USAGE`, so
they are expected. `pnpm typecheck` passes, and so does ESLint on `src/push-command`, `src/reconcile` and `tests/helpers`.

## Steps (at most 7)
1. The argument and the terminal: `src/push-command/arguments.ts`, `types.ts`, `main.ts`, `command.ts` (its step 1 only). Done when
   `pnpm typecheck` passes and `push-command.arguments`, `entry-start` and `entry-terminal` are green.
   - `types.ts`: remove the `?` of `stdoutIsTerminal` and the "Interface stub" sentence of its comment. In the same step `main.ts` gives
     `stdoutIsTerminal: process.stdout.isTTY === true` in the call of `runPushCommand`; else the type check fails.
   - `arguments.ts`: the new `USAGE_MESSAGE` and a `TERMINAL_MESSAGE`, as in § Messages; `showAmounts: boolean` in `CommandArguments`;
     `parseArguments(args, stdoutIsTerminal)`. A second `--show-amounts` gives the usage message.
   - The terminal is checked last, after the rule for the records path, and for both sources. So there is one place just before
     each `ok: true` result, or one check before a single final return.
2. The line of one balance: `src/push-command/output.ts`. Done when `pnpm typecheck` passes.
   - A pure function, for example `balanceLine(id, result, showAmounts)`, with the forms of "Lines" and no other. `result` is what
     `checkActualBalance` returns, or `"not-pushed"`. The types come from `src/reconcile/index.ts` with `import type`.
   - The amount is `toDecimalString(difference)` of `src/core`, followed by ` kr`. Nothing is computed or rounded here.
   - Bring the comment at the top of the file in line with § Output: a day and a difference only with `--show-amounts`.
3. Read the stored balances: `src/push-command/command.ts`, its step 7. Done when `pnpm typecheck` passes and the tests of `stored.test.ts`
   that pass now are still green.
   - Only when the source is the store **and** the mode is `push`: in the loop over the mapped accounts, `await readStoredBalances(store.imports,
     account, config)` right before `storedRecords` of the same account. Its result holds nothing back and writes nothing to `err`.
   - Keep, per account whose records were read, the result and the records as `storedRecords` gave them (`IngestRecord`, with `rawRef`). The
     existing map has the narrower type `PushRecord`, so use a map of its own; no cast.
   - Give it to `runAndSave` through `Prepared`, as null when nothing is compared (`--preview` or `--records`). Null and an empty map
     differ: null means no lines at all.
4. Compare, print and set the exit code: `src/push-command/command.ts`, `runAndSave`, its step 12. Done when
   `pnpm exec vitest run src/push-command` is green (409 tests).
   - For each mapped account in config order: `checkActualBalance` with the kept result, `startDate` = `actual.start_date`, the kept records and
     `outcome.balance.cleared`, when its outcome is `done`; else `not-pushed`, whatever the stored balances gave.
   - Work out the results and all lines before the first line is written, so an exception gives no half summary. Then the account lines,
     and after them the lines about the balances.
   - `clean` also needs that no result is `mismatch` or `error`. A signal still gives 2 first, as now. `showAmounts` has no part in the code.
   - No client call, no store call and no line on `err` is added. The saves of step 11 do not depend on the comparison.
   - If `command.ts` gets hard to read, move the comparison of all accounts into a small internal file `src/push-command/balances.ts` without I/O.
     From `src/reconcile` the module takes only the values `readStoredBalances` and `checkActualBalance`, by name.
5. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part; then run the later parts one by one and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC or `CLAUDE.md`, and nothing in `src/reconcile`.

## Files to touch
- `src/push-command/types.ts`: `stdoutIsTerminal` is required.
- `src/push-command/arguments.ts`: `--show-amounts`, the usage message, the terminal message.
- `src/push-command/main.ts`: gives `stdoutIsTerminal`.
- `src/push-command/output.ts`: the line of one balance.
- `src/push-command/command.ts`: the terminal in its step 1, the reading, the comparison, the lines and the exit code.
- `src/push-command/balances.ts`: new, only if step 4 needs it.
- `docs/tasks/T114-push-show-balance-comparison.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `index.ts`, `limits.ts` and `records.ts` of the module, `src/reconcile` (T113 has all that is needed), `package.json` (the script
`finance:push` passes its arguments on already), both SPEC files and the module's `CLAUDE.md` (done in the spec phase), and every test file.

## Acceptance criteria
- [ ] BA8 One `balance of` line for each mapped account after all account lines, in config order, with each form; the balances and the state
      read once before the records, and nothing after the client is made: met by steps 2, 3 and 4, checked by
      `src/push-command/push-command.balance.test.ts`.
- [ ] BA9 With `--preview`, `--records F` or both: no such line, no read of the balances or the state, everything else the same: met by steps
      3 and 4, checked by `src/push-command/push-command.balance-modes.test.ts`.
- [ ] BA10 `--show-amounts` once, in any place, only with a terminal, and what it adds; `main.ts` with a pipe refuses it: met by steps 1, 2
      and 4, checked by `src/push-command/push-command.show-amounts.test.ts`, `push-command.entry-terminal.test.ts`,
      `push-command.arguments.test.ts` and, for the required field, `push-command.balance-imports.test.ts`.
- [ ] BA11 `mismatch` and `error` give 2, the others 0; calls, saved lists, `err` and other lines do not depend on the stored balances; the
      import data is unchanged: met by steps 3 and 4, checked by `src/push-command/push-command.balance.test.ts` and
      `push-command.balance-properties.test.ts`.
- [ ] BA12 D11 to D21, no marker in a line, only two values from `src/reconcile`: met by steps 2 to 4, checked by
      `src/push-command/push-command.balance-examples.test.ts`, `push-command.balance-privacy.test.ts`,
      `push-command.balance-imports.test.ts` and `pnpm fixtures:check`.
- [ ] The amended older criteria (PC1, PC2, PC8, PC9, PS1 to PS10, E3, E9, CH4): met by steps 1 to 4, checked by the other test files of
      `src/push-command`, `push-command.chain.test.ts` and `push-command.entry-server.test.ts` among them.

## Risks
- Money: an account that was not pushed, or was compared with the wrong records, could look `equal`. Only a `done` outcome is compared, with
  the records that were given to the run, and `cleared` is taken from that outcome as it is. No amount is computed in this module.
- The order of the reads matters: balances read after the records could include a transaction that the records lack, and give a false
  difference. Step 3 keeps each `readStoredBalances` right before the `storedRecords` of the same account; BA8 checks the order.
- The comparison must never hold back a push. `readStoredBalances` never rejects and `checkActualBalance` never throws (BA6, BA7), so no
  extra catch is planned; an unexpected exception follows § Failures as now.
- Privacy: a day or an amount without `--show-amounts`, or with the output in a file. There is one function for the line, the terminal is checked
  before the config is read, and only `isTTY === true` counts as a terminal.
- In the AI sandbox only [L] (earlier hand-offs, not run for this plan): `pnpm format:check` can stop on a placeholder file, and B11 and B14 of
  `src/actual-sync` fail. Check the format of the changed files by name, and report what was not run. Never stage a placeholder;
  add files by name.
- That a real terminal is accepted and that the lines fit a real Actual server is not tested [U]: H15 and H16, before first use.

## Open questions
None

## Check commands
- `pnpm typecheck` after each step, and `pnpm exec vitest run src/push-command` for this module (about 4 seconds [V], measured at plan time).
  Until step 4 tests of BA8 to BA12 still fail; no test that passes at plan time may fail after any step.
- `pnpm check:fast` after step 4.
- `pnpm check` before `/end-session`.
