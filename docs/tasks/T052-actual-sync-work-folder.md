---
id: T052
title: "Actual sync: implement the work folder"
module: actual-sync
type: feature
risk: security
spec: src/actual-sync/SPEC.md#work-folder
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal
Implement `openWorkFolder` from "Work folder" in `src/actual-sync/SPEC.md` (specified in T051). It checks and
locks the work directory, deletes what crashed runs left, and creates an empty private folder for the unencrypted
budget copy. `remove` deletes the folder and releases the lock. Tests use real temporary directories with invented
files only.

Not in this task:
- The library client in its own process, which adds `@actual-app/api`: needs its own spec task first.
- The config fields for the work directory, the account mapping and the run settings: a follow-up config task.
  `openWorkFolder` takes its own input type, so it does not wait for it.
- The handler for stop signals, storing the `pushed` list, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
From `src/actual-sync/SPEC.md` § Acceptance criteria, "The client: work folder (T051, amended in T052)". Tests use
real temporary directories, run as an ordinary user (not root), and contain invented files only. "Nothing
changed" means that the names, contents and modes in the work directory are the same as before.

- [ ] K1 `index.ts` also exports `openWorkFolder` and the types `WorkFolder`, `WorkFolderError`,
      `WorkFolderOptions` and `WorkFolderResult`, and nothing else new. The work folder is in one source file,
      `work-folder.ts`. Only that file may import `node:fs`, `node:path`, `node:crypto` and `node:sqlite`, and only
      these. It too imports no package and uses no network, timer, clock or console. C1 stands for all others.
- [ ] K2 For an empty work directory with mode 0700, the result is a new, empty directory directly in it, with
      mode 0700, a name that matches `^actual-run-[0-9a-f]{32}$` and its absolute path in `path`. The work
      directory then also holds `actual-lock`, an empty regular file with mode 0600, and nothing else. A run
      after `remove` gets another name.
- [ ] K3 Each of these gives `work-folder`, and nothing is created or changed: `workDir` `""`, relative, with a
      `..` segment, with a NUL character, missing, a regular file, or a symbolic link to nothing; `repoDir`
      relative or missing.
- [ ] K4 A work directory that is the repository's directory, or below it, gives `work-folder` with nothing
      changed, also when it is reached through a symbolic link. One next to it, whose name only starts with the
      repository's name, is accepted. A symbolic link to a valid directory is accepted, and `path` is then below
      the resolved directory.
- [ ] K5 With the modes 0701, 0704, 0710, 0740, 0750, 0755, 0770 and 0777, the result is `work-folder` with
      nothing changed. The app never changes the mode of the work directory.
- [ ] K6 While a folder is open, another `openWorkFolder` gives `busy`, both in the same process and in another
      one. It changes nothing, and the first folder keeps its files. After it, the lock still holds against a
      third attempt from another process. After `remove` of the first folder, opening succeeds.
- [ ] K7 When a process with an open folder that holds files is killed with SIGKILL, the next `openWorkFolder`
      succeeds, and the old folder is gone.
- [ ] K8 Several leftover folders with nested files and directories are all deleted. A symbolic link inside one,
      to a file or directory elsewhere, does not change its target. Untouched are: names that nearly match (31 or
      33 digits, an upper-case digit, another prefix), and a regular file or a symbolic link to a directory whose
      name does match.
- [ ] K9 With two leftovers, of which one cannot be deleted because it holds a directory without write access
      with a file in it, the result is `cleanup-failed`. The other leftover is gone, no new folder exists and the
      lock is free. Of the first one, only that directory, its file and the directories above it are left: items
      beside it are gone, whether their names sort before or after it. No mode of what is left has changed. After
      access is restored, the next call succeeds and the leftover is gone.
- [ ] K10 When `actual-lock` is a directory, a symbolic link (to an empty file, or to nothing), a named pipe or a
      text file that is not a database, the result is `work-folder`. It comes without waiting, the item and the
      link's target are unchanged, and no leftover is deleted.
- [ ] K11 `remove` deletes the folder with nested content and gives `ok`, and only `actual-lock` is left of what
      the app created. It also gives `ok` when the folder was already gone. When the folder holds a symbolic link,
      or was replaced by one, the link is deleted and its target is unchanged. A second call gives `ok` and changes
      nothing, also when a new folder has been opened or one was made at the old path.
- [ ] K12 When an item in the folder cannot be deleted, `remove` gives `cleanup-failed` and frees the lock. Only
      that item and the directories above it are left, as in K9. A second call gives the same, also after access
      has been restored. `openWorkFolder` gives `cleanup-failed` as long as the folder cannot be deleted, and
      succeeds once it can.
- [ ] K13 Both functions return their result directly, not as a promise. `remove`, called in a process's `exit`
      handler, deletes the folder. With a distinctive marker in all paths and file contents, no failing result
      holds more than `ok` and `error`, and no marker appears on the standard output or the standard error.
- [ ] K14 Every Work folder example (Z1 to Z8) passes as a test.
- [ ] K15 In a process that keeps only `path` and no reference to the `WorkFolder`, a forced garbage collection
      does not release the lock: another `openWorkFolder` still gives `busy`, in the same process and in another
      one, and the folder keeps its files. After that process has ended, opening succeeds and the folder is gone.
- [ ] K16 When several processes open the same work directory at the same moment, without a lock file at the start,
      each gets `ok` or `busy`, never another error. While one has its folder open, no other gets `ok`. After all
      have ended, opening succeeds. When the lock file turns up between the check and the creation, the result is
      `ok` if the lock is free, `busy` if it is held, and `work-folder` if the item is not a regular file.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan phase done; the plan is ready for the plan gate. It has two open questions for the owner.
- **Done in the plan phase:** `docs/tasks/T052-plan.md`, 5 steps (commit "T052: hand-off plan"). No code was changed.
- **Done in the tests phase** (gate approved 2026-12-19): interface stubs and tests for K1 to K16, Z1 to Z8 and
  both work folder invariants (commit "T052: hand-off tests"). In `src/actual-sync/`:
  - `push.boundaries.test.ts` (amended): K1, P13, C1: the exported names; built-ins only in `work-folder.ts`, and
    only the four; no network, timer, clock or console in any file.
  - `work-folder.types.test.ts`: K1: the types and the signature.
  - `work-folder.open.test.ts`: K2, K3, K4, K5, and a work directory that can only partly be used (rules 4 to 6).
  - `work-folder.lock.test.ts`: K6, K7, K10, K15, the first part of K16, and a lock file that cannot be written.
  - `work-folder.race.test.ts`: the second part of K16, with a wrapped `node:fs`.
  - `work-folder.delete.test.ts`: K8, K9, K11, K12.
  - `work-folder.output.test.ts`: K13.
  - `work-folder.examples.test.ts`: K14: Z1 to Z8 from `fixtures/actual-sync/work-folder-examples.json`.
  - `work-folder.properties.test.ts`: the two invariants, the second one in two processes.
  - Helpers: `tests/helpers/work-folder.ts`, and `tests/helpers/work-folder-child.ts` for the other processes.
- Proof: 104 tests in 9 files pass with the throwaway implementation. Shown to fail: 91 on the stubs, 4 on 48
  deliberate faults, 3 by the type check only. Not checked (names that existed before): 6. The tests noticed every
  one of the 48 faults. The work folder tests also passed 40 times in a row, five runs at a time.
- **Next step:** read "Open questions" in the plan, then `pnpm task approve T052 plan` (accepts both
  recommendations) or `pnpm task reject T052 plan "<reason>"`. Then the implement phase starts at step 1.
- **Failing checks:** `pnpm test src/actual-sync`: 91 of 449 tests fail on the stub, as intended. Type check and
  lint pass. `pnpm check` was not run in the plan phase.
- **Files changed in the plan phase:** `docs/tasks/T052-plan.md`, `docs/STATUS.md`, this file.
- SPEC-QUESTION: what is the result when the lock file exists but cannot be written? SQLite then opens it for
  reading only and reports no error, but gives no exclusive lock. The test asks only that two runs never both get
  a folder, and that a refusal is `work-folder` or `busy`.
- SPEC-QUESTION: is a lock file of exactly one byte "a text file that is not a database" (K10)? SQLite treats it as
  empty and locks it. K10 is tested with longer texts only.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers access to, and deletion of, an unencrypted budget copy on disk. No amount
  is touched. [L]
- `allow_deps: false`: only Node.js built-ins are needed (`node:fs`, `node:path`, `node:crypto`,
  `node:sqlite`). [L]
- The behaviour from T051 (K1 to K14, the work folder invariants, Z1 to Z7) and ADR 0016 are the starting point
  and are not reopened, unless a checked fact contradicts them. [U]
- The tests phase has to amend `push.boundaries.test.ts`: its export list and its ban on `node:` built-ins do not
  yet allow the work folder (K1). The implement phase must not touch that test. [L]

Fact checked since T051, by reading documentation and source, not by running it: `sqlite.lock_release` [V].
- The lock is released when the process ends, also when it is killed, and a second connection in the same
  process is kept out. This supports the lock rules of the SPEC; K6 and K7 test them in practice.
- The notes say that it also holds for an empty file, which is what the lock file is, only as [L].
- Locks within a process are only seen by one copy of SQLite. The copy in `better-sqlite3` must therefore never
  open the lock file. ADR 0016 already keeps the library in a process of its own.

Settled in the spec phase (2026-12-19, owner decisions from the interview):
- Runs that start at the same moment may all get `busy`; nothing waits for the lock (K16).
- The lock holds until `remove` or the end of the process, also when the app loses its reference (K15).
- The deletion goes on after an item that cannot be deleted, so that as little as possible of the budget copy is
  left (K9, K12, Z8). Node's built-in recursive delete probably stops at the first error [L], so the app likely
  needs a small routine of its own.
- Not split: 16 criteria. They describe two functions in one file, and neither can be merged safely alone.

Settled by the spec-writer, for the owner to check at the gate:
- A lock file that turns up between the check and the creation is used like an existing one. T051 left this
  open, and reading it as "any other failure" would have given `work-folder` by chance. [L]
- If a symbolic link stands at the folder's path, `remove` deletes the link only and gives `ok` (K11). [L]
- The source file is named `work-folder.ts`, so that the boundary test can allow the built-ins there only. [L]
- The label of the lock fact in the SPEC and ADR 0016 follows `data/facts.json` [V]. What its notes give as [L]
  (an empty file, other kernel releases) stays [L]. ADR 0016 is marked as accepted.

Seen in the tests phase by running `node:sqlite` on the Node.js version in use; matters for the implementation:
- An exclusive transaction on an empty file creates `actual-lock-journal` beside it by default. K2 and Z1 allow
  nothing but the lock file and the new folder. [L]
- An exclusive transaction on an empty file does hold off a second connection, in the same process and in another
  one. Loading the module prints no warning. [L]

Settled by the test-writer, for the owner to check at the gate:
- K13 is tested more strictly than its marker: nothing at all is printed, as § Work folder says. [L]
- An empty directory whose own mode gives no access can still be deleted, so it must not give `cleanup-failed`
  (§ Deleting: only items that cannot be deleted are left). [L]
- With `/` as the repository, every work directory is refused, because all are below it (rule 2). [L]
- Not tested: that `remove` deletes the folder before it releases the lock. No test can see this reliably. [L]
- The tests for other processes depend on `/` paths, modes and signals as on Linux, and refuse to run as root. [L]

Settled by the planner, for the owner to check at the gate:
- Recommended answers to the two SPEC-QUESTION lines: a lock file that cannot be read and written, or that is not
  empty, gives `work-folder`. The second is slightly stricter than the SPEC. [L]
- The journal is kept off the disk with SQLite's in-memory journal mode. Not run in the plan phase, because the
  planner may write no files, not even temporary ones; the approved tests show it. [L]

For the tests phase:
- K6, K7, K13, K15 and K16 need child processes; K15 needs one with garbage collection exposed. Existing tests of
  `src/planner-web` already start child processes.
- The second part of K16 (the lock file turns up in between) needs a wrapped `node:fs`, as in
  `push.boundaries.test.ts`.
