# Plan: T116 Store: restore an encrypted backup

Source: `src/store/SPEC.md` § Restore, RS1 to RS12, the invariants under "Restore" and the examples RE1 to RE17; ADR 0022. Approved tests, frozen:
every `*.test.ts` in `src/store` and everything in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-28): `src/store` has 1140 tests, 93 fail, all in five `restore.*.test.ts` files and because of the stub
in `src/store/index.ts`. `pnpm typecheck` and `pnpm lint` pass. The three types are already in `src/store/types.ts`.

## Steps (at most 7)
1. Share what `backup.ts` and `baseline.ts` already have: new files `src/store/files.ts` and `src/store/database.ts`. Done when `pnpm typecheck`
   passes and `pnpm test src/store` shows no other failures than the 93.
   - `files.ts` gets, moved from `backup.ts` without a change in behaviour: `errorCode`, `isTaken` (`lstatSync`), `flushDirectory`, the file mode,
     and the look at a directory. That one returns `"directory-missing" | "write-failed" | null`, so that each caller makes its own error type.
   - `files.ts` gets `readRegularFile(path, maxBytes)`, moved from `baseline.ts` with `readUpTo`: the same open flags, `isFile()`, size check, read
     of at most `maxBytes + 1` bytes, and close. It gives the bytes or `"missing" | "unreadable" | "too-large"`. `baseline.ts` maps `too-large`
     to `unreadable`, as today.
   - `database.ts` gets, moved from `backup.ts`: `readKeyCheck`, `integrityFindings` and `isSound`. `backup.ts` imports them.
2. The file format, read side: `src/store/seal.ts`. Done when `pnpm typecheck` passes; the tests reach it in step 5.
   - Name the format version 1 and the 44 bytes around the database (header, nonce and tag) as technical constants; build the header from them.
   - `backupFormat(file)`: null for fewer than 16 bytes, other first 15 bytes, or version 0; otherwise the version byte.
   - `openBackup(subkey, file)`: the database, or null for fewer than 44 bytes or a tag that does not verify. `authTagLength` 16, the
     header as the associated data. The plain text leaves the function only after `final()` has not thrown. `final()` gives no bytes in GCM, so
     the output of `update` is returned without joining it, which would copy the store once more.
3. The check of the content: new file `src/store/restore.ts`, an internal function for step 7 of the SPEC. Done when `pnpm typecheck` passes.
   - No bytes: `not-a-store`. Otherwise `deserialize` into a `DatabaseSync(":memory:")`, closed in a `finally`.
   - Two separate `try` blocks. An error of `deserialize` or `readUserVersion` gives `not-a-store`; an error after that gives `damaged`.
   - Order: version below 1, version above `SUPPORTED_SCHEMA_VERSION`, `readKeyCheck` undefined, `opensKeyCheck`, integrity check.
4. The write side: `src/store/restore.ts`, an internal function for steps 8 to 10 of the SPEC. Done when `pnpm typecheck` passes.
   - `openSync(temporary, "wx", 0o600)` with 8 random bytes as hex in the name. An error here gives `write-failed` and removes nothing, because this
     call created nothing.
   - `writeFileSync(fd, database)`, `fsyncSync`, close in a `finally`. Then `linkSync(temporary, storePath)`: `EEXIST` gives `already-exists`, any
     other error `write-failed`. No look at the path before the link, and never `renameSync`.
   - After the link: remove the temporary name, then flush the directory; errors of both are ignored. Before the link: any error removes the
     temporary file, and a failure to remove it does not change the result.
5. The function and the export: `src/store/restore.ts`, `src/store/index.ts`, a comment in `src/store/args.ts`. Done when `pnpm test src/store` is
   green (1140 tests) and `pnpm check:fast` passes, except for the sandbox failures under Risks.
   - `restoreStoreBackup` is `async`, so that a wrong argument rejects. It reads each option once and checks them in the order of the SPEC with
     `checkAbsolutePath`, `checkKey` with a name, and `checkMaxStoreBytes`.
   - Before the first `await`: compare the keys with `timingSafeEqual` (`same-key`), then derive the backup subkey and the key-check subkey. Neither
     key buffer is used after that.
   - Then the directory; `isTaken(storePath)`; `isTaken` for `-journal`, `-wal` and `-shm` (an error other than `ENOENT` is `write-failed`);
     `readRegularFile(backupPath, maxStoreBytes + 44)` with the constant of step 2; `backupFormat`; `openBackup`; steps 3 and 4 above.
   - `index.ts`: `export { restoreStoreBackup } from "./restore.js"`; remove the stub, its lint comment and the two imports that only it used.
   - `args.ts`: the comment of `MAX_STORE_BYTES` also names the restore.
6. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part. Then run the later parts separately and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC, ADR or `package.json`.

## Files to touch
- `src/store/restore.ts` (new): `restoreStoreBackup`, the check of the content and the write side.
- `src/store/files.ts` (new): file helpers that the backup, the baseline and the restore share.
- `src/store/database.ts` (new): the read of the key check and the integrity check, shared by the backup and the restore.
- `src/store/backup.ts`, `src/store/baseline.ts`: import what moved; nothing else changes.
- `src/store/seal.ts`: the constants of the format, `backupFormat` and `openBackup`.
- `src/store/args.ts`: one comment.
- `src/store/index.ts`: a plain export in place of the stub.
- `docs/tasks/T116-store-restore-backup.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `types.ts` (done in the tests phase), `open.ts`, `schema.ts`, `access-link-file.ts`, the repositories, `SPEC.md` and `CLAUDE.md` of the
module (the spec phase updated both), every other module, and every test file.

## Acceptance criteria
RS1 to RS12 as in the task file.
- [ ] RS1 Exports, signatures, the fields of `Store`, S3: met by step 5, checked by `src/store/restore.exports.test.ts`,
      `tables.boundaries.test.ts`, `scenarios.exports.test.ts` and `pnpm typecheck`.
- [ ] RS2 One new file, byte-identical to the database, mode `0o600`, nothing else changed: met by steps 2, 4 and 5, checked by
      `src/store/restore.test.ts`.
- [ ] RS3 The restored store opens, reads the same and can be written: met by steps 2 to 5, checked by `src/store/restore.test.ts` and
      `restore.properties.test.ts`.
- [ ] RS4 Versions 1 to 4 are restored as they are; version 6 gives `schema-too-new`: met by step 3, checked by `src/store/restore.test.ts` and
      `restore.errors.test.ts`.
- [ ] RS5 `RangeError` for wrong arguments, in order, with no value: met by step 5, checked by `src/store/restore.arguments.test.ts`.
- [ ] RS6 Keys are read before the promise is returned and never changed; `same-key`: met by step 5, checked by
      `src/store/restore.arguments.test.ts`.
- [ ] RS7 The directory, `storePath` and the journals: met by steps 1, 4 and 5, checked by `src/store/restore.errors.test.ts`.
- [ ] RS8 The backup file that cannot be read or is too large: met by steps 1 and 5, checked by `src/store/restore.errors.test.ts`.
- [ ] RS9 `not-a-backup`, `format-too-new` and `backup-not-opened`: met by steps 2 and 5, checked by `src/store/restore.errors.test.ts` and
      `restore.properties.test.ts`.
- [ ] RS10 `not-a-store`, `damaged` and `wrong-store-key`: met by step 3, checked by `src/store/restore.errors.test.ts`.
- [ ] RS11 Two calls at once, and another process: met by step 4, checked by `src/store/restore.concurrent.test.ts`.
- [ ] RS12 Errors have only their fixed fields, nothing is logged, and the examples RE1 to RE17: met by steps 2 to 5, checked in all
      `restore.*.test.ts` by the helpers, by `src/store/restore.test.ts` and by `pnpm fixtures:check`.

## Risks
- Moving code out of `backup.ts` and `baseline.ts` could change them. Only whole functions move, and their frozen tests must stay green after step 1.
  The alternative, a second copy of the read and check rules, could drift apart in security code [U: decision].
- What SQLite does with the content [V] (tried on 2026-12-28 with synthetic databases in memory, Node.js 26.13.1): `deserialize` refuses an empty
  buffer; text gives an error at the first read; a file that lacks its last page gives an error at the first read, so `not-a-store`;
  `deserialize` and the integrity check leave the given bytes unchanged. So the bytes that were checked can be the ones that are written.
- Hard links [V] (tried on 2026-12-28 in a temporary directory on Linux): `linkSync` gives `EEXIST` for a file and for a symbolic link without a
  target. A file system without hard links gives `write-failed`, as the SPEC says; it was not tried [L].
- Content that is not sealed with the right key never reaches SQLite, because the tag is checked first. Keep that order; the reviewer checks it too.
- Memory: a few times the size of the store (SPEC). An error of an allocation must not leave the function with a library message. So the read gives
  `backup-unreadable`, and `openBackup` catches all errors [U: decision].
- The checks and the write use synchronous calls, so the event loop is blocked, which the SPEC allows. Only the read of the backup waits.
- The process may be killed between the creation of the temporary file and its removal. The left-over file stops no later restore (SPEC, § Open
  questions).
- The new functions of `node:fs` are for `src/store` only, the module that writes to disk. No new dependency, no rate, limit or tax value, no money.
- Only in the AI sandbox [V] (local run, 2026-12-28): 9 tests of B11 and B14 in `src/actual-sync` fail. Also there [L] (earlier hand-offs, not run for
  this plan): `format:check` reports empty placeholder files. Never stage those; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after steps 1 to 4, and `pnpm test src/store` after steps 1 and 5 (about 30 s). With `--` before the path, `pnpm test` ran all
  440 test files at plan time, so leave it out.
- `pnpm check:fast` after step 5 (it cannot pass earlier).
- `pnpm check` before `/end-session`.
