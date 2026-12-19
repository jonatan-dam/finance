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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers the API key, the encryption password, network access, a child process, a new
  dependency and an unencrypted budget copy on disk. Amounts pass through unchanged. [U]
- `allow_deps: false`: this task writes no code. The implementation task needs `allow_deps: true`, with a version
  that is at least 7 days old. [L]
- ADR 0015, ADR 0016 and the requirements in "The client" are the starting point and are not reopened, unless a
  checked fact contradicts them. [U]

Fact checked since T051: `actual.api.redirects` [V]. The library follows redirects, also to another host or from
https to http, and then still sends the API key. This conflicts with the requirement that the key goes only to the
configured server, unless the client prevents it. The SPEC's open questions still show the fact as [?] and should be
updated.

Questions for the spec phase:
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
