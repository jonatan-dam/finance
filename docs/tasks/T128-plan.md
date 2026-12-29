# Plan: T128 Store: keep the entered loan balances

Source: `src/store/SPEC.md` § Loan balances, LB1 to LB9, the invariants under "Loan balances" and the examples L1 to L9. Approved tests, frozen: every
`*.test.ts` in `src/store`, `src/check-command` and `src/backup-command`, and everything in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-28): `src/store` has 1238 tests, 268 fail; `src/check-command` 654, 1 fails; `src/backup-command` 455, 254 fail.
Of these 523, 473 stop at "not implemented" from the stub in `src/store/index.ts`. The other 50 compare the version, the tables or the text about them, which
fits schema version 5. `pnpm typecheck` and ESLint on `src/store` and `tests/helpers` pass. `LoanBalanceRepository` is already in `types.ts`.

## Steps (at most 7)
1. Subkey and associated data: `src/store/seal.ts`. Done when `pnpm typecheck` passes.
   - `INFO_LOAN_BALANCE = "finance-store/loan-balance/v1"`, a field `loanBalance` in `Subkeys`, derived in `deriveSubkeys` like the others.
   - `loanBalanceAad(loanId, number)` gives `"loan-balance\0" + loanId + "\0" + number` (decimal) in UTF-8. No existing info text or
     associated data changes. The names stay apart from `INFO_BALANCE` and `balanceAad`, which belong to the account balances.
2. The loan id check: `src/store/args.ts`. Done when `pnpm typecheck` passes.
   - `checkLoanId(loanId)` with the existing `CONFIG_ID`: a `RangeError` with a fixed text that has the word `loanId`, not the word `document`, and no value.
     It checks `typeof` first, because a list with one valid id would pass the pattern. Name loan ids in the comment of `CONFIG_ID`.
3. The repository: new file `src/store/loan-balances.ts`; the field `loanBalanceKey` in `StoreState` (`calls.ts`), set in `open.ts`. Done when
   `pnpm typecheck` passes; the tests reach it in step 4.
   - `list`: `checkLoanId`, then `read` with one query, `SELECT number, document … WHERE loan_id = ? ORDER BY number`. For the row at index `i`, throw
     `StorageFailure` unless its number is `i + 1`; then `openJson` with `loanBalanceAad(loanId, number)`. No row gives a new `[]`.
   - `add`, before the database: `checkLoanId`, then `serialiseDocument(document)`, whose message already names `document`.
   - `add`, inside `write` (it takes the write lock before the read): `max(number)` of the loan (null gives 0, else `storedNumber`), `nextNumber`, seal,
     and a plain `INSERT` without `ON CONFLICT`. The result is `{ ok: true, value: null }`. It opens no stored document.
   - Both functions are `async`, so that a wrong argument rejects. Comments say why `list` skips nothing and why `add` opens nothing.
4. Migration 6 and the wiring: `src/store/schema.ts`, `src/store/open.ts`, `src/store/types.ts`, `src/store/index.ts`. Done when the tests of `src/store`,
   `src/check-command` and `src/backup-command` are green (2347 tests) and `pnpm check:fast` passes.
   - `schema.ts`: `MIGRATION_6_SQL` exactly as in the SPEC, `runMigration6` through `migrate(db, 5, …)`, `SUPPORTED_SCHEMA_VERSION = 6`.
     Migrations 1 to 5 do not change.
   - `open.ts`: `if (version < 6) runMigration6(db)` after migration 5, so after the key check; `loanBalances` in the returned store.
   - `types.ts`: `readonly loanBalances: LoanBalanceRepository` in `Store`, required, next to `sentAlerts`.
   - `index.ts`: export `openStore` from `./open.js` and `Store` from `./types.js` plainly, and remove the stub, its comment and the imports
     that only the stub used. The file then holds only exports.
5. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC or `package.json`.

## Files to touch
- `src/store/seal.ts`: the subkey and the associated data.
- `src/store/args.ts`: `checkLoanId`.
- `src/store/loan-balances.ts` (new): `createLoanBalanceRepository`.
- `src/store/calls.ts`: one field in `StoreState`.
- `src/store/schema.ts`: migration 6 and the version.
- `src/store/open.ts`: runs the migration, passes the key, adds the repository.
- `src/store/types.ts`: the field in `Store`.
- `src/store/index.ts`: plain exports in place of the stub.
- `docs/tasks/T128-store-loan-balances.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `backup.ts`, `restore.ts`, the other repositories, `SPEC.md` and `CLAUDE.md` of the module (the spec phase updated both), every other
module, and every test file.

## Acceptance criteria
- [ ] LB1 The exported type, `loanBalances` with exactly `list` and `add`, and the repositories leave each other's rows alone: met by steps 3 and 4, checked by
      `src/store/loan-balances.open.test.ts`, `backup.exports.test.ts`, `restore.exports.test.ts` and `pnpm typecheck`.
- [ ] LB2 Migration 6, stores of version 1 to 5, a version that is too new, a table in the way, another key: met by step 4, checked by
      `src/store/loan-balances.open.test.ts` and the amended tests that the SPEC lists in `src/store`, `src/check-command` and `src/backup-command`.
- [ ] LB3 `list` and `add` as in the examples, also after a reopen, any JSON value, copies: met by steps 1 to 4, checked by
      `src/store/loan-balances.test.ts` and `src/store/loan-balances.properties.test.ts`.
- [ ] LB4 Two open stores, two processes, the highest number, a held write lock: met by steps 3 and 4, checked by `src/store/loan-balances.test.ts`.
- [ ] LB5 No plain text at rest, the stored form of the SPEC, different blobs: met by steps 1, 3 and 4, checked by
      `src/store/loan-balances.encryption.test.ts`.
- [ ] LB6 An entry that cannot be read or is missing gives `storage` from `list`, and `add` changes no row that was there: met by steps 1, 3 and 4,
      checked by `src/store/loan-balances.encryption.test.ts`.
- [ ] LB7 `RangeError` first, `TypeError`, no value in a message, `storage` after `close()`, no `console`: met by steps 2 to 4, checked by
      `src/store/loan-balances.arguments.test.ts`.
- [ ] LB8 Backup and restore with entries of two loans, and a store of version 5: met by step 4 without a change to `backup.ts` or `restore.ts`, checked by
      `src/store/loan-balances.backup.test.ts`.
- [ ] LB9 The examples L1 to L9: met by steps 1 to 4, checked by `src/store/loan-balances.test.ts` and `pnpm fixtures:check`.

## Risks
- A lost or skipped correction would let a wrong balance count. So `list` compares each number with its place and never filters a row, and `add`
  uses a plain `INSERT`, never `OR REPLACE` or `ON CONFLICT`. LB6 tests the first; the reviewer checks the second.
- The write lock before the read: `add` must use `write`, not `read` or `readTransaction`. LB4 tests it with two processes.
- `add` counts from the highest number, not from the number of rows: after a removed row the count would give a number that is in use.
- Migration: it changes a store in place, and an older build then refuses the file (`schema-too-new`). It only adds a table, runs in one transaction and
  after the key check. The SPEC already names the need for a backup (§ Open questions).
- Version and migration go together: with the version at 6 but no call of `runMigration6`, no store opens. Do step 4 in one go.
- `pnpm check:fast`, and so the Stop hook, fails until step 4 is done. Do steps 1 to 4 in one session.
- Privacy: no loan id, number or part of a document in an error or a log. `openJson` already hides the cause and wipes the opened text.
- No new dependency, no rate, limit or tax value. Amounts stay inside the opaque document; the store does no arithmetic on money.
- A run of all three modules in one command had 524 failures, one more than the three separate runs (523). The extra test was not identified; it can depend on
  the load of the machine [U]. After step 4 all must pass; if one fails only under load, run it alone and report both results.
- Only in the AI sandbox [L] (earlier plans, not run for this plan): `format:check` reports an empty placeholder file, and B11 and B14 of `src/actual-sync`
  fail. The placeholders are in the working tree: never stage them; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after steps 1, 2 and 3.
- After step 4, at the same time, each with `--maxWorkers=30%`: `pnpm exec vitest run src/store`, `pnpm exec vitest run src/check-command` and
  `pnpm exec vitest run src/backup-command`. Then `pnpm check:fast`.
- `pnpm check` before `/end-session`. It stops at the first part that fails; then run the later parts too, and report each result.
