---
id: T119
title: "Backup command: read the config and the secrets and write one backup"
module: backup-command
type: feature
risk: security
spec: src/backup-command/SPEC.md#backup-command
allow_deps: false
depends_on: [T115, T117, T118]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
Build the function behind the backup command, as `src/backup-command/SPEC.md` § Backup command (T118) describes it. It reads the config, the two
store secrets and the backup key, calls `writeStoreBackup` (`src/store/SPEC.md` § Backup) once with the directory from the config, prints one line
and gives an exit code. Everything from the process is injected, the time included, so the tests use a real store in a temporary directory with
synthetic data. One test restores the written file with `restoreStoreBackup` and reads the same data from it.

Not in this task:
- The entry file, the script and how the command is started (T120). Until then nothing starts the function.
- The command that restores a backup.
- Any change to the behaviour of `src/store`, `src/config` or `src/secret-refs`.
- Deleting old backups, and copying them to another place.

## Acceptance criteria (copied from the approved SPEC section)
From `src/backup-command/SPEC.md` § Acceptance criteria, "Backup command (T118)". Section names are those of that SPEC, and its introduction
there says what "unchanged", "refused" and "wrapper" mean.

- [ ] BC1 `src/backup-command/index.ts` exports exactly `runBackupCommand` and the type `BackupCommandIo`. A test that reads the module's source
      files (not its tests) finds only the imports that §Imports and disk allows, no use of `openStore`, and `start.ts` as the only file
      that imports `src/secret-refs`. `package.json` has no new dependency. The test-writer adds `src/backup-command/start.ts` to the list of
      importers in the approved test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included.
- [ ] BC2 Each of these `args` is refused with the message for arguments: `[""]`, `["--help"]`, `["--"]`, `["x", "y"]` and one argument with a
      marker, which is in no line. The result is the same with `FINANCE_CONFIG` unset.
- [ ] BC3 Refused with the message of their cause: an unset `FINANCE_CONFIG`, a config that is not valid, and a valid config without
      `backup`. The last one also with `FINANCE_SECRETS_DIR` unset.
- [ ] BC4 With `repoDir` `/srv/example-app/repo`, each of these as `backup.dir` is refused with the message for the repository, also with
      `FINANCE_SECRETS_DIR` unset: `/srv/example-app/repo`, `/srv/example-app/repo/`, `/srv/example-app/repo/backups`,
      `/srv/example-app/repo/a/b` and `/srv//example-app/./repo/backups`. With `repoDir` `/srv/example-app/repo/` the results are the
      same. `/srv/example-app/repo-backups`, `/srv/example-app/repo\backups`, `/srv/example-app/Repo/backups`, `/srv/example-app` and `/`
      pass this step: with `FINANCE_SECRETS_DIR` unset, the message is that for the secrets directory.
- [ ] BC5 Refused with the text of `formatSecretError`: an unset `FINANCE_SECRETS_DIR`; a secrets directory inside `repoDir`; a missing store path,
      store key and backup key; a store key and a backup key of 31 bytes. With two causes of BC2 to BC5, the first one in §Order of a
      command is reported.
- [ ] BC6 With a store that holds a scenario, import data and a consent, the command gives 0, exactly the line of §Output on `out` with the name
      and the size of the file, and nothing on `err`. The backup directory holds exactly that one new file, and an older backup in it is
      unchanged. `restoreStoreBackup` makes a store from the file with both keys, and every repository of it reads the same as the original.
      The directory of the store is unchanged. The same holds with no account in the config.
- [ ] BC7 `backupErrorLine` gives exactly the text of §Messages for every `kind`, with `<found>` 6 and `<supported>` 5 for `schema-too-new`. A
      command gives 2, that line on `err` and nothing on `out`, with both directories unchanged, for: equal keys in the two secret files
      (`same-key`); a missing backup directory, which is still missing afterwards (`directory-missing`); a store path without a file, where
      none is made (`store-missing`); synthetic text as the store file (`store-unreadable`); an empty store file (`not-a-store`); another
      store key (`wrong-key`); and a store with `user_version` 6 (`schema-too-new`).
- [ ] BC8 With a wrapper around `writeStoreBackup`, a command calls it once, with exactly the arguments of §Order of a command, and `now` once.
      When the command is refused, neither is called.
- [ ] BC9 With a wrapper around `writeStoreBackup` that returns a promise which is not settled yet, both key arrays of the call hold only zeros
      as soon as the test runs again, before it settles the promise. With wrappers that keep the key arrays, the ones that were read hold only
      zeros after a command whose `now` throws, one whose `writeStoreBackup` throws, and one whose backup key is missing.
- [ ] BC10 The command resolves with 0, 1 or 2 and never rejects. When `out` and `err` throw on every call, the code is the same as when they do
      not, for a backup, a refusal and an error. When reading `io.args` or `io.env` throws, when `now` throws or gives an invalid `Date`, when
      `backup.dir` is `/srv/x\..\y`, and when a wrapper of `writeStoreBackup` throws or rejects, the result is 1 with only `unexpected error`,
      and the text of the exception is in no line. With distinctive markers in the arguments, the account and bank ids, the documents of the
      store, the keys and every path but that of the config file, no line of BC2 to BC7 holds a marker or a key as hex.
- [ ] BC11 While another connection holds a transaction begun with `BEGIN IMMEDIATE` in which it has changed rows, the command gives 0, and the
      restored store does not have the change. While one holds `BEGIN EXCLUSIVE`, the command gives 2 with `store-unreadable`, and after its
      release 0. A second command with the same `now` gives 2 with `already-exists`, and the first file is unchanged. A store of version 4 gives
      0 and is byte-identical afterwards.
- [ ] BC12 The examples E1 to E10 and a property test for each invariant below pass, and every fixture carries `"_synthetic": true` where it has a
      place for it.

"Below" in BC12 means SPEC § Invariants.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 6 steps of the plan are built and committed.
- **Done:** `T119: constants and lines of the backup command`, `T119: compare the backup directory with the repository`, `T119: read the config
  and the secrets and start the backup`, `T119: run the backup command and give its exit code`. No approved test, helper, fixture, SPEC or
  `package.json` was changed in this phase. Earlier, in the tests phase (`T119: hand-off tests`): the tests for BC1 to BC12. Which file covers
  what:
  - `src/backup-command/backup-command.exports.test.ts`: BC1 (exports, types, imports, no `openStore`, `start.ts` alone reads secrets).
  - `src/backup-command/output.test.ts`: BC7, `backupErrorLine` for every `kind`.
  - `src/backup-command/run.refusals.test.ts`: BC2 to BC5, with every pair of two causes from different steps.
  - `src/backup-command/run.backup.test.ts`: BC6 (backup, restore, no account) and BC11 (locks, the same second, a store of version 4).
  - `src/backup-command/run.errors.test.ts`: BC7 in a whole command, and BC10 without a wrapper.
  - `src/backup-command/run.wiring.test.ts`: BC8, BC9, BC10 with a wrapper, and the line of every `kind` in a whole command.
  - `src/backup-command/run.examples.test.ts`: BC12, E1 to E10.
  - `src/backup-command/run.properties.test.ts`: BC12, the invariants.
  - `src/secret-refs/secret-refs.boundaries.test.ts` (approved test of SR1): `src/backup-command/start.ts` added to the list and the title, as BC1
    says.
  - `tests/helpers/backup-command.ts`: after every command that runs through it, it checks the number of lines for the code, that only the one
    named file is new, and that no line holds a marker, a key or a path but that of the config file (BC10, invariants).
- Proof: 147 tests in 9 files pass with the throwaway implementation. Shown to fail: 137 on the stubs, 4 on 22 deliberate faults, 1 by the type
  check only. Not checked (names that existed before): 5. Slow (over 1 s): the test of BC11 with `BEGIN EXCLUSIVE` (1.0 s, it waits for the busy
  timeout and has a time limit of its own).
- **Next step:** the review and the security pass of the branch.
- **Failing checks:** `pnpm test`: 9 of 13102 tests fail, those of B11 and B14 in `src/actual-sync`, which are known to fail in the AI sandbox only
  (`docs/STATUS.md`); this branch changes nothing there. So `pnpm check` as one command stops at that part here. Its parts were run
  separately, and all the others pass: `typecheck`, `lint`, `format:check` (with a message about an unreadable placeholder file of the sandbox),
  `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check`. `pnpm test src/backup-command src/secret-refs`: all 274 pass.
- **Files changed:** `src/backup-command/` (`limits.ts`, `output.ts`, `repository.ts`, `start.ts`, `command.ts`, `index.ts`), `docs/STATUS.md` and
  this file.

## Decisions and assumptions (with labels)
- The criteria are those that T118 writes for the function. The spec phase of this task copies them and changes the SPEC only where it finds a
  gap. [U]
- The approved test of SR1 lists the files that may import `src/secret-refs`. The test-writer adds the file that the SPEC of T118 names, as for
  the earlier commands. [L]
- The keys of the tests are made in the tests, and no real key or path is used. [U]
- The risk is security: two keys and a copy of private data. [U]

Decided in the spec phase, without an interview:
- The SPEC was compared with the merged code of `src/store` (backup), `src/config` and `src/secret-refs`. No criterion was removed or loosened,
  and there are still 12, so the task is not split. [V] (read from the code)
- The gap: the config separates path segments by `/` only, and `writeStoreBackup` by `\` too. So a `backup.dir` such as `/srv/x\..\y` loads and
  is then rejected with an exception, which the SPEC ruled out. [V] (read from the code, not run)
- That case stays `unexpected error` with exit code 1, now named in § Failures and BC10: a message of its own is not worth a rule here, and a
  change to `src/config` or `src/store` is not in this task. The comparison with `repoDir` takes only `/` as a separator (BC4). [U]
- BC7 now names the `kind` that each cause gives, as `src/store/SPEC.md` § Backup has them. [V] (read from that SPEC)
- For the tests phase: `output.ts` is internal and has no stub, so its test can load it at run time, as in T093. The half of BC1 about
  `package.json` is covered by B15, as for the earlier commands. A wrapper that checks the arguments of BC8 must copy the keys during the
  call, because they are zeros right after it. [L]
- No new fact, config option, dependency or ADR. [V] (read from the SPEC)

Decided in the tests phase, without an interview:
- The tests take no JSON fixture of their own: the config is `fixtures/config/valid.json` with `backup` added, and the stores and keys are made in
  the tests. [U]
- A few cases go beyond the examples in the criteria, but not beyond the SPEC: keys of 33 bytes, an empty `FINANCE_CONFIG`, a config file that is
  missing or not JSON, and the first and last millisecond of the years 1970 to 9999. [L]
- The wrapper of `openSecrets` records the arrays that its `key` returns, so the tests expect the keys to be read with that method, the store key
  first (SPEC § Order of a command, step 5). [L]

Decided in the plan phase, without an interview:
- The function that holds the keys is not `async` and gives the promise of `writeStoreBackup` inside a result object. So the keys are zeros before
  anything waits (BC9). [U]
- `writeStoreBackup` has no `await`, so it has finished with both keys when it returns its promise. [V] (read in `src/store/backup.ts`)
- The writer that ignores exceptions is written again in this module, as in the other commands, because the SPEC limits the imports. [U]
