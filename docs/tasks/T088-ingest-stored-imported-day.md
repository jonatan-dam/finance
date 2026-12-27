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
- **Phase and state:** spec phase done; the spec gate is next.
- **Done:** the SPEC of `storedImportedTo`: signature, § Imported day, criteria F38 to F43, two invariants, examples L1 to L9, the
  note on the export rules and the out-of-scope line; the invariant in `src/ingest/CLAUDE.md`. Commit "T088: hand-off spec".
- **Next step:** the spec gate, then the tests phase, which may change only the two lists of exported functions (F42).
- **Failing checks:** none known; only documents changed, and the tests were not run.
- **Files changed:** `src/ingest/SPEC.md`, `src/ingest/CLAUDE.md`, `docs/tasks/T088-ingest-stored-imported-day.md`,
  `docs/STATUS.md`.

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
- Not split: 6 criteria. No new config option, public fact, dependency or ADR, and no open question. [U]
