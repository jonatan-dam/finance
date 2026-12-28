---
id: T123
title: "Store: unreadable pages in the SPEC of the backup"
module: store
type: spec-only
risk: security
spec: src/store/SPEC.md#backup
allow_deps: false
depends_on: [T115, T116]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
`src/store/SPEC.md` § Backup describes what `writeStoreBackup` does when a page of the store cannot be read, so that no backup with missing data
counts as a good one. The repair of T115 added a check of the store itself, inside the read transaction and before the copy is made, but the SPEC
still names only the check of the copy. This task brings the SPEC in line with the merged code in `src/store/backup.ts`. No code.

In scope:
- § Backup, steps 4 and 6: the check of the store itself, which result an unreadable page and any other fault give, and the check of the copy, which
  stays.
- The exception for free pages: one that cannot be read is copied as zeros and gives no error, and why that loses no data in use.
- The memory that § Backup, "Errors and logs", names, when the check of the store changes it.
- The line about zeros in § Open questions.
- One or two acceptance criteria for a read error in the last page of a long document, and a `Follow-up task:` line for the tests-only task that
  builds their test.

Not in this task:
- Code and tests, and any change to what `writeStoreBackup` does, to its types or to the file format.
- § Restore.

## Acceptance criteria (copied from the approved SPEC section)
BU13 and BU14 of `src/store/SPEC.md` § Acceptance criteria, Backup (T115), word for word. This task has no code; the code exists (T115), and a
tests-only follow-up task builds the tests. "Cannot be read" means that reading the page gives an error, not that it holds other bytes. The store
holds a synthetic document that fills several pages of its own, and every other page can be read.

- [ ] BU13 When the last page of the long document cannot be read, the call gives exactly `{ kind: "store-unreadable" }`, both directories are
      unchanged, and no file is created. When the page can be read again, the same call gives `ok`, and the opened copy holds the row of the
      document with every byte. When the page can no longer be read only after the check of step 4.4, the call gives `ok` with that same row.
- [ ] BU14 When, instead, a free page that is not part of the list of free pages cannot be read, the call gives `ok`. The opened copy has the
      `user_version`, the tables and the rows of the store, every column and blob included, and its integrity check gives `ok`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** § Backup of `src/store/SPEC.md`: the check of the store itself (step 4.4), the check of the copy (step 6), "Pages that cannot be
  read" with the exception for free pages, the memory, BU13 and BU14, the follow-up line and the open questions. Commit: `T123: hand-off spec`.
- **Next step:** the spec gate, then the merge. After it, a tests-only task "Store: test a read error in the backup" for BU13 and BU14.
- **Failing checks:** none (`pnpm check:fast`: types pass, and no test is affected; `pnpm public:check` passes). The full `pnpm check` was not run.
- **Files changed:** `src/store/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The difference between the SPEC and the code, and this follow-up, are recorded in the task file of T115. [V] (read in
  `docs/tasks/T115-store-write-backup.md`, Decisions)
- It belongs to the goal, because the goal's backup is of use only when a fault in reading the store is noticed. [U]
- Spec only, and the test later in a tests-only task: the code exists, so there is nothing to implement, and a test needs approved criteria first. [U]
- When the spec phase finds that the code does something else than T115 recorded, it does not change the rule to fit. It records the difference as a
  bug for a follow-up task. [U]
- How a test can bring about a read error without a change to the code is not known yet [?]. The criteria name the behaviour and not the means.
- It does not depend on T121 and T122, and they do not depend on it. [U]

Decided in the spec phase, which was unattended, so without an interview:
- The code does what T115 recorded: the check of the store, the larger page cache, the two results and the check of the copy. No bug for a
  follow-up task was found. [V] (read in `src/store/backup.ts` and `src/store/database.ts`, 2026-12-28)
- Nothing was tried in this phase: a trial with a database in memory was refused by the permissions of the session. The labels [V] about SQLite come
  from the run that T115 recorded; what goes beyond that run is [L]. [V]
- T115 says that a free page that cannot be read gives `ok`. The SPEC limits this to free pages that do not hold the list of free pages, because
  SQLite's check reads those. This comes from knowledge of SQLite and was not tried. [L]
- The SPEC also says what the check does not notice: wrong bytes inside a sealed document that the disk gives without an error. Opening every
  document for a backup would find that, but it would change what `writeStoreBackup` does, so it is not proposed here. [U]
- Two criteria: BU13 for the last page of a long document, and BU14 for a free page, so that the exception can be tested too. The last sentence
  of BU13 covers the page cache, without which a later read error would again put zeros in the copy. [U]
- No new synthetic example: a read error cannot be written as a call with arguments, and BU13 and BU14 name the state of the store. BU12 stays as
  it is. [U]
- ADR 0022 does not change: the copy is still made in one read transaction and checked in memory. No new fact and no config option. [V] (read
  2026-12-28)
