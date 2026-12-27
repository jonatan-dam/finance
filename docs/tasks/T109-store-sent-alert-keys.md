---
id: T109
title: "Store: remember the keys of sent alerts"
module: store
type: feature
risk: security
spec: src/store/SPEC.md#sent-alerts
allow_deps: false
depends_on: [T098]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The store can keep one list: the keys of the alerts that were sent, so that the user of the app gets each alert once and not at every run.
`src/alerts/SPEC.md` § What the app remembers gives the requirements: read the whole list with its revision, and replace it in one
transaction, only if the revision is still the one that was read. The list is one sealed document, checked on read and on write. The spec
phase writes a new section, § Sent alerts, in `src/store/SPEC.md` first; it builds on § Encryption, on the revision rule of § Consents and on
the migration rules of § Scenarios.

Not in this task:
- Calling it: the alert command does that, and it has its own follow-up tasks.
- Any rule about alerts: which are due, which are over, and the form of a key (`src/alerts`).
- Removing old keys, a list of past alerts, and storing the time or the text of a message.
- A way to delete, repair or start again with a list that cannot be read.
- A change to the other repositories or to what they have stored.

## Acceptance criteria (copied from the approved SPEC section)
From `src/store/SPEC.md` § Acceptance criteria, Sent alerts (T109). The schema version becomes 5, which amends S9, S12, PL2, IM2, CO2,
Scenarios examples 1 and 13, and CK6 of `src/check-command/SPEC.md`. The test-writer of T109 updates the tests of those criteria, and every
test that names 5 as the version that is too new uses 6. The implementer changes no test. The SPEC lists the approved files that change.

- [ ] SA1 `src/store/index.ts` also exports the types `SentAlertRepository` and `SentAlerts`, and an open store has `sentAlerts` with
      exactly the functions `get` and `save`. The other repositories behave as before: saving the list changes no row of another
      table, and their writes do not change the row of the list.
- [ ] SA2 A new store has `user_version` 5 and exactly the tables of migrations 1 to 5, and `sent_alerts` has the columns and the key
      of §Sent alerts and refuses an `id` other than 1 and a revision below 1. Stores of version 1, 2, 3 and 4 made by the test, each
      holding what its version can hold, open with `ok` at `user_version` 5, and no earlier row changes. `user_version` 6 gives
      `{ kind: "schema-too-new", found: 6, supported: 5 }` with the file bytes unchanged. A version-4 store that already holds a table
      `sent_alerts` gives `open-failed`, stays at version 4 and keeps its rows. A version-4 store opened with another key gives
      `wrong-key`, and its file bytes are unchanged.
- [ ] SA3 `get` and `save` behave as in the Sent alerts examples, also after closing and reopening. A list with the empty string, a lone
      surrogate, `"\u{10000}"` before `"\uffff"` (code-unit order) and a key of an unknown form reads back exactly. Changing a returned
      value, or the input array after `save` was called, does not change what is stored.
- [ ] SA4 Of two `save` calls with the same `revision`, made through two open stores on one file, exactly one succeeds and the other
      gives `revision-conflict`; the first store then reads the list that was saved. This holds for revision 0 and for a later one.
      When the test has sealed a valid list for the revision `Number.MAX_SAFE_INTEGER`, `get` reads it and a `save` with that revision
      gives `storage`. So does a `save` with `busyTimeoutMs` 0 while another connection holds a write lock. None of these failures
      changes a row.
- [ ] SA5 After a `save` whose keys hold distinctive markers, no file in the store directory contains a marker as UTF-8, nor the key
      bytes. Two saves of the same list store different blobs. A stored blob opens in the test with the subkey and the associated
      data of §Sent alerts, and holds exactly the JSON text of the list.
- [ ] SA6 Each of these stored rows gives `storage` from `get`, and from `save` with the revision of the row, and the row stays as it is:
      a blob with one flipped byte; a row whose revision the test has changed; a valid list sealed with the subkey of another table;
      and texts that the test sealed for the row: one that is not JSON, `null`, `{}`, `"a"`, `["a", 1]`, `["b", "a"]` and
      `["a", "a"]`. A `save` with another revision than that of the row gives `revision-conflict`, and the row stays as well.
- [ ] SA7 `save` rejects with `RangeError` for the revisions −1, 1.5, `NaN`, 2^53 and `"1"`, and for `keys` that are not an array
      (`undefined`, `null`, a string, an object), have a hole, hold a number, are out of order or repeat a key. The message names
      `revision` or `keys`; with both wrong it names `revision`. Nothing is written, and no message holds a marker from an argument.
      After `close()`, both calls with valid arguments give `storage`. No call writes to `console`.
- [ ] SA8 Every Sent alerts example (N1 to N11) passes as a test; every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** § Sent alerts in `src/store/SPEC.md` (SA1 to SA8, examples N1 to N11, invariants, migration 5), with the amendments to the
  older criteria that name the schema version. Commit `T109: hand-off spec`.
- **Next step:** the spec gate, then the tests phase: tests for SA1 to SA8, and the approved test files that the SPEC lists under
  § Acceptance criteria, Sent alerts.
- **Failing checks:** none of `public:check`, `format:check` and `fixtures:check`. The tests were not run: only documents changed.
- **Files changed:** `src/store/SPEC.md`, `src/store/CLAUDE.md`, `src/alerts/SPEC.md`, `src/check-command/SPEC.md`, this file and
  `docs/STATUS.md`.
- For the tests phase: in `src/store/consents.open.test.ts` a version-2 store with a table in the way stops at version 3, so it must be
  compared with the list of tables without `sent_alerts`, no longer with `ALL_TABLES`.
- For the review: that `save` takes the write lock before it reads the revision cannot be shown inside one process [L].

## Decisions and assumptions (with labels)
- Nothing saved gives an empty list and revision 0. A document that cannot be opened or is not valid is an error: never read as an empty list
  and never repaired. [V] (read in `src/alerts/SPEC.md` § What the app remembers)
- A list is valid when it holds strings in ascending code-unit order without repeats. The store does not check the form of a key, so a new kind
  of alert needs no change here. [U]
- The keys hold ids, days and, for the tax-card gap, amounts. So no key is plain text in the file, and no key is in an error or a log. [V] (read
  there)
- The table comes with a new migration, 5, that only adds. What a store at an earlier version holds stays as it is. The existing data key is
  used with a subkey of its own, as for the other tables, so nothing changes in how keys are kept. [U]
- The approved tests that name the schema version, the list of tables or the version that is too new change, as in T071. The spec phase names
  them. [L]
- `src/store` may not import `src/alerts`, so the types use plain strings. [V] (read in `src/store/CLAUDE.md`)
- `src/alerts/SPEC.md` § Open questions leaves it to this spec whether the user of the app needs a way to start again with an empty list.
  Recommended: not now, because that replaces stored data that cannot be read, which is a decision for the owner. The spec phase keeps it as an
  open question. [U]
- The task does not need T108: the keys are opaque here. [U]
- The risk is security: storage of private data, a new table and a migration. [U]

Decided in the spec phase (unattended, so each is the recommended option):
- The repository is `sentAlerts`, a required field of `Store`, with only `get` and `save`. The table `sent_alerts` has at most one row, with a
  fixed id. [U]
- `save` opens the stored list first and gives `storage` when it cannot be read. § Consents replaces such a document; here that would be a
  hidden way to start again with an empty list, which this task leaves out. [U]
- The revision is compared before the stored list is opened, so a late `save` always gives `revision-conflict`. [U]
- The store does not sort: a list in the wrong order is a programmer error (`RangeError`), as for the pushed lists. The empty string and a lone
  surrogate are allowed, because JSON keeps them exactly [V] (tried with Node 26.13.1, 2026-12-27). [U]
- `save` with an equal list still raises the revision; the alert command saves only a list that differs (`src/alerts/SPEC.md` § What runs the
  alerts). [U]
- No size limit, no new config option, no new public fact and no new ADR: ADR 0011 already covers sealed values with a plain revision. [U]
- The SQL of migration 5 accepts only the id 1 and refuses a revision below 1. [V] (tried in memory with `node:sqlite` on Node 26.13.1,
  2026-12-27)
- One approved test outside the store changes too: CK6 in `src/check-command/run.results.test.ts` expects a row in every table. [V] (read in
  that file)
- 8 acceptance criteria, so the task is not split.
