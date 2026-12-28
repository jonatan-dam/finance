# Plan: T115 Store: write an encrypted backup

Source: `src/store/SPEC.md` § Backup, BU1 to BU12, the invariants under "Backup" and the examples U1 to U12; ADR 0022. Approved tests, frozen:
every `*.test.ts` in `src/store` and everything in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-28): `src/store` has 1039 tests, 84 fail, all in the `backup.*.test.ts` files and because of the stub in
`src/store/index.ts`. `pnpm typecheck` and `pnpm lint` pass. The three types are already in `src/store/types.ts`.

## Steps (at most 7)
1. Shared checks: `src/store/args.ts`, `src/store/seal.ts`, `src/store/open.ts`. Done when `pnpm typecheck` passes and the tests of `src/store` show
   no other failures than the 84.
   - `args.ts`: `checkKey` gets an optional third parameter `name = "key"`, so the message for `openStore` stays the same. New `checkBackupTime(now)`
     (a `Date`, valid, UTC years 1970 to 9999) and `checkMaxStoreBytes(n)` with the named constant `MAX_STORE_BYTES` (1 GiB, technical). Each
     message is a fixed text with the name of its own argument, no other argument name and no value.
   - `seal.ts`: `opensKeyCheck(subkey, value: unknown): boolean`, the check that `open.ts` now has inline (bytes, opens, right plain text).
     `open.ts` uses it, with no change in behaviour. So the rule for `wrong-key` is written once.
   - `seal.ts`: the info `"finance-store/backup/v1"`, the 16-byte header, `deriveBackupSubkey(key)`, and `sealBackup(subkey, database)`. It
     returns the parts header, nonce, ciphertext and tag as a list, not joined, so that no further copy of the store is held in memory. The
     header is the associated data. `sealBlob` has another format and is not used for this.
2. Read side: new file `src/store/backup.ts`, an internal function that gives the bytes of the copy or an error (steps 3 to 6 of the SPEC). Done
   when `pnpm typecheck` passes; the tests reach it in step 4.
   - `statSync(storePath)`: `ENOENT` gives `store-missing`; any other error or no regular file gives `store-unreadable`. Never open the store file
     with `node:fs`.
   - `new DatabaseSync(storePath, { readOnly: true })`, `PRAGMA busy_timeout` as in `open.ts`, then `BEGIN`, so that all reads see one state.
     Close it in a `finally`, which also ends the transaction. An outer `catch` around all this gives `store-unreadable`.
   - Inside, in this order: `readUserVersion` (below 1, above `SUPPORTED_SCHEMA_VERSION`); `page_count` times `page_size` against `maxStoreBytes`;
     the table `store_meta` looked up in `sqlite_master`, so that a missing table is `not-a-store` and not an SQLite error; the `key-check` row;
     `opensKeyCheck` with `deriveSubkeys(storeKey).keyCheck`; `serialize()`.
   - After the close: `deserialize` the copy into a second `DatabaseSync(":memory:")` and run `PRAGMA integrity_check`. Anything but one row
     `ok`, or a throw, gives `damaged`; this database is closed in a `finally` too. The bytes from `serialize()` are the ones that are sealed.
3. Write side: `src/store/backup.ts`, an internal function for steps 7 to 9 of the SPEC. Done when `pnpm typecheck` passes.
   - Open the temporary file with `openSync(…, "wx", 0o600)`. `EEXIST` gives `already-exists`, any other error `write-failed`; in both cases
     nothing is removed, because this call created nothing.
   - Seal, write the parts with `writeFileSync(fd, part)` (it goes on after a short write, `writeSync` does not), `fsyncSync`, close.
   - `lstatSync` of the final name: found gives `already-exists`; `ENOENT` is free; another error gives `write-failed`. Not `existsSync`, which does
     not see a symbolic link without a target. Then `renameSync`, then flush the directory and ignore an error of that.
   - After any error from the moment the file was created, remove the temporary file. A failure to remove it does not change the result.
     Sealing is inside the same `try`, so no library message can leave the function.
4. The function and the export: `src/store/backup.ts`, `src/store/index.ts`. Done when `pnpm test -- src/store` is green (1039 tests) and
   `pnpm check:fast` passes.
   - `writeStoreBackup` is `async`, so that a wrong argument rejects, with the same lint comment as `openStore`. It reads each option once, checks
     them in the order of the SPEC, and compares the keys (`timingSafeEqual`): `same-key` before any look at the disk.
   - Then step 2 of the SPEC: `statSync(backupDir)`, with `ENOENT` or no directory giving `directory-missing` and any other error `write-failed`.
   - The name comes from `now.toISOString()`: cut to whole seconds, without `-` and `:`. The temporary name follows from it.
   - `index.ts`: `export { writeStoreBackup } from "./backup.js"`; remove the stub, its lint comment and the two imports that only it used.
5. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part. Then run the later parts separately and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC, ADR or `package.json`.

## Files to touch
- `src/store/backup.ts` (new): `writeStoreBackup`, the read side and the write side.
- `src/store/args.ts`: a name for `checkKey`, and the checks for `now` and `maxStoreBytes`.
- `src/store/seal.ts`: the shared key check, the backup subkey, the header and `sealBackup`.
- `src/store/open.ts`: uses the shared key check; nothing else.
- `src/store/index.ts`: a plain export in place of the stub.
- `docs/tasks/T115-store-write-backup.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `types.ts` (done in the tests phase), `schema.ts`, the repositories, `SPEC.md` and `CLAUDE.md` of the module (the spec phase updated
both), every other module, and every test file.

## Acceptance criteria
- [ ] BU1 Exports, signatures, the fields of `Store`, S3: met by step 4, checked by `src/store/backup.exports.test.ts`, `tables.boundaries.test.ts`,
      `scenarios.exports.test.ts` and `pnpm typecheck`.
- [ ] BU2 One new file with the right name, size and mode, and nothing else changed: met by steps 3 and 4, checked by `src/store/backup.test.ts`.
- [ ] BU3 The backup opens and is the whole store; two backups differ: met by steps 1 to 4, checked by `src/store/backup.test.ts` and
      `backup.properties.test.ts`.
- [ ] BU4 No marker and no key in the file; it opens only whole and with the backup key: met by step 1, checked by `src/store/backup.test.ts` and
      `backup.properties.test.ts`.
- [ ] BU5 `RangeError` for wrong arguments, in order, with no value: met by steps 1 and 4, checked by `src/store/backup.arguments.test.ts`.
- [ ] BU6 Arguments are read before the promise is returned; keys unchanged; `same-key`: met by step 4, checked by
      `src/store/backup.arguments.test.ts`.
- [ ] BU7 The errors of the store file, with nothing changed: met by step 2, checked by `src/store/backup.errors.test.ts`.
- [ ] BU8 Versions 1 to 4 are copied as they are; a newer one gives `schema-too-new`: met by step 2, checked by `src/store/backup.test.ts` and
      `backup.errors.test.ts`.
- [ ] BU9 A store in use, a lock, a writing process, a journal that was left behind: met by step 2, checked by
      `src/store/backup.concurrent.test.ts`.
- [ ] BU10 The backup directory, names that are taken, two calls at once: met by steps 3 and 4, checked by `src/store/backup.errors.test.ts` and
      `backup.properties.test.ts`.
- [ ] BU11 Errors have only their fixed fields, and nothing is logged: met by steps 1 to 4, checked in all `backup.*.test.ts` by the helpers.
- [ ] BU12 The examples U1 to U12: met by steps 1 to 4, checked by `src/store/backup.test.ts` and `pnpm fixtures:check`.

## Risks
- One state of the store beside a writer: `serialize()` reads page by page, so it must run inside the read transaction. For a store file this is
  likely [L]; the tests phase had all 87 tests green with a throwaway implementation, but does not say how that one made its copy. If BU9 fails, stop
  and note it; do not change to `backup()`, which would put an unsealed copy on the disk.
- `serialize()` and `deserialize()` work inside a read transaction, leave the bytes unchanged, and throw or report for a damaged copy [V] (tried on
  2026-12-28 with databases in memory, Node.js 26.13.1, SQLite 3.54.1). Both are in the installed types.
- Locks: opening and closing the store file with `node:fs` drops the locks that SQLite holds in this process. So only `statSync` is used, which
  opens nothing. BU9 tests this with a second process. The reviewer checks it too.
- The function uses synchronous file calls, as `access-link-file.ts` does. So it blocks the event loop until the file is flushed, which the SPEC
  allows for the copy, the check and the sealing, but does not say for the writing. This is accepted, because the caller is a command that does
  nothing else [U: decision].
- Memory: up to a few times the size of the store. An allocation that fails while sealing gives `write-failed` and not a library error [U: decision].
- A change in `open.ts`: only the inline key check moves. The tests for `wrong-key` of `openStore` are frozen and must stay green.
- A store that another program has set to SQLite's WAL mode could get extra files next to it when it is opened [L]. The app never sets that mode, so
  this is not handled.
- The process may be killed between creating and renaming the temporary file. The left-over blocks a backup of that same second only (SPEC, out of
  scope).
- `pnpm check:fast`, and so the Stop hook, fails until step 4 is done. Do steps 1 to 4 in one session.
- No new dependency, no rate, limit or tax value, no money. The sizes and the year range are technical constants of the SPEC.
- Only in the AI sandbox [L] (`docs/STATUS.md` and earlier hand-offs, not run for this plan): `format:check` reports empty placeholder files, and B11
  and B14 of `src/actual-sync` fail. The placeholders are in the working tree: never stage them; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after steps 1 to 3, and `pnpm test -- src/store` after steps 1 and 4.
- `pnpm check:fast` after step 4 (it cannot pass earlier).
- `pnpm check` before `/end-session`.
