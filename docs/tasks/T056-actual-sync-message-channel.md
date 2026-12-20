---
id: T056
title: "Actual sync: message channel over pipes"
module: actual-sync
type: feature
risk: security
spec: src/actual-sync/SPEC.md#library-process
allow_deps: false
paths: []
created: 2026-12-20
---
## Goal
Implement "Message channel" in § Library process of `src/actual-sync/SPEC.md` (specified in T055). Replace Node's
built-in message channel between the app and the library process with two plain pipes: the process's standard input and
file descriptor 3, with one JSON message per line and a maximum length. Broken data or a failing pipe must never throw
in the app, so `close` can always remove the budget copy. It is built and tested with stand-in programs and invented
values only, without the Actual library.

Not in this task:
- The program that loads `@actual-app/api`, and the export of `createActualClient` (§ Library calls, B1 to B13): the
  next task, with `allow_deps: true`.
- The config fields for the work directory, the account mapping and the run settings: a follow-up config task.
- The handler for stop signals, storing the `pushed` list, the push command, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the channel carries the API key, the encryption password and budget data, and the app reads data
  from a process that it does not trust. [L]
- `allow_deps: false`: only Node.js built-ins are needed. [L]
- The criteria are M1 to M4, and L1 to L16 must also hold with the new channel. L1 and L11 were amended in T055. The
  owner settled the choice of channel in T055 (ADR 0017); it is not reopened, unless a checked fact contradicts it. [L]
- The code changes are in `library-process.ts`, `library-serve.ts` and `library-messages.ts`
  (`MAX_MESSAGE_LENGTH`). `library-client.ts` already checks every message, so it probably needs no change. [U]
- The tests phase probably has to amend existing tests: the import rules (`library-serve.ts` may now import
  `node:net`), and the stand-ins that use the built-in channel in `library.process.test.ts` and
  `library.examples.test.ts`. The implement phase must not touch them. [L]
- The three facts that are still [?] (`actual.api.open_methods`, `actual.api.payee_name`,
  `actual.api.offline_budget`) are for the library calls and do not block this task. [L]

Tried in T055, inline and with invented text: messages over both pipes worked with the limits of § Library process and
an empty environment, also one of 5 million characters, and the app caught a broken line. [L]
