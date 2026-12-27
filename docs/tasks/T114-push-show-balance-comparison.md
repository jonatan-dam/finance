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
- **Phase and state:** merge gate: status written as merged
- **Done:** commits `T114: take --show-amounts and refuse it without a terminal`, `T114: compare each pushed account with the bank's stored
  balance` and `T114: give the type of a compared balance its own name`. All tests of `src/push-command` pass.
- **Next step:** the review of the branch, then the merge gate.
- **Failing checks:** `vitest run`: 9 of 12677 tests fail, all B11 and B14 in `src/actual-sync`, the ones that fail inside the AI sandbox only
  (`docs/STATUS.md`). `biome ci .` stops on a placeholder file of the sandbox; it passes on `src`, `docs`, `tests`, `fixtures`, `scripts`,
  `config`, `data` and `package.json`. Because of these two, `pnpm check` was not run as one command: its parts were run separately, the
  test suite in three shards. Types, lint, tool tests, golden, fixtures, secrets and public check pass.
- **Files changed:** in `src/push-command`: `arguments.ts`, `balances.ts` (new), `command.ts`, `main.ts`, `output.ts`, `types.ts`;
  `docs/STATUS.md`, this file. No test, helper, fixture, SPEC or `CLAUDE.md`, and nothing in `src/reconcile`.

From the tests phase, which is done:
- **Done in the tests phase:** (two commits `T114: hand-off tests`) the interface stub `src/push-command/types.ts`; the changes to approved
  tests and helpers of the table in "What this changes"; and these new test files in `src/push-command`:
  - `push-command.balance.test.ts`: BA8 (each form; `not-pushed` in the six cases, whatever the balances are; config order; the order of the
    reads and none after `createClient`; the records given to the run, those from before the start date included; kept entries,
    `differences`, a failed save, a `closeError` and a signal) and BA11 (exit codes; the same calls, lists, `err` and other lines).
  - `push-command.balance-modes.test.ts`: BA9.
  - `push-command.show-amounts.test.ts`: BA10 for the function, with the order of the refusals.
  - `push-command.entry-terminal.test.ts`: BA10 for `main.ts`, with a pipe, and with `process.stdout.isTTY` set in a copy of the program.
  - `push-command.balance-examples.test.ts` with `fixtures/push-command/balance-examples.json`: BA12, the examples D11 to D21.
  - `push-command.balance-privacy.test.ts`: BA12, the markers.
  - `push-command.balance-imports.test.ts`: BA12, the values taken from `src/reconcile`; and that `stdoutIsTerminal` is not optional (BA10).
  - `push-command.balance-properties.test.ts`: the invariants "For the command with generated stored balances".
- **Repaired after round 1 of the tests gate** (T6; third commit `T114: hand-off tests`): in `push-command.exports.test.ts` the type test
  compares the seven older fields of `PushCommandIo` exactly as they are, without `Required`, so an optional mark on any of them fails the
  type check again. The new field `stdoutIsTerminal` is checked apart. No other test changed.
- Proof of all tests since `main`, run after the repair: 233 tests in 15 files pass with the throwaway implementation. Shown to fail: 148 on
  the stubs, 40 on 11 deliberate faults, 6 by the type check only. Not checked (names that existed before): 39. Slow (over 1 s): none.
- Proof: 27 tests in 1 files pass with the throwaway implementation. Shown to fail: 0 on the stubs, 21 on 7 deliberate faults, 6 by the type
  check only. Not checked (names that existed before): 0. Slow (over 1 s): none. This is the file changed in the repair only. Four faults
  that only the unchanged files notice were left out of it; they are in the proof above. Eight type faults are new: an optional mark on each
  of the seven fields, and `stdoutIsTerminal` that may be undefined.
- **Files changed in the tests phase:** `src/push-command/types.ts`, `tests/helpers/push-command.ts`, `tests/helpers/chain.ts`, and in
  `src/push-command`: `push-command.arguments.test.ts`, `push-command.chain.test.ts`, `push-command.entry-server.test.ts`,
  `push-command.exports.test.ts`, `push-command.stored-examples.test.ts`, `push-command.stored-properties.test.ts`,
  `push-command.stored.test.ts`; new: the files above, `tests/helpers/push-balance.ts` and `tests/helpers/push-watch.ts`;
  `docs/STATUS.md`, this file.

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
  `dataDir` in T102. The type test uses `Required` for this one field only, and a test that reads the source refuses it as optional. The
  other seven fields are compared as they are. [U]
- In the chain, the two starting balances have ids of their own, `start-acc-003` and `start-acc-004`, and `entriesOf` leaves them out. [U]
- The new tests go in new files, so that the approved files change only as far as the SPEC's table asks. [U]
- The outcome `invalid` of BA8 is put in place of the real one by a stand-in for `runPush`, because § Output says that stored records are not
  expected to give it. The other five cases of `not-pushed` come from the real `runPush`. [U]
- That an exception gives no balance lines ("Lines") has no test of its own: with exit code 2 and `unexpected error` no account line is
  printed either, and the property test covers a run without account lines only for exit code 1. [U]

Decided in the plan phase:
- The stored balances and the records with their `rawRef` are kept apart from the records for `runPush`, whose type is narrower, so no cast is
  needed. Nothing is kept in a preview or with `--records`. [U]
- All results of the comparison are worked out before the first line of the summary is written. [U]
- The two failing tests in `push-command.entry-start.test.ts`, which the tests phase did not change, are expected: they use the new usage
  message through the helper `USAGE`. [V: run 2026-12-27]

Decided in the implement phase:
- The comparison of all accounts is in the internal file `src/push-command/balances.ts`, without I/O, as step 4 of the plan allows. [U]
- `main.ts` reads `process.stdout.isTTY` as `unknown` before it compares it with `true`, as the check command does, because the lint rules
  refuse the direct comparison. The meaning is that of the SPEC. [V: lint run 2026-12-27]

## Before first use
- H15 and H16 of `src/push-command/SPEC.md` § Balance in Actual, "Check by hand of the comparison", after H14 and with the same test store and
  invented budget. The user of the app does them. Results, only `ok` or a generic description:

| Step | Date | Result |
|---|---|---|
| H15 `--show-amounts` in a terminal, then to a file | 2026-12-27 | ok |
| H16 a cleared expense typed in by hand, then another push | 2026-12-27 | ok |
