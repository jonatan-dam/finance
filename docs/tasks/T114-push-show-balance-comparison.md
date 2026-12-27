---
id: T114
title: "Push command: show how Actual's balance compares with the bank's"
module: push-command
type: feature
risk: money
spec: src/push-command/SPEC.md#balance-in-actual
allow_deps: false
depends_on: [T084, T101, T111, T113]
paths: []
created: 2026-12-27
source: roadmap G6
---
## Goal
After a push of stored records, `pnpm finance:push` prints one line for each mapped account that says whether Actual's cleared balance fits
the bank's stored balance: equal, mismatch, unconfirmed, unknown with a reason, or error with a code. A mismatch or an error gives exit code
2. The new argument `--show-amounts` adds the day and the difference, and is refused when standard output is not a terminal.
`src/push-command/SPEC.md` § Balance in Actual (T111) has the approved rules, lines and examples D11 to D21. This is the second
`Follow-up task:` line of § Out of scope there, and it builds on the functions of `src/reconcile` from T113.

The spec phase makes the changes that "What this changes" in that section lists for the command's part, in the other sections of the SPEC and
in `src/push-command/CLAUDE.md`. BA8 to BA12 are the acceptance criteria of this task, with the same ids and the same meaning.

Not in this task:
- The comparison itself and the reading of the stored balances (T113), and any change to their rules.
- Comparing in a preview, with `--records` or without a push.
- Showing a balance itself, naming the cause of a difference, and proposing or writing a correction in Actual.
- Storing the result, and an alert for it.

## Acceptance criteria (copied from the approved SPEC section)
BA8 to BA12 of `src/push-command/SPEC.md` § Acceptance criteria, Balance in Actual, word for word. "Lines", the six cases of `not-pushed` and
the examples D11 to D21 are in that file. The tests use the setup of PS3 to PS9 there and are in `src/push-command`.

- [ ] BA8 A push of stored records prints, after all account lines, exactly one `balance of` line for each mapped account in config order, with the
      form of "Lines" for each of: the three kinds of a comparison, the three reasons, the three codes, and `not-pushed` for each of the
      six cases there. An account without `actual` has none. For each mapped account with rules the balances and the state are read once, before
      its records, and no import data is read after the client is made.
- [ ] BA9 With `--preview`, with `--records F` and with both, no line starts with `balance of`, `imports.balances` and `imports.state` are not
      called, and the output, calls, saved lists and exit code are the same with and without stored balances that would give a `mismatch`.
- [ ] BA10 `--show-amounts` is accepted once, in any place. Twice gives 1 and the new usage message. With `stdoutIsTerminal` false it
      gives 1 and only the terminal message, also with `--preview`, with `--records F` and with `FINANCE_CONFIG` unset. With it, the lines of
      `equal`, `mismatch` and `unconfirmed` have the day and the difference, for a positive, a negative and a zero difference; every other
      line and the exit code are the same as without it. `main.ts` with its stdout to a pipe refuses it with 1.
- [ ] BA11 When all else is in order, a `mismatch` and each code of `error` in one account give 2, and `equal`, `unconfirmed` and each `unknown`
      give 0. For the same stored records and the same fake, the client calls, the saved lists, `err` and the other lines are the same
      whatever the stored balances are, valid or not. The import data is the same before and after.
- [ ] BA12 The examples D11 to D21 pass as tests, with `"_synthetic": true` in every fixture. With distinctive markers in the stored balances and records,
      no line holds a marker without `--show-amounts`, and with it only the day and the difference are added. From `src/reconcile`
      the module imports no value but `readStoredBalances` and `checkActualBalance`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests, in progress. The approved tests and helpers are changed; the new test files are not written, and nothing is proven.
- **Done in the tests phase:** (commit `T114: hand-off tests`)
  - `src/push-command/types.ts`: the interface stub with `stdoutIsTerminal`.
  - The changes to approved tests and helpers of the table in "What this changes": all nine files have their edits, but none of these tests has
    been run yet. Compare the output lists of D1, D2, D4, D5, D6, D9 and D10 and of PS3, PS4, PS6 and PS8 once more when they run.
- **Next step for the tests phase:** write the files below, then `.scratch/broken.json`, run `pnpm test:prove`, `pnpm typecheck` and
  `pnpm fixtures:check`, and add the `Proof:` line here. `.scratch/` is prepared for the proof. All new files, none written yet:
  - `tests/helpers/push-balance.ts`: the setup of D11 to D21 (`balance_type` and `balance_check` for the bank of both mapped accounts, tolerance
    0), stored balances through `save`, `bal`, `storedBalance`, `stateOf` and `rawRef` of `tests/helpers/reconcile.ts`, the lines, and the
    form with a day and a difference. `OUT_FORMS` has only the forms without amounts, on purpose.
  - `fixtures/push-command/balance-examples.json` with `push-command.balance-examples.test.ts`: D11 to D21 (BA12).
  - `push-command.balance.test.ts`: BA8 (each form; `not-pushed` in the six cases, whatever the balances are; config order; the order of the
    reads and none after `createClient`; the records given to the run, those from before the start date included; kept entries,
    `differences`, a failed save, a `closeError` and a signal) and BA11 (exit codes; the same calls, lists, `err` and other lines).
  - `push-command.balance-modes.test.ts`: BA9. `push-command.show-amounts.test.ts`: BA10 for the function, with the order of the refusals.
  - `push-command.entry-terminal.test.ts`: BA10 for `main.ts`, with a pipe, and with `process.stdout.isTTY` set in a copy of the program.
  - `push-command.balance-privacy.test.ts`: the markers of BA12. `push-command.balance-imports.test.ts`: the values taken from
    `src/reconcile`, and that `stdoutIsTerminal` is not optional. Two comments in `push-command.exports.test.ts` already name this file.
  - `push-command.balance-properties.test.ts`: the invariants "For the command with generated stored balances".
- **Failing checks:** `pnpm typecheck` passes. `pnpm test` was not run; the changed tests are expected to fail until T114 is built.
- **Files changed in the tests phase:** `src/push-command/types.ts`, `tests/helpers/push-command.ts`, `tests/helpers/chain.ts`, and in
  `src/push-command`: `push-command.arguments.test.ts`, `push-command.chain.test.ts`, `push-command.entry-server.test.ts`,
  `push-command.exports.test.ts`, `push-command.stored-examples.test.ts`, `push-command.stored-properties.test.ts`,
  `push-command.stored.test.ts`; `docs/STATUS.md`, this file.

From the spec phase, which is done:
- **Done:** the changes that "What this changes" of § Balance in Actual lists for the command's part, in the other sections of
  `src/push-command/SPEC.md` and in `src/push-command/CLAUDE.md`; BA8 to BA12 copied into this file; the lines in the specs of
  `src/reconcile` and `src/actual-sync` that called this part not built. Commit: `T114: hand-off spec`.
- **Files changed:** `src/push-command/SPEC.md`, `src/push-command/CLAUDE.md`, `src/reconcile/SPEC.md`, `src/actual-sync/SPEC.md`,
  `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Only the approved tests and helpers in the table of "What this changes" may change, each only as far as that section asks. The tests phase
  does this; the implementer changes no test. [V: read 2026-12-27]
- In the third round of CH4 (T101) the push gives 2 in place of 0, as that section says. [V: read 2026-12-27]
- No new config option, fact, dependency or change to stored data is needed. [V: read 2026-12-27 in the approved section]

Decided in the spec phase, which was unattended, so without an interview:
- No rule, line, criterion BA8 to BA12 or example D11 to D21 changed. The rules of the comparison stay in § Balance in Actual, and the other
  sections refer to them. Older criteria keep their text and get "Amended by T114". [U]
- The terminal for `--show-amounts` is checked after the other rules for arguments, as the approved section says. So a wrong argument or
  records path gives its own message, also without a terminal. [V: read 2026-12-27]
- The table of approved tests and helpers that may change was compared with the test files as they are: the usage message, whole outputs,
  `PushCommandIo`, the import list and pushes of stored records. No further file was found. [L]
- The numbers for CH4 and for the starting balances in `tests/helpers/chain.ts` were worked out again by hand from
  `fixtures/push-command/chain.json` and agree with the approved section. [L]
- BA10 tests `main.ts` only with a pipe, where it must refuse. That a real terminal is accepted is seen in H15. The tests phase can also
  set `process.stdout.isTTY` with a stand-in, as the tests of the check command's entry file do; recommended, not required. [U]
- Five criteria, so the task is not split. [U]

Decided in the tests phase:
- `stdoutIsTerminal` is optional in the interface stub only, because the type check must pass while `main.ts` does not give it yet, as with
  `dataDir` in T102. The type test compares `Required<PushCommandIo>`, and a test that reads the source will refuse an optional field. [U]
- In the chain, the two starting balances have ids of their own, `start-acc-003` and `start-acc-004`, and `entriesOf` leaves them out. [U]
- The new tests go in new files, so that the approved files change only as far as the SPEC's table asks. [U]

## Before first use
- H15 and H16 of `src/push-command/SPEC.md` § Balance in Actual, "Check by hand of the comparison", after H14 and with the same test store and
  invented budget. The user of the app does them, and the results go in this file.
