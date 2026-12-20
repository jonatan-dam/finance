# Plan: T054 Actual sync: implement the library process

Four new files in `src/actual-sync/`. No existing source file changes. `push.boundaries.test.ts` and
`library.types.test.ts` need all four files, so some tests stay red until step 5.

## Steps (at most 7)

1. Messages and checks: `library-messages.ts`. Done when `library.types.test.ts` passes for this file.
   - Copy `LibraryStart`, `ToLibrary`, `LibraryErrorKind` and `FromLibrary` literally from the SPEC. The type test
     compares them strictly.
   - One helper: is this an object (not null, not a list) with exactly these own keys (`Object.keys`)?
   - One check per value form, as type guards: `open`, `accounts`, `entries`, null. Amounts with `isMoney` from
     `src/core/index.ts`, dates with `isValidDate` from `./dates.js` after a check that the value is a string. Ids are
     not empty and different (`Set`).
   - The nine error kinds as a `Set` of strings, built from an object that `satisfies Record<LibraryErrorKind, …>`, so
     that a new kind fails the type check. No `in` and no plain property lookup: `"toString"` is not a kind.
   - `checkAnswer(message, id, isValue)` gives a fresh `ClientResult` with only `ok` and `value` or `error`, or null
     for a wrong message. No imports but the module's own files and `core`.

2. The program's side: `library-serve.ts`. Done when `library.types.test.ts` passes for this file.
   - `LibraryCalls` literally as in the SPEC. `serveLibrary` listens to `message` and `disconnect` on the global
     `process`; a `switch` on `call` gives each message to the function with the same name.
   - Put the call in an `async` function with `try`/`catch`, so that a throw and a rejection both become `failed`.
     Never read or send the exception. The function's result is passed on as it is; the app checks it.
   - `process.send` gets a callback that ignores errors. If sending throws, for example for a value that JSON cannot
     hold, answer `failed`.
   - On `disconnect`: `process.exit()`. Also check `process.connected` at the start, because the app can be gone before
     `serveLibrary` is called.

3. Starting and ending: `library-process.ts`. Done when the tests in `library.process.test.ts` that use only
   `libraryStarter` pass (cannot be started, drops messages), and "L16 libraryStarter" in `library.open.test.ts`.
   - `libraryStarter` checks `entry` and every path in `readable`: starts with `/` and has no `*`. Otherwise
     `RangeError` with a fixed text. `node:path` is not allowed here. Copy the list, so a later change has no effect.
   - `spawn(process.execPath, [...flags, entry], …)` with `cwd` the folder and `stdio`
     `["ignore", "ignore", "ignore", "ipc"]`. Not `fork`: it passes on the app's Node.js options by default.
   - Flags: `--permission`, one `--allow-fs-read=` for the folder and for each path in `readable`,
     `--allow-fs-write=` for the folder only, `--allow-addons`, `--allow-net`, `--use-system-ca`.
   - Environment empty. Node.js adds `NODE_V8_COVERAGE` from the app's environment by itself [L]; an own key
     `NODE_V8_COVERAGE: undefined` prevents it [L]. No test covers this: check it once by hand (see Risks).
   - `gone` resolves at `exit`, or at `error` when `pid` is undefined (not started). An `error` listener stays on, so
     that a failed `send` or `kill` is never thrown. When `spawn` itself throws, give a process that is already gone.
   - `send`: nothing unless `child.connected`; otherwise `child.send(message, callback)` with a callback that ignores
     errors.
   - `kill`: SIGKILL first, then `disconnect()` if connected, then `unref()`, so that neither the channel nor a process
     that does not go away keeps the app running. `exit` still comes while the app runs [L].
   - `message`: pass on only the message. If a handle came with it, close it at once (`destroy` for a socket, `close`
     for the others), because an open one would keep the app running.

4. The client without `close`: `library-client.ts`. Done when `library.open.test.ts`, `library.answers.test.ts` and
   `library.calls.test.ts` pass, apart from what they check with `close`.
   - Check `stepTimeoutMs` first (`RangeError` with a fixed text). Keep all state in the closure and return a plain
     object of functions, so that `inspect` shows no value. Name no variable `globalThis`, and use no `Date`.
   - State: `new`, `open` or `ended`; the started process with its folder, or null; the one call in progress (id, check,
     resolve, timer), or null; the last id. Set the call in progress synchronously, before anything is awaited.
   - `settle(result)` is the only place that ends a call: it clears the timer and the call, then resolves.
   - `end(result)` is the only place that ends the process: state `ended`, then `settle(result)`, then `kill` once.
     Used by the time limit (`timeout`), a wrong message (`invalid-response`), `gone` (`failed`), a failed `open` and
     `close`. The order matters: the interrupted call must give its result before `close` does.
   - `open`: only from `new`. Start the timer, then `openWorkFolder`; an error from it ends the call with that kind,
     without a process. A `*` in `path`: `remove`, then `work-folder`. Otherwise start the process and send message 1.
   - A message is ignored when the state is `ended`. Without a call in progress, or when `checkAnswer` gives null, it
     ends the process. A good answer to `open` makes the state `open`; an error from `open` ends the process at once
     (see Risks).

5. `close`: `library-client.ts`. Done when `library.close.test.ts`, `library.properties.test.ts`,
   `library.types.test.ts` and `push.boundaries.test.ts` pass.
   - Keep the promise of the first `close` and give the same one to later calls.
   - Without an open work folder: state `ended`, and `ok` with null.
   - Otherwise `end(failed)`. Then `gone` leads to `folder.remove()`, always, also after the limit. The result is the
     first of that and a timer that gives `timeout`. Clear the timer when the folder is removed.
   - Nothing else calls `remove`, apart from the `*` case in step 4.

6. Real processes and the whole check: fix what is left in the four files. Done when `library.process.test.ts`,
   `library.limits.test.ts`, `library.output.test.ts` and `library.examples.test.ts` pass, then `pnpm check`.
   - Run `pnpm test -- src/actual-sync` three times, because these tests depend on timing.
   - Do the two checks by hand under Risks (coverage variable, broken message) and write the results with a label in
     Progress.

## Files to touch
- `src/actual-sync/library-messages.ts` (new): types of the messages, and checks of the answers.
- `src/actual-sync/library-serve.ts` (new): `LibraryCalls`, `serveLibrary`.
- `src/actual-sync/library-process.ts` (new): `LibraryProcess`, `StartLibrary`, `LibraryProgram`, `libraryStarter`.
- `src/actual-sync/library-client.ts` (new): `ActualClientOptions`, `createLibraryClient`.
- `docs/STATUS.md` and the Progress section of the task file.

Not touched: `index.ts` (no new export), `types.ts` (already has `redirected`), `work-folder.ts`, SPEC, tests.

## Acceptance criteria
- [ ] L1 files, exports, imports, timer and global `process`: met by steps 1 to 5, checked by
      `push.boundaries.test.ts`, `library.types.test.ts`, `run.types.test.ts`
- [ ] L2 creating and opening, wrong time limits: met by step 4, checked by `library.open.test.ts`
- [ ] L3 each call reaches its function and gives its value or error kind: met by steps 1, 2 and 4, checked by
      `library.calls.test.ts`, `library.process.test.ts`
- [ ] L4 wrong messages: met by steps 1 and 4, checked by `library.answers.test.ts`
- [ ] L5 time limit: met by step 4, checked by `library.calls.test.ts`, `library.process.test.ts`
- [ ] L6 the process ends by itself or cannot be started: met by steps 3 and 4, checked by `library.calls.test.ts`,
      `library.process.test.ts`
- [ ] L7 calls out of order: met by step 4, checked by `library.calls.test.ts`
- [ ] L8 `close` ends the process, then removes the folder: met by step 5, checked by `library.close.test.ts`,
      `library.process.test.ts`
- [ ] L9 `close` during a call, twice, and without a folder: met by step 5, checked by `library.close.test.ts`
- [ ] L10 a process that does not go away: met by step 5, checked by `library.close.test.ts`
- [ ] L11 what the process is given: met by steps 3 and 4, checked by `library.limits.test.ts`
- [ ] L12 what the process may do: met by step 3, checked by `library.limits.test.ts`
- [ ] L13 no text or option value leaks: met by steps 2, 3 and 4, checked by `library.output.test.ts`
- [ ] L14 no process stays behind: met by steps 2, 3 and 5, checked by `library.output.test.ts`
- [ ] L15 examples V1 to V6: met by step 6, checked by `library.examples.test.ts`
- [ ] L16 paths with a `*`: met by steps 3 and 4, checked by `library.open.test.ts`
- [ ] Invariants of the library process: met by steps 4 and 5, checked by `library.properties.test.ts`

## Risks
- The Node.js details marked [L] in this plan come from knowledge of its source. They were not tried in this phase,
  because the guard for this role refused the small test scripts.
- A process that writes something other than JSON on the message channel may cause an uncaught exception in the app
  [L]: see Open questions. By hand in step 6: a child that writes a line of invented text to the channel's file
  descriptor. Use only commands that the guard allows; if it refuses, leave the point as [L].
- `NODE_V8_COVERAGE` in the app's environment may reach the process [L]. The SPEC wants an empty environment. The
  value is a path, not a secret. By hand in step 6: start a child with and without the own key and compare.
- A failed `open` ends the process at once, not only at `close`. The SPEC leaves this open and the tests accept both.
  Chosen because the process then holds the key for a shorter time, and one function ends it in all cases. The folder
  stays until `close`. [L]
- `isMoney` also refuses −0, which "a safe integer" in the SPEC allows. JSON written by Node.js never holds −0, so
  only a wrong process could send it. [L]
- `exit` can come before the last answer is read. The call then gives `failed`, as the SPEC allows. [L]
- The tests with real processes depend on timing; V3 starts a process within 500 ms [U]. If one fails only now and
  then, do not change the test or the limit: write a `TEST-DISPUTE:`.
- If a limit of the permission model does not hold in `library.limits.test.ts`, stop and ask. Never loosen a flag.

## Open questions
1. Broken data on the message channel. The SPEC says that every message is checked, but Node.js reads the JSON before
   the app sees the message. A compromised library that writes something else on the channel probably makes the app
   stop with an uncaught exception [L]. `close` is then not called, so the unencrypted budget copy stays until the next
   run, and the error text on the app's standard error can hold a piece of what was written. The SPEC already accepts
   that such a library can stop the app with a signal (§ Library process, Limits), but it does not name this way or the
   text. Avoiding it needs a channel of our own instead of the one in Node.js, which is a change of the SPEC.
   Recommendation: implement as planned, and let the follow-up spec task for the library calls add this to Limits.

## Check commands
- `pnpm test -- src/actual-sync/<file>` for the tests named in the step; `pnpm check:fast` after each step (red until
  step 6, as explained at the top); `pnpm check` before /end-session
