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
- **Phase and state:** spec, done; ready for the spec gate.
- **Done:** the changes that "What this changes" of § Balance in Actual lists for the command's part, in the other sections of
  `src/push-command/SPEC.md` and in `src/push-command/CLAUDE.md`; BA8 to BA12 copied into this file; the lines in the specs of
  `src/reconcile` and `src/actual-sync` that called this part not built. Commit: `T114: hand-off spec`.
- **Next step:** the spec gate, then the tests phase: tests for BA8 to BA12 and D11 to D21, the invariants "For the command with generated
  stored balances", and the changes to approved tests and helpers in the table of "What this changes", and no others.
- **Failing checks:** none. `pnpm check:fast` passes the type check and finds no test to run, because only documents changed;
  `pnpm public:check` passes. `pnpm check` was not run.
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

## Before first use
- H15 and H16 of `src/push-command/SPEC.md` § Balance in Actual, "Check by hand of the comparison", after H14 and with the same test store and
  invented budget. The user of the app does them, and the results go in this file.
