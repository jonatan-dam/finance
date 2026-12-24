---
id: T071
title: "Store: consents table"
module: store
type: feature
risk: security
spec: src/store/SPEC.md#consents
allow_deps: false
paths: []
created: 2026-12-24
---
## Goal
Add the `consents` repository to the store, as `src/store/SPEC.md` § Consents specifies. It keeps one document per bank,
encrypted at rest with its own subkey, with only the bank id and a revision as plain text. `save` replaces a document
only if its revision still matches, and `bankIds` lists the banks without opening a document. Migration 4 adds the table
`bank_consents`, and stores at versions 1 to 3 are migrated with their data unchanged.

Not in this task:
- Any code in `src/consent-command`: the form of the document, and the rules about sessions and account links.
- The additions to the Enable Banking adapter (account details, signer and HTTP client).
- The import command, and removing a row from the table.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

From `src/store/SPEC.md` § Acceptance criteria, Consents (T070): CO1 to CO7. The section was written by T070 and is
merged; the spec phase checks it against the code and copies the criteria here.

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers encryption and storage of secret session ids. Store treats the document as opaque
  JSON. [U]
- `allow_deps: false`: the SPEC names nothing that needs a new dependency. [L]
- The merged § Consents is the starting point and is not reopened, except for errors found in the spec phase. [U]
- ADR 0020 (sessions stored before use, one document per bank) is still marked proposed. The table depends on its
  "one document per bank", so the owner accepts or rejects it before the tests phase. [U]
- The task needs none of the open `enable_banking.api` facts. [L]

Already fixed by the SPEC, to keep:
- The schema version becomes 4, which amends S1, S9, S12, PL1, PL2, IM1, IM2 and Scenarios examples 1 and 13. The
  test-writer of this task updates the tests of those criteria, and every test that sets a version above the supported
  one uses 5. The implementer changes no test.
