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
- **Phase and state:** implement phase done; all six plan steps are built. No approved test was changed.
- **Done:** commits `T065: add migration 3 with the import data tables`, `T065: add import subkeys and share the store's
  open and transaction helpers`, `T065: add the imports repository and wire it into the open store`.
- **Next step:** code review and security review. Check by reading that `records` uses `readTransaction`: no test shows it.
- **Failing checks:** the parts of `pnpm check` were run side by side. `pnpm test`: 9 of 8371 tests fail, all B11 and B14
  in `src/actual-sync`, which `docs/STATUS.md` lists as failing inside the sandbox only; this task does not touch that
  module. They were not run outside the sandbox in this session [U]. All 743 tests in `src/store` and all other
  parts pass (types, lint, format, tools, golden, fixtures, secrets, public).
- **Files changed:** in `src/store`: `schema.ts`, `open.ts`, `seal.ts`, `calls.ts`, `args.ts`, `scenarios.ts`,
  `pushed-lists.ts`, `types.ts`, `index.ts`, `import-changes.ts` (new), `import-data.ts` (new). Also this file and
  `docs/STATUS.md`.
- **Notes below:** the stub in `index.ts` is gone. An element, `putRaw` or `putBalance` that is not an object gives a
  `RangeError`, as the plan proposed; this has no test and no SPEC line yet.

Proof (tests phase): 242 tests in 9 files pass with the throwaway implementation. Shown to fail: 157 on the stubs, 5 on 15 deliberate faults, 3 by the type check only. Not checked (names that existed before): 77.

Test files and what they cover:
- `src/store/import-data.open.test.ts`: IM1 (types, `imports` on an open store), IM2 (migration 3, version 4, wrong key).
- `src/store/import-data.test.ts`: IM3 (commit, reads, order, fresh values, separate accounts), IM7 (M1 to M9, also
  with the store reopened before every row).
- `src/store/import-data.atomicity.test.ts`: IM4 (no row changes on an error, two stores, largest numbers, lock).
- `src/store/import-data.encryption.test.ts`: IM5 (no plain text, stored form, moved and changed blobs, sealed records).
- `src/store/import-data.arguments.test.ts`: IM6 (every argument case, order of the checks, closed store, messages).
- `src/store/import-data.properties.test.ts`: the five Import data invariants (property tests).
- `src/store/scenarios.open.test.ts`: S9 and S12 as amended (IM2).
- `src/store/scenarios.repository.test.ts`: Scenarios examples 1 and 13 as amended (IM2).
- `src/store/pushed-lists.test.ts`: PL2 as amended (IM2).

SPEC-QUESTION: § Import data does not say what `commit` does when `putRaw`, `putBalance` or an element of a record list is not an object. Not tested.
SPEC-QUESTION: when one commit has both an insert whose id exists and an update whose id does not, the tests expect `already-exists`, because step 4 names inserts first.
SPEC-QUESTION: the tests treat the entries of `deleteRaws` as raw numbers, so an entry below 1 gives `RangeError`.

Notes for the next phases:
- `src/store/index.ts` wraps `openStore` and adds `imports` to `Store` there, only because the tests phase may not edit
  `src/store/open.ts`. The implement phase moves `imports` into `Store` (`types.ts`) and `openStore` (`open.ts`), and
  makes `index.ts` plain exports again.
- The shared `read` helper in `src/store/calls.ts` opens no transaction. `records` reads the revision and the rows in
  two queries, so it needs one. No test can show this inside one process [L]; the review must check it.

## Decisions and assumptions (with labels)
Decided in the plan phase, for the owner to check at the gate:
- Proposal, not yet approved: a `putRaw`, `putBalance` or record element that is not an object gives a `RangeError`
  that names the argument. This is the open question of the plan. [U: decision]
- The code that opens and parses a sealed document moves to one shared helper, which scenarios and pushed lists then
  use too. Their behaviour stays the same. [U: decision]
- The plan follows the tests on the other two SPEC-QUESTION lines. [U: decision]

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
