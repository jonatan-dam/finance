# Plan: T121 Backup command: read the config and the secrets and restore one backup

Source: `src/backup-command/SPEC.md` § Restore command, BR1 to BR12, § Invariants (restore) and the examples E16 to E25. Approved tests, frozen: every
`*.test.ts` in `src/backup-command`, `src/secret-refs/secret-refs.boundaries.test.ts` and everything in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-28): `pnpm test src/backup-command src/secret-refs` runs 505 tests in 24 files; 152 in 8 files fail,
because of the stub in `index.ts` and the missing `restoreErrorLine`. `pnpm typecheck` and `pnpm lint` pass.

## Steps (at most 7)
1. Every line of the restore: `src/backup-command/output.ts`. Done when `pnpm typecheck` passes and `restore.output.test.ts` and `output.test.ts` are
   green.
   - Add the prefix `finance restore: `, the message for the argument, a function that gives the 12 lines for a `StoreRestore` as a list, and
     `restoreErrorLine`.
   - The texts of the kinds are a `Record` over every kind but `format-too-new` and `schema-too-new`, as for the backup, so that a new kind in
     `src/store` is a type error here. All texts are copied letter by letter from the SPEC.
   - `NO_SECTION`, `IN_REPOSITORY`, `UNEXPECTED` and `safeWriter` are used by both commands. From `src/store` still only types.
2. The shared steps, without a change in behaviour: `src/backup-command/start.ts`. Done when `pnpm typecheck` passes and the `run.*` tests are green.
   - `readConfig` loses its check of the arguments and takes only `env` and `repoDir`. The check becomes a step of the backup command, before the
     config is read.
   - A function that is not exported takes over the reading of the three secrets and the two nested `try`/`finally` blocks of `startBackup`. It gives
     the path and both keys to a callback, puts the result of the callback in `{ ok: true, value }`, and fills both keys with zeros. It is not
     `async` and awaits nothing. `startBackup` uses it, and still calls `io.now()` once, directly before `writeStoreBackup`.
3. The steps of the restore: `src/backup-command/start.ts`. Done when `pnpm typecheck` passes.
   - The argument: refused unless there is exactly one and it matches `^store-backup-[0-9]{8}T[0-9]{6}Z\.enc$`, without the flags `i` and `m`. It
     gives the name, or the refusal without the argument in it.
   - `startRestore` calls `restoreStoreBackup` once, through the function of step 2, with exactly the five arguments of the SPEC. `backupPath` is
     `backup.dir` unchanged, `/` and the name; no `join` and no clean-up of the path. `maxStoreBytes` is `MAX_STORE_BYTES`.
4. The function and the export: `src/backup-command/command.ts`, `src/backup-command/index.ts`, and the comments in `src/backup-command/limits.ts`.
   Done when all 505 tests of `src/backup-command` and `src/secret-refs` are green and `pnpm check:fast` passes, except for the sandbox failures under
   Risks.
   - One internal function makes the two safe writers, runs a command inside one `try`, and gives `unexpected error` and 1 after an exception, which
     it does not bind. `runBackupCommand` and `runRestoreCommand` both use it, each with its own prefix.
   - Order of the restore: argument, config, secrets and call, then the awaited result. Refusal: one call of `err` for each line, code 1. Error:
     `restoreErrorLine` on `err`, code 2. Store restored: one call of `out` for each of the 12 lines, code 0.
   - `index.ts` becomes re-exports only: `runRestoreCommand` from `./command.js`; the stub, its lint comment and the import of the type go.
   - `limits.ts`: the comment of `MAX_STORE_BYTES` names the restore too. No value changes.
5. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part. Then run the later parts separately and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC, `main.ts` or `package.json`.

## Files to touch
- `src/backup-command/output.ts`: the lines of the restore and `restoreErrorLine`.
- `src/backup-command/start.ts`: the shared reading of the secrets, the check of the argument and the call of `restoreStoreBackup`.
- `src/backup-command/command.ts`: `runRestoreCommand` and the shared handling of exceptions.
- `src/backup-command/index.ts`: a plain re-export in place of the stub.
- `src/backup-command/limits.ts`: comments only.
- `docs/tasks/T121-backup-command-restore.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `types.ts` (done in the tests phase), `repository.ts`, `main.ts`, `SPEC.md` and `CLAUDE.md` of the module (done in the spec phase),
`src/store`, `src/config`, `src/secret-refs`, `package.json`, and every test file and helper.

## Acceptance criteria
BR1 to BR12 as in the task file. Test files without a directory are in `src/backup-command/`.
- [ ] BR1 Exports, imports, the two values from `src/store`, no `openStore`, no new dependency: met by steps 1 to 4, checked by
      `backup-command.exports.test.ts`, `restore.exports.test.ts`, `src/secret-refs/secret-refs.boundaries.test.ts`, `pnpm typecheck`, and step 5 for
      `package.json` and `main.ts`.
- [ ] BR2 Every list of arguments but one good name is refused, before the config is read: met by steps 3 and 4, checked by
      `restore.refusals.test.ts` and `restore.properties.test.ts`.
- [ ] BR3 The config, the section and the repository: met by steps 2 and 4, checked by `restore.refusals.test.ts`.
- [ ] BR4 The secrets, and the first of two causes: met by steps 2 and 4, checked by `restore.refusals.test.ts`.
- [ ] BR5 A backup is restored with 0 and the fixed lines: met by steps 1, 3 and 4, checked by `restore.run.test.ts`.
- [ ] BR6 The named backup comes back, an older version is not migrated: met by step 3, checked by `restore.run.test.ts`.
- [ ] BR7 The line for every `kind`: met by step 1, checked by `restore.output.test.ts` and, in a whole command, `restore.wiring.test.ts`.
- [ ] BR8 Real causes give 2 and change nothing: met by steps 1, 3 and 4, checked by `restore.errors.test.ts`.
- [ ] BR9 One call with exactly the arguments of the SPEC, none after a refusal: met by step 3, checked by `restore.wiring.test.ts`.
- [ ] BR10 Both keys are zeros before the promise settles, and after every failure: met by steps 2 and 3, checked by `restore.wiring.test.ts`.
- [ ] BR11 Never rejects, `unexpected error`, nothing private in a line: met by steps 1 and 4, checked by `restore.errors.test.ts`,
      `restore.wiring.test.ts` and, after nearly every command, `tests/helpers/restore-command.ts`.
- [ ] BR12 The examples, the invariants and the synthetic fixtures: met by steps 1 to 4, checked by `restore.examples.test.ts`,
      `restore.properties.test.ts` and `pnpm fixtures:check`.

BC2 to BC12 and BE1 to BE12 still hold: the `run.*`, `entry.*` and `output.test.ts` files stay green.

## Risks
- Step 2 changes approved code that handles keys. The other way is a second copy of the two `try`/`finally` blocks, of which only one might be
  repaired later. The shared function is chosen [U: decision]; `run.wiring.test.ts` (BC8, BC9) covers the backup side and must be green before step 3.
- The zeros come too late if anything awaits inside the `try`, or if the callback is `async` and awaits before the call. The result object that holds
  the promise avoids the first; keep the present comment about it. The callback is a plain function.
- Zeros while `restoreStoreBackup` still needs a key would break the restore. Unlike the backup, it does wait for the disk in the middle, but it has
  derived everything from both keys before its first wait [V] (read in `src/store/restore.ts`).
- The name of the backup is an argument, so it may reach `backupPath` and nothing else. No line-building function takes it as a parameter.
- The approved import tests read the source as text. The line with `pnpm finance:import` was read as an import; the tests phase repaired that
  pattern. In step 1 keep each of the 12 lines as one plain string literal in the order of the SPEC, so that no other pattern matches.
- With `backup.dir` `/` the path begins with `//`. The SPEC asks for exactly this form, and it names the same file on Linux [L].
- No new dependency, no rate, limit or tax value, no money, no new fact.
- Only in the AI sandbox [L] (hand-off of the tests phase, not run for this plan): 9 tests of B11 and B14 in `src/actual-sync` fail. The sandbox can
  also show empty placeholder files; never stage those, and add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after each step. Leave out `--` before a path given to `pnpm test`.
- Step 1: `pnpm test src/backup-command/restore.output.test.ts src/backup-command/output.test.ts`. Step 2: `pnpm test src/backup-command/run.`
- Step 4: `pnpm test src/backup-command src/secret-refs` (about 16 s at plan time, with the stub), then `pnpm check:fast` (it cannot pass earlier).
- `pnpm check` before `/end-session`.
