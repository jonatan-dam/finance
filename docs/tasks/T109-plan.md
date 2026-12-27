# Plan: T109 Store: remember the keys of sent alerts

Source: `src/store/SPEC.md` § Sent alerts, SA1 to SA8, the invariants under "Sent alerts" and the examples N1 to N11. Approved tests,
frozen: every `*.test.ts` in `src/store` and `src/check-command`, and everything in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-27): `src/store` has 947 tests, 110 fail; `src/check-command` has 654, 1 fails (CK6). All 111
fail because of the stub in `src/store/index.ts` and the schema version 4. `pnpm typecheck` and `pnpm lint` pass. The types
`SentAlerts` and `SentAlertRepository` are already in `src/store/types.ts`.

## Steps (at most 7)
1. Subkey and associated data: `src/store/seal.ts`. Done when `pnpm typecheck` passes.
   - `INFO_SENT_ALERTS = "finance-store/sent-alerts/v1"`, a field `sentAlerts` in `Subkeys`, derived in `deriveSubkeys` like the others.
   - `sentAlertsAad(revision)` gives `"sent-alerts\0" + revision` (decimal) in UTF-8. No existing info text or associated data changes.
2. One rule for a sorted list: `src/store/args.ts` and `src/store/pushed-lists.ts`. Done when
   `pnpm exec vitest run src/store/pushed-lists` shows no other failures than the 3 of PL2 in `pushed-lists.test.ts`.
   - Move `isIdList` from `pushed-lists.ts` to `args.ts` as it is, under a name that fits both lists (`isAscendingStrings`), and export it.
     `for … of` reads a hole as `undefined`, so a hole is refused. `checkIds` stays in `pushed-lists.ts` with its message unchanged.
   - Add `checkAlertKeys(keys)`: `RangeError` with a fixed text that has the word `keys`, not the word `revision`, and no value.
3. The repository: new file `src/store/sent-alerts.ts`; the field `sentAlertsKey` in `StoreState` (`calls.ts`), set in `open.ts`. Done when
   `pnpm typecheck` passes; the tests reach it in step 4.
   - One helper reads the row with id 1 (`revision` and `document` in one query): no row gives null, and `storedNumber` checks the revision.
     A second helper opens a row: `openJson` with `sentAlertsAad(revision)`, then `isAscendingStrings`, else `throw new StorageFailure()`.
   - `get`: `read`, no row gives `{ revision: 0, keys: [] }`, new objects at every call.
   - `save`, before the database: `checkNonNegativeSafeInteger(revision, "revision")`, `checkAlertKeys(keys)`, then the text
     `JSON.stringify([...keys])`. So a later change to the input cannot reach the store.
   - `save`, inside `write` (it takes the write lock before the read), in the order of the SPEC: `revision-conflict` when the stored revision
     differs; open the stored list when there is a row, and drop the result; `nextNumber(revision)`; seal for the new revision; write the
     row with `INSERT … ON CONFLICT(id) DO UPDATE`.
   - Both functions are `async`, so that a wrong argument rejects. A comment says why `save` opens the old list, unlike `consents.ts`.
4. Migration 5 and the wiring: `src/store/schema.ts`, `src/store/open.ts`, `src/store/types.ts`, `src/store/index.ts`. Done when
   `pnpm exec vitest run src/store src/check-command` is green (1601 tests) and `pnpm check:fast` passes.
   - `schema.ts`: `MIGRATION_5_SQL` exactly as in the SPEC, `runMigration5` through `migrate(db, 4, …)`, `SUPPORTED_SCHEMA_VERSION = 5`.
     Migrations 1 to 4 do not change.
   - `open.ts`: `if (version < 5) runMigration5(db)` after migration 4, so after the key check; `sentAlerts` in the returned store.
   - `types.ts`: `readonly sentAlerts: SentAlertRepository` in `Store`, required, next to `consents`.
   - `index.ts`: export `openStore` from `./open.js` and `Store` from `./types.js` plainly, and remove the stub, its comment and the
     imports that only the stub used. The file then holds only exports.
5. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part. Then run the later parts one by one and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC or `package.json`.

## Files to touch
- `src/store/seal.ts`: the subkey and the associated data.
- `src/store/args.ts`: the shared list check (moved) and `checkAlertKeys`.
- `src/store/pushed-lists.ts`: imports the moved check; nothing else.
- `src/store/sent-alerts.ts` (new): `createSentAlertRepository`.
- `src/store/calls.ts`: one field in `StoreState`.
- `src/store/schema.ts`: migration 5 and the version.
- `src/store/open.ts`: runs the migration, passes the key, adds the repository.
- `src/store/types.ts`: the field in `Store`.
- `src/store/index.ts`: plain exports in place of the stub.
- `docs/tasks/T109-store-sent-alert-keys.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `consents.ts`, `scenarios.ts`, `import-data.ts`, `SPEC.md` and `CLAUDE.md` of the module (the spec phase updated both), every
other module, and every test file.

## Acceptance criteria
- [ ] SA1 Exports, the required field with exactly `get` and `save`, and the repositories leave each other's rows alone: met by steps 3 and 4,
      checked by `src/store/sent-alerts.open.test.ts` and `pnpm typecheck`.
- [ ] SA2 Migration 5, stores of version 1 to 4, a version that is too new, a table in the way, another key: met by step 4, checked by
      `src/store/sent-alerts.open.test.ts` and the amended S9, S12, PL2, IM2, CO2, examples 1 and 13, and CK6 in
      `scenarios.open`, `scenarios.repository`, `pushed-lists`, `import-data.open` and `consents.open` (`src/store/*.test.ts`) and
      `src/check-command/run.results.test.ts`.
- [ ] SA3 `get` and `save` as in the examples, also after a reopen, unusual keys, copies: met by steps 2 to 4, checked by
      `src/store/sent-alerts.test.ts` and `src/store/sent-alerts.properties.test.ts`.
- [ ] SA4 Two stores with the same revision, the highest revision, a held write lock: met by steps 3 and 4, checked by
      `src/store/sent-alerts.test.ts`.
- [ ] SA5 No plain text at rest, a fresh nonce, the stored form of the SPEC: met by steps 1, 3 and 4, checked by
      `src/store/sent-alerts.encryption.test.ts`.
- [ ] SA6 Rows that cannot be read give `storage` and are never replaced; another revision gives `revision-conflict`: met by steps 1 to 4,
      checked by `src/store/sent-alerts.encryption.test.ts`.
- [ ] SA7 `RangeError` for wrong arguments, `revision` first, no value in a message, `storage` after `close()`: met by steps 2 to 4, checked
      by `src/store/sent-alerts.arguments.test.ts`.
- [ ] SA8 The examples N1 to N11: met by steps 1 to 4, checked by `src/store/sent-alerts.test.ts` and `pnpm fixtures:check`.

## Risks
- A lost list makes every old alert go out again. The mistake to avoid is copying `save` of `consents.ts`, which replaces a document that
  cannot be read. SA6 tests this for 22 kinds of rows.
- The order in `save`: with a stored list that cannot be read, a wrong revision must still give `revision-conflict`. So compare the revision
  before the list is opened.
- The write lock before the read cannot be shown by a test inside one process [L] (task file, Progress). The reviewer checks that `save` uses
  `write` and not `read` or `readTransaction`.
- Migration: it changes a store in place, and an older build then refuses the file (`schema-too-new`). It only adds a table, runs in one
  transaction and after the key check, so a wrong key changes nothing. The SPEC already names the need for a backup (§ Open questions).
- Version and migration go together: with the version at 5 but no call of `runMigration5`, no store opens. Do step 4 in one go.
- `pushed-lists.ts` changes, while the task leaves out a change to the other repositories. The plan reads that as a change of behaviour: one
  check only moves, so that the order rule is written once. Its tests are frozen and must stay green [U: decision].
- Privacy: no key, revision or part of the list in an error or a log. `openJson` already hides the cause and wipes the opened text.
- No new dependency, no rate, limit or tax value, no money.
- `pnpm check:fast`, and so the Stop hook, fails until step 4 is done. Do steps 1 to 4 in one session.
- Only in the AI sandbox [L] (earlier hand-offs, not run for this plan): `format:check` reports an empty placeholder file, and B11 and B14 of
  `src/actual-sync` fail. The placeholders are in the working tree: never stage them; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after steps 1 and 3.
- The command of step 2 after step 2.
- `pnpm exec vitest run src/store src/check-command` and `pnpm check:fast` after step 4.
- `pnpm check` before `/end-session`.
