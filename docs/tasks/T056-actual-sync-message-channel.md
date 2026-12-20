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
From `src/actual-sync/SPEC.md` § Acceptance criteria, "The client: message channel (T055, amended in T056)". L1 to L16
of the library process must also hold with the new channel.

- [ ] M1 The process has no built-in message channel: in a stand-in, `process.send` is undefined, and of its open file
      descriptors only 0 (the standard input) and 3 are sockets or pipes to the app. `library-serve.ts` imports
      `node:net`, used only for descriptor 3, and no other built-in. No file and no exported name is added, apart from
      `MAX_MESSAGE_LENGTH` in `library-messages.ts`, which is 16777216.
- [ ] M2 Each of these lines from a real stand-in during a call gives `invalid-response` and ends the process, and
      `close` then gives `ok` and removes the folder: a text that is not JSON, an empty line, half a message, a right
      answer with a byte in a text that is not valid UTF-8, and a line that is too long and never ends. Between two
      calls, such a line ends the process, and the next call gives `failed`. The app has no uncaught exception or
      unhandled rejection, and a marker in the line is in no output or result.
- [ ] M3 An answer arrives unchanged when it is sent in pieces of any size, also when a piece ends inside a character,
      and when its texts hold line feeds, quotes, U+2028 and characters outside the basic plane. An answer of exactly
      `MAX_MESSAGE_LENGTH` is used; one that is one longer is broken. A right answer without its line feed gives
      `timeout` at the limit. Two lines at once during a call: the first is the answer, the second ends the process.
- [ ] M4 When a stand-in closes file descriptor 3 but keeps running, the app ends it, and the call in progress gives
      `failed` without waiting for the limit; between two calls, the next call gives `failed`. An answer that was sent
      whole just before the closing is used, and one without its line feed is not. When a stand-in closes its standard
      input but keeps running, it can still answer the call in progress; the next call gives `failed` without waiting
      for the limit, and the process is ended. In all these cases nothing is thrown, and `close` works as in L8.
- [ ] M5 In an app with a heap limit of 1024 MB (`--max-old-space-size`), a line of exactly `MAX_MESSAGE_LENGTH` that
      is valid JSON and holds only nested empty lists gives `invalid-response`. The app keeps running, and `close` gives
      `ok` and removes the folder.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waiting for the owner at the spec gate.
- **Done:** the interview was answered. "Message channel" in the SPEC has a lower maximum length and rules for wrong
  UTF-8 and for a pipe that ends or fails. M1, M2 and M4 are more exact, and M5 is new. ADR 0017 gives the reason for the
  maximum length. Commit: "T056: hand-off spec".
- **Next step:** the owner approves or rejects the spec. Then the tests phase writes tests for M1 to M5 and amends the
  import rules in `push.boundaries.test.ts`.
- **Failing checks:** none known. Only `pnpm public:check` was run, because no code changed.
- **Files changed:** `src/actual-sync/SPEC.md`, `docs/adr/0017-actual-process-limits.md`,
  `docs/tasks/T056-actual-sync-message-channel.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
Decided by the owner in the interview (2026-12-20):
- `MAX_MESSAGE_LENGTH` becomes 16777216 characters instead of 67108864, because reading a hostile line of the old length
  can end the app for lack of memory. This caps one account at about 50,000 entries [L]. M5 tests it.
- A line that is not valid UTF-8 is broken, like text that is not JSON. Wrong bytes are never replaced.
- When the process closes the pipe with its answers, the app ends it at once and the call gives `failed`.

Settled by the spec-writer, for the owner to check at the gate:
- A pipe that fails, for example because the process closed its standard input, is treated the same way: the process is
  ended and the call gives `failed`. The app notices a closed standard input only at the next message. [L]
- A last line without its line feed is dropped when the pipe ends. [U]
- The app's own messages have no maximum length, because the app's own code makes them. [U]
- 5 criteria, so no split. No new public facts and no config options.

Tried in this phase on Node.js 26.13.1, inline, with invented text and without the library: the memory use at both
lengths, wrong UTF-8 bytes (replaced silently by default), a closed descriptor 3, a closed standard input, and an app
killed during a call. Results are in the SPEC's § Open questions. [L]

Assumptions made when the task was created:
- Risk is `security`: the channel carries the API key, the encryption password and budget data, and the app reads data
  from a process that it does not trust. [L]
- `allow_deps: false`: only Node.js built-ins are needed. [L]
- The criteria are M1 to M4 (M5 was added in the spec phase), and L1 to L16 must also hold with the new channel. L1 and
  L11 were amended in T055. The owner settled the choice of channel in T055 (ADR 0017); it is not reopened, unless a
  checked fact contradicts it. [L]
- The code changes are in `library-process.ts`, `library-serve.ts` and `library-messages.ts`
  (`MAX_MESSAGE_LENGTH`). `library-client.ts` already checks every message, so it probably needs no change. [U]
- The tests phase has to amend the import rules in `push.boundaries.test.ts` (`library-serve.ts` may now import
  `node:net`). `library.process.test.ts` and `library.examples.test.ts` only use `send` of `LibraryProcess`, and the
  built-in channel in `tests/helpers/library.ts` and `library-app.ts` belongs to the test programs, so these probably
  need no change (corrected in the spec phase by a text search). The implement phase must not touch tests. [L]
- The three facts that are still [?] (`actual.api.open_methods`, `actual.api.payee_name`,
  `actual.api.offline_budget`) are for the library calls and do not block this task. [L]

Tried in T055, inline and with invented text: messages over both pipes worked with the limits of § Library process and
an empty environment, also one of 5 million characters, and the app caught a broken line. [L]
