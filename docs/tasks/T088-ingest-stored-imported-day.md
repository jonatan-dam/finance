---
id: T088
title: "Ingest: read the day up to which an account is imported"
module: ingest
type: feature
risk: security
spec: src/ingest/SPEC.md#schedule
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
Other modules can ask `src/ingest` up to which day the transactions of an account are imported. The new function
`storedImportedTo` reads the stored fetch state of one account, checks it as `src/ingest/SPEC.md` "Checks on read" says, and returns
its `importedTo`, or null when nothing is saved for the account. The balance check needs it, to leave out a balance of a day whose
transactions are not imported yet (`src/reconcile/SPEC.md` § Which balances are used, rule 2). It is the second follow-up task of
the balance check in `src/reconcile/SPEC.md` § Out of scope, which gives the signature. It builds on the stored state (T067, T068).

In scope for the spec phase:
- `src/ingest/SPEC.md`: the function in § Public API, its behaviour, errors and criteria, and the export rules of D23, D28, F28, F36
  and F37 with the note at the start of the Schedule criteria, which get a ninth name.
- `src/ingest/CLAUDE.md` § Invariants: other modules read stored records only through `storedRecords`, and the imported day only
  through `storedImportedTo`.

The tests phase may change exactly two checks in approved tests, their titles and comments included: the lists of exported functions
(D23 in `src/ingest/dedup.boundaries.test.ts`, D28 in `src/ingest/dedup.amounts.test.ts`), which then have nine names.

Not in this task:
- A change to the rules of an import, to the stored state or to its checks. The function only reads.
- Repair of a stored state that is not valid.
- Giving other modules any other part of the fetch state.
- The balance check itself (T089).

## Acceptance criteria (copied from the approved SPEC section)
"Checks on read", § Public API, F25, F31, the T088 invariants and the examples L1 to L9 are in `src/ingest/SPEC.md`. The tests use a
real store in a temporary directory, or a fake `ImportRepository` where a store error or a count of calls is needed.

- [ ] F38 `storedImportedTo` returns the `importedTo` of a valid state unchanged. It returns null for an account for which
      nothing is saved, and for a valid state whose `importedTo` is null, with and without attempts. The state of another
      account, valid or not, does not change the answer.
- [ ] F39 A state that breaks any rule for the state in "Checks on read" gives exactly
      `{ ok: false, error: { kind: "stored-invalid" } }`. Tested with the cases that F31 names, a saved `null` included.
      In each case with an object as state, `importedTo` is a valid date, unless the case is about `importedTo` itself.
- [ ] F40 The store's error is returned as it is, for `storage` and `not-found`; a closed store gives `storage`. A wrong
      account id rejects with `RangeError`, and another rejection of the store rejects with the same error.
- [ ] F41 `storedImportedTo` only reads: its one call to the repository is `state` with the account id, once, for a valid
      state, an invalid one and none. The stored bytes and the revision are unchanged. No result contains a marker placed
      in `expiredConsent`, in `pausedUntil` or in an extra key, and nothing is written to `console`.
- [ ] F42 `index.ts` also exports the function `storedImportedTo`, with the signature in §Public API, and no new type. Its
      exported functions are then exactly these nine: `applyPlan`, `createEnableBankingRoute`, `decideFetch`,
      `fetchWindow`, `ingestRules`, `planImport`, `runImport`, `storedImportedTo` and `storedRecords`. The boundary test
      of D18 passes without a change to its source checks. The tests phase may change exactly two checks in approved
      tests, their titles and comments included: the lists of exported functions (D23 in `dedup.boundaries.test.ts`, D28
      in `dedup.amounts.test.ts`), which then have nine names.
- [ ] F43 The examples L1 to L9 pass as tests (the T088 part of F25), and property tests check both T088 invariants.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done, all 3 plan steps, without a deviation; ready for the reviews.
- **Done:** commit "T088: read the imported day of an account from its checked state": `storedImportedTo` in the new file
  `src/ingest/imported-day.ts`, and its export in place of the stub. Before it, "T088: hand-off plan" and
  "T088: hand-off tests", with these tests:
  - `src/ingest/imported-day.test.ts`: the examples L1 to L9 (F43); F38 (dates unchanged, null, another account's state, raw
    responses and records that are not valid); F40; F41; F42 (the signature, and the list of exported types).
  - `src/ingest/imported-day.state.test.ts`: F39, every case that F31 names, each with a valid `importedTo` unless the case is about
    it; and for F38 the valid states at the limits of the same rules.
  - `src/ingest/imported-day.properties.test.ts`: the two T088 invariants (F43).
  - `src/ingest/dedup.boundaries.test.ts` (D23) and `src/ingest/dedup.amounts.test.ts` (D28): only the two lists of exported
    functions, with title and comment, now nine names (F42).
- Proof: 173 tests in 5 files pass with the throwaway implementation. Shown to fail: 65 on the stubs, 4 on 14 deliberate faults, 1 by
  the type check only. Not checked (names that existed before): 103. Slow (over 1 s): none.
- **Next step:** the code review and the security review of the branch.
- **Failing checks:** `pnpm test`: 9 of 10588 tests fail, all B11 and B14 of `src/actual-sync`, which are known to fail inside the
  AI sandbox only. So `pnpm check` as one command stops there; its nine parts were each run separately, and the other eight
  pass. All 1020 tests of `src/ingest` pass.
- **Files changed:** in this phase `src/ingest/imported-day.ts`, `src/ingest/index.ts`,
  `docs/tasks/T088-ingest-stored-imported-day.md` and `docs/STATUS.md`. No test file, fixture or SPEC.

## Decisions and assumptions (with labels)
- The signature is the one in `src/reconcile/SPEC.md` § Out of scope. [V] (read there)
- The whole state is checked, not only `importedTo`: a state that breaks any rule gives `stored-invalid`, as in an import. The check
  that exists in `src/ingest/stored-checks.ts` is used, not a second one. [U]
- A wrong account id is treated as in `storedRecords`: the call rejects with `RangeError`. [U]
- The risk is security, as for the other tasks that read the stored fetch state (T067): the function reads the store, and an error must not
  hold stored text. No amount is touched. [U]
- Revision 0 gives null; a saved `null` at a higher revision gives `stored-invalid`, as in an import. Null does not tell "nothing
  saved" from "nothing imported yet", because the balance check treats them alike. [U]
- A rejection of the store is passed on, as `storedRecords` does; the balance check counts a rejection as `storage`. [U]
- The export rules of the earlier tasks (D23, D28, F28, F36, F37) keep their text. The note at the start of the Schedule criteria
  says that the list of F42 now holds, so each criterion still describes its own task. [U]
- "No new type" (F42) is tested with the full list of type names that `index.ts` exports, so a later task that adds a type must
  change that list, as for the functions in D23 and D28. [U]
- The tests use dates from year 0001 to 9999: whether year 0000 is a valid date is not said in the SPEC, and nothing depends on it. [U]
- The function gets its own file, `src/ingest/imported-day.ts`, and the rule for revision 0 is not moved to a shared helper: that
  would change approved import code for one line. [U]
- Not split: 6 criteria. No new config option, public fact, dependency or ADR, and no open question. [U]
