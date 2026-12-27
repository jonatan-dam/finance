---
id: T105
title: "Ingest: read how far the import of an account has come"
module: ingest
type: feature
risk: security
spec: src/ingest/SPEC.md#import-progress
allow_deps: false
depends_on: [T103]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
Other modules can ask `src/ingest` how far the import of one account has come: imported up to a day, tried but never imported, or never
tried. Today they get only the imported day (`storedImportedTo`, T088), and its null does not say why. A new function that only reads
gives the answer from the checked fetch state. `src/alerts/SPEC.md` § Import that fails or stops, "What `src/ingest` must offer" (T103),
gives the requirements. The check command and later the alert command use it. It builds on the stored state and its checks (T067, T068).

In scope for the spec phase:
- `src/ingest/SPEC.md`: a new section for the function with its signature, errors, criteria, invariants and examples, and the lines that say
  that other modules get no other part of the fetch state than the imported day. The export rules of the earlier criteria get the new name.
- `src/ingest/CLAUDE.md` § Invariants: the same rule about what other modules can read.
- The names of the approved tests that list every exported function and type of the module, which then get the new names.

Not in this task:
- A change to `storedImportedTo`, to the stored state, to its checks or to the rules of an import. Nothing new is stored.
- Any other part of the state in the result: no number of attempts, time, pause, consent id or number of a raw response.
- Repair of a stored state that is not valid.
- The config option (T106), the output of the check command (T107), and the alert itself.

## Acceptance criteria (copied from the approved SPEC section)
§ Import progress, "Checks on read", § Public API, F25, F31, the T105 invariants and the examples N1 to N12 are in `src/ingest/SPEC.md`. The
tests use a real store in a temporary directory, or a fake `ImportRepository` where a store error or a count of calls is needed.

- [ ] F44 `storedImportProgress` gives the `value` of the first row of §Import progress that applies, with exactly the
      fields shown there. `triedOnOtherDay` is false when `attempts` equals `countThatDay`, for one attempt and for several,
      and true when `attempts` is one more. The state of another account, valid or not, does not change the answer.
- [ ] F45 A state that breaks any rule for the state in "Checks on read" gives exactly
      `{ ok: false, error: { kind: "stored-invalid" } }`. Tested with the cases that F31 names, a saved `null` included.
      Each case with an object as state is tested with a valid date and with null as `importedTo`, unless the case is about
      `importedTo` itself.
- [ ] F46 The store's error is returned as it is, for `storage` and `not-found`; a closed store gives `storage`. A wrong
      account id rejects with `RangeError`, and another rejection of the store rejects with the same error.
- [ ] F47 `storedImportProgress` only reads: its one call to the repository is `state` with the account id, once, for a
      valid state of each kind, an invalid one and none. The stored bytes and the revision are unchanged. No result contains
      a marker placed in `expiredConsent`, in `pausedUntil`, in the time of `lastAttempt` or in an extra key, and nothing is
      written to `console`.
- [ ] F48 `index.ts` also exports the function `storedImportProgress` and the type `StoredImportProgress`, as in §Public API.
      Its exported functions are then exactly these ten: `applyPlan`, `createEnableBankingRoute`, `decideFetch`,
      `fetchWindow`, `ingestRules`, `planImport`, `runImport`, `storedImportProgress`, `storedImportedTo` and
      `storedRecords`; its exported types are those from before T105 and this one. The boundary test of D18 passes without a
      change to its source checks. The tests phase may change exactly three checks in approved tests, their titles and
      comments included: the lists of exported functions (D23 in `dedup.boundaries.test.ts`, D28 in
      `dedup.amounts.test.ts`), which then have ten names, and the list of exported types (F42 in `imported-day.test.ts`),
      which then has one name more.
- [ ] F49 The examples N1 to N12 pass as tests (the T105 part of F25), and property tests check the three T105 invariants.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan phase done; `docs/tasks/T105-plan.md` is ready for the plan gate (3 steps, no open question).
- **Done:** the plan. Commit: `T105: hand-off plan`. Before it, in the tests phase (`T105: hand-off tests`): the stub of
  `storedImportProgress` in `src/ingest/index.ts`, the type `StoredImportProgress` in `src/ingest/types.ts`, and these tests:
  - `src/ingest/import-progress.test.ts`: the examples N1 to N12 (F49); F44 (each row, `triedOnOtherDay` at its boundary, another account's
    state); F46; F47; F48 (the signature and the type, by the type checker).
  - `src/ingest/import-progress.state.test.ts`: F45, every case that F31 names, each with a date and with null as `importedTo` unless the
    case is about that field; and for F44 the valid states at the limits of the same rules, also with both.
  - `src/ingest/import-progress.properties.test.ts`: the three T105 invariants (F49).
  - `src/ingest/dedup.boundaries.test.ts` (D23), `src/ingest/dedup.amounts.test.ts` (D28) and `src/ingest/imported-day.test.ts` (F42): only
    the three lists of exported names that F48 allows, with title and comment: ten functions, and one type more.
- Proof: 205 tests in 6 files pass with the throwaway implementation. Shown to fail: 70 on the stubs, 3 on 17 deliberate faults, 2 by the
  type check only. Not checked (names that existed before): 130. Slow (over 1 s): none.
- **Next step:** the plan gate, then the implement phase: step 1 of the plan, the new file `src/ingest/import-progress.ts`.
- **Failing checks:** `pnpm exec vitest run src/ingest`: 70 of 1092 tests fail, all in the three `import-progress` files, because of the
  stub, as expected before the implementation. `pnpm typecheck` passes. `pnpm check` was not run: this phase changed no code.
- **Files changed:** `docs/tasks/T105-plan.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The three kinds of the result, their fields and the rule that chooses one are those of `src/alerts/SPEC.md` § Import that fails or stops and
  are not chosen again here. [V] (read there)
- The result has the form of the first three kinds of `ImportProgress`. `src/ingest` declares its own type and does not import `src/alerts`,
  which declares its type itself. [V] (read there)
- The name of the function and of its type are for the spec phase to choose. [U]
- A wrong account id, an error of the store and a rejection of the store are treated as in `storedImportedTo`. [U]
- The risk is security, as in T088: the function reads the stored fetch state, and neither a result nor an error may hold other stored
  text. No amount is touched. [U]
- The lists of exported names are in `src/ingest/dedup.boundaries.test.ts` (D23), `src/ingest/dedup.amounts.test.ts` (D28) and, for the types,
  `src/ingest/imported-day.test.ts` (F42). The spec phase checks whether there are more. [L]

Decided in the spec phase, without an interview:
- The names are `storedImportProgress` and `StoredImportProgress`. The type is not named `ImportProgress`, because the alert command will use
  this module and `src/alerts`, whose type of that name has one kind more. [U]
- There are no more lists of the exports of this module than the three above. The tests of `reconcile` and `push-command` that name
  `storedRecords` check what those modules import, so they stay as they are. [V] (searched in `src` and `tests`)
- A valid state with an `importedTo` and no attempt gives `imported`: the rules for the state accept it, and the order of the kinds in
  `src/alerts/SPEC.md` decides. No run writes such a state. [U]
- `attempts` above `countThatDay` means an attempt on another day, because the count starts again at 1 when the day changes. [V] (read in
  `src/ingest/run-state.ts`)
- Two lines of `src/alerts/SPEC.md` now name this task and the function in place of "a follow-up task". No requirement there changes. [U]
- The export rules of the earlier tasks keep their text, as in T088. The note at the start of the Schedule criteria says that the list of
  F48 now holds. [U]
- Not split: 6 criteria. No new config option, public fact, dependency or ADR, no change to stored data, and no open question. [U]

Decided in the tests phase:
- The refused states of F45 repeat the list in `src/ingest/imported-day.state.test.ts` instead of sharing it, because F48 allows no other
  change in that approved file. [U]
- The tests use dates from year 0001 to 9999, as those of T088: the SPEC does not say whether year 0000 is valid, and nothing depends on it. [U]

Decided in the plan phase:
- The function gets its own file and repeats the few lines of `storedImportedTo` that read the state. A shared helper would change that
  function's file, which this task excludes; both use the same check, `isFetchState`. [U]
