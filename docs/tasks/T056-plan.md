# Plan: T056 Actual sync: message channel over pipes

Three existing files in `src/actual-sync/` change. No new file, export (but `MAX_MESSAGE_LENGTH`) or dependency.
`library-client.ts` stays as it is: it already ends the process when a message is wrong or `undefined`, and gives
`failed` when the process is gone. The two ends of the channel only work together, so most tests with a real process
are red between steps 2 and 4.

## Steps (at most 7)

1. The maximum length: `library-messages.ts`. Done when "MAX_MESSAGE_LENGTH is 16777216" in `library.channel.test.ts`
   passes.
   - `export const MAX_MESSAGE_LENGTH = 16_777_216;` with the SPEC's comment, next to the message types.

2. The program's side: `library-serve.ts`. Done when the type check passes and "library-serve.ts uses node:net for
   descriptor 3 only" in `push.boundaries.test.ts` passes.
   - In `serveLibrary`: `new Socket({ fd: 3, readable: false, writable: true })` from `node:net`. The test forbids the
     words `connect`, `createConnection`, `createServer`, `Server` and `listen` in the code.
   - `send` writes `JSON.stringify({ id, result })` and a line feed in one `write`. `JSON.stringify` stays inside the
     `try` of `answer`, so a value that JSON cannot hold still gives `failed`.
   - Reading: `process.stdin.setEncoding("utf8")`, which also handles a character that is cut in two. Split only the
     new piece at line feeds and add to the kept text. Never search or split the kept text again for each piece,
     because an app message has no maximum length and that work would grow with its square.
   - End the process with `process.exit()` on `end` and on `error` of the standard input, and on `error` of
     descriptor 3. A killed app can show as an error instead of an end. Remove `process.send`, `process.connected` and
     the `message` and `disconnect` listeners.
   - Keep the imports from `library-messages.js` type-only, as now.

3. The line reader, a function inside `library-process.ts` that is not exported. Done when the type check and the lint
   pass; step 4 tests it.
   - It gets the pieces (bytes) and calls `onMessage` once for each whole line.
   - Find the line feeds as the byte `0x0a`. Decode every piece with one
     `TextDecoder("utf-8", { fatal: true, ignoreBOM: true })` and `stream: true`, without `stream` at the end of a line,
     so that a half character there throws. It is a global, so no import is needed.
   - Use the decoded piece only to check the bytes and to count UTF-16 code units. Keep the line as bytes in one
     `Buffer` that doubles when it is full. Do not collect the text with `+=` or in a list: see Risks.
   - Report a broken line with `onMessage(undefined)` as soon as it is known: wrong bytes, a count above
     `MAX_MESSAGE_LENGTH` (also without a line feed), or a `JSON.parse` that throws, which an empty line does too.
   - At the end of a line, decode the kept bytes strictly, let go of the buffer, then parse, then call `onMessage`. Call
     it outside the `try` around decoding and parsing, so that each line gives one call.
   - A `stopped` flag, set after a broken line and by `kill`, is checked before each line in the same piece. After it,
     nothing is kept and `onMessage` is not called again.

4. The app's side of the pipes: `startChild` and `libraryStarter` in `library-process.ts`. Done when all tests of
   `src/actual-sync` pass, so M1 to M5 and L1 to L16.
   - `stdio: ["pipe", "ignore", "ignore", "pipe"]`. Change nothing else in the options, the limits or the environment.
   - Attach the `exit` and `error` listeners of the child first. Then, if `child.stdin` is missing, return a process
     that drops messages, with that `gone`. Only after that check read `child.stdio[3]`: see Risks.
   - The type of descriptor 3 without an import of `node:stream`, which L1 does not allow:
     `child.stdio[3] as NonNullable<ChildProcess["stdout"]>`.
   - Both streams get an `error` listener that does nothing (an error event without a listener throws in the app) and a
     `close` listener that calls `kill`. `close` follows both the end and an error, after the lines that came before it.
     Do not react to `exit` in another way than now.
   - `send`: nothing after `kill` or when the stream is destroyed; otherwise one `write` of the JSON text and a line
     feed. Ignore the result of `write`: the SPEC gives the app's messages no maximum length, and one call waits at a time.
   - `kill`: set `stopped`, `child.kill("SIGKILL")`, destroy both streams, `child.unref()`. Safe to call again, also
     from inside `onMessage` and from the `close` listeners.
   - Remove the `message` listener with its handles, `child.send`, `child.connected` and `disconnect`. Correct the
     comments: `onMessage` gets `undefined` for a broken line.

5. Check everything, with no new code. Done when `pnpm check` passes and the points below are noted in Progress.
   - Run `library.channel.test.ts`, `library.channel-broken.test.ts` and `library.close.test.ts` three times in a row,
     because they depend on the order in which two processes run.
   - Once, inline with invented text: start a process in an app that has no free file descriptor, and check that nothing
     is thrown and `gone` resolves. If the command is refused, do not look for another way; say in Progress that it was
     not tried.
   - Search the module's source files for `ipc`, `process.send`, `.connected` and `disconnect`: none are left.

## Files to touch

- `src/actual-sync/library-messages.ts`: `MAX_MESSAGE_LENGTH`.
- `src/actual-sync/library-serve.ts`: standard input and descriptor 3 instead of the built-in channel.
- `src/actual-sync/library-process.ts`: two pipes, the line reader, the end of a pipe, `send` and `kill`.
- `docs/STATUS.md` and the Progress section of the task file, at the hand-off.

## Acceptance criteria

- [ ] M1 no built-in channel, only descriptors 0 and 3, `node:net` only in `library-serve.ts`, no new file or export but
      `MAX_MESSAGE_LENGTH`: met by steps 1, 2 and 4, checked by `library.channel.test.ts` ("M1") and
      `push.boundaries.test.ts` ("M1", "L1", "P13", "K1")
- [ ] M2 every broken line gives `invalid-response`, or `failed` for the next call; nothing is thrown and no marker is
      shown: met by steps 3 and 4, checked by `library.channel-broken.test.ts` ("M2")
- [ ] M3 answers arrive unchanged in any pieces, the exact maximum length, a missing line feed, two lines at once: met by
      steps 2, 3 and 4, checked by `library.channel.test.ts` ("M3" and "M3, Invariants")
- [ ] M4 a closed descriptor 3 or standard input ends the process without waiting for the limit: met by step 4, checked
      by `library.channel-broken.test.ts` ("M4")
- [ ] M5 a line of the maximum length with nested empty lists does not end an app with a heap of 1024 MB: met by steps 1,
      3 and 4, checked by `library.channel-broken.test.ts` ("M5")
- [ ] L1 to L16 also hold with the new channel: met by steps 2 and 4, checked by `pnpm test -- src/actual-sync`

## Risks

- A process that sends a long line one byte at a time: text collected with `+=` took about 33 bytes of heap for each
  piece, so a line of the maximum length could take over 500 MB before it is parsed. With the bytes in a growing buffer
  the heap stayed at a few MB. Measured inline with 4 million pieces on Node.js 26.13.1; the larger number is
  calculated. No test covers this, so a reviewer should look at it. [L]
- Other hostile JSON than in M5 could use more memory. Tried inline with a heap of 1024 MB and lines of the maximum
  length: lists of empty lists, empty objects, short lists, decimal numbers, and objects with one key, also numeric ones.
  The most was about 390 MB, for the reading of the JSON alone. This does not prove that no worse form exists. [L]
- Without a free file descriptor, Node.js 26.13.1 gives a child without `stdin` and `stdio` and reports the failure in a
  later `error` event. Reading `stdio[3]` first would throw in the app. Read in Node's own source, not tried: the
  command for it was refused in this session. Step 4 handles it; no approved test covers it. [L]
- For a start that fails because the folder does not exist, both streams do exist and then close by themselves. Tried
  inline. `kill` is then called for a process that never was, which must stay harmless. [L]
- An answer sent just before the process ends can be lost, because `exit` can come before the last piece is read. The
  SPEC allows this ("When the process ends by itself"). Do not wait for the pipe instead: a process that is gone must
  give `failed` at once. [L]
- `send` must never throw, but `JSON.stringify` throws above the longest text that Node.js can hold, about 500 million
  characters. A push would need over a million entries in one message for that. Accepted without extra code, and the
  old channel had the same limit. [L]
- The limits of the process protect the API key and the budget. Only `stdio` may change in `startChild`; if a test asks
  for a looser limit, stop and ask. Tried inline with `--permission` and `--allow-net`, and an empty environment: a
  program read from its standard input, wrote to descriptor 3 through `node:net` and had no `process.send`. [L]
- The approved tests are frozen. If one is red for another reason than the code, write a `TEST-DISPUTE:` line and stop.

## Open questions

The SPEC is unclear on two small points, which are also in the task's Progress. The tests accept both answers to the
first and do not cover the second. Without another answer, the implementer follows the recommendation.

- May wrong UTF-8 bytes be reported before their line has ended? Recommended: yes, at once, as for a line that is too
  long. The process is ended sooner, and nothing of the line has to be kept. The only other effect: when such a last line
  has no line feed and the pipe then ends, the call gives `invalid-response` instead of `failed`. [L]
- Is a line that begins with a UTF-8 byte order mark broken? Recommended: yes. `JSON.parse` refuses the mark (tried
  inline), the app's own program never writes one, and dropping it would change what arrived. [L]

## Check commands

- `pnpm typecheck` and `pnpm lint` after steps 1 to 3; `pnpm check:fast` is expected to be red until step 4
- `pnpm test -- src/actual-sync` after step 4
- `pnpm check` before `/end-session`
