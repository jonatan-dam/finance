# Plan: T137 Store: keep the investment entries

Source: `src/store/SPEC.md` § Investment entries, IS1 to IS10, the invariants under "Investment entries" and the examples J1 to J10. Approved tests, frozen:
every `*.test.ts` in `src/store`, `src/check-command` and `src/backup-command`, and everything in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-28): `src/store` has 1327 tests, 278 fail; `src/check-command` 654, 1 fails; `src/backup-command` 455, 255 fail.
The errors seen are "not implemented" from the stub in `src/store/index.ts`, version 6 where 7 is expected, or the missing table. `pnpm typecheck` and ESLint on
`src/store` and `tests/helpers` pass. `InvestmentEntryRepository` is already in `types.ts`.

## Steps (at most 7)
1. Subkey and associated data: `src/store/seal.ts`. Done when `pnpm typecheck` passes.
   - `INFO_INVESTMENT_ENTRY = "finance-store/investment-entry/v1"`, a field `investmentEntry` in `Subkeys`, derived in `deriveSubkeys` like the others.
   - `investmentEntryAad(number)` gives `"investment-entry\0" + number` (decimal) in UTF-8. No existing info text or associated data changes.
2. The argument check: `src/store/args.ts`. Done when `pnpm typecheck` passes.
   - `serialiseDocuments(documents: unknown): string[]`: a `TypeError` with a fixed text that names `documents` unless `Array.isArray`; then each element through the
     existing `serialiseDocument(element, "documents")`. The texts hold no digit, value or position.
   - Go over the array with `Array.from(documents, …)` or `for…of`, not with `.map` or `.forEach`: those skip a hole, which must be refused.
3. The repository: new file `src/store/investment-entries.ts`; the field `investmentEntryKey` in `StoreState` (`calls.ts`), set in `open.ts`. Done when
   `pnpm typecheck` passes; the tests reach it in step 4.
   - `list`: `read` with one query, `SELECT number, document … ORDER BY number`. For the row at index `i`, throw `StorageFailure` unless its number is `i + 1`;
     then `openJson` with `investmentEntryAad(number)`. No row gives a new `[]`.
   - `add`, before the database and before any `await`: `serialiseDocuments(documents)`.
   - `add`, inside one `write` (it takes the write lock before the read): `max(number)` of the table (null gives 0, else `storedNumber`), then one prepared plain
     `INSERT` that runs for each text in order. Call `nextNumber` once for each document, inside the loop, and seal each with its own `sealBlob`. The result is
     `{ ok: true, value: null }`. It opens no stored document.
   - No early return for an empty array: it goes through `write` too, so a held lock or a closed store gives `storage`, and it gives `ok` when no number is left.
   - Both functions are `async`, so that a wrong argument rejects. Comments say why `list` skips nothing and why `add` opens nothing.
4. Migration 7 and the wiring: `src/store/schema.ts`, `src/store/open.ts`, `src/store/types.ts`, `src/store/index.ts`. Done when the tests of `src/store`,
   `src/check-command` and `src/backup-command` are green (2436 tests) and `pnpm check:fast` passes.
   - `schema.ts`: `MIGRATION_7_SQL` exactly as in the SPEC, `runMigration7` through `migrate(db, 6, …)`, `SUPPORTED_SCHEMA_VERSION = 7`.
     Migrations 1 to 6 do not change.
   - `open.ts`: `if (version < 7) runMigration7(db)` after migration 6, so after the key check; `investmentEntries` in the returned store.
   - `types.ts`: `readonly investmentEntries: InvestmentEntryRepository` in `Store`, required, next to `loanBalances`.
   - `index.ts`: export `openStore` from `./open.js` and `Store` from `./types.js` plainly, and remove the stub, its comments and the imports
     that only the stub used. The file then holds only exports.
5. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC or `package.json`.

## Files to touch
- `src/store/seal.ts`: the subkey and the associated data.
- `src/store/args.ts`: `serialiseDocuments`.
- `src/store/investment-entries.ts` (new): `createInvestmentEntryRepository`.
- `src/store/calls.ts`: one field in `StoreState`.
- `src/store/schema.ts`: migration 7 and the version.
- `src/store/open.ts`: runs the migration, passes the key, adds the repository.
- `src/store/types.ts`: the field in `Store`.
- `src/store/index.ts`: plain exports in place of the stub.
- `docs/tasks/T137-store-investment-entries.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `backup.ts`, `restore.ts`, the other repositories, `SPEC.md` and `CLAUDE.md` of the module (the spec phase updated both), every other
module, and every test file.

## Acceptance criteria
- [ ] IS1 The exported type, `investmentEntries` with exactly `list` and `add`, and the repositories leave each other's rows alone: met by steps 3 and 4, checked by
      `src/store/investment-entries.open.test.ts`, `backup.exports.test.ts`, `restore.exports.test.ts` and `pnpm typecheck`.
- [ ] IS2 Migration 7, stores of version 1 to 6, a version that is too new, a table in the way, another key: met by step 4, checked by
      `src/store/investment-entries.open.test.ts` and the amended tests that the SPEC lists in `src/store`, `src/check-command` and `src/backup-command`.
- [ ] IS3 `list` and `add` as in the examples, also after a reopen, 2 000 documents in one call, any JSON value, copies: met by steps 1 to 4, checked by
      `src/store/investment-entries.test.ts` and `src/store/investment-entries.properties.test.ts`.
- [ ] IS4 All or none: a refused row, too few numbers left, a held write lock: met by steps 3 and 4, checked by `src/store/investment-entries.test.ts` and
      `src/store/investment-entries.properties.test.ts`.
- [ ] IS5 Two open stores, two processes, the entries of a call together, no uncommitted rows: met by steps 3 and 4, checked by
      `src/store/investment-entries.test.ts`.
- [ ] IS6 No plain text at rest, the stored form of the SPEC, different blobs: met by steps 1, 3 and 4, checked by
      `src/store/investment-entries.encryption.test.ts`.
- [ ] IS7 An entry that cannot be read or is missing gives `storage` from `list`, and `add` changes no row that was there: met by steps 1, 3 and 4,
      checked by `src/store/investment-entries.encryption.test.ts`.
- [ ] IS8 Backup and restore with entries of two calls, and a store of version 6: met by step 4 without a change to `backup.ts` or `restore.ts`, checked by
      `src/store/investment-entries.backup.test.ts`.
- [ ] IS9 `TypeError` that names `documents`, no value in a message, `storage` after `close()`, no `console`: met by steps 2 to 4, checked by
      `src/store/investment-entries.arguments.test.ts`.
- [ ] IS10 The examples J1 to J10 and the marked fixtures: met by steps 1 to 4, checked by `src/store/investment-entries.test.ts` and `pnpm fixtures:check`.

## Risks
- A lost or skipped correction would let a wrong entry count. So `list` compares each number with its place and never filters a row, and `add`
  uses a plain `INSERT`, never `OR REPLACE` or `ON CONFLICT`. IS7 tests the first; the reviewer checks the second.
- Half a call stored: all rows of an `add` go in one `write`, never one `write` for each document. IS4 tests it.
- The write lock before the read: `add` must use `write`, not `read` or `readTransaction`. IS5 tests it with two processes.
- `add` counts from the highest number, not from the number of rows: after a removed row the count would give a number that is in use.
- Migration: it changes a store in place, and an older build then refuses the file (`schema-too-new`). It only adds a table, runs in one transaction and
  after the key check.
- Version and migration go together: with the version at 7 but no call of `runMigration7`, no store opens. Do step 4 in one go.
- `pnpm check:fast`, and so the Stop hook, fails until step 4 is done. Do steps 1 to 4 in one session.
- Privacy: no number, count, position or part of a document in an error or a log. `openJson` already hides the cause and wipes the opened text;
  `serialiseDocument` already replaces the native error, whose message can name property keys.
- No new dependency, no rate, limit or tax value. Amounts stay inside the opaque document; the store does no arithmetic on money.
- The tests with two processes and those of the entry files can depend on the load of the machine [U]. If one fails only when suites run at the same time, run it
  alone and report both results.
- Only in the AI sandbox [L] (earlier plans, not run for this plan): `format:check` reports an empty placeholder file, and B11 and B14 of `src/actual-sync`
  fail. Never stage a placeholder; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after steps 1, 2 and 3.
- After step 4, at the same time, each with `--maxWorkers=30%`: `pnpm exec vitest run src/store`, `pnpm exec vitest run src/check-command` and
  `pnpm exec vitest run src/backup-command`. Then `pnpm check:fast`.
- `pnpm check` before `/end-session`. It stops at the first part that fails; then run the later parts too, and report each result.
