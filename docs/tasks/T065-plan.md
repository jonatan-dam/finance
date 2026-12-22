# Plan: T065 Store: import data tables

Spec: `src/store/SPEC.md` §Import data (IM1 to IM7, M1 to M9, five property invariants), §Encryption, and §Scenarios
"Open". Decision: ADR 0019. The approved tests and `tests/helpers/import-data.ts` are frozen. The stub to replace is the
`openStore` wrapper in `src/store/index.ts`. The four public types are already in `src/store/types.ts`.

## Steps (at most 7)
1. Migration 3 and the open order: `src/store/schema.ts`, `src/store/open.ts`. Done when
   `pnpm test -- src/store/scenarios.open.test.ts src/store/scenarios.repository.test.ts src/store/pushed-lists.test.ts`
   passes, and in `src/store/import-data.open.test.ts` only the tests that call `store.imports` still fail.
   - `SUPPORTED_SCHEMA_VERSION = 3`, and `MIGRATION_3_SQL` exactly as in the SPEC (`raw_responses` is the one table
     without `WITHOUT ROWID`).
   - Migrations 2 and 3 differ only in SQL and version, so move the body of `runMigration2` into one private helper
     `(db, fromVersion, sql)`: `BEGIN IMMEDIATE`, read `user_version` again, roll back and return if it is not
     `fromVersion`, run the SQL, set `fromVersion + 1`, commit; on an error roll back and rethrow.
   - `open.ts`, after the key check: `version < 2` runs migration 2, then `version < 3` runs migration 3, each in its
     own transaction. The existing check that the final version equals the supported one stays.
2. Subkeys and shared helpers: `src/store/seal.ts`, `src/store/calls.ts`, `src/store/scenarios.ts`,
   `src/store/pushed-lists.ts`. Done when `pnpm typecheck` and all scenario and pushed-list tests pass.
   - `seal.ts`: six more HKDF subkeys with the info texts of the SPEC table, grouped as `importData` in `Subkeys`
     (`state`, `record`, `raw`, `event`, `balance`, `recordKey`). Add one function per associated-data form, and
     `recordKey(subkey, accountId, id)` = HMAC-SHA256 of the UTF-8 of `accountId + "\0" + id`.
   - `calls.ts`: let `write` and a new `readTransaction` share one helper that differs only in `BEGIN IMMEDIATE` or
     `BEGIN`. `read` stays as it is for calls with a single query. `StoreState` gains the import subkeys.
   - `calls.ts`: `openJson(key, blob, aad)` with the code that `scenarios.ts` and `pushed-lists.ts` now each have: not
     a `Uint8Array`, not opened, not fatal UTF-8 or not JSON throws `StorageFailure`; the plain-text buffer is zeroed
     in a `finally`. Both use it, with no change in behaviour, so that there is no third copy.
3. Arguments and serialisation: `src/store/args.ts`, `src/store/pushed-lists.ts`, and the new
   `src/store/import-changes.ts`. Done when `pnpm typecheck` passes; the tests run in step 5.
   - Move `checkAccountId` from `pushed-lists.ts` to `args.ts`. Reuse `checkNonNegativeSafeInteger` (revision, after)
     and `checkPositiveSafeInteger` (raw number). `serialiseDocument` gets an optional argument name for its message.
   - Day: the text must match `^\d{4}-\d{2}-\d{2}$`, and `new Date(day + "T00:00:00Z")` must be valid and give the same
     ten characters back from `toISOString()`. V8 turns 30 February into 2 March instead of refusing it, so the
     comparison is needed.
   - `prepareChanges(changes)` works in two passes. Pass 1 reads every field once, runs all `RangeError` checks and
     copies the lists, ids, numbers and day into new values. Pass 2 serialises every document. A `toJSON` that changes
     the argument during pass 2 can then not get an unchecked id or number into the store.
   - Pass 2 calls `serialiseDocument` on each document itself, never on `{ id, document }`: there `JSON.stringify` drops
     an `undefined` document without an error. The record text is `{"id":<JSON of id>,"document":<document text>}`.
   - Ids: a non-empty string, `isWellFormed()`, and one `Set` over inserts and updates together.
4. The five reads: new `src/store/import-data.ts` (`createImportRepository(state)`). Done when `pnpm typecheck` passes;
   the tests run in step 5.
   - Arguments first, then one query for `state`, `raw`, `events` (`number > after`, by number) and `balances` (by day)
     inside `read`. `records` runs its two queries inside `readTransaction`, so the revision and the rows belong
     together. It does not open the state.
   - No account row gives revision 0 (`state` null). A revision, number, day or `record_key` of the wrong type is a
     `StorageFailure`. The associated data of a record uses the `record_key` of the row, in lower-case hex.
   - A sealed record must be an object, not an array, with exactly the keys `id` (non-empty string) and `document`.
     Sort by id with `<` in JavaScript: SQLite cannot sort sealed ids, and UTF-8 order differs from code-unit order.
5. `commit` and the wiring: `src/store/import-data.ts`, `src/store/types.ts`, `src/store/open.ts`, `src/store/index.ts`.
   Done when `pnpm test -- src/store` passes.
   - Order: account id, revision, `prepareChanges`, then one `write` with the seven parts of the SPEC in that order.
     Inserts come before updates. An error result or a throw rolls back everything.
   - `INSERT ... ON CONFLICT DO NOTHING` with 0 changed rows is `already-exists` (raw, inserted record). `UPDATE` with
     0 changed rows is `not-found`. The conflict target names the primary key, so a failed `CHECK` still throws.
   - Event numbers: `max(number)` of the account (0 without rows) plus 1 for each event. An event number or new revision
     that is not a safe integer gives `storage`. The state is written last, sealed for `revision + 1`.
   - `commit` never opens a stored blob. Every blob is sealed with a fresh nonce by `sealBlob`.
   - Add the required field `imports` to `Store` in `types.ts` and set it in `open.ts`. `index.ts` goes back to plain
     exports of `openStore` and `Store`, and the stub is deleted. `pushedLists` stays optional (task T061).
6. Whole project: no new files, only fixes in the files above. Done when `pnpm check` is green, apart from checks that
   the sandbox blocks, which are named in Progress.
   - Check by reading: no `console`, no error with a value in its message, and `records` uses `readTransaction`.

## Files to touch
- `src/store/schema.ts`: version 3, migration 3, shared migration helper.
- `src/store/seal.ts`: six subkeys, associated data, `recordKey`.
- `src/store/calls.ts`: `readTransaction`, `openJson`, import subkeys in `StoreState`.
- `src/store/args.ts`: account id, record id and day checks; argument name in `serialiseDocument`.
- `src/store/scenarios.ts`, `src/store/pushed-lists.ts`: use the shared helpers; behaviour unchanged.
- `src/store/import-changes.ts` (new): `prepareChanges`.
- `src/store/import-data.ts` (new): `createImportRepository`.
- `src/store/types.ts`: `Store.imports`.
- `src/store/open.ts`: run migration 3, pass the subkeys, wire `imports`.
- `src/store/index.ts`: remove the stub, plain exports again.
- `docs/tasks/T065-store-import-data-tables.md` (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] IM1 four types exported, an open store has `imports`, other repositories as before: steps 2 and 5;
      `src/store/import-data.open.test.ts`, and the existing scenario and pushed-list tests
- [ ] IM2 version 3 and its tables, migration from 1 and 2, version 4 refused, existing table `balances`, wrong key:
      step 1; `src/store/import-data.open.test.ts`, `src/store/scenarios.open.test.ts`,
      `src/store/scenarios.repository.test.ts`, `src/store/pushed-lists.test.ts`
- [ ] IM3 `commit` and the reads, reopening, separate accounts, fresh values: steps 3 to 5;
      `src/store/import-data.test.ts`, `src/store/import-data.properties.test.ts`
- [ ] IM4 a failed commit changes no row, two stores, largest numbers, lock: step 5;
      `src/store/import-data.atomicity.test.ts`, `src/store/import-data.properties.test.ts`
- [ ] IM5 no plain text or key bytes, moved and changed blobs, strict sealed records, fresh blobs: steps 2, 4 and 5;
      `src/store/import-data.encryption.test.ts`
- [ ] IM6 argument errors and their order, closed store, no values in messages, no `console`: steps 3 to 5;
      `src/store/import-data.arguments.test.ts`, `src/store/tables.boundaries.test.ts`
- [ ] IM7 examples M1 to M9: step 5; `src/store/import-data.test.ts`; `pnpm fixtures:check` for `_synthetic`

## Risks
- No test fails if `records` reads the revision and the rows without a transaction, because one process cannot get
  between two synchronous queries [L]. Mitigation: `readTransaction` in step 4; the code review must check it.
- Step 2 changes code that opens scenarios and pushed lists. Mitigation: it only moves code, and their existing tests
  run at the end of that step, before anything new is built on it.
- A store at version 3 cannot be opened by an older build (`schema-too-new`) [V: SPEC, Open questions]. Going back needs
  a copy of the file from before the migration. Nothing in this task makes that copy.
- `records` opens every record of the account in one synchronous call. The SPEC accepts this [L]; it is not measured.
- How `node:sqlite` handles the largest safe integer, changed-row counts, an empty `max()` and a `CHECK` next to
  `ON CONFLICT DO NOTHING` was tried in memory on Node 26.13.1 and works as steps 4 and 5 need [V: own test run,
  2026-12-22].
- Two answers come from the tests and not from the SPEC text: `already-exists` goes before `not-found`, and a
  `deleteRaws` entry below 1 is a `RangeError`. The plan follows the tests. A later SPEC change can add the two lines.

## Open questions
- What does `commit` do when `putRaw`, `putBalance` or an element of `insertRecords` or `updateRecords` is not an object
  (for example null)? The SPEC does not say, and no test covers it. Without a decision, null would give a `TypeError`
  from JavaScript itself. Proposal: a `RangeError` that names the argument, like a list that is not an array, with
  nothing written. Approving this plan approves the proposal, and step 3 builds it. The SPEC line and a test
  would then be added in a later task, because the implement phase may change neither.

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
- pnpm test -- src/store after step 5
- check:fast stays red until step 5, because the import data tests need the whole repository
