# Plan: T071 Store: consents table

Spec: `src/store/SPEC.md` § Consents (CO1 to CO7, K1 to K8, three property invariants), § Encryption, and § Scenarios
"Open". Decision: ADR 0020. The approved tests and `tests/helpers/` are frozen. The stub to replace is the `openStore`
wrapper in `src/store/index.ts`. The types `ConsentRecord` and `ConsentRepository` are already in `src/store/types.ts`.

## Steps (at most 7)
1. Migration 4: `src/store/schema.ts`, `src/store/open.ts`. Done when `scenarios.open`, `scenarios.repository`,
   `pushed-lists` and `import-data.open` (`src/store/*.test.ts`) pass, and `consents.open.test.ts` has only the 4 failing
   tests that call `store.consents`.
   - `SUPPORTED_SCHEMA_VERSION = 4`, `MIGRATION_4_SQL` exactly as in the SPEC, and `runMigration4` through the existing
     `migrate(db, 3, …)`. No `IF NOT EXISTS`: a table in the way must give `open-failed`.
   - `open.ts`: `version < 4` runs migration 4, after migration 3 and so after the key check. The existing check that the
     final version equals the supported one stays.
2. Subkey and shared helpers: `src/store/seal.ts`, `src/store/calls.ts`, `src/store/open.ts`, `src/store/args.ts`,
   `src/store/import-data.ts`. Done when `pnpm typecheck` passes and no test fails that passed after step 1.
   - `seal.ts`: the info text `finance-store/bank-consent/v1`, the subkey `consent` in `Subkeys`, and
     `consentAad(bankId, revision)` = `"bank-consent\0" + bankId + "\0" + revision` in UTF-8.
   - `calls.ts`: `StoreState` gets `consentKey`, set in `open.ts`. Move `storedNumber` and `nextNumber` here from
     `import-data.ts` unchanged, so that both repositories use one copy.
   - `args.ts`: `checkBankId` with the rule `^[a-z0-9][a-z0-9-]*$` and a message that names `bankId`. It shares the
     expression with `checkAccountId`. The revision uses `checkNonNegativeSafeInteger`, because 0 is allowed here.
3. The repository and its wiring: new `src/store/consents.ts` (`createConsentRepository(state)`), `src/store/types.ts`,
   `src/store/open.ts`, `src/store/index.ts`. Done when `pnpm exec vitest run src/store` passes completely.
   - `get`: check the bank id, then one query inside `read`. No row gives a fresh `{ revision: 0, document: null }`.
     Otherwise `storedNumber` for the revision and `openJson` with `consentAad`.
   - `save`: bank id, revision, then `serialiseDocument`, all before the database. Then one `write` (`BEGIN IMMEDIATE`):
     read the stored revision (0 without a row), another one gives `revision-conflict`, `nextNumber(revision)`, seal for
     the new revision, and write with `INSERT … ON CONFLICT(bank_id) DO UPDATE`. The old document is never opened.
   - `bankIds`: `SELECT bank_id … ORDER BY bank_id` inside `read`, without the document column. A value that is not a text
     is a `StorageFailure`. The order is code-unit order, because valid bank ids are ASCII.
   - All three are `async`, so a wrong argument rejects instead of throwing. Nothing logs, and no message holds a value.
   - Add the required field `consents` to `Store` in `types.ts` and set it in `open.ts`. `index.ts` goes back to plain
     exports of `openStore` and `Store`, keeps the two consent types, and loses the whole stub.
4. Whole project: no new files, only fixes in the files above. Done when every part of `pnpm check` is green, apart from
   the sandbox failures named in Risks.
   - Check by reading: `save` reads the revision inside `write`, `get` makes one query, no `console`, and no error with a
     bank id, a revision or a part of a document.

## Files to touch
- `src/store/schema.ts`: version 4 and migration 4.
- `src/store/seal.ts`: one subkey and one associated-data function.
- `src/store/calls.ts`: `consentKey` in `StoreState`; `storedNumber` and `nextNumber`, moved.
- `src/store/args.ts`: `checkBankId`.
- `src/store/import-data.ts`: imports the two moved helpers; behaviour unchanged.
- `src/store/consents.ts` (new): `createConsentRepository`.
- `src/store/types.ts`: `Store.consents`.
- `src/store/open.ts`: run migration 4, pass the subkey, wire `consents`.
- `src/store/index.ts`: remove the stub, plain exports again.
- `docs/tasks/T071-store-consents-table.md` (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] CO1 two types exported, an open store has `consents`, the other repositories as before: met by step 3, checked by
      `src/store/consents.open.test.ts`, `pnpm typecheck` and the existing store tests
- [ ] CO2 version 4 and its tables, migration from 1, 2 and 3, version 5 refused, a table in the way, wrong key: met by
      steps 1 and 3, checked by `src/store/consents.open.test.ts`, `src/store/scenarios.open.test.ts`,
      `src/store/scenarios.repository.test.ts`, `src/store/pushed-lists.test.ts`, `src/store/import-data.open.test.ts`
- [ ] CO3 `get`, `save` and `bankIds`, reopening, fresh values: met by step 3, checked by `src/store/consents.test.ts` and
      `src/store/consents.properties.test.ts`
- [ ] CO4 two stores, largest revision, lock, no row changed on failure: met by steps 2 and 3, checked by
      `src/store/consents.test.ts`
- [ ] CO5 no plain text or key bytes, moved and changed blobs, fresh blobs, the sealed form: met by steps 2 and 3, checked
      by `src/store/consents.encryption.test.ts` and `src/store/consents.properties.test.ts`
- [ ] CO6 argument errors and their order, closed store, no values in messages, no `console`: met by steps 2 and 3, checked
      by `src/store/consents.arguments.test.ts` and `src/store/tables.boundaries.test.ts`
- [ ] CO7 examples K1 to K8: met by step 3, checked by `src/store/consents.test.ts`; `pnpm fixtures:check` for
      `_synthetic`

## Risks
- Security: no test can show that `save` takes the write lock before it reads the revision, because one process cannot get
  between two synchronous queries [L]. Without the lock a late save could overwrite a newer consent and lose a session id.
  Mitigation: `write` in step 3, and the review checks it by reading.
- Security: the document holds session ids. The only places where its text exists are the argument, the JSON text and the
  sealed blob. Mitigation: `openJson` clears its buffer, and errors have fixed messages. As with the other repositories,
  JavaScript strings in memory cannot be cleared; the SPEC does not ask for it.
- Step 2 moves two helpers that import data use. Mitigation: the code moves unchanged, and the import data tests run at the
  end of that step.
- A store at version 4 cannot be opened by an older build (`schema-too-new`) [V] (SPEC § Open questions). Going back needs
  a copy of the file from before the migration. Nothing in this task makes that copy.
- The upsert, the largest safe integer as revision and the order of `bank-b` before `bankb` were tried in memory with
  `node:sqlite` on Node 26.13.1 and work as step 3 needs [V] (own run, 2026-12-24).
- Sandbox only: 9 tests of B11 and B14 in `src/actual-sync` fail in the full run (own run, 2026-12-24); `docs/STATUS.md`
  says that they pass outside it, not re-run there [U]. Report them by name, and do not change that module.

## Open questions
None

## Check commands
- `pnpm check:fast` after each step. It stays red until step 3, because the consent tests need the whole repository.
- `pnpm exec vitest run src/store` for this module only, in about a second. `pnpm test -- src/store` runs the whole suite,
  so do not use it for that. Baseline before step 1: 83 of 816 store tests fail.
- `pnpm check` before `/end-session`; in the sandbox its parts one by one, as separate commands started at the same time:
  `typecheck`, `lint`, `format:check`, `test`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`, and
  `test:tools` as three commands: `node --test` with `tests/public-check/`, `tests/hooks/` and `tests/runner/`.
