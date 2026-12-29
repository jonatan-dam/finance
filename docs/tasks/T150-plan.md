# Plan: T150 Loan command: entry file and script

Source: `src/loan-command/SPEC.md` (§ Entry file, § Imports and disk, LE1 to LE12, N1 to N10). Approved tests, frozen: the five `src/loan-command/entry.*.test.ts`,
`src/loan-command/loan-command.exports.test.ts`, `src/terminal/terminal.exports.test.ts`, and the helpers `tests/helpers/loan-entry.ts`, `loan-command.ts` and `check-entry.ts`.

State at plan time: there is no `src/loan-command/main.ts`, so the new tests and the test of TQ3 fail, as intended. This is taken from the task's Progress; the tests were not
run again in the plan phase, because the permission check of that session refused the command.

Design: `src/consent-command/main.ts` is the pattern for the signals, the questions and the end; `src/check-command/main.ts` for the check of the environment and for `isTTY`. The only new
code is one file. `index.ts`, `types.ts` and every other file of the module stay as they are.

## Steps (at most 7)
1. Write the entry file: `src/loan-command/main.ts`. Done when `pnpm typecheck` and `pnpm lint` are clean and `pnpm exec vitest run src/loan-command src/terminal` passes.
   - Static imports: only `registerHooks` of `node:module` and `join` of `node:path`. No export. A header comment as in the other entry files.
   - `out` and `err` write one line plus a line feed. `problem(text)` writes `finance loans: <text>` with `err`; the prefix is repeated here, because `output.ts` cannot be loaded yet.
   - `main()` returns 0, 1 or 2 and does the steps of the SPEC in this order:
     1. `process.execArgv` has no `--disable-sigusr1`: `start Node.js with --disable-sigusr1`, 1. Nothing else has been read.
     2. `process.env.NODE_DEBUG !== undefined`: `unset NODE_DEBUG`, 1. `NODE_TLS_REJECT_UNAUTHORIZED` is not checked.
     3. A listener for `error` on stdout and stderr that does nothing.
     4. One `AbortController`. `stop` calls `abort` and nothing else. `process.on` (not `once`) for SIGINT, SIGTERM and SIGHUP, never removed.
     5. The resolve hook (`.js` retried as `.ts`), copied from the consent command. Then `load()`: `await import("./index.js")` and `await import("../terminal/index.js")` in one `try`; the `catch` gives null
        without reading the error, and then `unexpected error`, 1.
     6. `runLoanCommand` with exactly the eleven fields of the table in § Entry file. `repoDir` is `join(import.meta.dirname, "..", "..")`.
   - `isTTY` is read after the load, through one small function whose parameter is `{ readonly isTTY?: unknown }` and that compares with `=== true`. `stdoutIsTerminal` is that of stdout; `interactive`
     is that of stdin and stdout both. Not `every((s) => s.isTTY)` as in the consent command: that takes any true value.
   - `createAsk` is called once, with `process.stdin`, `process.stdout`, the controller's signal and `stop` as `interrupt`. The field is `ask: (prompt) => ask(prompt, { hidden: false })`.
   - The end, for every result: `written()` on both outputs, copied from the consent command, then `process.exit(code)`. No timer and no `fetch`.
2. Add the script: `package.json`. Done when `git diff main -- package.json` shows exactly one added line and `pnpm -s finance:loans` without arguments gives the usage line and exit code 1.
   - `"finance:loans": "node --disable-sigusr1 src/loan-command/main.ts",` after `finance:restore`. No other script and no dependency changes.
   - Commit it together with step 1.
3. Compare with the SPEC and the pattern, and check the tests with timing: no further files. Done when each point holds.
   - Compare `main.ts` with `src/consent-command/main.ts`: the only differences are the name, the environment check, `isTTY`, `ask` with `hidden: false`, and what is left out (`sleep`, `randomBytes`, `http`).
   - `main.ts` does not look at an argument, and has no logic of loans, balances or amounts.
   - Run `src/loan-command/entry.signals.test.ts` three times on its own. Each run passes.
   - `git diff ce54288 --stat -- . ':!docs'` names only `src/loan-command/main.ts` and `package.json`.
4. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.

## Files to touch
- `src/loan-command/main.ts`: new; the entry file.
- `package.json`: one new script.
- `docs/tasks/T150-loan-command-entry.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: every other file of `src/loan-command` and `src/terminal`, both `SPEC.md` and `CLAUDE.md` files (written in the spec phase), every test and helper, and `docs/runbooks/monthly-loan-balances.md`
(a chore of its own, § Out of scope).

## Acceptance criteria
- [ ] LE1 The file, its imports and the script: met by steps 1 and 2, checked by `src/loan-command/entry.imports.test.ts`, `src/loan-command/loan-command.exports.test.ts` and `src/terminal/terminal.exports.test.ts`; the
      part about `package.json` by the diff in step 2 and in the review.
- [ ] LE2 Without the flag: met by step 1, checked by `src/loan-command/entry.start.test.ts`.
- [ ] LE3 With `NODE_DEBUG`: met by step 1, checked by `src/loan-command/entry.start.test.ts`.
- [ ] LE4 Results, refusals and missing files: met by step 1, checked by `src/loan-command/entry.start.test.ts`.
- [ ] LE5 What counts as a terminal: met by step 1, checked by `src/loan-command/entry.start.test.ts` and `src/loan-command/entry.stand-in.test.ts`.
- [ ] LE6 Questions in the terminal copy: met by step 1, checked by `src/loan-command/entry.questions.test.ts`.
- [ ] LE7 A stop at each prompt: met by step 1, checked by `src/loan-command/entry.questions.test.ts`.
- [ ] LE8 A signal after the `yes`: met by step 1, checked by `src/loan-command/entry.signals.test.ts`, repeated in step 3.
- [ ] LE9 A signal during `show` and during the load: met by step 1, checked by `src/loan-command/entry.signals.test.ts`, repeated in step 3.
- [ ] LE10 SIGUSR1 opens no inspector: met by step 1, checked by `src/loan-command/entry.stand-in.test.ts`.
- [ ] LE11 Closed outputs: met by step 1, checked by `src/loan-command/entry.start.test.ts` and `src/loan-command/entry.questions.test.ts`.
- [ ] LE12 The fields, the exit code and the end: met by step 1, checked by `src/loan-command/entry.stand-in.test.ts`.

## Risks
- Security, amounts in a file or a pipe: only `isTTY` exactly `true` counts, and it is read after the load. LE5 tries four other values on each stream.
- Security, an entry nobody confirmed: `stopped` and `ask` must use the same `AbortController`, and `interrupt` must abort it too. Otherwise Ctrl+C typed right after the `yes`, which is then a character, would not
  stop the entry. LE7 tests it at each prompt.
- Security, a path in an error: the error of the load is never read. A static import of a file of the app would fail before the `catch` and print a path; LE2 to LE4 test it.
- A handler set after the load would let a signal end the process during the load. LE9 and N10 test it.
- `process.exit` drops output that still waits, so both outputs are written first. A failed output also calls the callback of `write`, so the end cannot hang [L]; LE11 and LE12 test it.
- Tests with timing: LE8 and LE9 start dozens of processes, and a test with signals has failed by chance under load before (PE5, `docs/STATUS.md`). Run the module on its own first. If a test fails only under load, report it and change no test.
- An approved test that looks wrong: stop and report it as `TEST-DISPUTE:`.
- `package.json`: a new script needs no permission from the owner; a change to an existing one or to a dependency does [V] (`scripts/task-lib.mjs`).
- The entry files share copied code (start checks, resolve hook, `written`). One shared file is out of scope (§ Out of scope); do not make one here.
- B11 and B14 of `src/actual-sync` fail in the AI sandbox only (`docs/STATUS.md`). `pnpm format:check` reports a placeholder file of the sandbox there. Both are known and not part of this task.
- No automated test uses a real terminal. The check by hand, H1 to H7, is in the task file under "Before first use" and does not hold back the merge.

## Open questions
None

## Check commands
- `pnpm check:fast` after steps 1 and 2; `pnpm exec vitest run src/loan-command src/terminal` for the two modules.
- `pnpm check` before `/end-session`. Where the sandbox failures stop it, run its parts separately and report each result: `typecheck`, `lint`, `format:check`, `test`, `test:tools`, `test:golden`,
  `fixtures:check`, `secrets:scan`, `public:check`. Run `test` on its own, because of the tests with timing. If `format:check` fails only on a placeholder file of the sandbox, use `pnpm exec biome ci src tests package.json`.
