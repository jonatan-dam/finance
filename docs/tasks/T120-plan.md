# Plan: T120 Backup command: entry file and script

Source: `src/backup-command/SPEC.md` § Entry file, § Imports and disk, BE1 to BE12, and the examples E11 to E15. Model to follow:
`src/check-command/main.ts`. Approved tests, frozen: every `*.test.ts` in `src/backup-command`, everything in `tests/helpers/`, and
`fixtures/backup-command/entry-examples.json`.

State at plan time [V] (local run, 2026-12-28): `pnpm vitest run src/backup-command` runs 225 tests in 11 files, and 79 in 4 files fail because
`main.ts` does not exist. `pnpm typecheck` and `pnpm lint` pass.

## Steps (at most 7)
1. The entry file: new file `src/backup-command/main.ts`. Done when `pnpm typecheck` and `pnpm lint` pass and
   `pnpm vitest run src/backup-command` is green (225 tests).
   - Take over from `src/check-command/main.ts`: the static imports of only `node:module` and `node:path`, `out`, `err`, `problem` (prefix
     `finance backup: `), `resolveTypeScript`, `load`, and `process.exitCode = await main()` at the end. No export and no `process.exit`.
   - Order in `main`: the flag in `process.execArgv`; `process.env.NODE_DEBUG !== undefined`; the listeners that ignore an error of stdout and
     stderr; the resolve hook; `load`, whose `catch` binds no exception; `runBackupCommand`.
   - The fields are exactly `args` (`process.argv.slice(2)`), `env` (`process.env`), `repoDir` (two levels above `import.meta.dirname`), `now`
     (`() => new Date()`, so read at each call), `out` and `err`. Leave out `dataDir` and `stdoutIsTerminal` of the check command.
   - No signal handler. The comment gives the reason of this command: `writeStoreBackup` works without waiting in between, and an end in the
     middle leaves the store as it is and at most a temporary file with sealed bytes. Do not copy "the command only reads".
   - `NODE_TLS_REJECT_UNAUTHORIZED` is not checked.
2. The script: `package.json`. Done when `git diff main -- package.json` shows one added line and nothing else.
   - `"finance:backup": "node --disable-sigusr1 src/backup-command/main.ts"`, directly after `finance:consent`.
3. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part. Then run the later parts separately and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC, lockfile or other file of the module.

## Files to touch
- `src/backup-command/main.ts` (new): the program.
- `package.json`: the script `finance:backup`.
- `docs/tasks/T120-backup-command-entry.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: every other file of `src/backup-command`, `src/check-command/main.ts`, `pnpm-lock.yaml`, and every test, helper and fixture.

## Acceptance criteria
BE1 to BE12 as in the task file. Test files are in `src/backup-command/`.
- [ ] BE1 `main.ts` exists, exports nothing, is imported by no file and imports only what is allowed; the script; no new dependency: met by steps 1
      and 2, checked by `backup-command.exports.test.ts`, `src/actual-sync/create-client.dependency.test.ts` and, for the script,
      `git diff main -- package.json`.
- [ ] BE2 Refused without the flag, before anything else: met by step 1, checked by `entry.start.test.ts`.
- [ ] BE3 Refused with `NODE_DEBUG`, not with `NODE_TLS_REJECT_UNAUTHORIZED`: met by step 1, checked by `entry.start.test.ts`.
- [ ] BE4 A backup with the repository's own `main.ts`, also in another time zone: met by step 1, checked by `entry.start.test.ts`.
- [ ] BE5 The examples that end without a backup: met by step 1, checked by `entry.start.test.ts`.
- [ ] BE6 A stop signal ends the process at once: met by step 1 (no handler), checked by `entry.signals.test.ts`.
- [ ] BE7 Ended at many moments, the store is unchanged and at most one file is left: met by step 1, checked by `entry.signals.test.ts`.
- [ ] BE8 SIGUSR1 opens no inspector: met by step 1, checked by `entry.signals.test.ts`.
- [ ] BE9 Closed outputs do not change the exit code: met by step 1, checked by `entry.start.test.ts`.
- [ ] BE10 A missing package or file gives only `unexpected error`: met by step 1, checked by `entry.start.test.ts`.
- [ ] BE11 Exactly the fields of `BackupCommandIo`, the exit codes, and all output arrives: met by step 1, checked by `entry.stand-in.test.ts`.
- [ ] BE12 E11 to E15 and the synthetic fixtures: met by step 1, checked by `entry.start.test.ts` and `pnpm fixtures:check`.

## Risks
- No test covers the script in `package.json` (BE1), because the tests phase could not change that file. The review reads the diff.
- A static import of a file of the app would be loaded before the checks of the start, and would fail because the resolve hook is not there yet.
  Only `load` imports `./index.js`. A type is not needed either: the call checks the fields.
- A signal handler, also one that does nothing, would keep the process alive during the copy. BE6 has a synchronous loop that shows it.
- BE7 and BE8 depend on real time and processes. When one fails, run its file alone before looking for a cause in the code. The limits and the
  number of tries are in frozen tests. If one still fails now and then, write a `TEST-DISPUTE:` and do not work around it.
- A temporary file can stay behind after a stop, and nothing removes it. The SPEC accepts this under its open questions [U].
- The small functions of the entry file are written again here, as in the other commands: `main.ts` may import no other file of the app
  [U: decision].
- No new dependency, no rate, limit or tax value, no money, no new fact.
- Only in the AI sandbox: `format:check` reports placeholder files that cannot be read [L] (hand-off of the tests phase), and 9 tests of B11 and
  B14 in `src/actual-sync` fail [L] (plan of T119). Neither was run for this plan. Never stage the placeholders; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck`, `pnpm lint` and `pnpm vitest run src/backup-command` after step 1; `pnpm check:fast` after steps 1 and 2.
- `pnpm check` before `/end-session`.
