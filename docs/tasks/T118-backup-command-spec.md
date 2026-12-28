---
id: T118
title: "Backup command: write an encrypted backup of the store (spec)"
module: backup-command
type: spec-only
risk: security
spec: src/backup-command/SPEC.md#backup-command
allow_deps: false
depends_on: [T115, T117]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
Create `src/backup-command/SPEC.md` and `src/backup-command/CLAUDE.md` for the command with which the user of the app, or an outside scheduler,
writes one encrypted backup of the store to the directory from the config. It reads the config with its section `backup`
(`src/config/SPEC.md` § Backup options), the two store secrets and the backup key, calls `writeStoreBackup` (`src/store/SPEC.md` § Backup) once,
prints one line and gives an exit code. The command is a composition root like `src/check-command`, and roadmap G7 asks for it. No code.

In scope:
- The function behind the command, with everything from the process injected, the time included: the order of a start, the arguments, the
  output, a message for each kind of `StoreBackupError`, the exit codes, the failures, and the values for the busy timeout and the size limit. At
  most 12 acceptance criteria, with invariants and synthetic examples.
- What happens when the config has no section `backup`, and whether a directory inside this repository is refused. That is an open question in
  `src/config/SPEC.md`, which this task answers there too.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built: the function, the entry file with
  its script, and the command that restores a backup.
- Small matching changes in other specs and `CLAUDE.md` files, only where they list who may import a module or what is still to be built:
  `src/secret-refs` (SR1), `src/store` and `src/config`.

Not in this task:
- Code, and any change to the file format or to the rules of `writeStoreBackup` or `restoreStoreBackup`.
- The steps of the entry file, how the command is started and the check by hand (T120).
- The command that restores a backup: only its follow-up line.
- Deleting old backups, copying them to another place, and making or storing a key.
- Service and timer files, and the install guide.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- "One command writes an encrypted backup of the store to a directory from the config" is part of the goal. [V] (read in `docs/ROADMAP.md`, G7)
- Spec first, because the module has no SPEC. The function and the entry file are tasks of their own (T119, T120), as for the import command (T079 to
  T081), so that each stays within 12 criteria. [U]
- The command reads the backup key from the secrets directory (ADR 0012), under the name in the config, so nothing changes in how secrets are
  stored. [V] (read in `src/config/SPEC.md` § Backup options)
- The risk is security: the command handles two keys and writes a copy of private data. [U]

Proposed for the spec phase:
- The later restore command gets a section in this SPEC, not a module of its own: it needs the same config, secrets and messages. [U]
- A config without `backup` is a refusal with a fixed message and exit code 1, never a silent 0: a scheduler that starts the command expects a
  backup. [U]
- Exit codes: 0 when a backup was written; 1 when the command was refused before `writeStoreBackup` was called, or ended by an exception; 2 when
  `writeStoreBackup` gave an error. [U]
- On success one line with the file name and the size in bytes, which hold no financial data. No line holds the directory, another path, a key or
  the text of an exception. Only the lines of `formatConfigIssues` name the config file, as in the check command. [U]
- The command takes no argument. Any argument is refused without being repeated, because it could be a pasted secret. [U]
- A backup directory that is this repository or lies inside it is refused before the store is read. The module imports no `node:` built-in, so the
  paths are compared as text. A symbolic link that leads into the repository is then not seen; the SPEC names that as an open question. The file
  is encrypted, and the repository ignores `backups/`. [U]
- The size limit is the highest value that `writeStoreBackup` accepts, and the busy timeout is that of the other commands. Both are named
  technical constants of the module. [U]
- The function overwrites both key buffers with zeros as soon as `writeStoreBackup` has returned its promise, which § Backup allows. [V] (read in
  `src/store/SPEC.md` § Backup, Arguments)
- It never calls `openStore`, because that can create or migrate a store. [U]
- One fixed file of the module imports `src/secret-refs`, named in the amendment of SR1. [U]
