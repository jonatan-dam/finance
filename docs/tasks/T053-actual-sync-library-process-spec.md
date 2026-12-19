---
id: T053
title: "Actual sync: library client in its own process (spec)"
module: actual-sync
type: spec-only
risk: security
spec: src/actual-sync/SPEC.md#the-client
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal
Write the spec for the library client: the implementation of the client interface in § Connection with
`@actual-app/api`, which runs in a child process of its own, one per run. Turn "Requirements for the library client"
in `src/actual-sync/SPEC.md` into testable criteria: the life of the process, how each call maps to the library,
error kinds, time limits, `close` at any time, and where the API key and the encryption password may go. Decide how
the key is protected when a server answers with a redirect, and how the client is tested without a real server. No code.

Not in this task:
- Code: a follow-up implementation task, which adds `@actual-app/api` to `package.json` (`allow_deps: true`).
- The work folder, which is implemented (T052). The client uses `openWorkFolder` as it is.
- The config fields in the SPEC's § Config options: a follow-up config task.
- Storing the `pushed` list, resolving the secrets, handling stop signals, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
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

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, done. It waits for approval at the spec gate.
- **Done:** the interview was answered. The SPEC has a new § Library process (API, rules, criteria L1 to L15,
  invariants, examples V1 to V5), § Requirements for the library calls for the follow-up, the error kind `redirected`
  and updated open questions. ADR 0017 is proposed. Four placeholder facts were added.
- **Next step:** the owner approves or rejects the spec, then creates the follow-up tasks listed below.
- **Failing checks:** none. Run: the tests of `src/facts`, `push.boundaries.test.ts` and `pnpm public:check`. The full
  `pnpm check` was not run.
- **Files changed:** `src/actual-sync/SPEC.md`, `src/actual-sync/CLAUDE.md`, `docs/adr/0017-actual-process-limits.md`,
  `data/facts.json`, `docs/tasks/T053-actual-sync-library-process-spec.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
Decided by the owner in the interview (2026-12-19), recorded in ADR 0017:
- The task is split. T053 covers the library's process; the calls to the library get a spec task of their own.
- A refused redirect has its own error kind, `redirected`.
- Certificates: the operating system's store is trusted too, without a config option.
- Node's permission model is required. If the library does not work with it, the implementation stops and asks.
- Tests of the library calls: a stand-in library, a small localhost server, and one check by hand with an invented
  budget before first use.
- `close` ends the process at once, without the library's own shutdown.

Settled by the spec-writer, for the owner to check at the gate:
- 15 criteria after the split. A further split was not proposed: start, time limits and `close` are one state machine
  and can only be tested together. [U]
- `close` gives `timeout` when the process does not go away. The folder and the lock stay until it does, and the
  folder is then still removed. [U]
- A message of the wrong form ends the process, because it can mean a changed library or a compromised one. [U]
- Nothing new is exported from `index.ts` until the real program exists. [U]
- `stepTimeoutMs` is at most 2147483647, because Node.js fires a longer timer at once. [L]

New placeholder facts [?]: `node.permission_model` and `node.system_ca` (check them before the library process is
implemented), `actual.api.read_write_methods` and `actual.api.dependencies` (before the spec of the library calls).

Follow-up tasks to create:
- "Actual sync: implement the library process" (feature, risk security, no new dependency).
- "Actual sync: calls to the library (spec)".
- "Config: Actual account mapping and run settings" (already listed in T049).

Tried in the spec phase on Node.js 26.13.1, in memory, with invented keys and localhost servers. The library itself was
not run, so what this means for the library is [L]:
- A plain `fetch` repeats a POST with its key header at another origin after a 307. A replacement that refuses every
  other origin and sets `redirect: "error"` stops it: the second server got no request.
- Under `--permission` with `--allow-net` and `--allow-addons`, reading a file, starting a process and starting a
  worker thread were refused, and `fetch` worked. Node.js warns that add-ons can get around the model and that
  `--allow-net` is experimental. `--allow-net` was used without a host, so it does not limit the network to one server.
  Limits on writing were not tried.
- A child process with an empty environment gets messages from the app, and can end itself on the `disconnect` event.
  Tried with a normal disconnect, not with a killed parent process.
- `tls.setDefaultCACertificates` and the flag `--use-system-ca` exist; neither was tried with a certificate.

Idea for the spec of the library calls, not decided [U]: `open` also calls `sync()` after the download, so that the
budget is as the server has it now and a failure shows before anything is written.

Assumptions made when the task was created:
- Risk is `security`: the task covers the API key, the encryption password, network access, a child process, a new
  dependency and an unencrypted budget copy on disk. Amounts pass through unchanged. [U]
- `allow_deps: false`: this task writes no code. The implementation task needs `allow_deps: true`, with a version
  that is at least 7 days old. [L]
- ADR 0015, ADR 0016 and the requirements in "The client" are the starting point and are not reopened, unless a
  checked fact contradicts them. [U]

Fact checked since T051: `actual.api.redirects` [V]. The library follows redirects, also to another host or from
https to http, and then still sends the API key. This conflicts with the requirement that the key goes only to the
configured server, unless the client prevents it.

Questions at task creation (settled above, or moved to the open questions in the SPEC):
- How a redirect is refused or made harmless, so that the key never leaves the configured server. [?]
- Whether the library works on the Node.js version in `package.json`, and what its indirect dependencies are. [?]
- Whether the library works under Node's permission model, which could limit its process to the work folder. [?]
- How a server certificate from a private authority is accepted, when the process inherits no environment. [?]
- How the child process notices that the app's process is gone, and how `close` makes sure that it has ended before
  the work folder is removed. [?]
- How messages from the child process are checked before the app uses them. [?]
- How the parts that use the library are tested without a real server or real credentials. [?]
- Very long record ids as `imported_id` are untested. If they do not fit, a shorter form is needed, which also
  changes § Push. [?]
- Whether the task should be split, for example into the process and the calls to the library. T051 was split for
  its size. [U]
