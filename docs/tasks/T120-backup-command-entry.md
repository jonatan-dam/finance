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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- An entry file of its own, as for the other commands, so that the function stays testable without a process. [U]

Proposed for the spec phase:
- The checks at the start are those of the check command: `--disable-sigusr1` on the command line (ADR 0017), and no `NODE_DEBUG`. The command makes no
  connection and opens no port. [U]
- The time of the backup is read from the clock of the machine once, when the function asks for it. [U]
- No handler for a stop signal. A process that is ended in the middle can leave a temporary file in the backup directory, but never an incomplete
  file under the final name, and the store stays as it is. The spec phase checks this against `src/store/SPEC.md` § Backup. [L]
- A scheduler starts `node` with the file itself and not through `pnpm`, so that it sees the exit code of the command. After exit code 1 or 2 it
  waits for the next planned time. [U]
- It is best started after the import command has ended, so that the backup holds the newest data. Starting it during an import is safe, because
  § Backup copies one state of the store. [U]
- The implementer adds only the script `finance:backup` to `package.json`; no existing script changes. [V] (allowed by `.claude/roles.json`)

## Before first use
The user of the app does this once, with a test store, a test config and synthetic data only. The spec phase writes the exact steps in
§ Check by hand and copies them here:
- Run `pnpm finance:backup` in a terminal, and look at the line, the exit code, and the new file and its mode in the backup directory.
- Let the scheduler start the command, and look at the exit code and the log: no path, key or financial data.
