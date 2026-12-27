# Plan: T105 Ingest: read how far the import of an account has come

Source: `src/ingest/SPEC.md` § Import progress, § Imported day, § Public API, "Checks on read" in § Import of a stored response, F44 to
F49, and the three T105 invariants. Approved tests, frozen: `src/ingest/import-progress.test.ts`, `src/ingest/import-progress.state.test.ts`,
`src/ingest/import-progress.properties.test.ts`, and the lists of exported names in `src/ingest/dedup.boundaries.test.ts` (D23),
`src/ingest/dedup.amounts.test.ts` (D28) and `src/ingest/imported-day.test.ts` (F42).

State at plan time [V] (local run, 2026-12-27): in `src/ingest`, 70 of 1092 tests fail, all in the three `import-progress` files, where the
stub in `src/ingest/index.ts` throws "not implemented". `pnpm typecheck` passes. The type `StoredImportProgress` is already in
`src/ingest/types.ts` and exported from `src/ingest/index.ts`, as in § Public API.

## Steps (at most 7)
1. The function: new file `src/ingest/import-progress.ts`. Done when `pnpm typecheck` passes.
   - `export async function storedImportProgress(imports, accountId)` with the signature of § Public API, in the form of `storedImportedTo` in
     `src/ingest/imported-day.ts`. A short header comment names the SPEC section and T105.
   - Call `imports.state(accountId)` once. When the result is not ok, return it as it is. No `try`/`catch`: a rejection of the store must
     reach the caller as the same error (F46).
   - Row 1: `revision === 0` gives `never-tried`. Decide this on `revision`, not on `state === null`: a saved `null` at a higher revision is
     not valid (N11).
   - Then check the whole state with `isFetchState` from `./stored-checks.js`, before any other row. Not valid: return exactly
     `{ ok: false, error: { kind: "stored-invalid" } }`.
   - Row 2: `importedTo` not null gives `{ kind: "imported", to: importedTo }`. This goes before row 3 (N9).
   - Row 3: `lastAttempt` null gives `{ kind: "never-tried" }`.
   - Row 4: `{ kind: "never-imported", lastTried: lastAttempt.at.day, triedOnOtherDay: attempts > lastAttempt.countThatDay }`.
   - Build each value from the named fields only; never spread the state or a part of it into a result.
2. The export: `src/ingest/index.ts`. Done when `pnpm exec vitest run src/ingest` is green.
   - Replace the stub by `export { storedImportProgress } from "./import-progress.js";`, in order with the other exports.
   - Remove the three `import type` lines that only the stub used. Leave the list of exported types as it is.
3. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper or SPEC.

## Files to touch
- `src/ingest/import-progress.ts`: new, the function.
- `src/ingest/index.ts`: the export in place of the stub.
- `docs/tasks/T105-ingest-import-progress.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/ingest/types.ts` (the type is there), `src/ingest/imported-day.ts` (the task excludes a change to `storedImportedTo`),
`src/ingest/stored-checks.ts` (`isFetchState` already checks every rule), `src/ingest/SPEC.md`, `src/ingest/CLAUDE.md` and
`src/alerts/SPEC.md` (done in the spec phase), and every test file.

## Acceptance criteria
- [ ] F44 The value of the first row that applies, with exactly its fields: met by steps 1 and 2, checked by
      `src/ingest/import-progress.test.ts` and `src/ingest/import-progress.state.test.ts`.
- [ ] F45 A state that breaks any rule gives exactly `stored-invalid`: met by step 1 (`isFetchState` on the whole state before rows 2 to 4),
      checked by `src/ingest/import-progress.state.test.ts`.
- [ ] F46 The store's errors and rejections are passed on: met by step 1 (result returned as it is, no `catch`), checked by
      `src/ingest/import-progress.test.ts`.
- [ ] F47 Only reads, one call, nothing else of the state in a result: met by step 1, checked by `src/ingest/import-progress.test.ts`.
- [ ] F48 Ten exported functions, one new type, the signature, and the boundary test of D18: met by step 2, checked by
      `src/ingest/dedup.boundaries.test.ts`, `src/ingest/dedup.amounts.test.ts`, `src/ingest/imported-day.test.ts`,
      `src/ingest/import-progress.test.ts` and `pnpm typecheck`.
- [ ] F49 Examples N1 to N12 and the three T105 invariants: met by steps 1 and 2, checked by `src/ingest/import-progress.test.ts` and
      `src/ingest/import-progress.properties.test.ts`.

## Risks
- Security: a result or error that holds other stored text, such as a consent id or the time of an attempt. Only the fields of the table or
  the fixed error object are returned; never the state, a cause or a message. F47 checks this with markers.
- A damaged state is taken as "never tried", which would hide it from the check command and the alerts. Only revision 0 and a valid state
  without an attempt and without an imported day give that kind (N8, N10, N11).
- `storedImportProgress` and `storedImportedTo` could come to differ. Both use `isFetchState`, and the first T105 invariant compares them for
  valid and invalid states. The few lines that read the state are repeated on purpose: a shared helper would change `imported-day.ts`, which
  this task excludes [V] (task file).
- The D18 source checks run on every source file of the module, so also on the new one. It needs only `../core/index.js`,
  `../store/index.js`, `./stored-checks.js` and `./types.js`, which are all allowed [V] (repository source).

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; after step 1 alone the 70 tests still fail, because the stub is still exported.
- `pnpm exec vitest run src/ingest` for this module only (a few seconds [V], measured at plan time).
- `pnpm check` before `/end-session`.
