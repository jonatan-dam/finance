---
id: T121
title: "Backup command: read the config and the secrets and restore one backup"
module: backup-command
type: feature
risk: security
spec: src/backup-command/SPEC.md#restore-command
allow_deps: false
depends_on: [T116, T118, T119, T120]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
Build the function behind the command with which the user of the app makes a store again from one encrypted backup. It reads the config with its
section `backup`, the two store secrets and the backup key, calls `restoreStoreBackup` (`src/store/SPEC.md` § Restore) once for the file that the
user names, and gives lines and an exit code. The spec phase first writes a section "Restore command" with the anchor `restore-command` in
`src/backup-command/SPEC.md`, as the last `Follow-up task:` line in its § Out of scope asks. Everything from the process is injected, as in
`runBackupCommand` (T119). One test writes a backup of a synthetic store with `runBackupCommand`, restores it with this function and reads the same
data from it.

In scope for the new section:
- How the user of the app names the file, the order of the steps, the output, a message for each kind of `StoreRestoreError`, the exit codes, and
  what happens to the keys.
- What the user is told after a restore: the points of "What an older store means" in `src/store/SPEC.md` § Restore, and the order of the next steps.
- The amendments of BC1 and § Imports and disk for the new export and for the use of `restoreStoreBackup`, and the same in `CLAUDE.md`.

Not in this task:
- The entry file, the script, how the command is started and the check by hand (T122). Until then nothing starts the function.
- Any change to the file format, or to the behaviour of `src/store`, `src/config`, `src/secret-refs` or `runBackupCommand`.
- Replacing, moving or deleting a store that exists, and creating the directory of the store.
- Correcting the content of a restored store, restoring a part of it, and only checking a backup.
- Service and timer files, and the install guide.

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/backup-command/SPEC.md` § Acceptance criteria, "Restore command (T121)".

- [ ] BR1 (amends BC1) Exports, imports, the two values from `src/store`, no use of `openStore`, no new dependency; which approved tests change.
- [ ] BR2 Every list of arguments but one good name is refused with 1 and never repeated, before the config is read.
- [ ] BR3 No config, a config that is not valid, one without `backup`, and a backup directory in the repository are refused with 1.
- [ ] BR4 Each refusal for the secrets gives 1 with its message; the first cause is reported.
- [ ] BR5 A backup of `runBackupCommand` is restored with 0 and the fixed lines, as one new file with the same data; the backups are unchanged.
- [ ] BR6 The named backup comes back, also when it is not the newest; an older version is not migrated.
- [ ] BR7 The fixed line for every kind of `StoreRestoreError`.
- [ ] BR8 Real causes of those errors give 2 and their line, with both directories unchanged.
- [ ] BR9 `restoreStoreBackup` is called once with exactly the stated arguments, and not after a refusal.
- [ ] BR10 Both keys are zeros once `restoreStoreBackup` has returned its promise, and after each failure before that.
- [ ] BR11 Never rejects, also when the outputs, the input or the call throw; no line holds a marker, the name of a backup or a key.
- [ ] BR12 The examples E16 to E25 and a property test for each invariant of the restore.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, done; waits for the spec gate.
- **Done:** § Restore command in `src/backup-command/SPEC.md` (BR1 to BR12, invariants, examples E16 to E25), the amendments of BC1, § Purpose,
  § Imports and disk, § Config options and § Out of scope there, and the rules of the restore in `CLAUDE.md`. Commit: `T121: hand-off spec`.
- **Next step:** the spec gate, then the tests phase: tests for BR1 to BR12, with the three changes in the approved test of BC1 that BR1 names.
- **Failing checks:** none (`pnpm check:fast`: types pass, and no test is affected; `pnpm public:check` passes). The full `pnpm check` was not run.
- **Files changed:** `src/backup-command/SPEC.md`, `src/backup-command/CLAUDE.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- "Another command restores it, with a test that restores a synthetic store" is part of the goal. [V] (read in `docs/ROADMAP.md`, G7)
- The restore belongs to this module and gets a section of its own in its SPEC. [V] (read in `src/backup-command/SPEC.md` § Purpose and § Out of
  scope)
- No spec-only task first, because the module has an approved SPEC. The entry file is a task of its own (T122), as for the other commands, so that
  each stays within 12 criteria. [U]
- The risk is security: the command handles two keys and private data. [U]

Proposed answers for the spec phase:
- The command takes exactly one argument: the name of a file in `backup.dir`, of the form that `src/store/SPEC.md` § Backup gives to backups. A
  path, another name, no argument and more than one argument are refused, and an argument is never repeated in a message, because it could be a
  pasted secret. A backup that was kept in another place is first copied to `backup.dir` by the user of the app. [U]
- The command never chooses a file itself, for example the newest: the user of the app decides which state comes back. [U]
- The store is made at the path of `store.path_ref`, only where nothing exists. For an existing store or journal, the message says that the user of
  the app moves it away first. [U]
- The steps before the call are those of the backup command where they fit: config, no section `backup`, directory in the repository, secrets. [U]
- Exit codes: 0 when a store was restored; 1 when the command was refused before `restoreStoreBackup` was called, or ended by an exception; 2 when
  `restoreStoreBackup` gave an error. [U]
- After a restore, fixed lines name what an older store does not know, and the next steps in this order: look at the consents, import, run the check
  command, and only then push. [U] (recommended in `src/store/SPEC.md` § Open questions, T116)
- The size limit is the same `MAX_STORE_BYTES`, so that every backup of the backup command is accepted. [V] (read in `src/backup-command/SPEC.md` § Out
  of scope)
- Both keys are overwritten with zeros as soon as `restoreStoreBackup` has returned its promise, which § Restore allows, and after every failure
  before that. [V] (read in `src/store/SPEC.md` § Restore, Arguments)
- `src/backup-command/start.ts` stays the only file of the module that imports `src/secret-refs`, so SR1 needs no change. [U]
- The function never calls `openStore`: a store of an older version is migrated by the next command that opens it. [U]
- The section says in a line that the entry file is built by T122, and § Out of scope no longer names the restore as work without a task. [U]

Decided in the spec phase, without an interview:
- Every proposed answer above is used, with the refinements that follow. 12 criteria, so the task is not split. [U]
- The function is `runRestoreCommand` with a type of its own, `RestoreCommandIo`, without a clock: a restore needs no time. [U]
- The digits in the name are not checked for being a real time: a file with that name exists or not. [U]
- The line for a restored store gives only its size and not the name of the backup, so that the rule about arguments has no exception. [U]
- The lines after a restore go to stdout, so that stderr stays empty with exit code 0. They are fixed: the command does not look into the store. [U]
- The first next step is `pnpm finance:consent status --check` and not `status` alone. After a renewal that the backup does not know, the store
  holds a session that has ended with an end date still to come, which `status` alone calls usable. [V] (read in `src/consent-command/SPEC.md`
  § Give and renew and § Status)
- Lines on stderr start with `finance restore: `, so that a log tells the two commands apart. [U]
- The line about imports says that a bank may not give days that far back. How far each bank goes is unknown [?]; the text needs no fact, so
  `data/facts.json` gets no new entry. [U]
- `src/store/SPEC.md` stays as it is: its references to § Out of scope of this module still lead to this task. [V] (read there)
