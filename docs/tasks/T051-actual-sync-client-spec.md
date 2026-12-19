---
id: T051
title: "Actual sync: library client and work folder (spec)"
module: actual-sync
type: spec-only
risk: security
spec: src/actual-sync/SPEC.md#the-client
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal
Write the spec for the private work folder that holds the unencrypted budget copy during a run, as testable
criteria in "The client" of `src/actual-sync/SPEC.md`: how it is created, locked against a second run, deleted at
the end, and cleaned up after a crash. Also decide how the library is run, because the folder depends on it. No code.

The task was split in the spec phase. The library client (how each call maps to the library, error kinds, time
limits, console output) gets a spec task of its own; its requirements are listed in the same section.

Not in this task:
- Code: the implementation task for the work folder, and later one for the library client, which adds
  `@actual-app/api` to `package.json`.
- The config fields in the SPEC's § Config options: a follow-up config task.
- Storing the `pushed` list, resolving the secrets, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
From `src/actual-sync/SPEC.md` § Acceptance criteria, "The client: work folder (T051)". Tests use real temporary
directories, run as an ordinary user (not root), and contain invented files only. "Nothing changed" means that
the names, contents and modes in the work directory are the same as before.

- [ ] K1 `index.ts` also exports `openWorkFolder` and the types `WorkFolder`, `WorkFolderError`,
      `WorkFolderOptions` and `WorkFolderResult`, and nothing else new. One source file holds the work folder. It
      may import `node:fs`, `node:path`, `node:crypto` and `node:sqlite`; the rules of C1 stand for all others.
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
      lock is free. After access is restored, the next call succeeds and the leftover is gone.
- [ ] K10 When `actual-lock` is a directory, a symbolic link (to an empty file, or to nothing), a named pipe or a
      text file that is not a database, the result is `work-folder`. It comes without waiting, the item and the
      link's target are unchanged, and no leftover is deleted.
- [ ] K11 `remove` deletes the folder with nested content and gives `ok`, and only `actual-lock` is left of what
      the app created. It also gives `ok` when the folder was already gone. A second call gives `ok` and changes
      nothing, also when a new folder has been opened or one was made at the old path.
- [ ] K12 When the folder cannot be deleted, `remove` gives `cleanup-failed` and frees the lock. A second call
      gives the same, also after access has been restored. `openWorkFolder` gives `cleanup-failed` as long as the
      folder cannot be deleted, and succeeds once it can.
- [ ] K13 Both functions return their result directly, not as a promise. `remove`, called in a process's `exit`
      handler, deletes the folder. With a distinctive marker in all paths and file contents, no failing result
      holds more than `ok` and `error`, and no marker appears on the standard output or the standard error.
- [ ] K14 Every Work folder example below passes as a test.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waiting at the spec gate.
- **Done:** § The client of the SPEC (work folder: K1 to K14, two invariants, examples Z1 to Z7; requirements for
  the library client), updated open questions, P13 and C1, ADR 0016 (proposed), module rules and two placeholder
  facts (commit "T051: hand-off spec").
- **Next step:** `pnpm task approve T051 spec` or `pnpm task reject T051 spec "<reason>"`. Then check the fact
  `sqlite.lock_release` and create the follow-up tasks listed under Decisions.
- **Failing checks:** none in what was run: the tests of `src/facts` and `src/actual-sync`, `public:check` and
  `secrets:scan` pass. The full `pnpm check` was not run.
- **Files changed:** `src/actual-sync/SPEC.md`, `src/actual-sync/CLAUDE.md`,
  `docs/adr/0015-actual-client-and-budget-copy.md`, `docs/adr/0016-actual-process-and-work-lock.md`,
  `data/facts.json`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers the API key, the encryption password, network access, a new dependency
  and an unencrypted budget copy on disk. Amounts pass through unchanged. [U]
- `allow_deps: false`: this task writes no code. The implementation task needs `allow_deps: true`, with a
  version that is at least 7 days old. [L]
- ADR 0015 and the requirements in "The client" are the starting point and are not reopened, unless a checked
  fact contradicts them. [U]

Facts checked since T049, all [V] by reading the source of release 26.12.0, not by running it. The SPEC's
open questions still show them as [?] and should be updated:
- `actual.api.api_key_login`: the key is passed to `init` as `sessionToken`, without `password`.
- `actual.api.sync_behaviour`: each write schedules a sync whose failure does not reach the caller; `sync()`
  rejects when it fails; shutdown also syncs, but ignores a failure.
- `actual.api.error_codes`: the codes for most error kinds are known.
- `actual.api.console_output`: `verbose: false` does not turn off warnings and errors.
- `actual.api.node_runtime`: needs Node.js 22 or newer, and native code through `better-sqlite3`.
- `actual.api.rules_on_update`: the user's rules do not run on an update.

Settled in the spec phase (2026-12-19, owner decisions from the interview; lasting ones in ADR 0016):
- Split: this task keeps the work folder. The library client is a follow-up spec task. About 25 criteria
  together; the work folder has 14, which describe two functions.
- The library runs in its own process, one per run. The app ends it at the time limit and discards its output.
- A system lock through Node's built-in SQLite tells a run in progress from a crash.
- A missing work directory, or one that other users can access, is refused.
- Other files in the work directory are left alone. Only folders with the app's own name pattern are deleted.
- A leftover that cannot be deleted stops the run with `cleanup-failed`, before any contact with the server.
- On a normal stop signal the budget copy is deleted before the command exits. The handler belongs to the later
  wiring task; here `remove` is synchronous and can be called again.

Settled by the spec-writer, for the owner to check at the gate:
- `openWorkFolder` is exported from `index.ts`, so that it can be tested and merged before the client exists. [U]
- A symbolic link to the work directory is followed, as for the secrets directory; all checks are on the
  resolved path. [L]
- `remove` frees the lock also when it fails, so that a long-running app is not `busy` for ever. [L]
- The lock file is never deleted, because deleting a lock file can let two runs hold the lock. [L]
- ADR 0016 is `proposed`. Approving this spec accepts it; the implementation task's spec phase updates the status.
- The lock behaviour was not tried out, because this role may not write test files. It is [L] until the fact
  `sqlite.lock_release` is checked and K6 and K7 pass.

New placeholder facts [?]: `sqlite.lock_release` (check it before the work folder is implemented) and
`actual.api.redirects` (before the library client's spec).

Follow-up tasks to create:
- "Actual sync: implement the work folder" (feature, risk security, no new dependency).
- "Actual sync: library client in its own process (spec)".
- "Config: Actual account mapping and run settings" (already listed in T049).

Questions at task creation (settled above, or moved to the library client's spec):
- Whether a library call can be stopped after the time limit, or the library needs its own process for that.
  Work that continues must not outlive `close` or leave a budget copy behind. [?]
- How to keep the library's warnings and errors off the console, since they can hold budget data and ids.
- How `busy` is detected, and how a folder left by a crash is told apart from one that is in use.
- What `open` and `close` do when the work directory is missing, is a symbolic link, is readable by other
  users or lies inside the repository.
- How the parts that use the library are tested without a real server or real credentials.
- Very long record ids as `imported_id` are untested [?]. If they do not fit, a shorter form is needed, which
  also changes § Push.
