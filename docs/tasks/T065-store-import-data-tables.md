---
id: T065
title: "Store: import data tables"
module: store
type: feature
risk: security
spec: src/store/SPEC.md#import-data
allow_deps: false
paths: []
created: 2026-12-22
---
## Goal
Add the `imports` repository to the store, as `src/store/SPEC.md` § Import data specifies. It keeps, per account, the
fetch state, records, raw responses, events and balances of an import. Migration 3 adds the five tables, and stores at
version 1 and 2 are migrated with their data unchanged. Every document is encrypted at rest with one subkey per
purpose, a record id is stored only as a keyed hash, and `commit` writes all changes of one account in one transaction
if its revision still matches, or none.

Not in this task:
- Any code in `src/ingest`: the due rule, the fetch window, the import run and the check of stored documents.
- The new config fields for fetching, the consent command and the import command.
- Reading stored records in the push command.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

From `src/store/SPEC.md` § Acceptance criteria, Import data (T064): IM1 to IM7. The section was written by T064 and is
merged; the spec phase checks it against the code and copies the criteria here.

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers encryption and storage of bank data. The documents can hold amounts, but store
  treats them as opaque JSON and calculates nothing. [U]
- `allow_deps: false`: the SPEC names nothing that needs a new dependency. [L]
- The merged § Import data is the starting point and is not reopened, except for errors found in the spec phase. [U]
- ADR 0019 (one revision per account, sealed documents, keyed record ids) was accepted by the owner on
  2026-12-22. The tables depend on it. [U: decision]

Already fixed by the SPEC, to keep:
- The schema version becomes 3, which amends S1, S9, S12, PL1, PL2 and Scenarios examples 1 and 13. The test-writer of
  this task updates the tests of those criteria, and every test that sets a version above the supported one uses 4. The
  implementer changes no test.
