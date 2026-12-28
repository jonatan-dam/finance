# Plan: T122 Backup command: entry file and script for the restore

Source: `src/backup-command/SPEC.md` § Entry file of the restore, § Imports and disk, RP1 to RP12, and the examples E26 to E30. Model to follow:
`src/backup-command/main.ts`. Approved tests, frozen: every `*.test.ts` in `src/backup-command`, everything in `tests/helpers/`, and
`fixtures/backup-command/restore-entry-examples.json`.

State at plan time [V] (local run, 2026-12-28): `pnpm vitest run src/backup-command` runs 455 tests in 22 files, and 79 in 4 files fail, because
`restore-main.ts` does not exist. `pnpm typecheck` and `pnpm lint` pass.

## Steps (at most 7)
1. The entry file: new file `src/backup-command/restore-main.ts`. Done when `pnpm typecheck` and `pnpm lint` pass and
   `pnpm vitest run src/backup-command` is green (455 tests).
   - Take over from `main.ts`: the static imports of only `node:module` and `node:path`, `out`, `err`, `problem`, `resolveTypeScript`, `load`, and
     `process.exitCode = await main()` at the end. No export, no `process.exit`, and no import of `main.ts`.
   - The prefix in `problem` is `finance restore: `. The three texts stay the same: `start Node.js with --disable-sigusr1`, `unset NODE_DEBUG`
     and `unexpected error`.
   - Order in `main`: the flag in `process.execArgv`; `process.env.NODE_DEBUG !== undefined`; the listeners that ignore an error of stdout and
     stderr; the resolve hook; `load`, whose `catch` binds no exception; `runRestoreCommand`.
   - The fields are exactly `args` (`process.argv.slice(2)`), `env` (`process.env`), `repoDir` (two levels above `import.meta.dirname`), `out`
     and `err`. No `now`, and no other use of a clock or timer.
   - No signal handler. Write the comments for the restore, do not copy those of the backup: the file under the name of the store is always
     complete, a signal can come after it exists, and at most a temporary file stays in the directory of the store. That file holds what the
     store holds, so it is not "sealed bytes".
2. The script: `package.json`. Done when `git diff main -- package.json` shows one added line and nothing else.
   - `"finance:restore": "node --disable-sigusr1 src/backup-command/restore-main.ts"`, directly after `finance:backup`.
3. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part. Then run the later parts separately and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC, `main.ts`, lockfile or other file of the module.

## Files to touch
- `src/backup-command/restore-main.ts` (new): the program.
- `package.json`: the script `finance:restore`.
- `docs/tasks/T122-restore-command-entry.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: every other file of `src/backup-command`, all of `src/store`, `pnpm-lock.yaml`, and every test, helper and fixture.

## Acceptance criteria
RP1 to RP12 as in the task file. Test files are in `src/backup-command/`.
- [ ] RP1 `restore-main.ts` exists, exports nothing, is imported by no file and imports only what is allowed; the script; no new dependency;
      `main.ts` does not change: met by steps 1 and 2, checked by `backup-command.exports.test.ts` and, for the script, the dependencies and
      `main.ts`, `git diff main -- package.json pnpm-lock.yaml src/backup-command/main.ts`.
- [ ] RP2 Refused without the flag, before anything else: met by step 1, checked by `restore-entry.start.test.ts`.
- [ ] RP3 Refused with `NODE_DEBUG` set, whatever its value: met by step 1, checked by `restore-entry.start.test.ts`.
- [ ] RP4 The real backup program and then the real restore program give a store that reads the same: met by step 1, checked by
      `restore-entry.start.test.ts`.
- [ ] RP5 The outcomes of E17 to E25, and those for the repository, the config and the secrets directory: met by step 1, checked by
      `restore-entry.start.test.ts`.
- [ ] RP6 A stop signal ends the process within 5 s: met by step 1 (no handler), checked by `restore-entry.signals.test.ts`.
- [ ] RP7 Ended at many moments, no incomplete store, and the next start as stated: met by step 1, checked by `restore-entry.signals.test.ts`.
- [ ] RP8 SIGUSR1 opens no inspector and no port: met by step 1, checked by `restore-entry.signals.test.ts`.
- [ ] RP9 Closed outputs do not change the exit code or the result: met by step 1, checked by `restore-entry.start.test.ts`.
- [ ] RP10 A missing package or file gives only `unexpected error`: met by step 1, checked by `restore-entry.start.test.ts`.
- [ ] RP11 Exactly the fields of `RestoreCommandIo`, the exit codes, and all output arrives: met by step 1, checked by
      `restore-entry.stand-in.test.ts`.
- [ ] RP12 E26 to E30 and the synthetic fixtures: met by step 1, checked by `restore-entry.start.test.ts` and `pnpm fixtures:check`.

## Risks
- No test covers the script in `package.json` or that `main.ts` stays the same (RP1). The review reads the diff.
- Copying `main.ts` can leave a text, a comment or `runBackupCommand` of the backup behind. RP2, RP3, RP10 and RP11 notice the texts and the
  call, but not the comments: read the new file once from top to bottom.
- A static import of a file of the app would be loaded before the checks of the start. Only `load` imports `./index.js`.
- RP7 and RP8 depend on real time and processes. When one fails, run its file alone before looking for a cause in the code. If one still fails
  now and then, write a `TEST-DISPUTE:` and do not work around it.
- What a signal can leave behind was read in the SPEC and code of the store [L]. RP7 tests it. If RP7 finds an incomplete store, the cause is in
  `src/store`, which this task may not change: report it and end as blocked.
- The small functions are written a second time in this module, because an entry file may import only the index file of the app [U: decision].
- The checks by hand R1 to R6 are for the user of the app, before first use. They do not hold back the merge, and no AI session does them.
- No new dependency, no rate, limit or tax value, no money, no new fact.
- Only in the AI sandbox: `format:check` can report placeholder files that cannot be read [L] (hand-off of the tests phase), and B11 and B14 in
  `src/actual-sync` fail [L] (`docs/STATUS.md`). Neither was run for this plan. Never stage the placeholders; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck`, `pnpm lint` and `pnpm vitest run src/backup-command` after step 1; `pnpm check:fast` after steps 1 and 2.
- `pnpm check` before `/end-session`.
