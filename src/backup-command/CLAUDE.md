# src/backup-command

Purpose: Composition root of one backup: config with its section `backup`, the two store secrets and the backup key, one call of
`writeStoreBackup`, one line and an exit code. The command that restores a backup will belong to this module too.
Read SPEC.md first. Public API: `src/backup-command/index.ts` (nothing else is imported from outside).

## Invariants
- `runBackupCommand` never rejects. Exit codes: 0 a backup was written; 1 refused before `writeStoreBackup` was called, or an exception;
  2 `writeStoreBackup` gave an error. Every code but 0 means that there is no new backup.
- A config without `backup` is refused, never a silent 0. Any argument is refused and never repeated: it could be a pasted secret.
- A backup directory that is this repository or lies inside it is refused before a secret is read. The paths are compared as text.
- How the store is copied, checked, sealed and written belongs to `src/store`: never repeat or adjust it here.
- Never call `openStore`: it can create or migrate a store. The command never changes the store, creates the directory, or replaces or deletes
  a backup.
- Both keys are overwritten with zeros as soon as `writeStoreBackup` has returned its promise, and after every failure before that.
- Output holds only fixed texts, the name and size of the new file, two version numbers, and the lines of `formatConfigIssues` (which name the
  config file) and `formatSecretError`. Never another path, the value of `backup.dir`, a key, an argument or the text of an exception.
- The time comes only from the injected `now`, called once.
- No real key or path. Tests make their keys and use temporary directories.
- Money is integer øre; never a float for money. This command handles no amount.
- No rate, limit or tax literal in code; read it from data/ by fact id. The busy timeout and the size limit are technical constants.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/secret-refs/index.ts` (only in `start.ts`), `src/store/index.ts` (only
  `writeStoreBackup` and types).
- No package, no `node:` built-in, no global `process`. The entry file comes with its own task (T120), which says what it may use.
- Nothing imports this module but its entry file and its tests.

Test only this module: `pnpm test -- src/backup-command`
