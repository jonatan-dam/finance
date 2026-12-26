# Plan: T081 Import command: entry file and start by an outside scheduler

Spec: `src/import-command/SPEC.md` §Entry file (IE1 to IE12, E1 to E7). The approved tests are frozen. The new code is one
file, `src/import-command/main.ts`, and one script in `package.json`. No dependency, config option, fact, outside host or
listening port is added. `src/push-command/main.ts` is the model; the differences are named in the steps.

## Steps (at most 7)
1. Entry file with the start check and the end: new `src/import-command/main.ts`. Done when the IE2 tests in
   `src/import-command/entry.start.test.ts` pass (E1, E2).
   - The only static imports are `registerHooks` from `node:module` and `join` from `node:path`. Nothing is exported.
   - The steps of the SPEC go in one async function that gives `0 | 1 | 2`. The first thing it does: when
     `process.execArgv` does not include `--disable-sigusr1`, write the line of the SPEC to stderr and give 1. This comes
     before the output listeners, the signal handlers, the resolve hook and any `import()`.
   - The prefix `finance import: ` and the text `unexpected error` are written out in this file. They cannot be imported from
     `output.ts`: IE1 allows only the two index files, and loading may be the very thing that failed.
   - The end, after that function, is the same for every result: wait until both outputs have taken everything, then call
     `process.exit` with the result. This replaces the `process.exitCode` of the push command.
   - Waiting for one output: a promise that resolves in the callback of `stream.write("", callback)`. The callback comes after
     all earlier lines, and it is also called, with an error, when the output has failed. So the promise ignores the error
     and never rejects. Wait for both with `Promise.all`. Do not use `end()` or the `drain` event.
2. Output, signals and loading: `src/import-command/main.ts`. Done when the IE10 tests in
   `src/import-command/entry.start.test.ts` pass.
   - In the order of the SPEC: an `error` listener that does nothing on `process.stdout` and on `process.stderr`; then the
     handlers; then the resolve hook; then the two `import()` calls.
   - `stopped` is a function here, not a promise as in the push command: the handler of SIGINT, SIGTERM and SIGHUP sets a
     flag to true. The handlers are registered with `process.on` and never removed.
   - The resolve hook is the one of `src/push-command/main.ts`. It is repeated, because a shared file is not in this task.
   - `await import("./index.js")` and `await import("../adapters/enable-banking/index.js")`, with literal specifiers, inside
     a `try`. The `catch` writes only `finance import: unexpected error` and gives 1, without the error's text.
3. Run the command: `src/import-command/main.ts`. Done when `pnpm test -- src/import-command` passes.
   - `runImportCommand` gets exactly the ten fields of the table in §Entry file: `args` = `process.argv.slice(2)`; `env` =
     `process.env`; `repoDir` = two directories above `import.meta.dirname`; `factsPath` = `data/facts.json` in `repoDir`;
     `out` and `err` = the line plus a line feed; `stopped` = the flag; `now` = a new `Date`; `sleep` = a promise on
     `setTimeout`; `http` = `createHttpClient(globalThis.fetch)`.
   - `err` adds no prefix: `runImportCommand` already does. Only the two lines that `main.ts` writes itself get it here.
4. Script: `package.json`. Done when `git diff main -- package.json pnpm-lock.yaml` shows exactly one added line.
   - Add `"finance:import": "node --disable-sigusr1 src/import-command/main.ts"` after `finance:push`.
5. All checks: no new files, only fixes in the two files above. Done when the commands under Check commands pass, apart from
   B11 and B14 inside the AI sandbox.
   - In the hand-off, write that the check by hand (H1 to H6) is still open, belongs to the user of the app and needs the
     entry file of the consent command first. Leave its table empty.

## Files to touch
- `src/import-command/main.ts` (new): the entry file.
- `package.json`: the script `finance:import`.
- `docs/tasks/T081-import-command-entry.md` (Progress) and `docs/STATUS.md`: at `/end-session`.

## Acceptance criteria
- [ ] IE1 the entry file, its imports, no export, no importer: met by steps 1 to 3, checked by
      `src/import-command/import-command.exports.test.ts`. The script and "no new dependency": met by step 4, checked by its
      `git diff` and by the review; B15 (`src/actual-sync/create-client.dependency.test.ts`) pins the dependencies.
- [ ] IE2 refused without the flag, before anything else: met by step 1, checked by `src/import-command/entry.start.test.ts`
- [ ] IE3 the repository's own `main.ts`, up to the secrets: met by step 3, checked by
      `src/import-command/entry.start.test.ts`
- [ ] IE4 the closing server, the second start, no facts file: met by step 3, checked by
      `src/import-command/entry.server.test.ts`
- [ ] IE5 retries wait in real time: met by step 3, checked by `src/import-command/entry.server.test.ts`
- [ ] IE6 stop signals, once and many times, and gone soon after the last line: met by steps 1 to 3, checked by
      `src/import-command/entry.signals.test.ts`
- [ ] IE7 a stop signal while the files are loaded: met by steps 2 and 3, checked by `src/import-command/entry.start.test.ts`
- [ ] IE8 SIGUSR1 opens no inspector: met by steps 1 and 3, checked by `src/import-command/entry.signals.test.ts`
- [ ] IE9 closed stdout and stderr: met by steps 1 to 3, checked by `src/import-command/entry.server.test.ts`
- [ ] IE10 packages or `src/ingest` missing: met by step 2, checked by `src/import-command/entry.start.test.ts`
- [ ] IE11 the fields of `ImportCommandIo`, the exit code, and all output before the end: met by steps 1 to 3, checked by
      `src/import-command/entry.stand-in.test.ts`
- [ ] IE12 examples E1 to E7 and the `_synthetic` mark: met by steps 1 to 3, checked by the `entry.*` test files, whose test
      names hold E1 to E7, and by `pnpm fixtures:check`
- [ ] IC2 to IC12 still hold: no code of T080 changes; checked by `pnpm test -- src/import-command` in step 5

## Risks
- `pnpm check:fast` and the Stop hook run only tests that import a changed file. No test imports `main.ts`, so they can be
  green while the entry tests fail [L]. Mitigation: run the test files by name after every step.
- `process.exit` too early loses output, and a wait that never ends keeps the process alive. Mitigation: the wait of step 1
  ends on success and on failure alike. That a failed output also calls the callback is [L]; IE9 (closed outputs) and
  IE11 (1 MiB with a slow reader) check it.
- A reader that keeps the output open but never reads holds the command until it reads or goes away, as the SPEC allows. The
  store is closed by then or the attempt is saved, so SIGKILL is safe (§Failures) [L].
- If stderr is closed before the line of step 1 is written, there is no `error` listener yet, because the SPEC puts the check
  first. The process then ends by the error, also with exit code 1 [L]. Nothing was read at that point, so this is accepted.
- An exception that leaves the async function would print its text, which can hold a path. Mitigation: loading is inside the
  `try`, `runImportCommand` never rejects, and nothing else in the function can be expected to throw [L].
- The repository's own facts name the real aggregator. Mitigation: never start the repository's `main.ts` or
  `pnpm finance:import` by hand in the implement phase; only the approved tests start it.
- The entry tests start real processes and wait for real time limits (up to about 12 s each). They were not tried with every
  core busy [U]. Mitigation: each has a limit of 120 s; do not shorten, retry or edit them.
- This plan was not tried out as code, because this role may write only plan files. The tests phase proved the tests with a
  throwaway implementation [L]. The lint rule on imports accepts the `import()` of the adapter's index file without a
  comment that turns it off [L] (tried on 2026-12-26).

## Open questions
None

## Check commands
- After steps 1 and 2: `pnpm check:fast`, `pnpm lint`, and `pnpm test -- src/import-command/entry.start.test.ts`; some of its
  tests (IE3, IE7) pass only after step 3.
- After step 3: `pnpm check:fast` and `pnpm test -- src/import-command`.
- After step 4: `pnpm check:fast` and `git diff main -- package.json pnpm-lock.yaml`.
- Step 5: `pnpm check` before `/end-session`.
