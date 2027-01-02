# Plan: T208 Tables command: entry file, script and check by hand

Source: `src/tables-command/SPEC.md` § Entry file, TE1 to TE12 and the examples E13 to E20. The new code is one file,
`src/tables-command/main.ts`, and one script in `package.json`. No dependency, config option, fact, outside host or listening port is added.

Approved tests, frozen: every test file in `src/tables-command`, `tests/helpers/tables-entry.ts` and the other helpers, and the fixtures in
`fixtures/tables-command`.

State at plan time [V] (local run, 2027-01-02): `pnpm typecheck`, `pnpm lint` and `pnpm format:check` pass. In `src/tables-command` 88 of 273
tests fail, all in the six `entry.*.test.ts` files, because `main.ts` does not exist. In the whole suite the only other failures are 9 tests
in two `src/actual-sync/create-client.*.test.ts` files (B11 and B14), which fail in the AI sandbox only.

The model is `src/alert-command/main.ts`. Three things differ from it:
- The static imports are only `registerHooks` and `join`: no `randomBytes` and no `connect`.
- `factsPath` is given instead of `dataDir`, and there is no `now`.
- `fetch` is the global function itself.

## Steps (at most 7)
1. Entry file with the two start checks and the end: new `src/tables-command/main.ts`. Done when the TE2 and TE3 tests in
   `src/tables-command/entry.start.test.ts` pass.
   - The static imports are exactly `registerHooks` of `node:module` and `join` of `node:path`. Nothing is exported.
   - One async function `main` gives `0 | 1 | 2`.
   - First in `main`: when `process.execArgv` does not include `--disable-sigusr1`, write the line of the SPEC and give 1.
   - Second: when `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` is not `undefined` in `process.env`, write the one fixed line that names
     both and give 1. Compare with `undefined`, not for truth: an empty text is refused too. No value is in the line.
   - Both come before the output listeners, the resolve hook and the load.
   - The prefix `finance tables: ` and the text `unexpected error` are written out here, with a comment: they cannot come from `output.ts`,
     because nothing of the app may be loaded yet and TE1 allows only the index file.
   - The end, as in the alert command: take the result of `main`, wait until both outputs have taken every earlier line or have failed (an
     empty `write` with a callback), then `process.exit` with the result.
2. Outputs and loading: `src/tables-command/main.ts`. Done when `pnpm typecheck` passes; TE11 passes after step 3.
   - In this order: an `error` listener that does nothing on `process.stdout` and on `process.stderr`, the resolve hook, the load.
   - The resolve hook is the one of the alert command, repeated because a shared file is out of scope in the SPEC.
   - The load is a dynamic import of the literal `./index.js` inside a `try`. Its `catch` has no variable; the command then writes only
     `finance tables: unexpected error` and gives 1.
   - No `process.on` for any signal, and a comment that says why (SPEC § Stop signal and longest time).
3. Run the command: `src/tables-command/main.ts`. Done when `pnpm test src/tables-command` and `pnpm lint` pass.
   - `runTablesCommand` gets exactly the seven fields of the table in § Entry file: `args` = `process.argv.slice(2)`; `env` = `process.env`;
     `repoDir` = two directories above `import.meta.dirname`; `factsPath` = `data/facts.json` in it; `fetch` = `globalThis.fetch`; `out`
     and `err` = the line plus a line feed.
   - `err` adds no prefix here, because `runTablesCommand` already does.
   - `fetch` has no wrapper, `bind`, option or type assertion, with a comment that says why.
   - Commit steps 1 to 3.
4. Script: `package.json`. Done when `git diff main -- package.json pnpm-lock.yaml` shows exactly one added line.
   - Add `"finance:tables": "node --disable-sigusr1 src/tables-command/main.ts"` after `finance:loans`. Commit it.
   - Never start the script to try it: with a valid config it would contact the publisher.
5. All checks: no new files, only fixes in the two files above. Done when every part of `pnpm check` passes, except B11 and B14 of
   `src/actual-sync` when it runs in the AI sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts by themselves (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture, SPEC or other script.
   - In the hand-off, write that the check by hand (H1 to H6) is still open and belongs to the user of the app. Leave its table empty.

## Files to touch
- `src/tables-command/main.ts`: new, the entry file.
- `package.json`: the script `finance:tables`.
- `docs/tasks/T208-tables-command-entry.md` (Progress) and `docs/STATUS.md`: at `/end-session`.

Not touched: every other file of `src/tables-command` (its `CLAUDE.md` already describes the entry file), `src/store`, `src/facts`, the other
entry files, the runbooks, and every test, helper and fixture.

## Acceptance criteria
- [ ] TE1 The entry file, its imports, no export, no importer: met by steps 1 to 3, checked by `src/tables-command/entry.imports.test.ts` and,
      for the other files and `index.ts`, `src/tables-command/tables-command.exports.test.ts`. The script and no new dependency: met by step 4,
      checked by its `git diff` and by the review.
- [ ] TE2 Refused without the flag, before anything else: met by step 1, checked by `src/tables-command/entry.start.test.ts`
- [ ] TE3 Refused with one of the two variables set: met by step 1, checked by `src/tables-command/entry.start.test.ts`
- [ ] TE4 The repository's own `main.ts` with the recording fetch, E19, E20, and a copy without facts: met by steps 2 and 3, checked by
      `src/tables-command/entry.start.test.ts`
- [ ] TE5 E15 and E16, the stored file and the request: met by step 3, checked by `src/tables-command/entry.server.test.ts`
- [ ] TE6 The certificate check and E17: met by step 3, checked by `src/tables-command/entry.server.test.ts`
- [ ] TE7 Redirects and errors with the real `fetch`, and the end within 5 s: met by steps 1 and 3, checked by
      `src/tables-command/entry.server.test.ts`
- [ ] TE8 A stop signal ends the process (E18): met by steps 2 and 3, checked by `src/tables-command/entry.signals.test.ts`
- [ ] TE9 Ended at 12 moments, and the next command is right: met by steps 2 and 3, checked by `src/tables-command/entry.signals.test.ts`
- [ ] TE10 SIGUSR1 opens no inspector: met by steps 1 and 3, checked by `src/tables-command/entry.signals.test.ts`
- [ ] TE11 Closed stdout and stderr: met by steps 1 to 3, checked by `src/tables-command/entry.server.test.ts`. Packages or `src/store`
      missing: met by step 2, checked by `src/tables-command/entry.start.test.ts`
- [ ] TE12 The fields of `TablesCommandIo`, the exit code and all output before the end: met by steps 1 and 3, checked by
      `src/tables-command/entry.stand-in.test.ts`. E13 to E20: met by steps 1 to 3, checked by `src/tables-command/entry.examples.test.ts`
      and `pnpm fixtures:check`
- [ ] WT2 to WT12 still hold: no code of T159 changes, checked by `pnpm test src/tables-command` in step 3

## Risks
- Security: an option or wrapper around `fetch` could weaken the certificate check. Mitigation: the function itself is passed, tested by TE12
  (the same function) and TE6 (an unknown authority, a wrong name, an expired certificate). Both reviews read that line.
- A real download by accident: the repository's own facts name the publisher. Mitigation: `main.ts` is started only through the approved
  tests, which replace `fetch` or use a copy with synthetic facts. No start by hand in the implement phase.
- Types: the tests phase found that the global `fetch` fits `FetchLike` without a wrapper or type assertion [L]. `pnpm typecheck` in step 3
  confirms it. Should it not fit, the SPEC allows a type assertion, never a wrapper.
- `process.exit` too early loses output, and a wait that never ends keeps the process alive. Mitigation: the wait of step 1, which also ends
  when an output has failed. TE11 and TE12 (1 MiB with a slow reader) check it.
- Whether `process.exit` ends the process at once while a name lookup still runs is not known [?] (SPEC § Open questions). If it does not, the
  command only ends later: by then everything is printed. Nothing in the plan depends on it.
- `entry.imports.test.ts` reads the text of `main.ts` without its comments. A call written as `fetch(`, or words such as `setTimeout`, `Date`
  or `console`, fail it.
- If stderr is already closed when a start check writes its line, there is no `error` listener yet, because the SPEC puts the checks first. The
  process then ends by the error, also with exit code 1 [L]. Nothing has been read at that point, so this is accepted.
- `pnpm test -- src/tables-command`, the form in the two `CLAUDE.md` files, ran all 705 test files at plan time; `pnpm test src/tables-command`
  ran only the 14 of this module, in about a second [V] (local run, 2027-01-02). Mitigation: use the form without `--`. The `CLAUDE.md` files
  are not part of this task.
- `pnpm check:fast` and the Stop hook run only tests that import a changed file. No test imports `main.ts`, so they can be green while the
  entry tests fail [L]. Mitigation: run `pnpm test src/tables-command` by name.
- An uncommitted change of `package.json` can make `vitest --changed` run every test, with B11 and B14 failing in the sandbox [L] (plan of
  T094). Mitigation: commit step 4 before running `pnpm check:fast` again.
- TE7 to TE10 and TE12 use real processes and real time. On a busy machine a limit of 5 s can be missed [U]: run the whole test suite by itself,
  not beside other heavy commands. Do not edit or shorten the tests.
- The start checks, the resolve hook and the outputs are repeated in one more entry file. Accepted: a shared file is out of scope.
- The SPEC still calls two things about `fetch` "not tried" that the tests now cover. Accepted: a later spec phase can correct the text.

## Open questions
None

## Check commands
- After step 1: `pnpm typecheck` and `pnpm test src/tables-command/entry.start.test.ts`; its TE4 and TE11 tests pass after step 3.
- After step 3: `pnpm check:fast`, `pnpm lint`, `pnpm format:check` and `pnpm test src/tables-command`.
- After step 4: `git diff main -- package.json pnpm-lock.yaml`, and `pnpm check:fast` once it is committed.
- Step 5: `pnpm check` before `/end-session`. Of the parts that are run by themselves, the three scanners (`fixtures:check`, `secrets:scan`,
  `public:check`) can run at the same time.
