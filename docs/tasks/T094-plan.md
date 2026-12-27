# Plan: T094 Check command: entry file and the script finance:check

Source: `src/check-command/SPEC.md` § Entry file, CE1 to CE12 and the examples K13 to K17. The new code is one file,
`src/check-command/main.ts`, and one script in `package.json`. No dependency, config option, fact, outside host or listening port is
added.

Approved tests, frozen: `src/check-command/check-command.exports.test.ts`, the three `src/check-command/entry.*.test.ts` files,
`tests/helpers/check-entry.ts` and `fixtures/check-command/entry-examples.json`.

State at plan time [V] (local run, 2026-12-27): `pnpm typecheck` passes. In `src/check-command` 80 of 261 tests fail, all because
`main.ts` does not exist.

The models are `src/push-command/main.ts` (how it ends) and `src/import-command/main.ts` (the two start checks). Three things differ
from both: no signal handler, only `NODE_DEBUG` is refused, and `stdoutIsTerminal` is given.

## Steps (at most 7)
1. Entry file with the two start checks and the end: new `src/check-command/main.ts`. Done when the CE2 tests and the refusals of
   CE3 in `src/check-command/entry.start.test.ts` pass.
   - The only static imports are `registerHooks` from `node:module` and `join` from `node:path`. Nothing is exported.
   - One async function `main` gives `0 | 1 | 2`. The last line of the file is `process.exitCode = await main();`, as in the push
     command. No `process.exit`.
   - First in `main`: when `process.execArgv` does not include `--disable-sigusr1`, write the line of the SPEC and give 1.
   - Second: when `process.env.NODE_DEBUG` is not `undefined`, write `unset NODE_DEBUG` and give 1. Compare with `undefined`, not
     for truth: an empty text is refused too. The value is in no line.
   - Both come before the output listeners, the resolve hook and the `import()`.
   - The prefix `finance check: ` and the text `unexpected error` are written out here, with a comment. They cannot come from
     `output.ts`: CE1 does not allow it, and nothing else may be loaded yet.
2. Outputs and loading: `src/check-command/main.ts`. Done when `pnpm typecheck` passes; CE10 and CE11 pass after step 3.
   - In this order: an `error` listener that does nothing on `process.stdout` and on `process.stderr`, the resolve hook, the load.
   - The resolve hook is the one of `src/import-command/main.ts`, repeated because a shared file is not in this task.
   - `await import("./index.js")`, a literal specifier, inside a `try`. Its `catch` has no variable; the command then writes only
     `finance check: unexpected error` and gives 1.
   - No `process.on` for any signal, and a comment that says why (SPEC § Stop signal).
3. Run the command: `src/check-command/main.ts`. Done when `pnpm test -- src/check-command` and `pnpm lint` pass.
   - `runCheckCommand` gets exactly the six fields of the table in § Entry file: `args` = `process.argv.slice(2)`; `env` =
     `process.env`; `repoDir` = two directories above `import.meta.dirname`; `stdoutIsTerminal`; `out` and `err` = the line plus a
     line feed. `err` adds no prefix, because `runCheckCommand` already does.
   - `stdoutIsTerminal`: read `process.stdout.isTTY` after the load, into a constant of type `unknown`, and give
     `<constant> === true`. The types say `boolean`, so the lint rule against comparing a boolean with `true` would refuse the
     direct form (§ Risks). Do not shorten it to the plain value or to a truth test: `1` and `"true"` must give `false` (CE6).
   - Commit steps 1 to 3.
4. Script: `package.json`. Done when `git diff main -- package.json pnpm-lock.yaml` shows exactly one added line.
   - Add `"finance:check": "node --disable-sigusr1 src/check-command/main.ts"` after `finance:import`. Commit it.
5. All checks: no new files, only fixes in the two files above. Done when `pnpm check` passes, except B11 and B14 of
   `src/actual-sync` when it runs in the AI sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one
     (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture, SPEC or other script.
   - In the hand-off, write that the check by hand (H1 to H5) is still open and belongs to the user of the app. Leave its table empty.

## Files to touch
- `src/check-command/main.ts`: new, the entry file.
- `package.json`: the script `finance:check`.
- `docs/tasks/T094-check-command-entry.md` (Progress) and `docs/STATUS.md`: at `/end-session`.

Not touched: every other file of `src/check-command` (its `CLAUDE.md` already describes the entry file), the other entry files, and
every test, helper and fixture.

## Acceptance criteria
- [ ] CE1 The entry file, its imports, no export, no importer: met by steps 1 to 3, checked by
      `src/check-command/check-command.exports.test.ts`. The script and no new dependency: met by step 4, checked by its `git diff`,
      by the review, and for the dependencies by B15 (`src/actual-sync/create-client.dependency.test.ts`).
- [ ] CE2 Refused without the flag, before anything else: met by step 1, checked by `src/check-command/entry.start.test.ts`
- [ ] CE3 Refused with `NODE_DEBUG` set, and `NODE_TLS_REJECT_UNAUTHORIZED` has no effect: met by steps 1 and 3, checked by
      `src/check-command/entry.start.test.ts`
- [ ] CE4 The repository's own `main.ts` with K1, K2, K9, K10, K12 and two refusals: met by step 3, checked by
      `src/check-command/entry.start.test.ts`
- [ ] CE5 `--show-amounts` to a pipe, a file and `/dev/null`: met by step 3, checked by `src/check-command/entry.start.test.ts`
- [ ] CE6 A terminal only when `isTTY` is exactly `true`: met by step 3, checked by `src/check-command/entry.stand-in.test.ts`
- [ ] CE7 A stop signal ends the process: met by steps 2 and 3, checked by `src/check-command/entry.signals.test.ts`
- [ ] CE8 Ended at 12 moments, and the next command is right: met by steps 2 and 3, checked by
      `src/check-command/entry.signals.test.ts`
- [ ] CE9 SIGUSR1 opens no inspector: met by steps 1 and 3, checked by `src/check-command/entry.signals.test.ts`
- [ ] CE10 Closed stdout and stderr: met by steps 1 to 3, checked by `src/check-command/entry.start.test.ts`
- [ ] CE11 Packages or `src/reconcile` missing: met by step 2, checked by `src/check-command/entry.start.test.ts`
- [ ] CE12 The fields of `CheckCommandIo`, the exit code, all output before the end, and K13 to K17: met by steps 1 to 3, checked by
      `src/check-command/entry.stand-in.test.ts`, `src/check-command/entry.start.test.ts` and `pnpm fixtures:check`
- [ ] CK2 to CK12 still hold: no code of T093 changes, checked by `pnpm test -- src/check-command` in step 3

## Risks
- Privacy: a wrong terminal check would print amounts to a file or a log. Mitigation: the strict comparison of step 3, tested by CE5
  and CE6. Both reviews read that line.
- The lint rule `no-unnecessary-boolean-literal-compare` would refuse `process.stdout.isTTY === true`. That the types say `boolean`
  is [V] (read from `@types/node`); that the rule then reports it is [L] (read from its code, not run). The `unknown` constant
  avoids it. Do not turn the rule off with a comment.
- `pnpm check:fast` and the Stop hook run only tests that import a changed file. No test imports `main.ts`, so they can be green while
  the entry tests fail [L]. Mitigation: run `pnpm test -- src/check-command` by name.
- An uncommitted change of `package.json` makes `vitest --changed` run every test [V] (read from the defaults of Vitest), with B11 and
  B14 failing in the sandbox. Mitigation: commit step 4 before running `pnpm check:fast` again.
- If stderr is already closed when a start check writes its line, there is no `error` listener yet, because the SPEC puts the checks
  first. The process then ends by the error, also with exit code 1 [L]. Nothing has been read at that point, so this is accepted.
- An exception that leaves `main` would print its text, which can hold a path. Mitigation: the load is inside the `try`,
  `runCheckCommand` never rejects, and nothing else in it is expected to throw [L].
- CE7 to CE9 use real processes and real time. CE8 can be slow on a busy machine [U]; each test has a generous limit of its own. Do
  not edit or shorten them.
- The start check, the resolve hook and the outputs are repeated in one more entry file. Accepted: a shared file is out of scope.

## Open questions
None

## Check commands
- After step 1: `pnpm typecheck` and `pnpm test -- src/check-command/entry.start.test.ts`; its other tests pass after step 3.
- After step 3: `pnpm check:fast`, `pnpm lint`, `pnpm format:check` and `pnpm test -- src/check-command`.
- After step 4: `git diff main -- package.json pnpm-lock.yaml`, and `pnpm check:fast` once it is committed.
- Step 5: `pnpm check` before `/end-session`.
