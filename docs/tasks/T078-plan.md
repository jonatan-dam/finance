# Plan: T078 Consent command: entry file and hidden prompt in a terminal

Spec: `src/consent-command/SPEC.md` §Entry file and §Terminal (CC19, CC20, CC31 to CC39, E1 to E7, Q1 to Q12). The approved
tests are frozen. New are `terminal.ts`, `main.ts`, two constants and one script. No dependency, config option, fact, outside
host or listening port is added. `src/import-command/main.ts` is the model for `main.ts`.

## Steps (at most 7)
1. A question from start to end, with visible lines: `src/consent-command/limits.ts`, new `src/consent-command/terminal.ts`. Done
   when `terminal.visible.test.ts` and the visible cases of `terminal.ends.test.ts` and `terminal.drops.test.ts` pass.
   - `limits.ts` gets the 100 ms of quiet input and the 16384 characters of a hidden line. `terminal.ts` exports only `createAsk`
     and `TerminalParts`, and imports only `./limits.js` and the type from `./types.js`.
   - `createAsk` adds listeners for `end`, `error` and `close` of the input once, and never removes them. They set `gone` for good
     and tell the open question. A `setRawMode` or `write` that throws does the same. Two small functions, for the mode and for
     writing, catch this and return whether the question can go on (`!gone`). `setRawMode` is called on `input`, which it needs
     as `this`.
   - `ask` gives null at once, with nothing written and the mode not touched, when `signal` is aborted, the input is `gone`, or
     `setRawMode` is missing.
   - A question is one object of callbacks, not a chain of awaits: several pieces can come in one turn, and none may fall between
     two steps. It is in one of four states: `before` (step 2), `line` (step 4), `after` (step 6), `over`.
   - Start: raw mode on; only when that worked, add the `data` listener, call `input.resume()` and start the quiet timer. A listener
     alone does not start an input that was paused before.
   - The timer runs in `before` and `after`, and starts again at each piece. When it fires in `before`: for a visible question
     raw mode off; write the prompt; state `line`, with a new decoder. When it fires in `after`: end the question.
   - A piece in `before` or `after` is dropped. The byte 0x03 in it calls `interrupt`; in `before` the state then becomes `after`
     with the answer null, without a prompt or line break.
   - The line ends (Enter, or null): do nothing unless the state is `line`. Set `after` and the answer first; write one line feed
     if the question is hidden or the answer is null; raw mode on for a visible question; start the timer. What is left of the
     piece is checked for U+0003 only after this, so the answer stays.
   - `signal` aborted: `before` becomes `after` with null, and the timer starts again; `line` ends with null; `after` goes on.
   - Input `gone`: in `line` the answer is null and the line feed is written. In each state the question then ends at once, and in
     `after` it keeps its answer.
   - End: set `over` first and ignore a second call, because the mode call below can report an error itself. Then clear the
     timer, remove the `data` and `abort` listeners, put raw mode off (always, also when it is off already), pause the input,
     resolve.
   - `interrupt` aborts `signal` at once, so the abort listener runs inside the `data` handler. Look at the state again after
     every call of `interrupt`, the mode and `write`. Do it in a function or by the returned boolean: TypeScript keeps the
     narrowed type of a captured `let`, and lint then refuses the comparison.
   - A visible line: decode, join, and answer with the text before the first line feed or carriage return. Remove nothing else.
2. Hidden lines: `src/consent-command/terminal.ts`. Done when all five `terminal.*.test.ts` files pass.
   - The visible and the hidden reader have the same form: they take the decoded text of one piece and give nothing yet, or the
     answer, whether it was Ctrl+C, and the rest of the piece. They call nothing, so the order of calls stays in step 1.
   - Decode with `new TextDecoder("utf-8", { ignoreBOM: true })` and `stream: true`: without `ignoreBOM` a U+FEFF at the start is
     lost, and a test wants it kept. One decoder per question, made at the prompt. `node:string_decoder` is not allowed here.
   - Go through the text by code point. Keep the line as a list of code points and its length in UTF-16 units, so Backspace takes
     one whole code point. Table of §Terminal in this order: Enter, Backspace, Ctrl+C, Ctrl+D, other `\p{Cc}`, anything else.
   - Above 16384: empty the list and set a flag that stays until the line ends. With the flag, Backspace and Ctrl+D do nothing,
     Ctrl+C still gives null, and Enter gives the empty text.
3. Entry file, start and end: new `src/consent-command/main.ts`. Done when the CC19 tests of `entry.start.test.ts` pass (E1, E2).
   - Static imports: `registerHooks` (`node:module`), `join` (`node:path`), `randomBytes` (`node:crypto`). Nothing is exported.
   - As in the import command, with the prefix `finance consent: `: the check of `process.execArgv` before anything else; `error`
     listeners that do nothing on both outputs; handlers; resolve hook; loading in a `try` whose `catch` keeps no text; at the end
     wait for both outputs with `write("", callback)`, then `process.exit(code)`.
   - One `AbortController`. The handlers of SIGINT, SIGTERM and SIGHUP call its `abort`, are set with `process.on` before the
     loading and are never removed.
   - Load `./index.js`, `./terminal.js` and `../adapters/enable-banking/index.js` with literal `import()` calls.
4. Run the command: `src/consent-command/main.ts`. Done when all tests of `src/consent-command` pass.
   - Exactly the 13 fields of `ConsentCommandIo`. `args`, `env`, `repoDir`, `factsPath`, `out`, `err`, `now`, `sleep` and `http` as
     in `src/import-command/main.ts`.
   - `interactive`: `[process.stdin, process.stdout].every((s) => s.isTTY)`, which is always a real boolean. With a pipe `isTTY` is
     undefined, and `a && b` would pass that on.
   - `ask`: `createAsk` with `process.stdin`, `process.stdout`, the controller's signal, and its `abort` as `interrupt`. `stopped`:
     `signal.aborted`. `randomBytes`: a function of one argument that calls the one of `node:crypto`.
   - `process.stdin` is first touched here, after the start check and the loading.
5. Script: `package.json`. Done when `git diff main -- package.json pnpm-lock.yaml` shows exactly one added line.
   - Add `"finance:consent": "node --disable-sigusr1 src/consent-command/main.ts"` after `finance:import`.
6. All checks: only fixes in the files above. Done when the commands under Check commands pass, apart from B11 and B14 inside the
   AI sandbox.
   - In the hand-off, write that the check by hand (H1 to H7) is open, belongs to the user of the app and comes after T082.
     Leave its table empty.

## Files to touch
- `src/consent-command/limits.ts`: two constants.
- `src/consent-command/terminal.ts` (new): `createAsk` and `TerminalParts`.
- `src/consent-command/main.ts` (new): the entry file.
- `package.json`: the script `finance:consent`.
- `docs/tasks/T078-consent-command-entry.md` (Progress) and `docs/STATUS.md`: at `/end-session`.

## Acceptance criteria
- [ ] CC19 refused without the flag, before anything else: met by step 3, checked by `src/consent-command/entry.start.test.ts`
- [ ] CC20 hidden questions, Q1 to Q6 and Q12, the table, the longest line: met by steps 1 and 2, checked by
      `src/consent-command/terminal.hidden.test.ts`
- [ ] CC31 (amends CC1) exports, imports, importers, timers: met by steps 1 to 4, checked by
      `src/consent-command/consent-command.exports.test.ts`. The script and "no new dependency": met by step 5, checked by its
      `git diff` and by the review; B15 (`src/actual-sync/create-client.dependency.test.ts`) pins the dependencies
- [ ] CC32 the repository's own `main.ts`, E3 and E4: met by step 4, checked by `src/consent-command/entry.start.test.ts`
- [ ] CC33 a copy with the closing server (E5), and copies with files missing: met by steps 3 and 4, checked by
      `src/consent-command/entry.start.test.ts`
- [ ] CC34 stop signals (E6, E7), SIGUSR1, a signal during loading: met by steps 3 and 4, checked by
      `src/consent-command/entry.signals.test.ts` and, for the loading, `src/consent-command/entry.start.test.ts`
- [ ] CC35 the fields, the exit code, all output before the end: met by steps 3 and 4, checked by
      `src/consent-command/entry.stand-in.test.ts`
- [ ] CC36 pipes that look like a terminal: met by steps 1, 2 and 4, checked by `src/consent-command/entry.stand-in.test.ts`
- [ ] CC37 every way in which a question can end: met by steps 1 and 2, checked by `src/consent-command/terminal.ends.test.ts`
- [ ] CC38 what is dropped, Q8 to Q10: met by steps 1 and 2, checked by `src/consent-command/terminal.drops.test.ts`
- [ ] CC39 visible questions, Q7 and Q11: met by step 1, checked by `src/consent-command/terminal.visible.test.ts`
- [ ] CC21 examples E1 to E7 and Q1 to Q12: met by steps 1 to 4, checked by the files above, whose test names hold them, and by
      `pnpm fixtures:check`
- [ ] §Invariants, "Entry file (T078)": met by steps 1 and 2, checked by `src/consent-command/terminal.properties.test.ts`
- [ ] CC2 to CC30 still hold: no code of the commands changes; checked by all tests of the module in step 6

## Risks
- `pnpm check:fast` and the Stop hook run only tests that import a changed file. The new tests load `terminal.ts` and `main.ts` by
  path, so it can be green while they fail [L]. Mitigation: run the test files by name after every step.
- The terminal could stay in raw mode, or a hidden line could be shown. Mitigation: one function ends every question and always
  puts raw mode off; the prompt of a hidden question is written only while raw mode is on. A real terminal is only tried by hand
  (H1, H4, H6, H7) [U].
- If the process stands still for over 100 ms right after a question starts, the timer can fire before waiting input is read. A
  line typed early could then answer. Nothing else runs while a question is open, so this is accepted [L].
- `process.exit` too early loses output. Mitigation: the wait of the import command, whose tests cover it; CC35 checks it here too.
- An exception that leaves `main` would print its text, which can hold a path. Mitigation: loading is inside the `try`, and
  neither `runConsentCommand` nor `ask` rejects.
- The repository's own facts name the real aggregator. Mitigation: never start the repository's `main.ts` or
  `pnpm finance:consent` by hand in the implement phase; only the approved tests start it.
- `NODE_TLS_REJECT_UNAUTHORIZED` and `NODE_DEBUG` are not checked until T082. Mitigation: T082 is merged before first use, as the
  task file says.
- The entry tests start real processes and wait for real time limits (up to about 6 s each). Each has a limit of 120 s; do not
  shorten, retry or edit them.
- This plan was not tried out as code: this role writes only plan files, and running small programs was refused. How Node.js
  streams and `TextDecoder` behave in steps 1 and 2 is [L] until the tests pass.

## Open questions
The two SPEC-QUESTION lines of the task file. Neither blocks the work: the tests accept both answers, and step 1 builds the
recommended one unless the plan gate says otherwise [U].
- Is a line break written when the input ends or fails before the prompt, or is not a terminal? Recommended: no, nothing is
  written, as for a stop.
- Does a hidden line stay the answer when the write of the line break after its Enter throws? Recommended: yes, as in step 6 of
  §Terminal. Later questions give null.

## Check commands
- During a step: `pnpm test src/consent-command/<file>`; the module: `pnpm test src/consent-command`. Without `--`: with it the
  whole suite can run.
- `pnpm check:fast` and `pnpm lint` after each step. After steps 1 to 3 the tests of the later steps still fail.
- After step 5: `git diff main -- package.json pnpm-lock.yaml`.
- `pnpm check` before `/end-session`.
