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
From `src/store/SPEC.md` § Acceptance criteria, Consents (T070, completed in T071). The schema version becomes 4, which
amends S1, S9, S12, PL1, PL2, IM1, IM2 and Scenarios examples 1 and 13. The test-writer of T071 updates the tests of
those criteria, and every test that sets a version above the supported one uses 5. The implementer changes no test.

- [ ] CO1 `src/store/index.ts` also exports the types `ConsentRepository` and `ConsentRecord`, and an open store has
      `consents`. The other repositories behave as before.
- [ ] CO2 A new store has `user_version` 4 and exactly the tables of migrations 1 to 4. Stores of version 1, 2 and 3 made by
      the test, each holding what its version can hold, open with `ok` at `user_version` 4, and their contents read back
      unchanged. `user_version` 5 gives `{ kind: "schema-too-new", found: 5, supported: 4 }` with the file bytes
      unchanged. A version-3 store that already holds a table `bank_consents` gives `open-failed` and stays at version 3.
      A version-3 store opened with another key gives `wrong-key`, and its file bytes are unchanged.
- [ ] CO3 `get`, `save` and `bankIds` behave as in the Consents examples, also after closing and reopening. Changing a
      returned value, or an argument after `save` resolves, does not change what is stored.
- [ ] CO4 Of two `save` calls with the same `revision`, made through two open stores on one file, exactly one succeeds and
      the other gives `revision-conflict`. When the test has set the stored revision to `Number.MAX_SAFE_INTEGER`, a
      `save` with it gives `storage`. So does a `save` with `busyTimeoutMs` 0 while another connection holds a write
      lock. None of these failures changes a row.
- [ ] CO5 After a `save` whose document holds distinctive markers, no file in the store directory contains a marker as
      UTF-8, nor the key bytes. A blob copied to another bank id or revision, and a blob with one flipped byte, each give
      `storage` from `get`, while `bankIds` still lists the row and `save` can still replace it. Two saves of the same
      document store different blobs. A stored blob opens in the test with the subkey and the associated data of
      §Consents, and holds the JSON text of the document.
- [ ] CO6 `get` and `save` reject with `RangeError` for the bank ids `""`, `"Bank-B"`, `"-a"`, `"a b"`, `"bank-b\n"` and a
      number, and `save` for the revisions −1, 1.5, `NaN`, 2^53 and `"1"`. `save` rejects with `TypeError` for the documents
      `undefined`, a function, a cyclic object and `1n`. With both a wrong argument and such a document, the error is the
      `RangeError`. Nothing is written, and no message holds a marker from an argument. After `close()`, every call with
      valid arguments gives `storage`. No call writes to `console`.
- [ ] CO7 Every Consents example passes as a test; every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, done; waits for the spec gate.
- **Done:** checked `src/store/SPEC.md` § Consents against the code and found no contradiction. Filled the gaps listed
  under "Decisions", added example K8, two invariants and the amendment notes for schema version 4, and copied the
  criteria here. ADR 0020 is accepted. Commit `T071: hand-off spec`.
- **Next step:** the owner approves or rejects the spec; then the tests phase.
- **Failing checks:** none. `pnpm check:fast` passes the type check and found no affected tests; the full `pnpm check` was
  not run.
- **Files changed:** `src/store/SPEC.md`, `docs/adr/0020-consent-sessions.md`, `docs/tasks/T071-store-consents-table.md`,
  `docs/STATUS.md`.

Notes for the tests phase: version numbers or table lists are in `src/store/scenarios.open.test.ts`,
`src/store/scenarios.repository.test.ts`, `src/store/pushed-lists.test.ts`, `src/store/import-data.open.test.ts` and
`tests/helpers/import-data.ts` (`ALL_TABLES`).

## Decisions and assumptions (with labels)
Decided by the owner in the spec phase [U: decision]:
- ADR 0020 is accepted (2026-12-24).
- A consent document has no size limit beyond SQLite's own, like pushed lists and import data.

Decided in the spec phase, for the owner to check at the gate:
- `consents` is a required field of `Store`, as `imports` is. [U: decision]
- The document `null` can be saved; only revision 0 means that nothing is saved. [U: decision]
- CO5 also checks the exact sealed form, and CO6 names its cases. [U: decision]
- Someone who can write to the store file can put back an older consent document without an error. This is accepted, as
  for the other tables, and recorded in the SPEC's open questions. [U: decision]
- No new config option and no new public fact. [L]

Assumptions made when the task was created:
- Risk is `security`: the task covers encryption and storage of secret session ids. Store treats the document as opaque
  JSON. [U]
- `allow_deps: false`: the SPEC names nothing that needs a new dependency. [L]
- The merged § Consents is the starting point and is not reopened, except for errors found in the spec phase. [U]
- The table depends on ADR 0020 ("one document per bank"), which was still proposed when the task was created. [L]
- The task needs none of the open `enable_banking.api` facts. [L]

Already fixed by the SPEC, to keep:
- The schema version becomes 4, which amends S1, S9, S12, PL1, PL2, IM1, IM2 and Scenarios examples 1 and 13. The
  test-writer of this task updates the tests of those criteria, and every test that sets a version above the supported
  one uses 5. The implementer changes no test.
