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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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
