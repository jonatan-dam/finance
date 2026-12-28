# Plan: T119 Backup command: read the config and the secrets and write one backup

Source: `src/backup-command/SPEC.md` § Backup command, BC1 to BC12, § Invariants and the examples E1 to E10. Approved tests, frozen: every
`*.test.ts` in `src/backup-command`, `src/secret-refs/secret-refs.boundaries.test.ts` and everything in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-28): `pnpm test src/backup-command src/secret-refs` runs 274 tests in 13 files: 130 fail and 12 are
skipped, because of the stub in `index.ts` and the missing files `output.ts` and `start.ts`. `pnpm typecheck` and `pnpm lint` pass.

## Steps (at most 7)
1. The constants and every line: new files `src/backup-command/limits.ts` and `src/backup-command/output.ts`. Done when `pnpm typecheck` passes and
   `pnpm test src/backup-command/output.test.ts` is green.
   - `limits.ts`: `STORE_BUSY_TIMEOUT_MS` 1000, `MAX_STORE_BYTES` 1073741824 and `KEY_BYTES` 32 (the length of both keys), with a comment that they are
     technical limits, not facts.
   - `output.ts`: the prefix `finance backup: `; `safeWriter` as in `src/import-command/output.ts` (it ignores an exception of the injected function);
     the fixed messages for arguments, section, repository and exception; the line of a written backup from a `StoreBackup`; `backupErrorLine`.
   - The texts of the kinds are a `Record` over every kind but `schema-too-new`, so that a new kind in `src/store` is a type error here.
   - From `src/store` this file imports types only (`import type`).
2. The comparison of the directories: new file `src/backup-command/repository.ts` with one pure function that says whether a path is a directory or
   lies below it. Done when `pnpm typecheck` passes; the tests reach it in step 5.
   - Split both on `/` only, drop empty segments and `.`, then compare whole segments from the start. No `node:path` (BC1).
   - `repoDir` `/` has no segments, so every directory is inside it. That follows from the SPEC, and the property test expects it.
3. Steps 1 to 4 of the SPEC: new file `src/backup-command/start.ts`, function `readConfig(io)`. Done when `pnpm typecheck` passes.
   - The result is the config and its `backup` section, or the lines of the refusal without the prefix (as `Step<T>` in
     `src/import-command/start.ts`).
   - Order: `args.length > 0`; `configPathFromEnv` and `loadConfig`, with the text of `formatConfigIssues` split into lines; no `backup`; the
     directory in the repository (step 2).
4. Steps 5 and 6 of the SPEC: `src/backup-command/start.ts`, function `startBackup(io, configured)`. Done when `pnpm typecheck` passes.
   - `openSecrets`, then `path(store.path_ref)`, `key(store.key_ref, KEY_BYTES)` and `key(backup.key_ref, KEY_BYTES)`; the first error is refused with
     `formatSecretError`.
   - The function is not `async` and awaits nothing. It gives `{ ok: true, value: <the promise of writeStoreBackup> }`, and the caller awaits it.
   - Two nested `try`/`finally` blocks: the outer one from the moment the store key was read, the inner one from the moment the backup key was read.
     Each fills its key with zeros. So both are zeros when the function returns or throws, and the store key also when the backup key is refused.
   - Inside the inner block: `const now = io.now()` first, then the one call of `writeStoreBackup` with exactly the seven arguments of the SPEC;
     `backupDir` is `backup.dir` unchanged.
5. The function and the export: new file `src/backup-command/command.ts`, and `src/backup-command/index.ts`. Done when
   `pnpm test src/backup-command src/secret-refs` is green (274 tests, none skipped) and `pnpm check:fast` passes, except for the sandbox failures
   under Risks.
   - `runBackupCommand` is `async`. It makes the two safe writers from functions that call `io.out` and `io.err` only when a line is written, and
     runs everything else inside one `try`. The `catch` binds no exception, writes `unexpected error` and gives 1.
   - Refusal: one call of `err` for each line, code 1. Result of the promise: the line on `out` and 0, or `backupErrorLine` on `err` and 2.
   - `index.ts`: `export { runBackupCommand } from "./command.js"` and the type; remove the stub and its lint comment.
6. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part. Then run the later parts separately and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC or `package.json`.

## Files to touch
- `src/backup-command/limits.ts` (new): the technical constants.
- `src/backup-command/output.ts` (new): every line, `backupErrorLine` and the safe writer.
- `src/backup-command/repository.ts` (new): the comparison of two directories as text.
- `src/backup-command/start.ts` (new): the config, the secrets, the keys and the call of `writeStoreBackup`.
- `src/backup-command/command.ts` (new): `runBackupCommand`, the exit code and the handling of exceptions.
- `src/backup-command/index.ts`: a plain export in place of the stub.
- `docs/tasks/T119-backup-command-run.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `types.ts` (done in the tests phase), `SPEC.md` and `CLAUDE.md` of the module, `src/store`, `src/config`, `src/secret-refs`,
`package.json`, and every test file and helper.

## Acceptance criteria
BC1 to BC12 as in the task file. Test files without a directory are in `src/backup-command/`.
- [ ] BC1 Exports, types, imports, no `openStore`, `start.ts` alone reads secrets, no new dependency: met by steps 1 to 5, checked by
      `backup-command.exports.test.ts`, `src/secret-refs/secret-refs.boundaries.test.ts`, `src/actual-sync/create-client.dependency.test.ts` and
      `pnpm typecheck`.
- [ ] BC2 Any argument is refused and not repeated: met by steps 3 and 5, checked by `run.refusals.test.ts`.
- [ ] BC3 No config, a config that is not valid, no section: met by steps 3 and 5, checked by `run.refusals.test.ts`.
- [ ] BC4 The backup directory and the repository: met by steps 2 and 3, checked by `run.refusals.test.ts` and `run.properties.test.ts`.
- [ ] BC5 The secrets, and the first of two causes: met by steps 3 and 4, checked by `run.refusals.test.ts`.
- [ ] BC6 A backup, its line and its restore, also without an account: met by steps 4 and 5, checked by `run.backup.test.ts`.
- [ ] BC7 The text of every `kind`, and code 2 in a whole command: met by steps 1 and 5, checked by `output.test.ts`, `run.errors.test.ts` and
      `run.wiring.test.ts`.
- [ ] BC8 One call with exactly the arguments of the SPEC, `now` once, neither after a refusal: met by step 4, checked by `run.wiring.test.ts`.
- [ ] BC9 Both keys are zeros before the promise settles, and after every failure: met by step 4, checked by `run.wiring.test.ts`.
- [ ] BC10 Never rejects, `unexpected error`, no marker or key in a line: met by steps 1 and 5, checked by `run.errors.test.ts`,
      `run.wiring.test.ts` and, after every command, `tests/helpers/backup-command.ts`.
- [ ] BC11 Locks, the same second, a store of version 4: met by steps 4 and 5, checked by `run.backup.test.ts`.
- [ ] BC12 The examples, the invariants and the synthetic fixtures: met by steps 1 to 5, checked by `run.examples.test.ts`,
      `run.properties.test.ts` and `pnpm fixtures:check`.

## Risks
- The zeros come too late if the call is awaited inside the `try`: the `finally` then runs after the promise has settled, and BC9 fails. If
  `startBackup` returned the bare promise from inside the `try`, the lint rule `return-await` would probably ask for that `await` [L] (not tried). The
  promise inside a result object avoids both. Say why in a comment, so that nobody simplifies it.
- Zeros while `writeStoreBackup` still needs a key would break the backup. It does not: the function has no `await`, so it has finished with both keys
  when it returns its promise [V] (read in `src/store/backup.ts`), and its SPEC promises that they are read by then.
- Because of the same synchronous work the command blocks the event loop while it copies. The SPEC allows it, and nothing else runs in this process.
- A promise in a result object could reject without a handler if something came between. The caller awaits it directly after the return, inside the
  same `try`.
- `safeWriter` and the shape of a refusal are written again here, as in the other commands, because the SPEC allows imports from only four modules
  [U: decision].
- Only the kind and the two version numbers of an error may reach a line, and nothing of an exception. `output.ts` alone builds lines, so the security
  review has one file to read for this.
- A backup directory that is a symbolic link into the repository is not seen, as the SPEC says under its open questions [U].
- No new dependency, no rate, limit or tax value, no money, no new fact.
- Only in the AI sandbox [L] (hand-offs of earlier tasks, not run for this plan): 9 tests of B11 and B14 in `src/actual-sync` fail, and
  `format:check` reports empty placeholder files. Never stage those; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after steps 1 to 4, `pnpm test src/backup-command/output.test.ts` after step 1, and `pnpm test src/backup-command src/secret-refs`
  after step 5. Leave out `--` before the path.
- `pnpm check:fast` after step 5 (it cannot pass earlier).
- `pnpm check` before `/end-session`.
