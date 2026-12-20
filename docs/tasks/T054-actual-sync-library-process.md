---
id: T054
title: "Actual sync: implement the library process"
module: actual-sync
type: feature
risk: security
spec: src/actual-sync/SPEC.md#library-process
allow_deps: false
paths: []
created: 2026-12-20
---
## Goal
Implement "Library process" in `src/actual-sync/SPEC.md` (specified in T053): the client that opens the work folder,
starts a child process with limited rights, sends it one message per call, checks every answer, keeps the time limits
and can close at any moment. Also implement the program's side, `serveLibrary`. It is built and tested with stand-in
programs and invented values only, without the Actual library.

Not in this task:
- The program that loads `@actual-app/api`, and the export of `createActualClient`: they need their own spec task
  first (§ Requirements for the library calls).
- The config fields for the work directory, the account mapping and the run settings: a follow-up config task.
- The handler for stop signals, storing the `pushed` list, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
From `src/actual-sync/SPEC.md` § Acceptance criteria, "The client: library process (T053, amended in T054)".

- [ ] L1 `index.ts` exports no new name, and `ActualClientErrorKind` also has `redirected`. The code is in the four
      files named in §Library process. Among the module's source files, only `library-process.ts` imports
      `node:child_process`, and that is its only built-in; the other three import no built-in. Only
      `library-client.ts` uses a timer, and only `library-process.ts` and `library-serve.ts` use the global `process`.
      No file imports a package or uses the network, a clock or the console.
- [ ] L2 `createLibraryClient` opens and starts nothing. `open` then opens the work folder, starts exactly one process
      with that folder and sends one `open` message, with the options and the folder as `dataDir`. When the work folder
      gives `work-folder`, `busy` or `cleanup-failed`, `open` gives the same kind and no process is started.
      `stepTimeoutMs` 0, −1, 1.5, NaN and 2147483648 throw `RangeError`, with no option value in the message.
- [ ] L3 With a stand-in, each of the seven calls reaches the function with the same name, with equal arguments, and
      gives its value. Every kind in `LibraryErrorKind` is passed on for each call. After such an error from a call
      other than `open`, the next call works.
- [ ] L4 Each of these messages during a call gives `invalid-response` and ends the process, and every later call but
      `close` gives `failed`: not an object, a missing or extra key, another `id`, an unknown error kind or one of
      `timeout`, `busy`, `work-folder` and `cleanup-failed`, and for each call a value that breaks one rule of the
      table in "Checking answers". The same holds for an amount of 1.5 or 2^53, and the date `2026-02-30`. A message
      while no call is in progress ends the process, and the next call gives `failed`.
- [ ] L5 For each of the seven calls, a process that does not answer gives `timeout` when the limit has passed and not
      before, and is ended. An answer just before the limit is used; one after it is ignored. With real processes this
      also holds for a stand-in in an endless synchronous loop. Every later call but `close` gives `failed`.
- [ ] L6 When the process ends during a call (a normal exit, an exception, SIGKILL), the call gives `failed` without
      waiting for the limit. So does `open` when the program file does not exist or the process cannot be started.
      When it ends between two calls, the next one gives `failed`. `close` then still removes the folder.
- [ ] L7 Every case in "Calls out of order" gives `failed` and sends no message. A call in progress at that moment
      still gives its own answer.
- [ ] L8 `close` ends the process, removes the folder only after the process is gone, and gives the result of
      `remove`: `ok`, or `cleanup-failed` when an item cannot be deleted. This holds after a successful run, a failed
      `open`, a `timeout` and a wrong message, and for a stand-in that keeps writing files in the folder and ignores
      SIGTERM. Only `actual-lock` is then left in the work directory, and the process no longer exists.
- [ ] L9 `close` during any other call gives that call `failed` first and then ends as in L8. Two calls of `close`
      give the same result, and the process is ended and the folder removed once. Before `open`, or when the work
      folder could not be opened, `close` gives `ok` and changes nothing, and `open` after it gives `failed`.
- [ ] L10 With a fake process that does not go away, `close` gives `timeout` at the limit. The folder is still there
      and `openWorkFolder` gives `busy`. When the process goes away later, the folder is removed and the lock is free.
- [ ] L11 A stand-in reports what it was given. Its arguments, Node.js options and environment hold no API key,
      password, budget id or server address, also when the app's own environment has distinctive markers and
      `NODE_OPTIONS`, `NODE_TLS_REJECT_UNAUTHORIZED` and `NODE_EXTRA_CA_CERTS` are set there. Its working directory is
      the work folder. Only the `open` message holds the key or the password.
- [ ] L12 A stand-in can read and write in the work folder, read a file in `readable` and load the module's own
      files. It is refused: reading a file elsewhere, such as one next to the work folder; writing anywhere else,
      also in `readable`; starting a process; and starting a worker thread. `--use-system-ca` is among its options.
- [ ] L13 A stand-in that prints markers on both outputs, throws errors with markers, and rejects with them, leaves no
      marker in the app's output or in any result. A failing result holds only `ok` and `error`. Inspecting the client
      object shows no option value.
- [ ] L14 When the app's process is killed with SIGKILL, an idle stand-in and one that waits in a call both end by
      themselves, and the next `openWorkFolder` succeeds and leaves only its own folder. A program that has closed its
      client ends by itself, with nothing left that keeps it running.
- [ ] L15 The Library process examples below pass as tests, with `runPush` and a stand-in that keeps synthetic entries
      in memory; every fixture carries `"_synthetic": true`.
- [ ] L16 When the real path of the work directory contains a `*`, also when `workDir` is a symbolic link without one,
      `open` gives `work-folder`, no process is started, only `actual-lock` is left in the work directory, the lock is
      free, and `close` gives `ok`. A link with a `*` to a directory without one works. `libraryStarter` throws
      `RangeError` for an `entry`, and for any one path in `readable`, that is empty, relative or contains a `*`. The
      message holds no path.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 6 steps of the plan are finished.
- **Done:** the four new files. Commits: "T054: messages of the library process and their checks", "T054: the
  program's side of the library process", "T054: start and end the library process with limits", "T054: client with
  time limits and close". The tests of `src/actual-sync` passed in four runs in a row.
- **Checked by hand** on Node.js 26.13.1, with small scripts and invented text (results under Decisions): the coverage
  variable, and broken data on the message channel.
- **Next step:** code review and security review of the branch.
- **Failing checks:** none (`pnpm check` passes).
- **Files changed:** `src/actual-sync/library-messages.ts`, `src/actual-sync/library-serve.ts`,
  `src/actual-sync/library-process.ts`, `src/actual-sync/library-client.ts`, this file and `docs/STATUS.md`.

## Decisions and assumptions (with labels)
Decided by the owner in the spec interview (2026-12-20):
- The inspector risk (SIGUSR1) is described in the SPEC. The later task that adds the push command must start Node.js
  with `--disable-sigusr1` and test it. This module does not check it.
- A work directory whose real path contains a `*` gives `work-folder`. The client checks it, so the code of the work
  folder does not change.
- A wrong path in `LibraryProgram` (empty, relative or with a `*`) makes `libraryStarter` throw `RangeError`.
- The task is not split, with 16 criteria: start, time limits and `close` depend on each other, and the examples need
  all parts. The tests phase may take more than one session.

Settled by the spec-writer, for the owner to check at the gate:
- An answer that the process sent just before it ended may be lost; the call then gives `failed`. [U]
- When the folder of a path with a `*` is removed again, the result is `work-folder` whatever `remove` gives, because
  the folder is still empty. [U]

Settled by the test-writer, for the owner to check at the gate:
- The four files are not stubbed, because this role may only write `index.ts` and `types.ts`. The tests load them by
  name, so the type check passes before they exist, and compare their types with a copy of the SPEC's. [V]
- The SPEC does not say whether a failed `open` ends the process before `close`. The tests accept both. [L]
- V3 starts a real process within 500 ms, as the SPEC says. On a very slow machine that could be too short. [U]
- The tests read `/proc`, so they need Linux, as earlier tests do. [L]

Settled by the planner, for the owner to check at the gate:
- A failed `open` ends the process at once, not only at `close`; the folder stays until `close`. [L]
- Amounts are checked with `isMoney`, which also refuses −0. [L]
- `kill` also closes the message channel and unreferences the process, so that a process that does not go away cannot
  keep the app running. `close` still waits for it, up to the time limit. [L]
- Some details of Node.js (the coverage variable, broken data on the message channel) were not tried, because the guard
  refused the scripts. The implement phase checks them by hand. [L]

Found in the implement phase, by trying it on Node.js 26.13.1 (not from a primary source):
- Node.js passes `NODE_V8_COVERAGE` from the app's environment on to a child process with an empty environment. An own
  key with the value undefined prevents it, and `library-process.ts` has that key. No test covers it. [L]
- Text that is not JSON on the message channel gives an uncaught exception in the app, and the error message holds that
  text. `close` is then not called, so the budget copy stays until the next run. Implemented as planned; the follow-up
  spec task for the library calls should add this to Limits or choose another channel. [L]
- The plan was followed without deviations. [V]

Assumptions made when the task was created:
- Risk is `security`: the task covers the API key, the encryption password, a child process and its rights, and the
  deletion of an unencrypted budget copy. Amounts are checked but not changed. [L]
- `allow_deps: false`: only Node.js built-ins are needed. [L]
- The behaviour from T053 (L1 to L15, the library process invariants, V1 to V5) and ADR 0017 are the starting point
  and are not reopened, unless a checked fact contradicts them. [U]
- The work folder (T052) is used as it is. [U]
- The tests phase probably has to amend `push.boundaries.test.ts` (L1: `node:child_process`, the timer and the global
  `process`) and the tests that list the error kinds (`redirected`). The implement phase must not touch them. [L]

Facts checked since T053, on 2026-12-20, by reading documentation and source: `node.permission_model` [V] and
`node.system_ca` [V]. The SPEC and ADR 0017 now use them.

Tried in the spec phase on Node.js 26.13.1, without writing files. For the tests and implement phases:
- With `env: {}`, `--permission` and the message channel, messages worked both ways. Reading outside the granted
  directory, starting a process and starting a worker thread gave `ERR_ACCESS_DENIED`.
- Each path needs its own `--allow-fs-read`. A list with commas in one flag grants nothing.
- A stand-in can load the module's `.ts` files with `registerHooks`, as `tests/helpers/work-folder-child.ts` does. It
  worked under `--permission` when the directory of the files was granted.
- When a process cannot be started, the child process gave the events `error` and `close`, but no `exit`. `gone` must
  resolve then too.
- A limited process that sent SIGUSR1 to its parent opened the inspector there. With `--disable-sigusr1` on the parent
  it did not.
- Not tried: limits on writing (L12 tests them), and a connection with `--use-system-ca` (for the library calls).
