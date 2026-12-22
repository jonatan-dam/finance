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
From `src/store/SPEC.md` § Acceptance criteria, Import data (T064, corrected in T065). The schema version becomes 3,
which amends S1, S9, S12, PL1, PL2 and Scenarios examples 1 and 13. The test-writer of T065 updates the tests of those
criteria, and every test that sets a version above the supported one uses 4. The implementer changes no test.

- [ ] IM1 `src/store/index.ts` also exports the four types of §Import data, and an open store has `imports`. The other
      repositories behave as before.
- [ ] IM2 A new store has `user_version` 3 and exactly the tables of migrations 1, 2 and 3. A version-1 and a version-2
      store made by the test, holding a scenario and (version 2) a pushed list, open with `ok` at `user_version` 3, and
      both read back unchanged. `user_version` 4 gives `{ kind: "schema-too-new", found: 4, supported: 3 }` with the
      file bytes unchanged. A version-2 store that already holds a table `balances` gives `open-failed`, stays at
      version 2 and gets none of the other new tables. A version-2 store opened with another key gives `wrong-key`, and
      its file bytes are unchanged.
- [ ] IM3 `commit` and the reads behave as in the Import data examples, also after closing and reopening. Changes to one
      account never change what another account's reads return, also when both use the same record id, numbers and day.
      Changing a returned value, or an argument after `commit` resolves, does not change what is stored.
- [ ] IM4 A `commit` that fails with `revision-conflict`, `already-exists` or `not-found` changes no row of any table,
      also when the failing change comes after valid ones in the same call. Of two commits with the same `revision`, made
      through two open stores on one file, exactly one succeeds and the other gives `revision-conflict`. When the test
      has set the stored revision or the highest event number to `Number.MAX_SAFE_INTEGER`, a commit that needs the next
      one gives `storage` and changes no row. So does a commit with `busyTimeoutMs` 0 while another connection holds a
      write lock.
- [ ] IM5 After a commit whose state, record ids, records, raw response, event and balance hold distinctive markers, no
      file in the store directory contains a marker as UTF-8, nor the key bytes. A blob copied to another account,
      another record key, number or day, or (state) another revision, and a blob with one flipped byte, each give
      `storage` from the read that covers it. So does a record sealed by the test whose text has an extra key, no `id`
      or an empty `id`. Two commits of the same documents store different blobs.
- [ ] IM6 Each case under "Arguments" rejects with its error type, writes nothing, and its message holds no marker from
      an argument. With both a wrong argument and a document that cannot be written, the error is the `RangeError`. After
      `close()`, every call with valid arguments gives `storage`. No call writes to `console`.
- [ ] IM7 Every Import data example below passes as a test; every fixture carries `"_synthetic": true` where it has a
      place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** checked § Import data against the store code and against its use in `src/ingest/SPEC.md` § Schedule. The
  design is unchanged. Corrected the open order, filled the gaps listed under Decisions, extended IM2 to IM6, and
  annotated the criteria of T015 and T061 that this task amends.
- **Next step:** the owner approves or rejects the spec; then the tests phase.
- **Failing checks:** none in the public check and the secrets scan. The format check found nothing to fix, but Biome
  printed an internal warning. Types, lint and tests were not run, because no code changed.
- **Files changed:** `src/store/SPEC.md`, `src/store/CLAUDE.md`, `docs/tasks/T065-store-import-data-tables.md`,
  `docs/STATUS.md`.

Notes for the next phases:
- Tests to amend: `src/store/scenarios.open.test.ts` (S9, S12), `src/store/scenarios.repository.test.ts` (example 13)
  and `src/store/pushed-lists.test.ts` (PL2).
- `Store.imports` is required in the type, so the stub of the tests phase needs an `imports` object in `openStore`
  whose calls fail.
- The shared `read` helper in `src/store/calls.ts` opens no transaction. `records` reads the revision and the rows in
  two queries, so it needs one. No test can show this inside one process [L]; the review must check it.

## Decisions and assumptions (with labels)
Decided in the spec phase, for the owner to check at the gate:
- No interview was held: the owner answered the requirement questions in T064, and only gaps were left. [U: decision]
- The key check runs before migrations 2 and 3, as the code already does; the SPEC text had the other order. This
  answers the question on S13 that T061 left. [V: `src/store/open.ts`]
- A record id with a lone surrogate is refused, because two such ids could share one keyed hash. Ids from ingest are
  JSON text, which never holds one. [L]
- `commit` does not open stored documents, so it can replace an unreadable one. Ingest reads the state first and stops
  when it is unreadable. [U: decision]
- An older copy of a row or of the file that someone puts back is not detected. This is accepted and recorded in the
  SPEC's open questions. [U: decision]
- `imports` is a required field of `Store`, unlike `pushedLists`, whose type stays as it is. [U: decision]
- No new config option and no new public fact. [L]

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
