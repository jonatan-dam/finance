---
id: T122
title: "Backup command: entry file and script for the restore"
module: backup-command
type: feature
risk: security
spec: src/backup-command/SPEC.md#restore-entry-file
allow_deps: false
depends_on: [T120, T121]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
The user of the app can restore a backup from a terminal with `pnpm finance:restore` and the name of the backup file. The spec phase first writes a
section "Entry file of the restore" with the anchor `restore-entry-file` in `src/backup-command/SPEC.md`: the steps of the program, the requirements
for whoever starts it, and the check by hand. It follows § Entry file there (T120). The new entry file only gives the function of T121 the parts of
the real process, and `package.json` gets the script. One test starts the real backup program for a synthetic store and then the real restore
program for the file it wrote, and reads the same data from the new store.

Not in this task:
- Any change to the rules of the function (T121), to `main.ts` of the backup command or to `src/store`.
- Starting a restore without a person: no timer or service starts this command.
- Service and timer files and the install guide: they come when all commands that they start exist.
- Any new dependency.

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/backup-command/SPEC.md` § Acceptance criteria, "Entry file of the restore (T122)".

- [ ] RP1 (amends BC1 and BE1) `restore-main.ts` exists, exports nothing, is imported by no file and imports only what is allowed; the script
      `finance:restore`; no new dependency; `main.ts` does not change; which approved tests change.
- [ ] RP2 Without `--disable-sigusr1` on the command line: 1, only the line about the flag, and nothing of the instance is changed.
- [ ] RP3 With `NODE_DEBUG` set, whatever its value: 1, only the line about it, and nothing of the instance is changed.
- [ ] RP4 The real backup program writes a backup of a synthetic store, and the real restore program makes a store from it that reads the same.
- [ ] RP5 The real program gives the outcomes of E17 to E25, and those for the repository, the config and the secrets directory.
- [ ] RP6 SIGINT, SIGTERM and SIGHUP each end the process by that signal within 5 s, also in a synchronous loop.
- [ ] RP7 Ended with SIGTERM at 10 or more moments with a large store: no incomplete store, the backups unchanged, and the next start as stated.
- [ ] RP8 SIGUSR1 opens no inspector and no port; the test can fail.
- [ ] RP9 Closed outputs do not change the exit code or the result.
- [ ] RP10 A missing package or program file gives 1 and only `unexpected error`, without a path.
- [ ] RP11 What the entry file gives `runRestoreCommand`, the three exit codes, and 1 MiB of lines on each output.
- [ ] RP12 The examples E26 to E30, with synthetic fixtures.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** `T122: add the entry file of the restore` and `T122: add the script finance:restore`. Earlier: the spec, the plan, and the tests for RP1
  to RP12 (`T122: hand-off tests`):
  - `src/backup-command/backup-command.exports.test.ts`: RP1, with the two changes in approved tests that RP1 names (the tests of BC1 leave out
    both entry files; the test of BE1 about `process`, `import.meta` and the clock lists both). The rest of RP1 is new tests in the same file.
  - `src/backup-command/restore-entry.start.test.ts`: RP2, RP3, RP4, RP5, RP9, RP10, RP12.
  - `src/backup-command/restore-entry.signals.test.ts`: RP6, RP7, RP8.
  - `src/backup-command/restore-entry.stand-in.test.ts`: RP11.
- **Not a test:** the `package.json` part of RP1 (the script `finance:restore`, no other changed script, no new dependency) and that `main.ts` does
  not change. No fault in `src/` can prove the first, as with BE1. The merge review compares both with the diff.
- Proof: 90 tests in 4 files pass with the throwaway implementation. Shown to fail: 79 on the stubs, 0 on 13 deliberate faults, 0 by the type check
  only. Not checked (names that existed before): 11. Slow (over 1 s): RP7 at 12 moments (3.8 s), RP8 (1.1 s), RP11 with a slow reader (1.5 s); each
  has a time limit of its own. (A test counts once, so the faults add none to the 79; every fault was noticed by a test.)
- **Next step:** the review of the branch and the merge gate. `git diff main -- package.json pnpm-lock.yaml src/backup-command/main.ts` shows one
  added line, the script.
- **Failing checks:** none in this task: all 455 tests in `src/backup-command` pass. `pnpm check` as one command was not run, because it stops at the
  first failing part; every part was run separately. Types, lint, tools, golden, fixtures, secrets and public check pass. Two parts fail in the AI
  sandbox:
  - `pnpm test`: 9 of 13411 tests, all B11 and B14 in `src/actual-sync`, known to fail in the sandbox only (`docs/STATUS.md`).
  - `pnpm format:check`: only an unreadable placeholder file of the sandbox. Biome passes on the tracked files.
- **Files changed:** in this phase `src/backup-command/restore-main.ts`, `package.json`, `docs/STATUS.md`, this file. In the tests phase the four
  test files above, `tests/helpers/restore-entry.ts` and `fixtures/backup-command/restore-entry-examples.json`.

## Decisions and assumptions (with labels)
- An entry file of its own beside `main.ts`, for example `src/backup-command/restore-main.ts`, and not a mode of the backup command. So a scheduler
  that starts the backup can never start a restore by a wrong argument. [U]
- The checks at the start are those of § Entry file: `--disable-sigusr1` on the command line (ADR 0017), and no `NODE_DEBUG`. The command makes no
  connection and opens no port. [U]
- No handler for a stop signal. A process that is ended in the middle never leaves an incomplete file under the name of the store, and at most a
  temporary file beside it. [L] (read in `src/store/SPEC.md` § Restore and § Open questions, not tried)
- The requirements for the user of the app name that no other command of the app runs during a restore, and that an old store is moved away together
  with its journal file. [U]
- The implementer adds only the script `finance:restore` to `package.json`; no existing script changes. [V] (allowed by `.claude/roles.json`)
- The approved import tests of BC1 and BE1 leave out or name only `main.ts`. The SPEC says how they change for the second entry file. [U]
- The risk is security: the process holds two keys and private data. [U]

Decided in the spec phase, without an interview:
- Every assumption above is used. The file is `src/backup-command/restore-main.ts`. There are 12 criteria, so the task is not split. [U]
- A signal can come after the store has its name and before the lines are printed. So an end by a signal does not tell whether there is a store. The
  SPEC has a table of what can be in the directory then, and what the user of the app does. [L] (read in `src/store/SPEC.md` § Restore and
  `src/store/restore.ts`, not tried; RP7 tests it)
- The planner page is stopped too before the old store is moved: a program that has the store open would go on writing to the moved file. [L]
- The old store is kept until the next steps after the restore are done. [U]
- The restore runs as the system user of the other commands, because the new store has mode `0o600`. [U]
- The command asks no question before it starts, because it never replaces a file. [U]
- `restore-main.ts` repeats the small functions of `main.ts` instead of sharing a file, because an entry file loads nothing of the app before its
  checks, and `main.ts` does not change. [U]
- `NODE_TLS_REJECT_UNAUTHORIZED` is not checked and gets no criterion: the command makes no connection. [U]
- RP1 names the changes in approved tests: both files are left out of the tests of BC1, and one test of BE1 lists both. The other tests of BE1 stay
  as they are. [V] (read in `src/backup-command/backup-command.exports.test.ts`)
- No new fact, config option, dependency or ADR. [V] (read from the SPEC)

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. `src/backup-command/SPEC.md` § Check by hand of a
restore has the steps in full, with what to expect. It comes after H1 to H5 of T120, and uses the same test store, test config and keys, with synthetic
data only. Generic results only: `ok`, or what went wrong. Never a path, host, key, file size or real value.

| Step | Date | Result |
|---|---|---|
| R1 what the check command and the consent command show of the test store, and a new backup | 2026-12-31 | ok |
| R2 a restore while the test store is still there: `already-exists`, exit code 2, the test store unchanged | 2026-12-31 | ok |
| R3 the test store moved away, then `pnpm finance:restore` with the name: the 12 lines, exit code 0 | 2026-12-31 | ok, with the 14 lines the SPEC now gives |
| R4 the new store has mode `-rw-------` and the size of the first line, and there is no temporary file | 2026-12-31 | ok |
| R5 the two commands of R1 show the same as before | 2026-12-31 | ok |
| R6 the output of R2 and R3 holds no path, key or financial data | 2026-12-31 | ok |
