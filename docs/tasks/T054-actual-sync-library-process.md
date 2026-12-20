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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers the API key, the encryption password, a child process and its rights, and the
  deletion of an unencrypted budget copy. Amounts are checked but not changed. [L]
- `allow_deps: false`: only Node.js built-ins are needed. [L]
- The behaviour from T053 (L1 to L15, the library process invariants, V1 to V5) and ADR 0017 are the starting point
  and are not reopened, unless a checked fact contradicts them. [U]
- The work folder (T052) is used as it is. [U]
- The tests phase probably has to amend `push.boundaries.test.ts` (L1: `node:child_process`, the timer and the global
  `process`) and the tests that list the error kinds (`redirected`). The implement phase must not touch them. [L]

Facts checked since T053, on 2026-12-20, by reading documentation and source, not by running them:
`node.permission_model` [V] and `node.system_ca` [V]. For the spec phase:
- The SPEC's open questions and ADR 0017 still call both facts [?]. ADR 0017 still says "proposed", while
  `docs/STATUS.md` says accepted.
- A directory that exists at startup is granted with everything in it. One that does not exist is granted only as
  that exact path, so the work folder must exist before the process starts; `open` already does this. [V]
- A `*` in a granted path grants everything with that beginning, and the rest of the path is ignored. The SPEC does
  not say what happens when a path in `readable`, or the work directory, contains a `*`. [V]
- Symbolic links are followed out of the granted paths. `readable` should therefore hold no links that lead
  elsewhere. Whether this matters for how pnpm links packages is for the spec of the library calls. [?]
- The message channel needs no permission. [V] A run with messages under the model was not part of that check; L12
  tests it.
- The process can still signal other processes of the same user, and SIGUSR1 makes a Node.js process open its
  inspector. [V] With network access, a compromised library could take over the app's own process that way. [L] The
  "Limits" paragraph of § Library process does not mention this.
- `--use-system-ca` needs no environment variable. [V] That it works under the permission model is [L]; a real
  connection was not tested.

Questions for the spec phase:
- Where the inspector risk belongs: starting the app with `--disable-sigusr1` closes that way, and a separate user for
  the library also stops other signals [L]. The app's start command is outside this module, so this may become a
  follow-up task with only the limit described here. [U]
- Whether a path with a `*` is refused, and with which error kind. [?]
