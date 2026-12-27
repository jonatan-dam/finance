# Plan: T088 Ingest: read the day up to which an account is imported

Source: `src/ingest/SPEC.md` § Imported day, § Public API, "Checks on read" in § Import of a stored response, F38 to
F43, and the T088 invariants. Approved tests, frozen: `src/ingest/imported-day.test.ts`,
`src/ingest/imported-day.state.test.ts`, `src/ingest/imported-day.properties.test.ts`, and the two lists of exported
functions in `src/ingest/dedup.boundaries.test.ts` (D23) and `src/ingest/dedup.amounts.test.ts` (D28).

State at plan time [V] (local run, 2026-12-27): in `src/ingest`, 65 of 1015 tests fail, all in the three `imported-day`
files and all because of the stub in `src/ingest/index.ts`. `pnpm typecheck` passes.

## Steps (at most 7)
1. The function: new file `src/ingest/imported-day.ts`. Done when `pnpm typecheck` passes.
   - `export async function storedImportedTo(imports, accountId)` with the signature of § Public API, in the form of
     `storedRecords` in `src/ingest/stored-records.ts`. A short header comment names the SPEC section.
   - Call `imports.state(accountId)` once. When the result is not ok, return it as it is.
   - Revision 0: return `{ ok: true, value: null }`. Decide this on `revision`, not on `state === null`: a saved `null`
     at a higher revision is not valid (L8).
   - Else check with `isFetchState` from `./stored-checks.js`. Not valid: return exactly
     `{ ok: false, error: { kind: "stored-invalid" } }`. Valid: return `{ ok: true, value: state.importedTo }`.
   - No `try`/`catch`: a rejection of the store must reach the caller as the same error (F40).
2. The export: `src/ingest/index.ts`. Done when `pnpm exec vitest run src/ingest` is green.
   - Replace the stub by `export { storedImportedTo } from "./imported-day.js";`, in order with the other exports.
   - Remove the two `import type` lines that only the stub used. Add no type export.
3. Full check: no further files. Done when `pnpm check` passes, except B11 and B14 when it runs in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one
     (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper or SPEC.

## Files to touch
- `src/ingest/imported-day.ts`: new, the function.
- `src/ingest/index.ts`: the export in place of the stub.
- `docs/tasks/T088-ingest-stored-imported-day.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/ingest/stored-checks.ts` (`isFetchState` already checks every rule), `src/ingest/import-run.ts` and
`src/ingest/import-stored.ts`, `src/ingest/CLAUDE.md` and `src/ingest/SPEC.md` (done in the spec phase),
`src/reconcile/` (T089), and every test file.

## Acceptance criteria
- [ ] F38 The `importedTo` of a valid state, or null: met by steps 1 and 2, checked by `src/ingest/imported-day.test.ts`
      and `src/ingest/imported-day.state.test.ts`.
- [ ] F39 A state that breaks any rule gives exactly `stored-invalid`: met by step 1 (`isFetchState` on the whole state),
      checked by `src/ingest/imported-day.state.test.ts`.
- [ ] F40 The store's errors and rejections are passed on: met by step 1 (result returned as it is, no `catch`), checked
      by `src/ingest/imported-day.test.ts`.
- [ ] F41 Only reads, one call, nothing else of the state in a result: met by step 1, checked by
      `src/ingest/imported-day.test.ts`.
- [ ] F42 Nine exported functions, the signature, no new type, and the boundary test of D18: met by step 2, checked by
      `src/ingest/dedup.boundaries.test.ts`, `src/ingest/dedup.amounts.test.ts`, `src/ingest/imported-day.test.ts` and
      `pnpm typecheck`.
- [ ] F43 Examples L1 to L9 and both T088 invariants: met by steps 1 and 2, checked by
      `src/ingest/imported-day.test.ts` and `src/ingest/imported-day.properties.test.ts`.

## Risks
- Security: a result or error that holds stored text, such as a consent id. Return only `importedTo` or the fixed error
  object; never the state, a cause or a message. F41 checks this with markers.
- A state that is not valid is taken as "nothing imported", which would hide a damaged state from the balance check. Only
  revision 0 and a valid state with `importedTo` null give null (L3, L8).
- A second copy of the checks could come to differ from those of an import. Use `isFetchState`; do not copy or change it.
- The revision 0 rule is now in three places (`import-run.ts`, `import-stored.ts` and the new file) [V] (repository
  source). Each does something different with it, so no shared helper: it would change approved import code for one line.
- The D18 source checks run on every source file of the module, so also on the new one. It needs only
  `../core/index.js`, `../store/index.js` and `./stored-checks.js`, which are all allowed [V] (repository source).

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; after step 1 alone the 65 tests still fail, because the stub is still exported.
- `pnpm exec vitest run src/ingest` for this module only (a few seconds [V], measured at plan time).
- `pnpm check` before `/end-session`.
