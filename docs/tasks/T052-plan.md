# Plan: T052 Actual sync: implement the work folder

Spec: `src/actual-sync/SPEC.md` § Work folder, with K1 to K16, § Invariants (work folder) and Z1 to Z8; ADR 0016.
All code goes in one new file, `src/actual-sync/work-folder.ts`. The types in `types.ts` already match the SPEC.

State before the work: 91 of the 449 tests in `src/actual-sync` fail, all on the stub of `openWorkFolder`.
`pnpm typecheck` and `pnpm lint` pass [V: run 2026-12-19].

`pnpm check:fast` stays red until step 4, because the tests for all steps are already there. After steps 1 to 3,
run `pnpm typecheck`, `pnpm lint` and the tests that the step names.

## Steps (at most 7)

1. **Paths, repository and access (rules 1 to 3)**: `work-folder.ts` (new), `index.ts`.
   - One internal function returns the resolved work directory, or null when a rule fails. Everything in it is
     inside one `try`, because a NUL character, a missing path and a link loop all throw.
   - Before touching the disk: both paths pass `isAbsolute`, and `workDir.split(sep)` has no `".."`. Do this on
     the text as given; `normalize` or `resolve` would hide the segment.
   - Then `realpathSync` on both, and `statSync` of the resolved work directory for `isDirectory()` and
     `(mode & 0o077) === 0`. From here on only the resolved path is used.
   - Inside the repository: `relative(repo, work)` is `""`, or its first segment is not `".."`. Compare the whole
     segment: a directory named `..work` in the repository is also inside it. No `startsWith` on paths.
   - `index.ts`: the stub, its comments and the `import type` block go; `openWorkFolder` becomes a re-export.
   - Until step 3, an accepted directory also gives `work-folder`.

   Done when the tests of K3 and K5, and `push.boundaries.test.ts`, pass, except the ones that expect an
   accepted directory.

2. **Lock (rule 4)**: `work-folder.ts`.
   - `lstatSync` with `throwIfNoEntry: false`. If nothing is there, create the file with
     `closeSync(openSync(path, "wx", 0o600))`, where only `EEXIST` is ignored. Then `lstatSync` again in every
     case, and use only this second answer. `"wx"` never opens an existing file and never follows a link.
   - Go on only with a regular file (`isFile()`) that is empty and that `accessSync` finds readable and writable
     (see Open questions). Neither call opens the file. Otherwise `work-folder`.
   - `new DatabaseSync(path, { timeout: 0 })`, then `PRAGMA journal_mode = MEMORY`, then `BEGIN EXCLUSIVE`, all in
     one `try`. The pragma keeps `actual-lock-journal` off the disk [L]; it must come before `BEGIN`.
   - On an exception, close the connection, then return `busy` when `(errcode & 0xff) === 5` (SQLITE_BUSY with its
     extended codes), else `work-folder`. Name both numbers as constants. Never read the message text.
   - A module-level `Set<DatabaseSync>` holds each connection from the moment it has the lock (K15). One
     `release` function takes it out and closes it, in a `try`, and is the only place that gives up a lock.

   Done when the K10 tests pass, and the three "work-folder" cases of `work-folder.race.test.ts`.

3. **Deleting, leftovers and the new folder (rules 5 and 6)**: `work-folder.ts`.
   - `deleteTree(path)` is best effort and returns nothing. `lstatSync` first. For a real directory: list it, call
     `deleteTree` for each name, then `rmdirSync`. For anything else, links included: `unlinkSync`.
   - Each of these has its own `try`, so that one failure never skips the next item. A directory that cannot be
     listed still gets its `rmdirSync`: an empty one can be deleted whatever its mode is.
   - The outcome is not collected on the way. `isGone(path)` asks `lstatSync` (`throwIfNoEntry: false`) once at
     the end, and any exception counts as not gone. This is the SPEC's rule: success only when nothing is left.
   - No `rmSync`: the recursive one probably stops at the first error [L]. No `chmod` of any kind.
   - Leftovers: `readdirSync` with `withFileTypes`, only entries where `isDirectory()` is true and the name matches
     the full pattern. Delete all of them, then check all of them; never stop at the first failure. A listing that
     fails gives `work-folder`.
   - New folder: `mkdirSync(join(workDir, name), { mode: 0o700 })`, not recursive, with
     `randomBytes(16).toString("hex")` in the name. An exception gives `work-folder`.
   - Every failure after the lock calls `release` before it returns.

   Done when the tests of K2, K8, K9 and "rules 4 to 6" that do not call `remove` pass, and Z1, Z3, Z4, Z6, Z7
   and Z8.

4. **`remove`**: `work-folder.ts`.
   - A closure over the path, the connection and the stored result; no `this`, so it also works detached.
   - First call: `deleteTree`, then `isGone`, then `release`, in this order and also when the deletion failed. The
     result is stored. Later calls return the stored result before anything else, and so never touch the disk or a
     lock taken since.

   Done when `pnpm test src/actual-sync` passes: 449 tests in 24 files.

5. **Full check**: no new files.
   - Read `work-folder.ts` once more against § Work folder: nothing before rule 4 changes the disk; no path is
     deleted without holding the lock; every way out after the lock either returns the folder or calls `release`;
     the lock file is opened only by `"wx"` and `node:sqlite`; no exception is passed on, logged or put in a result.
   - Run the work folder tests 10 times in a row, because K16 depends on timing. Then run `pnpm check`.

   Done when `pnpm check` passes, and the diff of this phase shows no change in tests, fixtures or helpers.

## Files to touch
- `src/actual-sync/work-folder.ts` (new): `openWorkFolder` and its internal functions.
- `src/actual-sync/index.ts`: the stub replaced by a re-export; the exported names stay the same.

## Acceptance criteria
- [ ] K1 exports, one source file, only four built-ins there: met by step 1, checked by `push.boundaries.test.ts`,
      and `work-folder.types.test.ts` with `pnpm typecheck`
- [ ] K2 new private folder and empty lock file, nothing else: met by steps 2 and 3, checked by
      `work-folder.open.test.ts`
- [ ] K3 unusable paths: met by step 1, checked by `work-folder.open.test.ts`
- [ ] K4 the repository, also through links: met by step 1 (accepted directories: steps 3 and 4), checked by
      `work-folder.open.test.ts`
- [ ] K5 access for the group or others: met by step 1, checked by `work-folder.open.test.ts`
- [ ] K6 `busy` while a folder is open: met by steps 2 and 4, checked by `work-folder.lock.test.ts`
- [ ] K7 after SIGKILL: met by steps 2 and 3, checked by `work-folder.lock.test.ts`
- [ ] K8 leftovers deleted, near matches and link targets untouched: met by step 3, checked by
      `work-folder.delete.test.ts`
- [ ] K9 a leftover that cannot be deleted: met by step 3, checked by `work-folder.delete.test.ts`
- [ ] K10 an unusable lock file: met by step 2, checked by `work-folder.lock.test.ts`
- [ ] K11 `remove`, also when repeated: met by step 4, checked by `work-folder.delete.test.ts`
- [ ] K12 `remove` that cannot delete everything: met by steps 3 and 4, checked by `work-folder.delete.test.ts`
- [ ] K13 direct results, `exit` handler, nothing private in results or output: met by steps 1 to 4, checked by
      `work-folder.output.test.ts`
- [ ] K14 examples Z1 to Z8: met by steps 1 to 4, checked by `work-folder.examples.test.ts` and
      `pnpm fixtures:check`
- [ ] K15 a lost reference keeps the lock: met by step 2, checked by `work-folder.lock.test.ts`
- [ ] K16 simultaneous starts, and a lock file that turns up in between: met by step 2, checked by
      `work-folder.lock.test.ts` and `work-folder.race.test.ts`

## Risks
- Deleting the wrong thing is the worst fault here. Deletion starts only from a name that matches the full pattern
  directly in the resolved work directory, or from the path this run created, and only with the lock held. Links
  are told apart with `lstatSync`, never `statSync`. [L]
- Opening and closing the lock file outside SQLite in this process drops the lock [V] (fact
  `sqlite.lock_release`). The one `"wx"` call can only close a file it has just created itself.
- How SQLite behaves here was not run in the plan phase, which may write no files. That the pragma keeps the
  journal off the disk is [L]; the tests of K2, Z1 and K16 show it. If it does not, stop and report it; do not
  delete the journal by hand.
- SQLite may itself delete a file named `actual-lock-journal` or `actual-lock-wal` that already stands beside an
  empty lock file [L]. The app never makes one, and SQLite owns these names. Accepted, not tested.
- A file name that is not valid UTF-8 does not survive the listing as text. Such an item stays, and the result is
  `cleanup-failed`, never a false `ok`. The app and the library are not expected to make such names [L].
- A user mask that takes away the owner's own rights would give a folder with fewer rights than 0700. It is never
  wider than that. The app does not correct it. [L]
- `push.boundaries.test.ts` searches the code for words such as `process`, `console`, `globalThis` and `fetch(`,
  also in names and strings (comments are removed). Do not use them as names. [V: read 2026-12-19]
- The work folder tests fail as root and need a file system with modes and links, as on Linux. [V: read 2026-12-19]

## Open questions
Both come from the tests phase (SPEC-QUESTION lines in the task file). The approved tests accept either answer.
Approving the plan accepts the recommendations, and no SPEC text has to change for the code to be written.

- **A lock file that exists but cannot be read or written** (for example mode 0400). SQLite then opens it for reading
  only and gives no exclusive lock, without an error, so two runs could both get a folder and one could delete the
  other's budget copy. Recommended: `work-folder`, as "any other failure" in rule 4, found with `accessSync` before
  SQLite opens the file.
- **A lock file with content.** K10 refuses a text file that is not a database, but SQLite treats a file of exactly
  one byte as empty and locks it. Recommended: refuse every lock file that is not empty, with `work-folder`. The app
  never writes in it, so content means that the file is not the app's own. This is slightly stricter than the SPEC:
  a real, non-empty SQLite database at that path is refused too, instead of being locked.

## Check commands
- `pnpm typecheck`, `pnpm lint` and the step's tests after steps 1 to 3
  (`pnpm test src/actual-sync/<file> -t "<name>"`)
- pnpm check:fast after step 4; pnpm check before /end-session
