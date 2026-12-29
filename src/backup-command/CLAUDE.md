# src/backup-command

Purpose: Composition root of one backup: config with its section `backup`, the two store secrets and the backup key, one call of
`writeStoreBackup`, one line and an exit code. And of one restore: the same config and secrets, one call of `restoreStoreBackup`, lines and an
exit code (T121). § Invariants is about the backup, unless it names the restore.
Read SPEC.md first. Public API: `src/backup-command/index.ts` (nothing else is imported from outside).

## Invariants
- `runBackupCommand` never rejects. Exit codes: 0 a backup was written; 1 refused before `writeStoreBackup` was called, or an exception;
  2 `writeStoreBackup` gave an error. Every code but 0 means that there is no new backup.
- A config without `backup` is refused, never a silent 0. Any argument is refused and never repeated: it could be a pasted secret.
- A backup directory that is this repository or lies inside it is refused before a secret is read. The paths are compared as text.
- How the store is copied, checked, sealed and written belongs to `src/store`: never repeat or adjust it here.
- Never call `openStore`, also not for a restore: it can create or migrate a store. The command never changes the store, creates the directory, or replaces or deletes
  a backup.
- Both keys are overwritten with zeros as soon as `writeStoreBackup` has returned its promise, and after every failure before that.
- Output holds only fixed texts, the name and size of the new file, two version numbers, and the lines of `formatConfigIssues` (which name the
  config file) and `formatSecretError`. Never another path, the value of `backup.dir`, a key, an argument or the text of an exception.
- The time comes only from the injected `now`, called once. Only `main.ts` reads the clock of the machine.
- No real key or path. Tests make their keys and use temporary directories.
- Money is integer øre; never a float for money. This command handles no amount.
- No rate, limit or tax literal in code; read it from data/ by fact id. The busy timeout and the size limit are technical constants.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Restore (SPEC §Restore command, T121)
- `runRestoreCommand` never rejects. Exit codes: 0 a store was restored; 1 refused before `restoreStoreBackup` was called, or an exception;
  2 `restoreStoreBackup` gave an error.
- Exactly one argument: the name of a backup in `backup.dir`, never a path. No line repeats it, also not a good name. The command never chooses a
  backup itself.
- It makes a store only where nothing exists: it never replaces, moves or deletes a store, a journal or a backup, and never creates a directory.
- Both keys are overwritten with zeros as soon as `restoreStoreBackup` has returned its promise, and after every failure before that.
- After a restore, fixed lines name what an older store does not know, and the next steps in order: consents, import, check, and only then push.
  They are the same for every store: the command never looks into it to choose or count (T145).
- No clock. Only the entry file `restore-main.ts` starts the function.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/secret-refs/index.ts` (only in `start.ts`), `src/store/index.ts` (only
  `writeStoreBackup`, `restoreStoreBackup` and types).
- No package, no `node:` built-in, no global `process`. Only the entry files `main.ts` and `restore-main.ts` may import `node:module` and
  `node:path` and use the global `process` and `import.meta`; of the app they import only this module's index file. Only `main.ts` uses the clock.
- Nothing imports this module but its entry files and its tests. Nothing imports an entry file, also not the other one.

## Entry file `main.ts` (SPEC §Entry file, T120)
- It refuses to start without `--disable-sigusr1` in `process.execArgv`, before anything else (ADR 0017).
- Right after that it refuses to start when `NODE_DEBUG` is set, whatever the value, before any other file of the app is loaded.
- No signal handler: a signal ends the process at once. The store stays as it is, and at most a temporary file with sealed bytes stays behind.
- A closed stdout or stderr never changes the exit code. No `process.exit`: the process ends when all output is written.
- `repoDir` comes from the location of `main.ts`, never from the working directory. It holds no logic of the backup.
- The check by hand (SPEC §Check by hand) is done by the user of the app, never by an AI session.

## Entry file `restore-main.ts` (SPEC §Entry file of the restore, T122)
- A program of its own, never a mode of `main.ts`: a scheduler that starts the backup can then never start a restore. Only a person starts it.
- The rules of `main.ts` hold: the two checks at the start, no signal handler, no `process.exit`, `repoDir` from its own location, no logic.
- An end by a signal does not tell whether there is a store, but a file under the name of the store is always complete.
- Its check by hand (SPEC §Check by hand of a restore) is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/backup-command`
