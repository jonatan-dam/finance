---
id: T119
title: "Backup command: read the config and the secrets and write one backup"
module: backup-command
type: feature
risk: security
spec: src/backup-command/SPEC.md#backup-command
allow_deps: false
depends_on: [T115, T117, T118]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
Build the function behind the backup command, as `src/backup-command/SPEC.md` § Backup command (T118) describes it. It reads the config, the two
store secrets and the backup key, calls `writeStoreBackup` (`src/store/SPEC.md` § Backup) once with the directory from the config, prints one line
and gives an exit code. Everything from the process is injected, the time included, so the tests use a real store in a temporary directory with
synthetic data. One test restores the written file with `restoreStoreBackup` and reads the same data from it.

Not in this task:
- The entry file, the script and how the command is started (T120). Until then nothing starts the function.
- The command that restores a backup.
- Any change to the behaviour of `src/store`, `src/config` or `src/secret-refs`.
- Deleting old backups, and copying them to another place.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The criteria are those that T118 writes for the function. The spec phase of this task copies them and changes the SPEC only where it finds a
  gap. [U]
- The approved test of SR1 lists the files that may import `src/secret-refs`. The test-writer adds the file that the SPEC of T118 names, as for
  the earlier commands. [L]
- The keys of the tests are made in the tests, and no real key or path is used. [U]
- The risk is security: two keys and a copy of private data. [U]
