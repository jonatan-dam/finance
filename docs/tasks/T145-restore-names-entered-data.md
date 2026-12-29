---
id: T145
title: "Backup command: name the loan balances and investment entries after a restore"
module: backup-command
type: feature
risk: security
spec: src/backup-command/SPEC.md#restore-command
allow_deps: false
depends_on: [T121, T122, T128, T137]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
After a restore, the command tells the user of the app that what was entered by hand since the backup is gone: balances of loans, and investment entries. A withdrawal or a correction made since then is
gone too, so the older entry counts again. `src/store/SPEC.md` § Out of scope (T128 and T137) asks for a line about each and says that one task can add both; the line about loans is needed before
the loan command is used (`src/loan-command/SPEC.md` § Out of scope). The spec phase first changes § Output of a restore in `src/backup-command/SPEC.md`, which today has exactly 12 fixed lines, and
then the criteria, examples and other sections there that depend on that text. It also marks the follow-up lines about this in the specs of the store and the loan command as done.

In scope:
- The two new lines in the list of what the restored store does not know, in the same style as the others: fixed text, always printed, also when the store holds no such entries.
- The approved tests, helpers and fixtures that hold the fixed output. The SPEC names each one that changes, and the test-writer changes them.

Not in this task:
- Looking into the store to see which lines apply, or counting entries.
- Naming a command in the output that does not exist yet, such as the one that enters balances.
- Any change to the order of a restore, its messages, exit codes and keys, or to the backup itself.
- Any change to the behaviour of `src/store`, `src/loans` or `src/investments`.

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/backup-command/SPEC.md` § Acceptance criteria, "Lines about entered data after a restore (T145)", with the list of approved files that the test-writer changes.

- [ ] RN1 A restore with code 0 calls `out` exactly 14 times, with exactly the lines of §Output of a restore in that order: line 7 is about scenarios,
      line 8 about loan balances, line 9 about investments, and line 10 begins the next steps. The test has the text of lines 8 and 9 written out.
- [ ] RN2 Lines 2 to 14 are the same after the restore of a store with one scenario and no loan balance or investment entry, of a store with data in
      every repository, and of a store of version 4, which has no table for such entries.
- [ ] RN3 After the restore of a store with data in every repository, no line holds the marker in the documents of its loan balances and investment
      entries, or the marker that is the id of its loan.
- [ ] RN4 The repository's own `restore-main.ts` gives the 14 lines on stdout, nothing on stderr and exit code 0 for E29.
- [ ] RN5 The refusal of E18 and the error of E17 still give nothing on `out`, and their line and exit code are unchanged.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; both steps of the plan are finished, without a deviation. RN1 to RN5 are met.
- **Done:** the two lines in `restoredLines` in `src/backup-command/output.ts`. Commit: `T145: name loan balances and investment entries after a restore`. All 458 tests of `src/backup-command` pass.
  Since the tests hand-off, no other file under `src`, `tests` or `fixtures` changed. The tests for RN1 to RN5, from the tests phase:
  - `src/backup-command/restore.entered-data.test.ts` (new): RN1, RN2 and RN3.
  - RN4: E29 in `fixtures/backup-command/restore-entry-examples.json` (RP12), and RP4. RN5: E17 and E18, in the examples and in RP5, unchanged.
  - The other approved files that changed hold only the two new lines, or 14 in the place of 12: `tests/helpers/restore-command.ts`, `tests/helpers/restore-entry.ts`, `src/backup-command/restore.run.test.ts`,
    `src/backup-command/restore-entry.start.test.ts` and `src/backup-command/restore-entry.signals.test.ts`.
- **Next step:** `pnpm check` outside the AI sandbox, then the review and the merge gate.
- **Failing checks:** `pnpm test`: 9 of 15175 tests fail, B11 and B14 of `src/actual-sync`, the ones known to fail in the AI sandbox only. The parts of `pnpm check` were run separately; all the others pass (types, lint,
  format, tools, golden, fixtures, secrets, public check).
- **Files changed:** `src/backup-command/output.ts`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Both lines are in one task, although the investment entries belong to roadmap G12: both change the same fixed output and the same tests, and the SPEC of the store allows it [U].
- The next steps after a restore stay as they are. Entering the missing entries again is named in the two lines, without a command [U].

Decided in the spec phase, without an interview:
- The two lines come after the one about scenarios, loan balances first. So the points that the app can catch up on come before those that the user of the app has to enter again. [U]
- The second line begins with "Investments", and both speak of "entries", "corrections and withdrawals", as the specs of `src/loans` and `src/investments` do. The user of the app has not seen the
  texts. [U]
- Entering the entries again is not a numbered next step: no code of the import, the check or the push reads them. [V] (searched in `src`: outside its tests, only `src/store` names the two repositories)
- The lines are also printed for a store of a version without these tables, because the command never looks into the store. [U]
- Whether the lines should name a command or page once there is one is an open question in the SPEC; recommended: not now. [U]
- Five criteria, so no split. BR5, RP4, RP7, E16 and E29 keep their meaning, because they point to § Output of a restore. No approved criterion was removed or loosened; the approved tests change only in the
  fixed text and the number of lines. [V] (read in the diff against `main`)
- The task file of T122 stays as it is, because a task does not change the files of other tasks. Row R3 of its table still says 12 lines; § Check by hand of a restore in the SPEC says that 14 hold, and so
  does § Before first use below. [U]
- No fact, config option or ADR was added. No decision reserved for the owner came up. [U]

Decided in the tests phase:
- The test of BR11 in `src/backup-command/restore.errors.test.ts` still asks for at least 12 lines after a restore. The SPEC does not name that file, and the test stays right with 14, so it is unchanged. [U]

## Before first use
- In the check by hand of the restore (R1 to R6, table in the task file of T122), step R3 gives 14 lines, not 12 (`src/backup-command/SPEC.md` § Check by hand of a restore).
