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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The signature is the one in `src/reconcile/SPEC.md` § Out of scope. [V] (read there)
- The whole state is checked, not only `importedTo`: a state that breaks any rule gives `stored-invalid`, as in an import. The check
  that exists in `src/ingest/stored-checks.ts` is used, not a second one. [U]
- A wrong account id is treated as in `storedRecords`: the call rejects with `RangeError`. [U]
- The risk is security, as for the other tasks that read the stored fetch state (T067): the function reads the store, and an error must not
  hold stored text. No amount is touched. [U]
