# Plan: T193 Alert command: entry file and the script finance:alert

Source: `src/alert-command/SPEC.md` § Entry file, AE1 to AE12 and the examples X17 to X24. The new code is one file,
`src/alert-command/main.ts`, and one script in `package.json`. No dependency, config option, fact or listening port is added. The only
outside host is the mail server in the config, which ADR 0025 and T192 already have.

Approved tests, frozen: every test file in `src/alert-command`, `tests/helpers/alert-entry.ts`, `tests/helpers/alert-command.ts` and the
fixtures in `fixtures/alert-command`.

State at plan time [V] (local run, 2027-01-01): `pnpm typecheck` passes. In `src/alert-command` 80 of 289 tests fail, all in the six
`entry.*.test.ts` files, because `main.ts` does not exist.

The model is `src/import-command/main.ts`: the two start checks, the resolve hook, the load and the end. Four things differ from it:
- There is no signal handler and no stop flag.
- There is no timer, no `fetch` and no HTTP client; only the module's own index file is loaded.
- `dataDir` is given instead of the path of the facts file.
- `randomBytes` is passed as it is, where the import command wraps it, and so is `connect`.

## Steps (at most 7)
1. Entry file with the two start checks and the end: new `src/alert-command/main.ts`. Done when the AE2 and AE3 tests in
   `src/alert-command/entry.start.test.ts` pass.
   - The static imports are exactly `randomBytes` of `node:crypto`, `registerHooks` of `node:module`, `join` of `node:path` and `connect`
     of `node:tls`. Nothing is exported.
   - One async function `main` gives `0 | 1 | 2`.
   - First in `main`: when `process.execArgv` does not include `--disable-sigusr1`, write the line of the SPEC and give 1.
   - Second: when `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` is not `undefined` in `process.env`, write the one fixed line that names
     both and give 1. Compare with `undefined`, not for truth: an empty text is refused too. No value is in the line.
   - Both come before the output listeners, the resolve hook and the load.
   - The prefix `finance alert: ` and the text `unexpected error` are written out here, with a comment: they cannot come from
     `output.ts`, because nothing of the app may be loaded yet and AE1 allows only the index file.
   - The end, as in the import command: take the result of `main`, wait until both outputs have taken every earlier line or have failed
     (an empty `write` with a callback), then `process.exit` with the result.
2. Outputs and loading: `src/alert-command/main.ts`. Done when `pnpm typecheck` passes; AE10 and AE11 pass after step 3.
   - In this order: an `error` listener that does nothing on `process.stdout` and on `process.stderr`, the resolve hook, the load.
   - The resolve hook is the one of the import command, repeated because a shared file is out of scope in the SPEC.
   - The load is a dynamic import of the literal `./index.js` inside a `try`. Its `catch` has no variable; the command then writes only
     `finance alert: unexpected error` and gives 1.
   - No `process.on` for any signal, and a comment that says why (SPEC § Entry file, Stop signal).
3. Run the command: `src/alert-command/main.ts`. Done when `pnpm test -- src/alert-command` and `pnpm lint` pass.
   - `runAlertCommand` gets exactly the nine fields of the table in § Entry file: `args` = `process.argv.slice(2)`; `env` = `process.env`;
     `repoDir` = two directories above `import.meta.dirname`; `dataDir` = `data` in it; `out` and `err` = the line plus a line feed;
     `now` = a new `Date` at each call; `connect`; `randomBytes`.
   - `err` adds no prefix here, because `runAlertCommand` already does.
   - `connect` and `randomBytes` are the imported functions themselves: no wrapper, no `bind`, no option. No type assertion is needed
     (§ Risks).
   - Commit steps 1 to 3.
4. Script: `package.json`. Done when `git diff main -- package.json pnpm-lock.yaml` shows exactly one added line.
   - Add `"finance:alert": "node --disable-sigusr1 src/alert-command/main.ts"` after `finance:check`. Commit it.
5. All checks: no new files, only fixes in the two files above. Done when every part of `pnpm check` passes, except B11 and B14 of
   `src/actual-sync` when it runs in the AI sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture, SPEC or other script.
   - In the hand-off, write that the check by hand (H1 to H8) is still open and belongs to the user of the app. Leave its table empty.

## Files to touch
- `src/alert-command/main.ts`: new, the entry file.
- `package.json`: the script `finance:alert`.
- `docs/tasks/T193-alert-command-entry.md` (Progress) and `docs/STATUS.md`: at `/end-session`.

Not touched: every other file of `src/alert-command` (its `CLAUDE.md` already describes the entry file), `src/alerts`, the other entry
files, the runbooks, the service files, and every test, helper and fixture.

## Acceptance criteria
- [ ] AE1 The entry file, its imports, no export, no importer: met by steps 1 to 3, checked by `src/alert-command/entry.imports.test.ts`
      and, for the other files and `index.ts`, `src/alert-command/alert-command.exports.test.ts`. The script and no new dependency: met by
      step 4, checked by its `git diff` and by the review.
- [ ] AE2 Refused without the flag, before anything else: met by step 1, checked by `src/alert-command/entry.start.test.ts`
- [ ] AE3 Refused with one of the two variables set: met by step 1, checked by `src/alert-command/entry.start.test.ts`
- [ ] AE4 X19 with the repository's own `data`, four refusals, and a copy without `data`: met by steps 2 and 3, checked by
      `src/alert-command/entry.start.test.ts`
- [ ] AE5 X20 and X21 with the accepting server, the time and the ids: met by step 3, checked by `src/alert-command/entry.server.test.ts`
- [ ] AE6 The certificate check and X22: met by step 3, checked by `src/alert-command/entry.server.test.ts`. X23: met by step 3, checked by
      `src/alert-command/entry.examples.test.ts`
- [ ] AE7 A stop signal ends the process: met by steps 2 and 3, checked by `src/alert-command/entry.signals.test.ts`; X24 by
      `src/alert-command/entry.examples.test.ts`
- [ ] AE8 Ended at 12 moments, and the next command is right: met by steps 2 and 3, checked by
      `src/alert-command/entry.signals.test.ts`
- [ ] AE9 SIGUSR1 opens no inspector: met by steps 1 and 3, checked by `src/alert-command/entry.signals.test.ts`
- [ ] AE10 Closed stdout and stderr: met by steps 1 to 3, checked by `src/alert-command/entry.server.test.ts`
- [ ] AE11 Packages or `src/tax` missing: met by step 2, checked by `src/alert-command/entry.start.test.ts`
- [ ] AE12 The fields of `AlertCommandIo`, the exit code and all output before the end: met by steps 1 and 3, checked by
      `src/alert-command/entry.stand-in.test.ts`. X17 to X24: met by steps 1 to 3, checked by `src/alert-command/entry.examples.test.ts`
      and `pnpm fixtures:check`
- [ ] AC1 to AC12 still hold: no code of T192 changes, checked by `pnpm test -- src/alert-command` in step 3

## Risks
- Security: an option or wrapper around `connect` could weaken the certificate check. Mitigation: the function itself is passed, tested by
  AE12 (the same function) and AE6 (an unknown authority and a wrong name). Both reviews read that line.
- Types: the SPEC leaves open whether `connect` and `randomBytes` fit `AlertCommandIo` without a wrapper. They do, and `process.env` fits
  `env` [V] (compiled in memory with this repository's compiler settings on 2027-01-01; a deliberate error was reported, so the check
  could fail). So no type assertion.
- `process.exit` too early loses output, and a wait that never ends keeps the process alive. Mitigation: the wait of step 1, which also
  ends when an output has failed. AE10 and AE12 (1 MiB with a slow reader) check it.
- Whether `process.exit` ends the process at once while a name lookup still runs is not known [?] (SPEC § Open questions). If it does not,
  the command only ends later: by then everything is printed and the store is closed. Nothing in the plan depends on it.
- `entry.imports.test.ts` reads the text of `main.ts`. Words such as `fetch`, `setTimeout` or `console` outside comments fail it. The
  search for specifiers may also see comments [U]: do not write an import statement in a comment.
- If stderr is already closed when a start check writes its line, there is no `error` listener yet, because the SPEC puts the checks
  first. The process then ends by the error, also with exit code 1 [L]. Nothing has been read at that point, so this is accepted.
- An exception that leaves `main` would print its text, which can hold a path. Mitigation: the load is inside the `try`,
  `runAlertCommand` never rejects, and nothing else in it is expected to throw [L].
- `pnpm check:fast` and the Stop hook run only tests that import a changed file. No test imports `main.ts`, so they can be green while the
  entry tests fail [L]. Mitigation: run `pnpm test -- src/alert-command` by name.
- An uncommitted change of `package.json` can make `vitest --changed` run every test, with B11 and B14 failing in the sandbox [L] (plan of
  T094). Mitigation: commit step 4 before running `pnpm check:fast` again.
- AE7 to AE9 use real processes and real time. AE8 takes about 4 s for each of its two tests and can be slower on a busy machine [U]; each
  has a generous limit of its own. Do not edit or shorten them.
- The start checks, the resolve hook and the outputs are repeated in one more entry file. Accepted: a shared file is out of scope.
- Until the follow-up tasks are done, the runbooks and `src/deployment/SPEC.md` still say that no command sends alerts. Accepted: the task
  file leaves them to those tasks.

## Open questions
None

## Check commands
- After step 1: `pnpm typecheck` and `pnpm test -- src/alert-command/entry.start.test.ts`; its AE4 and AE11 tests pass after step 3.
- After step 3: `pnpm check:fast`, `pnpm lint`, `pnpm format:check` and `pnpm test -- src/alert-command`.
- After step 4: `git diff main -- package.json pnpm-lock.yaml`, and `pnpm check:fast` once it is committed.
- Step 5: `pnpm check` before `/end-session`.
