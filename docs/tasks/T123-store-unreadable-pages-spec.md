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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The difference between the SPEC and the code, and this follow-up, are recorded in the task file of T115. [V] (read in
  `docs/tasks/T115-store-write-backup.md`, Decisions)
- It belongs to the goal, because the goal's backup is of use only when a fault in reading the store is noticed. [U]
- Spec only, and the test later in a tests-only task: the code exists, so there is nothing to implement, and a test needs approved criteria first. [U]
- When the spec phase finds that the code does something else than T115 recorded, it does not change the rule to fit. It records the difference as a
  bug for a follow-up task. [U]
- How a test can bring about a read error without a change to the code is not known yet [?]. The criteria name the behaviour and not the means.
- It does not depend on T121 and T122, and they do not depend on it. [U]
