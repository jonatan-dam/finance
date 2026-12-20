---
id: T055
title: "Actual sync: calls to the library (spec)"
module: actual-sync
type: spec-only
risk: security
spec: src/actual-sync/SPEC.md#requirements-for-the-library-calls
allow_deps: false
paths: []
created: 2026-12-20
---
## Goal
Write the spec for the program that loads `@actual-app/api` in the library process and for what each of the seven
client calls does there. Turn "Requirements for the library calls" in `src/actual-sync/SPEC.md` into testable criteria:
login, the replaced `fetch` that refuses redirects and other servers, the mapping of accounts and transactions, the
error kinds, `sync`, and the export of `createActualClient`. Also decide what the app does when broken data arrives
on the message channel, and how the calls are tested without a real server. No code.

Not in this task:
- Code: a follow-up implementation task, which adds `@actual-app/api` to `package.json` (`allow_deps: true`).
- The config fields in the SPEC's § Config options: a follow-up config task.
- Storing the `pushed` list, resolving the secrets, handling stop signals, the push command with `--disable-sigusr1`,
  and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers the API key, the encryption password, network access, a new dependency and an
  unencrypted budget copy on disk. It also maps amounts, which must reach Actual unchanged as integer øre. [U]
- `allow_deps: false`: this task writes no code. The implementation task needs `allow_deps: true`, with a version
  that is at least 7 days old. [L]
- The implemented work folder (T052) and library process (T054), and ADR 0014 to ADR 0017, are the starting point and
  are not reopened, unless a checked fact contradicts them. The message channel is the exception, see below. [U]

Found in T054, to settle in this spec:
- Text that is not JSON on the message channel gives an uncaught exception in the app, and the error message holds
  that text. `close` is then not called, so the budget copy stays until the next run. The spec adds this to Limits or
  chooses another channel. [L]
- `library-process.ts` keeps `NODE_V8_COVERAGE` from reaching the child process, but no test covers it. Decide whether
  a criterion is needed. [L]

Facts to use, checked by reading source and documentation, without running the library:
`actual.api.read_write_methods`, `actual.api.dependencies`, `actual.api.redirects`, `actual.api.api_key_login`,
`actual.api.error_codes`, `actual.api.sync_behaviour`, `actual.api.import_matching`, `actual.api.console_output`,
`node.permission_model` and `node.system_ca` [V].

Idea from T053, not decided: `open` also calls `sync()` after the download, so that the budget is as the server has it
now and a failure shows before anything is written. [U]

Open questions for the spec phase (see also § Open questions in the SPEC):
- Whether the library uses a `fetch` that was replaced before it is loaded [L], and whether it works under the
  permission model with the limits of § Library process [?]. The library is not installed, so this task can only write
  criteria that show it; if one fails, the implementation stops and asks.
- Whether the library runs on the Node.js version in `package.json`, and whether it starts worker threads. [?]
- Whether the way pnpm links packages puts symbolic links in `readable` that lead out of it. [?]
- Whether very long record ids fit as `imported_id`. If not, a shorter form is needed, which also changes § Push. [?]
- Whether a connection works with `--use-system-ca` under the permission model. [L]
- Whether the task should be split, as T051 and T053 were for their size. [U]
