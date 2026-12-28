---
id: T118
title: "Backup command: write an encrypted backup of the store (spec)"
module: backup-command
type: spec-only
risk: security
spec: src/backup-command/SPEC.md#backup-command
allow_deps: false
depends_on: [T115, T117]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
Create `src/backup-command/SPEC.md` and `src/backup-command/CLAUDE.md` for the command with which the user of the app, or an outside scheduler,
writes one encrypted backup of the store to the directory from the config. It reads the config with its section `backup`
(`src/config/SPEC.md` § Backup options), the two store secrets and the backup key, calls `writeStoreBackup` (`src/store/SPEC.md` § Backup) once,
prints one line and gives an exit code. The command is a composition root like `src/check-command`, and roadmap G7 asks for it. No code.

In scope:
- The function behind the command, with everything from the process injected, the time included: the order of a start, the arguments, the
  output, a message for each kind of `StoreBackupError`, the exit codes, the failures, and the values for the busy timeout and the size limit. At
  most 12 acceptance criteria, with invariants and synthetic examples.
- What happens when the config has no section `backup`, and whether a directory inside this repository is refused. That is an open question in
  `src/config/SPEC.md`, which this task answers there too.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built: the function, the entry file with
  its script, and the command that restores a backup.
- Small matching changes in other specs and `CLAUDE.md` files, only where they list who may import a module or what is still to be built:
  `src/secret-refs` (SR1), `src/store` and `src/config`.

Not in this task:
- Code, and any change to the file format or to the rules of `writeStoreBackup` or `restoreStoreBackup`.
- The steps of the entry file, how the command is started and the check by hand (T120).
- The command that restores a backup: only its follow-up line.
- Deleting old backups, copying them to another place, and making or storing a key.
- Service and timer files, and the install guide.

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/backup-command/SPEC.md` § Acceptance criteria. This task has no code; T119, which builds the function, meets the
criteria.

- [ ] BC1 Exports, imports, no use of `openStore`, no new dependency, and the list of SR1 with `src/backup-command/start.ts`.
- [ ] BC2 Every argument is refused with 1 and never repeated, before the config is read.
- [ ] BC3 No config, a config that is not valid, and a config without `backup` are refused with 1 and their message.
- [ ] BC4 A backup directory that is the repository or lies inside it is refused before the secrets; one beside or above it is not.
- [ ] BC5 Each refusal for the secrets gives 1 with its message; the first cause is reported.
- [ ] BC6 A backup gives 0, one line with the name and the size, and one new file that restores to the same data; the store is unchanged.
- [ ] BC7 The fixed line for every kind of `StoreBackupError`, with 2, and both directories unchanged.
- [ ] BC8 `writeStoreBackup` is called once with exactly the stated arguments, and `now` once; neither after a refusal.
- [ ] BC9 Both keys are zeros once `writeStoreBackup` has returned its promise, and after each failure before that.
- [ ] BC10 Never rejects, also when the outputs, the input, the clock or the call throw; no line holds a marker or a key.
- [ ] BC11 Works beside an open write transaction; `store-unreadable` for a lock, `already-exists` in the same second, no migration.
- [ ] BC12 The examples E1 to E10 and a property test for each invariant.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits at the spec gate.
- **Done:** the SPEC and `CLAUDE.md` of `src/backup-command` (BC1 to BC12, invariants, examples E1 to E10); the amendment of SR1 for
  `src/backup-command/start.ts`; the answer to the open question in `src/config/SPEC.md`; matching references in `src/store/SPEC.md`.
  Commit: `T118: hand-off spec`.
- **Next step:** the spec gate. After the merge T119 builds the function, and then T120 the entry file. The command that restores a backup has
  no task yet: the last `Follow-up task:` line in `src/backup-command/SPEC.md` § Out of scope.
- **Failing checks:** none (`pnpm check:fast`: types pass, and no test is affected; `pnpm public:check` passes). The full `pnpm check` was not run.
- **Files changed:** `src/backup-command/SPEC.md`, `src/backup-command/CLAUDE.md`, `src/secret-refs/SPEC.md`, `src/secret-refs/CLAUDE.md`,
  `src/config/SPEC.md`, `src/store/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- "One command writes an encrypted backup of the store to a directory from the config" is part of the goal. [V] (read in `docs/ROADMAP.md`, G7)
- Spec first, because the module has no SPEC. The function and the entry file are tasks of their own (T119, T120), as for the import command (T079 to
  T081), so that each stays within 12 criteria. [U]
- The command reads the backup key from the secrets directory (ADR 0012), under the name in the config, so nothing changes in how secrets are
  stored. [V] (read in `src/config/SPEC.md` § Backup options)
- The risk is security: the command handles two keys and writes a copy of private data. [U]

Decided in the spec phase, without an interview:
- Every proposed answer below is used, with the refinements that follow. [U]
- The order of the refusals is arguments, config, no section, directory in the repository, secrets. So a wrong directory is reported before
  any secret is read. [U]
- The paths are compared by whole segments, without empty segments and `.`. A directory above the repository is accepted. [U]
- Each error of `writeStoreBackup` gets its kind and a short fixed explanation; `schema-too-new` also shows its two version numbers. The
  texts are made by an internal pure function, so that kinds such as `write-failed` can be tested without bringing them about. [U]
- An exception from the clock, or a time that `writeStoreBackup` does not take, is `unexpected error` with exit code 1. [U]
- The keys are overwritten also when something fails before the call, and the tests see that through wrappers around the calls. [U]
- A config without an account is no reason to refuse: the store can hold scenarios. [U]
- That a stopped command leaves at most a sealed temporary file was read in § Backup and in the code of `src/store`, not tried. [L]
- 12 criteria, so no split: the function and the entry file are already separate tasks. [U]
- No ADR, no new fact and no new config option: ADR 0012 and ADR 0022 cover the keys and the file. [U]

Settled in the spec phase; these were the proposed answers:
- The later restore command gets a section in this SPEC, not a module of its own: it needs the same config, secrets and messages. [U]
- A config without `backup` is a refusal with a fixed message and exit code 1, never a silent 0: a scheduler that starts the command expects a
  backup. [U]
- Exit codes: 0 when a backup was written; 1 when the command was refused before `writeStoreBackup` was called, or ended by an exception; 2 when
  `writeStoreBackup` gave an error. [U]
- On success one line with the file name and the size in bytes, which hold no financial data. No line holds the directory, another path, a key or
  the text of an exception. Only the lines of `formatConfigIssues` name the config file, as in the check command. [U]
- The command takes no argument. Any argument is refused without being repeated, because it could be a pasted secret. [U]
- A backup directory that is this repository or lies inside it is refused before the store is read. The module imports no `node:` built-in, so the
  paths are compared as text. A symbolic link that leads into the repository is then not seen; the SPEC names that as an open question. The file
  is encrypted, and the repository ignores `backups/`. [U]
- The size limit is the highest value that `writeStoreBackup` accepts, and the busy timeout is that of the other commands. Both are named
  technical constants of the module. [U]
- The function overwrites both key buffers with zeros as soon as `writeStoreBackup` has returned its promise, which § Backup allows. [V] (read in
  `src/store/SPEC.md` § Backup, Arguments)
- It never calls `openStore`, because that can create or migrate a store. [U]
- One fixed file of the module imports `src/secret-refs`, named in the amendment of SR1. [U]
