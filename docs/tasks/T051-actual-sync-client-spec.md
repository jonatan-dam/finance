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
Write the spec for the client that implements `ActualClient` with `@actual-app/api`, as testable criteria in
"The client" of `src/actual-sync/SPEC.md`. It defines how each client call maps to the library, how library
errors become `ActualClientErrorKind` values, and how time limits and console output are handled. It also
defines the private work folder for the unencrypted budget copy: how it is created, locked against a second
run, deleted in `close`, and cleaned up after a crash. No code.

Not in this task:
- Code, and adding `@actual-app/api` to `package.json`: the implementation task.
- The config fields in the SPEC's § Config options: a follow-up config task.
- Storing the `pushed` list, resolving the secrets, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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

Questions the spec has to settle:
- Whether a library call can be stopped after the time limit, or the library needs its own process for that.
  Work that continues must not outlive `close` or leave a budget copy behind. [?]
- How to keep the library's warnings and errors off the console, since they can hold budget data and ids.
- How `busy` is detected, and how a folder left by a crash is told apart from one that is in use.
- What `open` and `close` do when the work directory is missing, is a symbolic link, is readable by other
  users or lies inside the repository.
- How the parts that use the library are tested without a real server or real credentials.
- Very long record ids as `imported_id` are untested [?]. If they do not fit, a shorter form is needed, which
  also changes § Push.
