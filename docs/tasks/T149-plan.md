# Plan: T149 Terminal: move the questions of the consent command to their own module

Source: `src/terminal/SPEC.md` (§ Terminal, § Imports and use, § Config options, § Existing rules and tests that change › Code, TQ1 to TQ9). Approved tests,
frozen: `src/terminal/terminal.*.test.ts` (six files), `src/consent-command/consent-command.exports.test.ts` and `tests/helpers/terminal.ts`.

State at plan time [V] (local run, 2026-12-29): `pnpm typecheck` passes. 124 tests fail in 7 files: the six of `src/terminal`, and 3 tests of
`consent-command.exports.test.ts`. The other 26 test files of `src/consent-command` pass, those that start the entry file too.

Design: a pure move. No statement of the code changes, only comments, imports and one written-out return type.

## Steps (at most 7)
1. Move the code: `src/terminal/terminal.ts`, `src/terminal/limits.ts`, `src/terminal/index.ts`, `src/consent-command/terminal.ts`,
   `src/consent-command/limits.ts`, `src/consent-command/main.ts`. Done when `pnpm typecheck` is clean and all seven test files above pass.
   - `git mv src/consent-command/terminal.ts src/terminal/terminal.ts`, so that the diff shows a rename and the old file is gone, not empty.
   - In the moved file: delete the type `TerminalParts` and import it with `import type` from `./types.js` (it is there already, no change needed). Delete the import of
     `ConsentCommandIo`. Write the return type of `createAsk` out:
     `(prompt: string, options: { readonly hidden: boolean }) => Promise<string | null>`. The import from `./limits.js` stays as it is.
   - Comments in the moved file: the header names `src/terminal` and no command, and "by the table of § Terminal" becomes "§ A hidden line". Nothing else changes.
   - New `limits.ts`: `QUIET_INPUT_MS` and `MAX_HIDDEN_LINE_LENGTH` with their values and comments, and a header that says, as § Config options does, why they are
     not read from `data/`. Delete both from `src/consent-command/limits.ts`; its other constants stay.
   - `index.ts`: replace the stub with `export { createAsk } from "./terminal.js"`, and keep the type export. The `import type` of the stub goes.
   - `main.ts`, in `load()`: `await import("../terminal/index.js")` in place of `"./terminal.js"`. Exactly this text, not `.ts` (TQ9). Order and error handling stay.
   - Commit all of it together: with only a part of it, the types or the entry file are broken.
2. Compare with the old code: no further files. Done when the differences are only those named in step 1, and every test of both modules passes.
   - `git diff -M 20add7d -- src/terminal/terminal.ts src/consent-command` for the review of the move. No line inside `visibleLine`, `hiddenLine` or the body of `createAsk` may
     differ, other than the comment.
   - `git ls-files src/consent-command/terminal.ts` prints nothing, and the file is not on the disk. No test can check this (SPEC § Approved tests and helpers).
   - `git diff 20add7d --stat` names no test, helper, fixture, SPEC, `CLAUDE.md` or `package.json`.
3. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.

## Files to touch
- `src/terminal/terminal.ts`: moved from `src/consent-command/terminal.ts`, with the changes of step 1.
- `src/terminal/limits.ts`: new; the two constants.
- `src/terminal/index.ts`: a re-export in place of the stub.
- `src/consent-command/terminal.ts`: gone.
- `src/consent-command/limits.ts`: without the two constants.
- `src/consent-command/main.ts`: one import path.
- `docs/tasks/T149-terminal-module-move.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/terminal/types.ts`, both `SPEC.md` and `CLAUDE.md` files (changed in the spec phase), every test and helper, `package.json`.

## Acceptance criteria
- [ ] TQ1 Exports and types: met by step 1, checked by `src/terminal/terminal.exports.test.ts` and `src/terminal/terminal.visible.test.ts`.
- [ ] TQ2 Imports, globals and the timer: met by step 1, checked by `src/terminal/terminal.exports.test.ts`.
- [ ] TQ3 Who imports the module: met by step 1, checked by `src/terminal/terminal.exports.test.ts`.
- [ ] TQ4 Hidden questions: met by step 1, checked by `src/terminal/terminal.hidden.test.ts`.
- [ ] TQ5 Every end of a question: met by step 1, checked by `src/terminal/terminal.ends.test.ts`.
- [ ] TQ6 What is dropped: met by step 1, checked by `src/terminal/terminal.drops.test.ts`.
- [ ] TQ7 Visible questions: met by step 1, checked by `src/terminal/terminal.visible.test.ts`.
- [ ] TQ8 Invariants: met by step 1, checked by `src/terminal/terminal.properties.test.ts`.
- [ ] TQ9 The consent command behaves as before: met by steps 1 and 2, checked by `src/consent-command/consent-command.exports.test.ts` and all other tests of
      `src/consent-command`, and by the comparison of step 2.

## Risks
- Security, a changed line in the move: hidden input could be shown, or a pasted line could answer a later question. So the body is moved, not written again, and nothing is
  tidied on the way. Step 2 compares it with the old code.
- Security, the old file stays as a second copy or as a re-export: a later fix could then miss one. Step 2 checks it, and the review repeats it.
- The entry file loads the module at run time, through its resolve hook. The type checker does not run that hook. A wrong path ends in the fixed line "unexpected error"; the tests
  `src/consent-command/entry.*.test.ts` start the entry file and would show it.
- Type stripping: the entry file runs without a build step, so types are imported with `import type` and exported with `export type`.
- The two cases of § Open questions of the SPEC stay open, and the tests accept both results. The code keeps what it does [V] (read in the code). They are a follow-up task.
- An approved test outside the table of the SPEC fails: stop and report it, and change no test.
- B11 and B14 of `src/actual-sync` fail in the AI sandbox only [V] (`docs/STATUS.md`). `pnpm check` stops at the first failing part, so its parts are run separately; see
  below.
- No automated test uses a real terminal. The check by hand is in the task file under "Before first use".

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/terminal src/consent-command` for the two modules.
- `pnpm check` before `/end-session`. Where the sandbox failures stop it, run its parts separately and report each result: `typecheck`, `lint`, `format:check`, `test`,
  `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`. The parts without tests can run at the same time. Run `test` on its own: a test with
  timing has failed under load before (PE5). If `format:check` fails only on a placeholder file of the sandbox, use `pnpm exec biome ci src tests`.
