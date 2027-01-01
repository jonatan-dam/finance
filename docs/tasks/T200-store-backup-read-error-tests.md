---
id: T200
title: "Store: test a read error in the backup"
module: store
type: tests-only
risk: security
spec: src/store/SPEC.md#backup
allow_deps: false
depends_on: [T115, T123]
paths: []
created: 2027-01-01
source: roadmap G7
---
## Goal
Automated tests hold what `writeStoreBackup` does when a page of the store cannot be read, so that a later change cannot bring back a backup that silently lacks data. `src/store/SPEC.md` § Backup, "Pages that cannot be read", says
what happens, and BU13 and BU14 there are approved since T123; the code exists since T115. No test covers them: T115 tried the read error by hand only, and not through `writeStoreBackup`. This is the follow-up task that § Out of scope
of that SPEC names.

Not in this task:
- A change to code of the app or to a SPEC. When a test shows that the code does something else than the section says, stop and report it: the repair is a task of its own.
- A change to an approved test or to an existing fixture. Helpers in `tests/helpers/` may be added, and existing ones reused.
- A switch, option or argument in the code of the app that only a test uses, and any new dependency or program on the machine.

## Acceptance criteria (copied from the approved SPEC section)
The first three are BU13 and the fourth is BU14 of `src/store/SPEC.md` § Acceptance criteria, Backup (T115); where the words differ, the SPEC holds. "Cannot be read" means that reading the page gives an error, not that it holds other
bytes. The store holds a synthetic document that fills several pages of its own, and every other page can be read.

- [ ] **BU13, a page in use.** When the last page of the long document cannot be read, the call gives exactly `{ kind: "store-unreadable" }`, both directories are unchanged, and no file is created.
- [ ] **BU13, afterwards.** When the page can be read again, the same call gives `ok`, and the opened copy holds the row of the document with every byte.
- [ ] **BU13, after the check.** When the page can no longer be read only after the check of step 4.4, the call gives `ok` with that same row.
- [ ] **BU14, a free page.** When, instead, a free page that is not part of the list of free pages cannot be read, the call gives `ok`. The opened copy has the `user_version`, the tables and the rows of the store, every column and blob
      included, and its integrity check gives `ok`.
- [ ] **The read error is real.** Each test shows that the page it means was unreadable when the call, or the part of it that the criterion names, ran: for example, the same read by SQLite itself gives an error or a report that names
      the page. A test in which nothing failed to read does not pass.
- [ ] **The function itself.** The tests call `writeStoreBackup` through `src/store/index.ts`, on a store file in a temporary directory. They do not replace its result, SQLite's report or the bytes of the copy.
- [ ] **No trace.** What a test does to bring about the error cannot reach another test or file: descriptors that it closes are those of a process of its own, and nothing that it changes stays after it. Nothing is printed.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done. A way to make one page unreadable was found, and the existing code does what BU13 and BU14 say.
- **Done:** four tests and their helpers (commit "T200: hand-off tests").
  - `src/store/backup.read-error.test.ts`: BU13 a page in use, BU13 afterwards, BU13 after the check, BU14 a free page. Each also covers "The read error is real", "The function itself" and "No trace".
  - `tests/helpers/store-read-error.ts`: the stores, the page numbers from the bytes of the file, and the start of the other process.
  - `tests/helpers/store-read-error-child.ts`: the other process, which makes the read error and calls `writeStoreBackup` through `src/store/index.ts`.
- Proof: 4 tests in 1 files pass on the existing code. Shown to fail: 0 on the stubs, 4 on 5 deliberate faults, 0 by the type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the tests gate. There is no code to write. The next spec phase of `src/store` corrects the two lines of the SPEC that the last decision below names.
- **Failing checks:** none of this task. Inside the AI sandbox only: B11 and B14 in `src/actual-sync` (9 tests, known, `docs/STATUS.md` § Known limits), and `pnpm format:check` on a placeholder file of the sandbox that is not in the repository.
- **Files changed:** `src/store/backup.read-error.test.ts`, `tests/helpers/store-read-error.ts`, `tests/helpers/store-read-error-child.ts`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- It belongs to the goal: a backup is of use only when a fault in reading the store is noticed, and § Out of scope of the SPEC names this task. The other parts of "Done when" have their code, tests and guide. [U]
- It is a tests-only task, because the code does what the section says. [V] (T123 compared them on 2026-12-28, by its task file; read in `src/store/backup.ts` on 2027-01-01)
- The new tests go in a file of their own, so that no approved test file changes. [U]
- The risk is security, as in T115 and T123: the tests are about stored data and its backup. [U]
- How a test brings about the error in one page only is not known [?]. A way to look at first, not tried in the planning session: SQLite does not read a page again that is in its cache. So a child process can wrap the methods of
  `DatabaseSync`, let SQLite read every page but the one meant inside the read transaction, and then close SQLite's descriptor of the store file, found under `/proc/self/fd`. Each later read then gives an error, and only the page that is
  not in the cache is read. [L]
- T115 brought about the error by closing the descriptor under SQLite. [V] (read in `docs/tasks/T115-store-write-backup.md` on 2027-01-01) How to leave exactly one page out of the cache is for the tests phase; whether the virtual table
  `dbstat` is in the pinned Node.js, and whether it reads a long document without its last page, is unknown [?].
- A file that is cut short does not serve: SQLite takes the missing bytes as zeros or calls the file malformed, which is not a read error. [L]
- A wrapper around a method may choose the moment of the error, but must pass each call on unchanged, so that the code under test stays the real one. It depends on the order of the calls in `src/store/backup.ts`; the test says so in a
  comment. [U]
- When no way is found, the tests phase does not weaken a criterion. It writes here what it tried and the line "OWNER: BU13 and BU14 cannot be tested without a change to the code; keep them as a check by hand? Recommended: yes", and ends
  as blocked. The SPEC allows that outcome (§ Open questions). [U]
- A way was found (tests phase). `dbstat` is in the pinned Node.js, and reading it leaves exactly the last page of a long document out of the cache. SQLite's descriptor is then replaced by one of a directory with the same number: every
  read gives an error, and SQLite closes it with the connection, so no other file can get that number in between. [V] (local runs, 2027-01-01)
- The long document is a raw response. For the rows of that table the integrity check takes the pages of a document from the cache, and its report names only the page meant. In a table `WITHOUT ROWID` it read them from the file again,
  also when they were in the cache, and ended with an I/O error, so there the error would not be in one page only. [V] (local runs, 2027-01-01) For such a document the result is `store-unreadable` too, through that error. [L]
- BU14: the store has exactly two free pages, one with the list and one other. The check reads the first and not the second, so only the second is unreadable. The copy holds zeros there and is otherwise byte for byte the store. [V]
  (local runs, 2027-01-01)
- BU13 after the check: from the copy on, no page can be read from the file, which is more than the criterion asks. The document is larger than SQLite's default page cache, so the test fails when the code does not enlarge the cache. [V]
  (a deliberate fault in the proof)
- The tests run on Linux only, because they need `/proc/self/fd`; elsewhere they are skipped. CI runs on Linux. [V] (read in `.github/workflows`, 2027-01-01)
- When a way is found, the line in § Open questions of the SPEC that calls it unknown, and the `Follow-up task:` line, are out of date. This task may not change them; the next spec phase of the module does. [U]
