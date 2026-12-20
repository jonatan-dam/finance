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
- **Phase and state:** merge gate: status written as merged
- **Done:** M1 to M5 are implemented, and L1 to L16 hold with the new channel. Commits: "T056: maximum length of a
  message" and "T056: message channel over two pipes, with a strict line reader". No test was changed in the
  implement phase; one was changed later (see Decisions).
- **Next step:** the review and the security pass. Points without a test, for the reviewers: the memory use of a long line
  that is sent one byte at a time, and the byte order mark.
- **Failing checks:** none. `pnpm check` passes. `library.channel.test.ts`, `library.channel-broken.test.ts` and
  `library.close.test.ts` also passed three more times in a row.
- **Files changed:** `src/actual-sync/library-messages.ts`, `src/actual-sync/library-serve.ts`,
  `src/actual-sync/library-process.ts`, `docs/tasks/T056-actual-sync-message-channel.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
Decided in the implement phase, as the approved plan recommends:
- Wrong UTF-8 bytes are reported at once, before their line has ended. [L]
- A line that begins with a UTF-8 byte order mark is broken. [L]
- No deviation from the plan in the code. Steps 3 and 4 are one commit together with step 2, because the two ends only
  work together.

Tried in the implement phase, inline on Node.js 26.13.1 with invented values: an app with 0 to 12 free file descriptors
started a process whose program does not exist. Nothing was thrown, and `gone` resolved each time. [L]

Changed after approval by the owner (2026-12-20), after the CI check of the pull request failed:
- The test for M1 in `library.channel.test.ts` no longer counts a descriptor above 3 that the app had open under the same
  number with the same target before it started the process. Such a descriptor can come from the program that started the
  app. Descriptors 0 to 3 always count (narrowed after review round 1). An inherited pipe or
  socket with a high number gave the same failure locally [L]; the number in the CI log was not read [U].
  The test would not notice a descriptor that the app itself opened before that and passes on under the same number.
- Open, not for this task: the library process can inherit descriptors from the program that starts the app. Look at
  this in the task for the push command. It is also in the SPEC's § Open questions and in `docs/STATUS.md`.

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

Decided by the test-writer, for the owner to check at the gate:
- The tests of the app's side use a stand-in that reads and writes the two pipes by itself, without `serveLibrary`, so a
  mistake that both sides share is noticed. [L]
- "Nested empty lists" in M5 is tested in two shapes: one inside the other, and next to each other in one list. [L]
- "Used only for descriptor 3" in M1 is checked by the open descriptors of a stand-in and by a search in
  `library-serve.ts` for names that make a connection or a server. [L]

Decided by the planner, for the owner to check at the gate:
- The app keeps a line as bytes in a growing buffer, not as text. Text that arrives one byte at a time took about 33
  bytes of heap for each piece (measured inline), which could use up the memory before a line is too long. [L]
- `library-client.ts` does not change. When a pipe closes, `library-process.ts` ends the process itself, and the client
  sees that the process is gone. [L]
- After a broken line the app reads nothing more from that process. [L]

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
