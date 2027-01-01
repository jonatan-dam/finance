---
id: T120
title: "Backup command: entry file and script"
module: backup-command
type: feature
risk: security
spec: src/backup-command/SPEC.md#entry-file
allow_deps: false
depends_on: [T118, T119]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
The user of the app can write a backup of the store with `pnpm finance:backup`, and an outside scheduler can start the same program without a person.
The spec phase first writes § Entry file in `src/backup-command/SPEC.md`: the steps of `main.ts`, the requirements for whoever starts the
command, and the check by hand. It follows § Entry file of `src/check-command/SPEC.md`. `main.ts` only gives the function of T119 the parts of the
real process, and `package.json` gets the script.

Not in this task:
- Service and timer files and the install guide: they come when all commands that they start exist.
- The command that restores a backup.
- A schedule inside the app, deleting old backups, and copying them to another place.
- Any change to the rules of the function (T118, T119), and any new dependency.

## Acceptance criteria (copied from the approved SPEC section)
From `src/backup-command/SPEC.md` § Acceptance criteria, "Entry file (T120)". Section names are those of that SPEC, and its introduction there
says what "a copy", "a stand-in" and "the line of E1" mean.

- [ ] BE1 (amends BC1) `src/backup-command/main.ts` exists, exports nothing and is imported by no file. It imports only what §Imports and disk
      names for it. Every other file of the module still meets BC1, and `index.ts` exports no new name. The test-writer changes the approved
      import tests of BC1 only so that they leave out `main.ts`. `package.json` has the script `finance:backup` with exactly
      `node --disable-sigusr1 src/backup-command/main.ts`, no other changed script and no new dependency.
- [ ] BE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the command gives 1, an
      empty stdout and on stderr only `finance backup: start Node.js with --disable-sigusr1`, and the backup directory stays empty. This also
      holds with an argument, without `FINANCE_CONFIG`, with `NODE_DEBUG=http`, and in a directory that holds no file of the app but `main.ts`.
- [ ] BE3 With the flag and with `NODE_DEBUG` set to `http`, `tls`, `undici` or an empty text, the command gives 1, an empty stdout and on
      stderr only `finance backup: unset NODE_DEBUG`, and the backup directory stays empty. This also holds with an argument, without
      `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`. With `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, the
      setup of E1 gives 0 and the line of E1.
- [ ] BE4 With the setup of E1, the repository's own `main.ts` gives 0, the line of E1 and nothing on stderr, also with `TZ` set to
      `Pacific/Kiritimati`. The backup directory holds exactly the file that the line names, with mode `0o600`, and `restoreStoreBackup` makes a
      store from it that reads the same as the original. The directory of the store is unchanged.
- [ ] BE5 The repository's own `main.ts` gives the stdout, stderr and exit code of E3, E4 and E6 to E10 (stderr with its prefix). With
      `backup.dir` a path directly below the repository at which nothing exists, it gives those of E5, and nothing has been made there. An unset
      `FINANCE_CONFIG` gives 1 with its message, and so does a secrets directory inside the repository.
- [ ] BE6 While a stand-in that has written a line waits for a timer of 60 s, each of SIGINT, SIGTERM and SIGHUP, sent once, ends the process by
      that signal within 5 s, and stderr is empty. The same holds while the stand-in is in a synchronous loop.
- [ ] BE7 The repository's own `main.ts` is ended with SIGTERM at 10 or more moments, spread over the time that a whole command takes, with a
      store that free pages make at least 16 MiB large. Each time the directory of the store is unchanged, and the backup directory holds at
      most one new file: a backup that `restoreStoreBackup` accepts, or a temporary file with the name of §Stop signal. A command that is
      started in a later second then gives 0, and the file of the ended command is still there and unchanged.
- [ ] BE8 While a stand-in waits, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the process listens on no port, and it goes on
      and ends by itself with the result of the stand-in. The same check on a small test program that runs without the flag does see an
      inspector, so the test can fail. Both use a free inspector port.
- [ ] BE9 When the reading ends of stdout and stderr are closed before the first line, the setup of E1 still gives 0 and one new backup, that of
      E8 gives 2 and that of E3 gives 1.
- [ ] BE10 In a copy without the link to the packages, and in one without `src/store`, the command gives 1, an empty stdout and on stderr only
      `finance backup: unexpected error`, with no path.
- [ ] BE11 A stand-in gets exactly the fields of `BackupCommandIo`: `args` are the arguments given, `env` has a variable set by the test, and
      `repoDir` is the directory of the copy. Two calls of `now` with a wait of 50 ms between them give two valid times, the second one later,
      and both between the start and the end of the process. Its results 0, 1 and 2 each become the exit code. When it writes 1 MiB of lines to
      `out` and to `err` just before its result, every line arrives, also with a slow reader.
- [ ] BE12 The examples E11 to E15 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** `T120: add the entry file of the backup command` and `T120: add the script finance:backup`. Earlier: `T120: hand-off spec`,
  `T120: hand-off tests` and `T120: hand-off plan`. The approved tests are unchanged:
  - `src/backup-command/backup-command.exports.test.ts` (changed): BE1 (`main.ts` exists, exports nothing, what it imports and uses, imported
    by no file). The tests of BC1 now leave out `main.ts`; nothing else in them changed.
  - `src/backup-command/entry.start.test.ts`: BE2, BE3, BE4, BE5, BE9, BE10, and the examples E11 to E15 of BE12.
  - `src/backup-command/entry.stand-in.test.ts`: BE11.
  - `src/backup-command/entry.signals.test.ts`: BE6, BE7, BE8.
  - `tests/helpers/backup-entry.ts`: new helper (the line of E1, the examples, copies, stand-ins, a large store).
  - `fixtures/backup-command/entry-examples.json`: new fixture with E11 to E15.
- **Proof: 86 tests in 4 files pass with the throwaway implementation. Shown to fail: 79 on the stubs, 0 on 12 deliberate faults, 0 by the type
  check only. Not checked (names that existed before): 7.** "0 on faults" counts only tests that the stubs do not show already; each of the 12
  faults makes at least one test fail. Slow (over 1 s), each with a time limit of its own: BE7 at 12 moments (11.8 s) and at a file `.enc`
  (1.0 s), BE8 (1.1 s), BE11 with a slow reader (1.5 s).
- **Not covered by a test:** the `package.json` half of BE1 (the script `finance:backup`, no other changed script). The proof cannot change
  `package.json`, so the review checks it by reading, as for T081 and T094. B15 pins the dependencies.
- **Next step:** the review and the security pass of the branch. The review reads `git diff main -- package.json`: one added line.
- **Failing checks:** `pnpm test`: 9 of 13181 tests fail, all of B11 and B14 in `src/actual-sync`, which `docs/STATUS.md` lists as failing in the AI
  sandbox only. Outside it they were not run in this phase. The parts of `pnpm check` were run one by one, because `check` stops at the first
  failing part. The others pass: types, lint, format, tooling tests, golden, fixtures, secrets and public check. All 225 tests of
  `src/backup-command` pass. `pnpm format:check` still names a placeholder file of the AI sandbox that cannot be read, but it passes.
- **Files changed:** implement phase: `src/backup-command/main.ts`, `package.json`, `docs/STATUS.md` and this file.

## Decisions and assumptions (with labels)
- An entry file of its own, as for the other commands, so that the function stays testable without a process. [U]

Decided in the spec phase, without an interview:
- The checks at the start are those of the check command: `--disable-sigusr1` on the command line (ADR 0017), and no `NODE_DEBUG`. The command makes no
  connection and opens no port, so `NODE_TLS_REJECT_UNAUTHORIZED` is not checked. [U]
- The time of the backup is read from the clock of the machine once, when the function asks for it. [U]
- No handler for a stop signal. A process that is ended in the middle can leave a temporary file with sealed bytes in the backup directory, but
  never an incomplete file under the final name, and the store stays as it is. [L] (read in `src/store/SPEC.md` § Backup and
  `src/store/backup.ts`, not tried; BE7 tests it)
- A signal can come after the backup is complete and before its line is printed. So an end by a signal counts as no new backup. [U]
- A scheduler starts `node` with the file itself and not through `pnpm`, so that it sees the exit code of the command. After exit code 1 or 2 it
  waits for the next planned time. [U]
- It is best started after the import command has ended, so that the backup holds the newest data. Starting it during an import is safe for the
  backup, because § Backup copies one state of the store. [U]
- The backup holds a read lock while it copies. With a very large store, a write of an import at the same time can therefore fail. It stays an
  open question of the SPEC, and no lock or other timeout is added. [L]
- BE7 waits for a later second before the next command, because two backups of one second have the same name. Free pages make its store large, so
  that some of the moments can fall in the copying and the writing. [U]
- E2 (the same second) is not run through `main.ts`, because the clock there is the real one. BC11 and BC12 cover it. [U]
- There are 12 criteria, so the task is not split. [V] (counted)
- The implementer adds only the script `finance:backup` to `package.json`; no existing script changes. [V] (allowed by `.claude/roles.json`)
- No new fact, config option, dependency or ADR. [V] (read from the SPEC)

Decided in the tests phase:
- BE7 uses 12 moments. A command that has ended before its moment comes is not counted, and that moment is tried again. [U]
- Moments spread over time can all miss the short writing. So two more tests of BE7 send the signal as soon as the temporary file, or the
  finished file, is in the directory. They require that each of the two is left at least once in at most 20 tries. [U]
- The tests of BC1 keep their names, although they now leave out `main.ts`, as for the check command. [U]

Decided in the plan phase:
- `main.ts` follows `src/check-command/main.ts` and repeats its small functions, because it may import no other file of the app. [U]

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. `src/backup-command/SPEC.md` § Check by hand has
the steps in full, with what to expect. It uses a test store, a test config and a backup key made for this check, with synthetic data only.
Generic results only: `ok`, or what went wrong. Never a path, host, key, file size or real value.

| Step | Date | Result |
|---|---|---|
| H1 `pnpm finance:backup` in a terminal: one line, exit code 0 | 2026-12-31 | ok |
| H2 one new file, with the name and size of H1 and mode `-rw-------`, and no temporary file | 2026-12-31 | ok |
| H3 without the backup directory: `directory-missing`, exit code 2, and the directory is not made | 2026-12-31 | ok |
| H4 two starts by the scheduler, one as H1 and one as H3, with the exit codes it reports | | |
| H5 the output of H1, H3 and H4 holds no path, key or financial data | 2026-12-31 | ok for H1 and H3; the scheduler's log (H4) not seen yet |
