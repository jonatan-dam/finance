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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. The spec phase writes the steps in
`src/backup-command/SPEC.md`. They use a test store, a test config and keys made for the check, with synthetic data only: write a backup, move the
test store away, restore it, and look at it with the other commands. Generic results only: `ok`, or what went wrong.
