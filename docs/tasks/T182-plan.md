# Plan: T182 Ingest: an incomplete answer keeps the imported day

Source: `src/ingest/SPEC.md` § Incomplete answer (PA1 to PA12, PX1 to PX8) and its approved tests `src/ingest/incomplete-answer.*.test.ts`, which are frozen. The types are in `src/ingest/types.ts` already.
The behaviour is one small change in `src/ingest/import-stored.ts`. The run, the plan, the keys, the state and the aggregator route do not change: `runImport` passes the outcome on as it is, and the next window
follows from an `importedTo` that stays.

## Steps (at most 7)
1. The import: `src/ingest/import-stored.ts`. Done when `pnpm test src/ingest/incomplete-answer` fails only in the test of the comment on `FetchBatch.window` (step 2).
   - `ReadyTransactions` gets `readonly incomplete: readonly string[]`: the reasons of the route, empty for a complete answer. An absent key becomes `[]` in one place, in `prepareTransactions`, so that absent and empty are the same from there on.
   - `prepareTransactions`: when there are reasons, `planImport` gets `{ ...batch, pendingComplete: false }`, else the batch as it is. Look at the length of the list inside the existing `guarded` call, so that a
     route that breaks its contract gives `unexpected` and `importStored` still never rejects.
   - `changesOf`: with reasons, `importedTo` stays the value of `state`, also when it is null; without, the present rule. `pendingTransactions` becomes null in both cases. The balance part does not change.
   - `importedCounts`: add the key `incomplete` only when the list is not empty (spread of `{}` or `{ incomplete }`; `exactOptionalPropertyTypes` is on, so never `undefined`). Same order as the route.
   - The outcomes of failures do not change: they never pass through `importedCounts`.
   - Comments: one short line at each of the three places on why, with a reference to § Incomplete answer.
2. The comments: `src/core/types.ts`, `src/ingest/types.ts`. Done when `pnpm test src/ingest/incomplete-answer` passes completely.
   - `src/core/types.ts`: replace the comment on `FetchBatch.window` by the four lines of `src/core/SPEC.md` § Adapter output types, word for word. Nothing else in the file.
   - `src/ingest/types.ts`: the comment on the kind `never-imported` of `StoredImportProgress` lacks the space after `(T182).` that the SPEC has. Add it. Nothing else in the file.
3. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - `git diff main -- src/core src/ingest ':!*.test.ts' ':!*.md'` shows only `src/core/types.ts` (one comment), `src/ingest/types.ts` and `src/ingest/import-stored.ts`.
   - No text of `src/ingest/SPEC.md` or `src/ingest/CLAUDE.md` still says that this part is not built: both already say "built by T182", and "no route gives an incomplete answer yet" stays true.

## Files to touch
- `src/ingest/import-stored.ts`: the reasons go from the parser's result to the plan, the state and the outcome.
- `src/core/types.ts`: the comment on `FetchBatch.window`.
- `src/ingest/types.ts`: one space in a comment.
- `docs/tasks/T182-ingest-incomplete-answer.md` and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] PA1 Types: met by the tests phase (types) and step 1 (keys of the outcome), checked by `incomplete-answer.types.test.ts`, `pnpm typecheck`, `route.test.ts`, `import-stored.test.ts`, and the lists of exports in `imported-day.test.ts` and `dedup.boundaries.test.ts`.
- [ ] PA2 Import: met by step 1, checked by `incomplete-answer.import.test.ts`.
- [ ] PA3 Nothing vanishes: met by step 1, checked by `incomplete-answer.import.test.ts` and `incomplete-answer.properties.test.ts`.
- [ ] PA4 Empty list: met by step 1, checked by `incomplete-answer.import.test.ts`.
- [ ] PA5 First import: met by step 1, checked by `incomplete-answer.import.test.ts`.
- [ ] PA6 Failures: met by step 1, checked by `incomplete-answer.failures.test.ts`.
- [ ] PA7 Leftover: met by step 1, checked by `incomplete-answer.run.test.ts`.
- [ ] PA8 Next window: met by step 1, checked by `incomplete-answer.run.test.ts`.
- [ ] PA9 Complete after incomplete: met by step 1, checked by `incomplete-answer.import.test.ts` and `incomplete-answer.properties.test.ts`.
- [ ] PA10 Late response: met by step 1, checked by `incomplete-answer.run.test.ts`.
- [ ] PA11 Secrecy: met by step 1, checked by `incomplete-answer.failures.test.ts`.
- [ ] PA12 Examples and invariants: met by steps 1 and 2, checked by all five files and `pnpm fixtures:check`. That nothing else in `src/core/types.ts` changes is read in the diff (step 3).

## Risks
- Money: an `importedTo` that moves too far leaves transactions out for good. Only `changesOf` sets it, and the second crash of PX8, PA2 and the property test on `importedTo` would see a wrong move. [V] (read in `import-stored.ts` and the
  tests on 2026-12-30)
- Money: `planImport` reads `pendingComplete` in one place only, the step that makes records vanish, so the changed copy of the batch has no other effect. [V] (read in `plan.ts` on 2026-12-30)
- `incomplete` that is no list breaks the contract of the type; no approved test has it. With step 1 it gives `failed` with `unexpected`, as other broken contracts of a parser do. [U]
- Before this change 39 tests fail: the 30 that wait for it, and 9 of B11 and B14 in `src/actual-sync` that fail in the AI sandbox only. [V] (full run of 2026-12-30) After it, only those 9 may fail here.
- `pnpm format:check` stops on a placeholder file of the sandbox. Run Biome on `src` and `tests` instead. [V] (noted in the tests phase) Because `pnpm check` stops at its first failure, run its parts one by one here.
- `pnpm test -- <path>` ran the whole suite here; `pnpm test <path>`, without `--`, runs only that path. [V] (both tried on 2026-12-30)

## Open questions
None

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
- pnpm test src/ingest/incomplete-answer for the tests of this task; pnpm test src/ingest for the module
