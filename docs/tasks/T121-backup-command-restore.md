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
- **Phase and state:** implement, done; all 5 steps of `docs/tasks/T121-plan.md`, ready for the review.
- **Done in the implement phase:** `runRestoreCommand`, its lines and `restoreErrorLine`, and the reading of the secrets that both commands share.
  Commits: `T121: the lines of the restore`, `T121: share the reading of the secrets, and the steps of the restore`, `T121: the restore function and
  its export`. No test, helper, fixture, SPEC, `main.ts` or `package.json` changed in this phase (`git diff`).
- **Done in the tests phase:** the stub of `runRestoreCommand`, the type `RestoreCommandIo`, and the tests below. Commit: `T121: hand-off tests`. In
  `src/backup-command/`:
  - `backup-command.exports.test.ts` (approved, changed): BR1, only the two lists of exports and the list of values from `src/store`, with their
    titles.
  - `restore.exports.test.ts`: BR1, the signatures.
  - `restore.refusals.test.ts`: BR2, BR3 and BR4, with every pair of causes in the order of the SPEC.
  - `restore.run.test.ts`: BR5 and BR6.
  - `restore.output.test.ts`: BR7, `restoreErrorLine`.
  - `restore.errors.test.ts`: BR8, and BR11 (outputs or input that throw, the `backup.dir` with backslashes).
  - `restore.wiring.test.ts`: BR9 and BR10, BR11 (a call that throws or rejects), and BR7 in a whole command.
  - `restore.examples.test.ts`: BR12, E16 to E25.
  - `restore.properties.test.ts`: BR12, the invariants of the restore.
  - `tests/helpers/restore-command.ts` (new helper): checks after nearly every command that the lines fit the code, that nothing but the new store
    has changed, and that no line holds a marker, a key, a path or the name of a backup (BR5, BR8, BR11).
- **Changed outside the list of BR1:** one pattern in the shared helper `tests/helpers/boundaries.ts`. It read a text that ends in
  `finance:import`, followed by another text, as an import statement, so the approved import test of BC1 could refuse a line that § Output of a
  restore requires. The pattern now skips the word directly after a colon, where no import statement can stand. No approved test file changed for it.
- **Not a test:** that `package.json` and `main.ts` do not change (BR1). No change in `src/` can make a test of `package.json` fail; the approved
  tests of BE1 to BE12 cover `main.ts`. The review of the merge looks at both.
- Proof: 159 tests in 9 files pass with the throwaway implementation. Shown to fail: 147 on the stubs, 2 on 12 deliberate faults, 1 by the type
  check only. Not checked (names that existed before): 9. Slow (over 1 s): none.
- **Next step:** the code review and the security review of the branch, then the merge gate.
- **Failing checks:** none from this task. The parts of `pnpm check` were run separately, because in the AI sandbox the chain stops at the format
  check. All 505 tests of `src/backup-command` and `src/secret-refs` pass. Types, lint, `test:tools`, `test:golden`, `fixtures:check`,
  `secrets:scan` and `public:check` pass. Two parts fail in the AI sandbox:
  - `pnpm test` (in two shards): 9 of 13333 tests fail, the known ones of B11 and B14 in `src/actual-sync` (`docs/STATUS.md`), which this branch does
    not touch.
  - `pnpm format:check`: only for `.mcp.json`, an unreadable placeholder of the sandbox that is not in the repository. `biome ci` passes on `src`,
    `docs`, `tests`, `config`, `data` and `package.json`.
- **Files changed in the implement phase:** `src/backup-command/command.ts`, `index.ts`, `limits.ts`, `output.ts` and `start.ts` there,
  `docs/STATUS.md`, this file.
- **Files changed in the plan phase:** `docs/tasks/T121-plan.md`, `docs/STATUS.md`, this file.
- **Files changed in the tests phase:** the files above, `src/backup-command/index.ts`, `src/backup-command/types.ts`, `docs/STATUS.md`, this file.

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

Decided in the tests phase, without an interview:
- The wrong pattern in `tests/helpers/boundaries.ts` is repaired, although BR1 names only three changes in approved tests. The rule of BC1 stays
  the same, and otherwise the implementation would have to be written around a fault of the test. [U]

Decided in the plan phase, without an interview:
- Both commands share one internal function that reads the secrets and overwrites the keys, instead of a second copy of that code. The behaviour of
  `runBackupCommand` does not change, and its approved tests check that. [U]

Decided in the implement phase, without an interview:
- The internal constant `ERR_PREFIX` is now `BACKUP_ERR_PREFIX`, beside `RESTORE_ERR_PREFIX`. So step 1 also touched `command.ts`, which the plan
  names only for step 4. Its text does not change. [U]
- Steps 2 and 3 of the plan are one commit, because both change only the steps in `start.ts` and their use. The `run.*` tests ran once, after both
  steps, and passed. [U]
