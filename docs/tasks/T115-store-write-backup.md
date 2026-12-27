---
id: T115
title: "Store: write an encrypted backup"
module: store
type: feature
risk: security
spec: src/store/SPEC.md#backup
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G7
---
## Goal
The store module can write one encrypted copy of the whole store file to a directory that the caller names. The copy is consistent, also when
another command uses the store at that moment, and it is sealed with a backup key of its own, apart from the store key. The spec phase first
writes a new section, § Backup, in `src/store/SPEC.md`, with the format of the file and the rules for writing it. The section answers the open
question "Backup format and key handling" there, and ADR 0011 left backups for later. It builds on § Encryption and § Schema, and on the way § Access
link file writes a file.

Not in this task:
- Reading or restoring a backup (T116).
- The config fields for the directory and the key (T117), the command that calls this function, and its script.
- Deleting or replacing old backups, copying them to another place, and a schedule.
- Backing up the config, the secrets, the baseline file or the withholding tables.
- A change to the schema, to the other repositories or to what the store holds; key rotation.

## Acceptance criteria (copied from the approved SPEC section)
BU1 to BU12 of `src/store/SPEC.md` § Acceptance criteria, Backup (T115), word for word. The examples U1 to U12 and the meaning of "opens in the
test" and "unchanged" are in that file.

- [ ] BU1 `src/store/index.ts` exports `writeStoreBackup` and the types `StoreBackupOptions`, `StoreBackup` and `StoreBackupError`, with the
      signatures of §Backup. `Store` has the same fields as before, and S3 still holds: no new dependency and no new import from another module.
- [ ] BU2 For a store with data in every repository and `now` of example U1, the call gives `ok` with the file name of U1 and the size of the file.
      `backupDir` then holds exactly that one new file, with mode `0o600` (POSIX only), also when it held other files before; those and the mode of
      the directory are unchanged. The directory of the store is unchanged, and so is the modification time of the store file.
- [ ] BU3 The backup of BU2 opens in the test. The result is a database with the `user_version`, the tables and the rows of the store, every
      column and blob included, and the file is 44 bytes larger than it. Written by the test to a new path, it opens with `openStore` and the
      store key, and every repository reads the same as the original. Two backups of one unchanged store have different nonces and ciphertexts.
- [ ] BU4 No backup file contains, as UTF-8, a distinctive marker used as an account id, a bank id, a scenario id or in a document, nor the bytes
      of either key. The opened database contains no marker of a document. The file does not open in the test with the store key, with a
      flipped byte in the header, the nonce, the ciphertext or the tag, or without its last byte.
- [ ] BU5 The call rejects with `RangeError`, and both directories are unchanged, for: a relative `storePath` or `backupDir`, and one with a
      `..` segment; a `storeKey` or `backupKey` of 31 or 33 bytes, or that is not a `Uint8Array`; a `now` that is an invalid `Date`, not a
      `Date`, one millisecond before 1970 or the first one of the year 10000; `busyTimeoutMs` −1, 1.5 or 2147483648; `maxStoreBytes` 0, −1, 1.5 or
      1073741825. The message names the argument, with two wrong ones the first in the order of "Arguments", and holds no marker from a value.
      The first and the last millisecond of the allowed years, `busyTimeoutMs` 0 and 2147483647 and `maxStoreBytes` 1073741824 are accepted.
- [ ] BU6 When the test overwrites both key buffers and sets `now` to another time right after the call, before it awaits the promise, the result
      and the file are those of the original values. The call itself changes neither buffer. Two keys with the same bytes, in one array or in two,
      give `same-key`, also when neither directory exists.
- [ ] BU7 Each of these gives the stated error, with both directories unchanged and no file created: nothing at `storePath`, a missing parent
      directory, or a symbolic link without a target: `store-missing`. A directory, a named pipe (without waiting; POSIX only) or a file of
      synthetic text at `storePath`: `store-unreadable`. An empty file, a database with `user_version` 0 with and without a table, one with
      `user_version` 1 without `store_meta`, and a store without its `key-check` row: `not-a-store`. Another store key: `wrong-key`. A store in which
      the test has overwritten the root page of the table `scenarios` with zeros: `damaged`. A store of N bytes with `maxStoreBytes` N − 1:
      `store-too-large`, while N gives `ok`.
- [ ] BU8 Stores of version 1, 2, 3 and 4 made by the test, each holding what its version can hold, give `ok`; the opened copy has the same
      version, tables and rows, and the store file is byte-identical to before. A store with `user_version` 6 gives
      `{ kind: "schema-too-new", found: 6, supported: 5 }` with the right and with another store key, and no file.
- [ ] BU9 With a store that is open in the same process, the call gives `ok`, and that store can read and write afterwards. While a raw connection
      has an open transaction with an insert that is not committed, the call gives `ok`, and the copy does not hold the row. While one holds
      `BEGIN EXCLUSIVE`, a call with `busyTimeoutMs` 0 gives `store-unreadable`, and after its release `ok`. While another process or thread commits
      one transaction after the other, each of which gives two rows the same new revision, ten calls in a row, each with another `now`, give
      `ok`, and in every copy the two revisions are equal and the integrity check gives `ok`. When the test has copied a store together with the
      journal of a transaction that had written pages but was not committed, a call for the copy gives `store-unreadable`, and both files are
      byte-identical to before.
- [ ] BU10 A missing `backupDir`, a regular file there and a symbolic link without a target give `directory-missing`, and nothing is created. A
      symbolic link to a directory works. A directory without write permission gives `write-failed` (POSIX only; skipped as root). With a file, a
      directory or a symbolic link without a target at the final name, or a file at the temporary name of step 7, the result is `already-exists` and
      `backupDir` is unchanged. Of two calls with the same `now`, started without waiting for the first, exactly one gives `ok` and the other
      `already-exists`, and the one file opens in the test.
- [ ] BU11 Every result above that is not `ok` has exactly the fields of `StoreBackupError`, and neither its JSON nor the message of a thrown error
      holds a marker from a path, an id or a document, or a key as hex, base64 or a list of numbers. No call writes to `console`.
- [ ] BU12 Every Backup example below passes as a test; every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement: done, repaired after round 1 of the merge gate. A page in use that cannot be read now gives `store-unreadable`
  and never `ok`; the reason, the proof and the follow-up are at the end of "Decisions and assumptions".
- **Done:** `writeStoreBackup`. Commits: `T115: shared checks and sealing for the backup`, `T115: write an encrypted backup of the store`,
  `T115: refuse a backup when a page of the store cannot be read`.
- **Not tested automatically:** the read error itself. It was tried by hand on SQLite's own calls, not through `writeStoreBackup`; the approved
  tests are frozen in this phase, so a test is part of the follow-up task.
- **From the tests phase:** interface stubs in `src/store/index.ts` (`writeStoreBackup`, not implemented) and `src/store/types.ts` (the three types), and the tests:
  - `src/store/backup.exports.test.ts`: BU1. The import rules and dependencies of S3 are checked by the existing `tables.boundaries.test.ts` and
    `scenarios.exports.test.ts`, which read every source file of the module, new ones included.
  - `src/store/backup.test.ts`: BU2, BU3, BU4, BU8 (versions 1 to 4) and BU12 (examples U1 to U12 in order).
  - `src/store/backup.arguments.test.ts`: BU5 and BU6.
  - `src/store/backup.errors.test.ts`: BU7, BU8 (schema-too-new), BU10, and the order of the steps in § Backup.
  - `src/store/backup.concurrent.test.ts`: BU9, with a child process for the writer and for the locks between processes.
  - `src/store/backup.properties.test.ts`: the four properties under "Backup (property tests, T115)".
  - `tests/helpers/store-backup.ts`: opens a backup by the file format of the SPEC, compares directories, and checks BU11 for every error and message.
    BU11's rule about `console` is checked in every test by the guards of `tests/helpers/scenarios.ts`.
- **Proof:** 87 tests in 6 files pass with the throwaway implementation. Shown to fail: 84 on the stubs, 1 on 19 deliberate faults, 2 by the type
  check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the review and the security pass of the branch, for the repair in `src/store/backup.ts`.
- **Failing checks:** (run again after the repair, same result) `src/store` is green (1044 tests, BU9 included). Each part of `pnpm check` was run on its own and passes, except two that fail
  only in the AI sandbox: 9 tests of B11 and B14 in `src/actual-sync` (12760 others pass), and `format:check`, whose one error is an unreadable
  placeholder file (`.mcp.json`) that is not in the repository; the formatter passes on `src`, `tests` and `docs`. `pnpm check` as one command was
  not run, because it stops at that error.
- **Files changed:** `src/store/backup.ts` (new), `src/store/args.ts`, `src/store/seal.ts`, `src/store/open.ts`, `src/store/index.ts`,
  `docs/STATUS.md` and this file; the repair changed only `src/store/backup.ts` and these two documents. No test, helper, SPEC or `package.json` changed in this phase.

## Decisions and assumptions (with labels)
- The backup key is a secret file of its own, apart from the store key. [V] (read in `docs/ROADMAP.md`, G7)
- The function belongs to `src/store`, the only module that writes to disk. It gets the paths, the keys and the time as arguments and reads no
  config, secret or clock itself. [V] (read in `src/store/CLAUDE.md`)
- The whole copy is sealed, although the documents in it are sealed already: ids, days, revisions and row counts are plain text in the store file. [V]
  (read in ADR 0011)
- So a restored store still needs the store key, and the backup key alone opens no document. The file holds neither key, and the SPEC says that the
  user of the app must keep both. [U]

Proposed for the spec phase:
- Encryption: AES-256-GCM of `node:crypto` with a subkey of the backup key, as in § Encryption. A format version at the start is part of the
  associated data. No new dependency. [U]
- The consistent copy: `DatabaseSync` in the pinned Node.js version has `serialize()`, and `node:sqlite` has `backup()` [V] (names seen in
  Node 26.13.1, 2026-12-27). `serialize()` is preferred, because no unsealed copy then reaches the disk [U]. Whether it gives a consistent copy beside
  another connection that writes is not tried [?].
- `openStore` makes an empty store when there is none, and migrates an older one. A backup must do neither: a missing store file is an error and
  leaves nothing behind, and an older store is copied as it is. The key check runs first, so a wrong store key gives an error and no backup. [U]
- The file gets a name from the given time (UTC), mode `0o600`, and appears under its final name only when it is complete and flushed. A file that
  exists is never replaced. [U]
- The backup directory is not created: when a disk is not mounted, the backup would otherwise land in the wrong place without an error. [U]
- A size limit for the copy, as an argument or a technical constant, because it is held in memory. [U]
- When the backup key and the store key are the same bytes, the call is refused, since the two are meant to be apart. [U]
- Errors have a fixed kind and hold no path, key or library message. [V] (the rule of `src/store/CLAUDE.md`)
- A new ADR for the format, if the spec phase finds that this is a lasting decision that ADR 0011 does not cover. ADR 0011 keeps its status and
  decision. [U]
- The risk is security: private data, a new key and a new file. [U]

Decided in the spec phase, which was unattended, so without an interview:
- The proposals above are taken over, with one change: the schema version and the size are checked before the store key, so that a store of a newer
  build is named as such, as `openStore` does. [U]
- The format is lasting and not covered by ADR 0011, so it has an ADR of its own, ADR 0022 (proposed). ADR 0011 is not changed. [U]
- `serialize()` was tried with a database in memory only (2026-12-28) [V], because this role writes no scratch files. The SPEC asks for the result
  (one state of the store) and only recommends the way. BU9 tests it beside a writer; it is expected to pass [L].
- The copy is checked with SQLite's integrity check before it is sealed, so a damaged store gives an error and not a backup that cannot be used.
  Earlier backups stay. [U]
- The store is opened read-only. After a command was killed in the middle of a write, a backup fails until `openStore` has repaired the store.
  That is better than a backup call that changes the store. [U]
- Equal keys give a result (`same-key`) and not an exception, because the cause is the setup of the user of the app and not the code. [U]
- The temporary file has a fixed name per second, not a random one. So two calls at the same time cannot both write, and no hard link is needed,
  which some file systems for external disks do not have [L].
- The name has whole seconds, and a second backup in the same second is refused. [U]
- The size limit is an argument with an upper bound of 1 GiB, a named technical constant. [U]
- No limit, rate, config option or public fact is new, so `data/facts.json` does not change. [V] (read 2026-12-28)
- The backup key is one more file in the secrets directory (ADR 0012), named by the config of T117, so nothing changes in how keys are stored. [V]
  (read in ADR 0012)
- No approved test or helper names a rule that this changes: the tests of the exports of `src/store` accept further names, and `Store` keeps its
  fields. Searched in `src` and `tests` for the store's index, its export tests and its import rules. [L]
- 12 criteria, so the task is not split. Restoring and the config are tasks of their own already (T116, T117). [U]

Decided in the tests phase:
- Some rules of § Backup that no criterion names are tested too, because they protect the store or fix a result: the order of the steps, `ENOTDIR`
  in steps 2 and 3, a wait for a lock that ends within `busyTimeoutMs`, a lock of this process that is still held after the call (the store
  file is opened through SQLite only), and a document that does not open and is copied without an error. [U]
- A message of a `RangeError` names one argument and none of the other six ("the message names the argument only"). [U]
- No fixture file is needed: the stores are made in the tests, and their documents carry `"_synthetic": true`, except the arbitrary JSON of the
  property test and raw bytes that no one opens, which have no place for it. [U]

Decided in the plan phase:
- `serialize()` inside a read transaction, and `deserialize()` with the integrity check, were tried with databases in memory (2026-12-28): the
  bytes stay the same, and a copy with a zeroed page throws [V]. Beside a writing process it is still only likely; BU9 decides [L].
- The key check that `openStore` has inline moves to `src/store/seal.ts`, so that both functions use one rule. Its behaviour does not change. [U]
- The function uses synchronous file calls, as the access-link file does, because its caller is a command that does nothing else. [U]
- An error while sealing, for example too little memory, gives `write-failed`, so that no library message leaves the function. [U]

Decided in the implement phase:
- `serialize()` inside the read transaction gives one state of the store beside a process that writes: the test of BU9 passes [V] (local run,
  2026-12-28).

Decided in the repair after round 1 of the merge gate:
- The fault was real: with only the last page of a long document unreadable, `serialize()` gave zeros for it, and the check of the copy did not
  name the page. [V] (local run, 2026-12-28: a synthetic temporary database of SQLite itself, whose file descriptor was closed under it)
- Deviation from the plan: `PRAGMA integrity_check` also runs on the store itself, in the read transaction and before `serialize()`, with a page
  cache larger than the store. It names a page that it cannot read, which gives `store-unreadable`; any other fault gives `damaged`. After a
  clean check, `serialize()` took every page in use from the cache, also when no read of the file worked any more; with a small cache it lost
  pages. So the cache size is part of the repair. [V] (same run) The check of the copy (step 6) stays.
- An unreadable page is recognised by two texts of SQLite's report. If a later version words them differently, the result is `damaged`, so
  there is still no backup. [U: decision]
- Cost: the check runs twice, and the cache holds the store once more during the copy, up to `maxStoreBytes`. The cache is freed before the
  check of the copy. [L]
- Accepted difference from § Backup, step 4: an unused (free) page that cannot be read is still copied as zeros and gives `ok`. SQLite reports no error
  for it [V] (same run). It holds no current row or document, only remains of replaced or deleted ones, so a restored store lacks nothing. [L]
- Follow-up task: "Store: unreadable pages in the SPEC of the backup". § Backup, steps 4 and 6, and the line on zeros under the open questions of
  `src/store/SPEC.md` should describe the check of the store itself and the exception for free pages. The same task adds an automated test with a
  read error in the last page of a document; the implement phase may write neither the SPEC nor tests. [U]
