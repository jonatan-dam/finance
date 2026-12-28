---
id: T116
title: "Store: restore an encrypted backup"
module: store
type: feature
risk: security
spec: src/store/SPEC.md#restore
allow_deps: false
depends_on: [T115]
paths: []
created: 2026-12-27
source: roadmap G7
---
## Goal
The store module can turn a backup file of T115 into a store file again, at a path where no store exists. It checks the whole backup before
anything appears at that path, so a wrong key, a changed file or a cut-off file leaves nothing behind. The spec phase first writes a new section,
§ Restore, in `src/store/SPEC.md`; it builds on the file format of § Backup (T115) and on the rules of § Scenarios for opening a store. A test
fills a synthetic store, backs it up, restores it to another path and reads the same data from every repository, as roadmap G7 asks.

Not in this task:
- Replacing, moving or deleting a store that exists: the call is refused, and the user of the app moves the old file away by hand.
- The command that calls this function, its messages and its script; choosing a backup file, for example the newest.
- Restoring single accounts, banks or scenarios, and merging a backup with a store.
- A change to the file format or to the writing of a backup.
- A change to the schema or the migrations.

## Acceptance criteria (copied from the approved SPEC section)
RS1 to RS12 of `src/store/SPEC.md` § Acceptance criteria, Restore (T116), word for word. The examples RE1 to RE17 and the meaning of "sealed by the
test", "unchanged" and "nothing restored" are in that file.

- [ ] RS1 `src/store/index.ts` exports `restoreStoreBackup` and the types `StoreRestoreOptions`, `StoreRestore` and `StoreRestoreError`, with the
      signatures of §Restore. `Store` has the same fields as before, and S3 still holds: no new dependency and no new import from another module.
- [ ] RS2 For a backup that `writeStoreBackup` made of a store with data in every repository, the call gives `ok` with the size of the new file. The
      file is byte-identical to the database in the backup and has mode `0o600` (POSIX only). The directory of `storePath` holds exactly that one
      new file, also when it held other files before; those, the mode of the directory and the directory of the backup are unchanged.
- [ ] RS3 The store of RS2 opens with `openStore` and the store key, every repository reads the same as the original, and a new scenario can be
      saved in it and read again after closing and reopening. The original store file stays byte-identical all the while.
- [ ] RS4 Backups of stores of version 1, 2, 3 and 4, each holding what its version can hold, give `ok`, and the new file has the same version,
      tables and rows. `openStore` then gives version 5 with the same scenarios. A database with `user_version` 6, sealed by the test, gives
      `{ kind: "schema-too-new", found: 6, supported: 5 }` with the right and with another store key, and nothing restored.
- [ ] RS5 The call rejects with `RangeError`, and nothing is restored, for: a relative `backupPath` or `storePath`, and one with a `..` segment; a
      `backupKey` or `storeKey` of 31 or 33 bytes, or that is not a `Uint8Array`; `maxStoreBytes` 0, −1, 1.5 or 1073741825. The message names the
      argument, with two wrong ones the first in the order of "Arguments", and holds no marker from a value. `maxStoreBytes` 1073741824 is accepted.
- [ ] RS6 When the test overwrites both key buffers right after the call, before it awaits the promise, the result and the file are those of the
      original values. The call itself changes neither buffer. Two keys with the same bytes, in one array or in two, give `same-key`, also when
      neither path exists.
- [ ] RS7 Each of these gives the stated error, with nothing restored. A missing directory of `storePath`, a regular file there, and a symbolic link
      without a target there: `directory-missing`. At `storePath` a store, an empty file, a directory, a named pipe (without waiting; POSIX only) or a
      symbolic link with or without a target: `already-exists`. Nothing at `storePath`, but an empty file at that path followed by `-journal`,
      `-wal` or `-shm`: `journal-exists`. A directory without write permission: `write-failed` (POSIX only; skipped as root). A symbolic link to a
      directory as the directory of `storePath` works.
- [ ] RS8 Each of these gives the stated error, with nothing restored. Nothing at `backupPath`, or a missing parent directory: `backup-missing`. A
      directory, a named pipe (without waiting; POSIX only), a symbolic link to a good backup, or a file without read permission (POSIX only;
      skipped as root): `backup-unreadable`. A backup of a store of N bytes with `maxStoreBytes` N − 1: `backup-too-large`, while N gives `ok`.
- [ ] RS9 Each of these files gives the stated error, with nothing restored. An empty file, the first 15 bytes of a backup, synthetic text of 100
      bytes, a store file that is not sealed, and a backup with another byte in the first 15 or with 0 as its format version: `not-a-backup`. A
      backup with the format version 2: `{ kind: "format-too-new", found: 2, supported: 1 }`. The first 16 and the first 43 bytes of a backup, one
      without its last byte or with one byte more, one with a flipped byte in the nonce, the ciphertext or the tag, and a good one with another
      backup key: `backup-not-opened`.
- [ ] RS10 Each of these contents, sealed by the test, gives the stated error, with nothing restored. No bytes, synthetic text, a database with
      `user_version` 0 with and without a table, one with `user_version` 1 without `store_meta`, and a store without its `key-check` row:
      `not-a-store`. A store in which the root page of the table `scenarios` is overwritten with zeros: `damaged`. A good backup with another store
      key gives `wrong-store-key`.
- [ ] RS11 Of two calls with one `storePath` and the backups of two different stores, started without waiting for the first, exactly one gives `ok`
      and the other `already-exists`, and the file is the store of the one that gave `ok`. In each of 20 rounds, each with a new `storePath`,
      another process tries to create a synthetic file with flag `wx` at that path while the call runs: exactly one of the two succeeds, the
      file has the content of that one, and no temporary file is left.
- [ ] RS12 Every result above that is not `ok` has exactly the fields of `StoreRestoreError`, and neither its JSON nor the message of a thrown error
      holds a marker from a path, an id or a document, or a key as hex, base64 or a list of numbers. No call writes to `console`. Every Restore
      example below passes as a test; every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done: all 6 steps of `docs/tasks/T116-plan.md`.
- **Done:** `T116: share the file and database helpers of the backup and the baseline` (step 1), `T116: read side of the backup file format`
  (step 2), `T116: restore a store from an encrypted backup` (steps 3 to 5). All 1155 tests of `src/store` pass, the 96 new ones included. No test,
  helper, fixture, SPEC, ADR or `package.json` was changed.
- From the tests phase, for the merge gate:
- Proof: 96 tests in 6 files pass with the throwaway implementation. Shown to fail: 93 on the stubs, 1 on 28 deliberate faults, 2 by the type check
  only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- Tests phase: the stub of `restoreStoreBackup` with its three types, one helper and six test files (two commits `T116: hand-off tests`). The second
  session added three tests: the hard link of step 9, and a store with `user_version` 0 and −1 that has its key check (step 7.1).
  - `src/store/restore.exports.test.ts`: RS1.
  - `src/store/restore.test.ts`: RS2, RS3, RS4 (older versions), and the examples RE1 to RE17 (RS12).
  - `src/store/restore.arguments.test.ts`: RS5, RS6.
  - `src/store/restore.errors.test.ts`: RS4 (a newer version), RS7, RS8, RS9, RS10, and the order of the steps.
  - `src/store/restore.concurrent.test.ts`: RS11, with the name and the mode of the temporary file (step 8) and the hard link (step 9; Linux only).
  - `src/store/restore.properties.test.ts`: the three Restore invariants.
  - RS12 (exact fields, no marker or key, no `console`) is checked in every file, through `tests/helpers/store-restore.ts` and `installGuards`.
- **Next step:** the review and the security pass, then the merge gate.
- **Failing checks:** `pnpm test`: 9 of 12880 tests fail, B11 and B14 of `src/actual-sync`, as at plan time; they fail in the AI sandbox only. The
  parts of `pnpm check` were run separately, because it would stop there; every other part passes.
- **Files changed:** `src/store/restore.ts`, `src/store/files.ts`, `src/store/database.ts` (new); `src/store/backup.ts`, `src/store/baseline.ts`,
  `src/store/seal.ts`, `src/store/args.ts`, `src/store/index.ts`; `docs/STATUS.md` and this file.

## Decisions and assumptions (with labels)
- "Another command restores it, with a test that restores a synthetic store" is part of the goal. The test of the function belongs here; the command
  gets a task of its own in a module of its own. [V] (read in `docs/ROADMAP.md`, G7)
- Rewriting stored data is reserved for the owner, so a restore never writes over a store. [V] (read in ADR 0021)

Proposed for the spec phase:
- The path is refused when a file of any kind is there, and also when a journal file that SQLite would use for that path is there: SQLite could
  apply an old journal to the restored file [L]. Nothing is removed in either case. [U]
- The restored file is written with mode `0o600` under a temporary name in the same directory, flushed, and put in place without replacing a file that
  appeared meanwhile. Any error removes the temporary file. [U]
- Before the file gets its final name, the call checks that the content is a SQLite database whose own integrity check passes, that the key
  check opens with the given store key, and that the schema version is not above the supported one. [U]
- An older schema version is restored as it is. The next `openStore` migrates it, as it does with any older store. [L]
- The backup file is read with the rules that § Scenarios has for the baseline file: no symbolic link as the last part of the path, a regular file
  only, a size limit, and no wait for a named pipe. The file is never changed. [U]
- Errors tell apart what the user of the app can act on: no such file, not a backup or a newer format, a backup that does not open (wrong backup key or
  changed content, which AES-GCM cannot tell apart [L]), a wrong store key, and a path that is taken. No error holds a path or a key. [U]
- A restored store is older than what the bank and Actual Budget have. The spec phase names in § Open questions what that means for the import
  state, the pushed lists, the consents and the sent alerts, so that the command and the guide can warn about it. This task changes none of it. [U]
- The risk is security: private data and two keys. [U]

Decided in the spec phase, which was unattended, so without an interview:
- The proposals above are taken over. What an older store means is a list in § Restore, and § Open questions points to it. [U]
- The directory of the store is not created, unlike in `openStore`: a disk that is not mounted would otherwise get the store in the wrong place,
  and an error leaves nothing behind. On a new machine the user of the app makes the directory first. [U]
- The file gets its name by a hard link and not by a rename. A rename replaces a file that appeared meanwhile, and stored data must not be replaced.
  § Backup avoids links because of external disks [L]; the store is on the machine's own disk. Without hard links the call fails safely. [U]
- The temporary name is random, not fixed as in § Backup: the link already decides between two calls, and what a killed call left behind does not
  stop the next restore. [U]
- `-wal` and `-shm` count as journals too, although the app never uses that mode of SQLite: another program may have. They have an error of their own
  (`journal-exists`), because the user of the app must then move another file than the store. [U]
- Equal keys give `same-key`, as in § Backup. A wrong store key is `wrong-store-key` and not `wrong-key`, because this call has two keys. [U]
- The format version is read before the tag is checked, so that a newer format is named as such. Nothing else is used before that check. [U]
- The schema version is checked before the store key, as `openStore` and § Backup do. [V] (read in `src/store/SPEC.md`)
- A symbolic link as the backup file itself is refused, as for the baseline file; one in the directories above it is followed. [U]
- The result holds only the size. The command can open the store when it wants to show more. [U]
- What SQLite does with an empty input, text and a zeroed page was tried with databases in memory only (2026-12-28) [V]. Hard links were not tried in
  this phase [L]; RS2 and RS11 test them.
- No ADR: the format and the two keys are in ADR 0022, and nothing here changes it. No limit, rate, config option or public fact is new, so
  `data/facts.json` does not change. [V] (read 2026-12-28)
- No approved test or helper becomes wrong: the export tests of `src/store` accept further names, `Store` keeps its fields, and the list of
  forbidden file calls in `tests/helpers/boundaries.ts` is not used for `src/store`. Searched in `src/store` and `tests/helpers` for the export
  tests, `boundaries.js` and `linkSync`. [V] (read 2026-12-28)
- 12 criteria, so the task is not split. The command is a follow-up task already. [U]

Decided in the tests phase:
- The hard link of step 9 is tested by the order in which names appear and disappear in the directory. A race cannot show the difference from a look
  at the path followed by a rename, because the time in between is too short. The test runs on Linux only: other systems may report such events
  differently [L]. [U]

Decided in the plan phase:
- The restore shares the file and database helpers of the backup and the baseline, which move to two new internal files of `src/store`. A second copy
  of these rules could drift apart. The behaviour of the backup and the baseline does not change; their frozen tests check that. [U]
- Hard links were tried on Linux in a temporary directory (2026-12-28): a link to a name that is taken is refused, also when a symbolic link without a
  target has the name [V]. A file system without hard links was not tried [L].

Decided in the implement phase:
- When SQLite cannot open or close its database in memory at all, the result is `damaged`, so that no library message leaves the function. The SPEC
  does not name this case, and no test reaches it. [U]
