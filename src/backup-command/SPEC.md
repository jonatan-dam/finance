# Backup command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The composition root of one backup. The user of the app or an outside scheduler starts it. It reads the instance config with its section
`backup` (`src/config/SPEC.md` §Backup options), the two store secrets and the backup key, calls `writeStoreBackup` (`src/store/SPEC.md`
§Backup) once, prints one line and gives an exit code. How the store is copied, checked, sealed and written is the work of that function;
this module repeats none of it.

The command comes in parts, each tested and merged on its own:

1. `runBackupCommand`, with everything from the process injected (§Backup command). T118 specifies it, T119 builds it.
2. The entry file `main.ts`, the `package.json` script, how to start the command and the check by hand (§Entry file). T120 specifies and
   builds them.
3. `runRestoreCommand`, the function that makes a store again from one backup (§Restore command). It belongs to this module, because it needs
   the same config, secrets and messages. T121 specifies and builds it.
4. The entry file `restore-main.ts`, its script, how to start a restore and its check by hand (§Entry file of the restore). T122 specifies and
   builds them. Only this entry file starts `runRestoreCommand`.

What is said above, in §Backup command and in §Entry file is about the backup alone, unless it names the restore.

§Out of scope lists the tasks in this order.

## Public API (TypeScript signatures)

<a id="backup-command"></a>

### Backup command

All exports go through `src/backup-command/index.ts`.

```ts
/** Everything the backup command takes from the process; injected so tests need no real one. */
export type BackupCommandIo = {
  /** The command-line arguments after the program. The command takes none, so anything here is refused. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository, no `..` segment; a secrets or backup directory inside it is refused. */
  readonly repoDir: string;
  /** The clock. Called once, directly before the backup is written; it gives the backup file its name. */
  readonly now: () => Date;
  /** Writes one line to stdout: the backup that was written. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals and errors. */
  readonly err: (line: string) => void;
};

/** Writes one encrypted backup of the store to `backup.dir`; resolves with the exit code. Never rejects. */
export function runBackupCommand(io: BackupCommandIo): Promise<0 | 1 | 2>;
```

Internal, in `src/backup-command/output.ts`. It is not exported from `index.ts`; only this module and its tests import it, because some
errors cannot be brought about at will through `io`:

```ts
/** The line for an error of `writeStoreBackup`, without the prefix (§Messages). Pure. */
export function backupErrorLine(error: StoreBackupError): string;
```

#### Order of a command

A failure in steps 1 to 5 is a refusal: exit code 1 and its message (§Messages). The first one is reported.

1. **Arguments.** Any argument is refused, an empty one included. It is not repeated in the message, because it could be a pasted secret.
2. **Config**: `configPathFromEnv(env)`, then `loadConfig`.
3. **No section.** A config without `backup` is refused. It is never a silent 0: whoever starts this command expects a backup.
4. **Directory in the repository.** `backup.dir` is refused when it is `repoDir` or lies anywhere below it (§Directory in the repository).
5. **Secrets**: `openSecrets(env, repoDir)`, then `store.path_ref` as a path, `store.key_ref` as a key of 32 bytes and `backup.key_ref` as a
   key of 32 bytes, in this order.
6. **Backup**: `now()`, then `writeStoreBackup`, each called once. Both keys are overwritten with zeros (§Keys).
7. **Line** and exit code: that of the backup (§Output), or that of the error (§Messages).

The arguments of `writeStoreBackup`:

| Argument | Value |
|---|---|
| `storePath`, `storeKey` | the two store secrets |
| `backupDir` | `backup.dir`, as it is in the config |
| `backupKey` | the secret of `backup.key_ref` |
| `now` | the result of `now()` |
| `busyTimeoutMs` | the constant `STORE_BUSY_TIMEOUT_MS`, 1000, as in the other commands |
| `maxStoreBytes` | the constant `MAX_STORE_BYTES`, 1073741824, the highest value that the function accepts |

Both constants are in `src/backup-command/limits.ts`. They are technical limits of the program, not config and not facts. A smaller size limit
would only stop the backups of a store that has grown.

The number of accounts in the config has no effect: without one, the store can still hold scenarios.

#### Directory in the repository

A backup is encrypted, but it holds private data and does not belong in the directory of a public repository. The repository ignores
`backups/` [V] (read in `.gitignore`), but no other name. So step 4 refuses every directory there, whatever it is called, before a secret or
the store is read.

The two paths are compared as text, by whole segments. Only `/` separates them, as in the config; a `\` is a character like any other. Empty
segments and segments `.` do not count, so `/srv/app//x/./y/` is the same as `/srv/app/x/y`. Upper and lower case differ. The directory is
refused when its segments begin with all those of `repoDir`. So a directory beside the repository whose name starts with the same letters is
accepted, and so is one above it.

The module has no access to the disk of its own (§Imports and disk), so a symbolic link that leads into the repository is not seen
(§Open questions). `openSecrets` does follow links for the secrets directory.

#### Keys

- The two key arrays live only in the file `start.ts` and in the call of `writeStoreBackup`. No other value holds a key or a part of one.
- As soon as `writeStoreBackup` has returned its promise, and before the command waits for it, both arrays are overwritten with zeros.
  §Backup of `src/store` allows this: the function has read them by then.
- They are overwritten too when the call or `now` throws, and the store key also when the backup key cannot be read.

#### Effect on the store and the directory

- The command never calls `openStore`, because that can create or migrate a store. No outcome changes the store file, makes one or adds a file
  next to it. A store of an older version is copied as it is.
- It writes at most one new file, in `backup.dir`. It never creates that directory, and never replaces or deletes an older backup.
- It can run at any time, also during an import, and has no lock of its own. The copy is then one state of the store
  (`src/store/SPEC.md` §Backup, step 4). When the store stays locked for longer than the busy timeout, the result is `store-unreadable`, and
  no backup is written.
- Of two commands in the same second, one gives `already-exists`.

#### Stop signal

The function takes no stop signal. A process that is ended in the middle leaves the store as it is, and never an incomplete file under the
final name. It can leave a temporary file `.store-backup-<time>.tmp` in the directory, which holds only sealed bytes and does not stop a
backup of another second [L] (read in `src/store/SPEC.md` §Backup, steps 7 to 9, not tried). Nothing removes it; the user of the app may
delete it.

#### Output

On `out`, only when a backup was written, exactly one line:

`backup written: <file name>, <n> bytes`

`<file name>` and `<n>` are `fileName` and `bytes` of the result; `<n>` is a decimal integer without separators. The name holds the time of the
backup in UTC. Neither is financial data, so the line is the same in a terminal and in a log.

#### Messages

On `err`, each line starts with `finance backup: `. A message of several lines is one call of `err` per line. Nothing but these messages
is written on `err`.

| Cause | Rest of the line | Exit code |
|---|---|---|
| Arguments | `the command takes no arguments` | 1 |
| Config | the lines of `formatConfigIssues` | 1 |
| No section | `the config has no section "backup"` | 1 |
| Directory in the repository | `backup.dir is inside this repository` | 1 |
| Secrets | the text of `formatSecretError` | 1 |
| Exception | `unexpected error` | 1 |
| Error of `writeStoreBackup` | `no backup written: <kind>, <text>`, from the table below | 2 |

| `kind` | `<text>` |
|---|---|
| `same-key` | `the store key and the backup key are the same` |
| `directory-missing` | `backup.dir is not an existing directory, and it is never created` |
| `store-missing` | `there is no store file` |
| `store-unreadable` | `the store file is locked, cannot be read or is not a database` |
| `not-a-store` | `the file is not a store of this app` |
| `store-too-large` | `the store is larger than the size limit` |
| `wrong-key` | `the store key does not open the store` |
| `damaged` | `the store is damaged` |
| `already-exists` | `there is already a backup or a temporary file of this second` |
| `write-failed` | `the file could not be written to backup.dir` |
| `schema-too-new` | `the store has version <found>, and this app knows up to version <supported>` |

`<found>` and `<supported>` are the integers of the error. `backup.dir` in a message is the name of the config field, never its value.

No line on `out` or `err` holds the backup directory, the path of the store, of the secrets or of the repository, a key, an argument, anything
from the store but its version and its size, or the text of an exception. The one path is that of the config file, in the lines of
`formatConfigIssues`. A line about a secret holds its name from the config.

#### Exit codes

- **0**: a backup was written.
- **1**: refused before `writeStoreBackup` was called (§Order of a command), or ended by an exception.
- **2**: `writeStoreBackup` gave an error. No backup was written.

So a scheduler that reads only the exit code knows that every code but 0 means that there is no new backup.

#### Failures

- `runBackupCommand` never rejects and never throws. An exception from `out` or `err` is ignored and does not change the exit code.
- Any other exception, one from `now` and a rejected `writeStoreBackup` included, gives `unexpected error` and exit code 1. The text of the
  exception is never used. `writeStoreBackup` rejects only for a wrong argument, before it touches the disk. The config and the secrets rule
  out wrong keys and nearly every wrong path, so two causes are left: a `now` that is not a valid time of the years 1970 to 9999, and a
  `backup.dir` with a `..` between backslashes, such as `/srv/x\..\y`. The config accepts that one, because only `/` separates there, but
  `src/store` takes `\` as a separator too [V] (read in the code of both, T119). It gets no message of its own.
- The command does not try again. The next start is the next try.

#### Input from outside

| Input | Missing, malformed or too large |
|---|---|
| Arguments | refused (step 1) |
| Config and secrets | refused (§Messages); the limits are those of `src/config` and `src/secret-refs` |
| Store file, backup directory | an error of `writeStoreBackup`, exit code 2; the checks are those of `src/store` |
| Clock | not a valid time: `unexpected error`. A clock that is wrong gives the file a wrong name, and nothing notices it |

#### Imports and disk

`src/backup-command` imports only the index files of `src/core`, `src/config`, `src/secret-refs` and `src/store`. From `src/store` it uses only
`writeStoreBackup`, `restoreStoreBackup` (T121, only for §Restore command) and types. It imports no package and no `node:` built-in, adds no dependency and does not use the global `process`, a
timer, `fetch` or the clock of the machine. Disk is reached only through those modules. Only the file `src/backup-command/start.ts` imports
`src/secret-refs` (`src/secret-refs/SPEC.md` SR1).

The only exceptions are the two entry files, `main.ts` (T120) and `restore-main.ts` (T122). Each imports only this module's index file,
`node:module` and `node:path`, and never the other one. They are the only files of the module that use the global `process` and `import.meta`.
Only `main.ts` uses the clock of the machine. Neither uses a timer or `fetch`.

<a id="entry-file"></a>

### Entry file

`main.ts` is the program behind the command (T120). It exports nothing, and no other file imports it. It holds no logic of the backup: it
gives `BackupCommandIo` the parts of the real process, and everything else is `runBackupCommand`.

| Command | Runs |
|---|---|
| `pnpm finance:backup` | `node --disable-sigusr1 src/backup-command/main.ts` |

```ts
// ---- main.ts: the program. It exports nothing. ----
```

It does these steps in order:

1. **Check the start.** Two checks, in this order. Each one that fails writes one line to stderr and ends with exit code 1, so there is never
   more than one line. No other file of the app has been loaded then.
   - **The flag.** When `process.execArgv` does not hold `--disable-sigusr1`, the line is `finance backup: start Node.js with
     --disable-sigusr1` (ADR 0017: the process holds the store key and the backup key). It has then read no argument, variable or file. The
     flag in `NODE_OPTIONS` alone is refused too, because it is not in `process.execArgv` [L, `src/push-command/SPEC.md` §Entry file].
   - **The environment.** When `NODE_DEBUG` is set, the line is `finance backup: unset NODE_DEBUG`. Node.js then writes lines of its own to
     stderr, with paths in them for some values [L, `src/check-command/SPEC.md` §Entry file], and stderr often goes to a log. "Set" means that
     the variable exists, whatever its value: an empty text is refused too. The line never repeats the value. It has then read only this
     variable, and no argument or file. With `module`, `esm` or `*`, Node.js writes lines before `main.ts` runs
     [L, `src/import-command/SPEC.md` §Entry file]. The app cannot prevent that; it still refuses.

   `NODE_TLS_REJECT_UNAUTHORIZED`, which the import command refuses too, has no effect here and is not checked: this command makes no
   connection.
2. **Output.** An error of the standard output or standard error, for example because the reading program is gone, is ignored. Without a
   listener it would end the process with exit code 1 [L, `src/import-command/SPEC.md` §Entry file], also when a backup was written.
3. **Load** `src/backup-command/index.ts`. As in `src/check-command/main.ts`, a relative `.js` specifier is retried as `.ts`. When loading
   fails, it writes `finance backup: unexpected error` and ends with exit code 1, without the error's text.
4. **Run** `runBackupCommand` with:

   | Field | Value |
   |---|---|
   | `args` | the arguments after the program file |
   | `env` | the process's environment |
   | `repoDir` | the repository's directory, from the location of `main.ts` and never from the working directory |
   | `now` | a function that reads the clock of the machine at each call. `runBackupCommand` calls it once, directly before the backup, so the time is not that of the start |
   | `out`, `err` | one line plus a line feed to stdout and stderr |

5. **End** with its result as the exit code. Steps 1 and 3 end in the same way. As in the check command, the process ends when nothing is left
   to do, so all output is written. It needs no `process.exit`: the store is closed, and the command has no connection, no timer and no open
   input that could keep the process alive.

**Stop signal.** `main.ts` has no handler for any signal, so SIGINT, SIGTERM and SIGHUP end the process at once, by that signal and without an
exit code of its own. A handler would not run in time, because `writeStoreBackup` does all its work without waiting in between [V] (read in
`src/store/backup.ts`). Ending it is safe:

- The store is only read. The system drops the lock of a process that has ended [L].
- What §Stop signal says about the directory holds: at most one temporary file with sealed bytes stays behind. A later start is a backup of
  another second, so that file does not stop it.
- The signal can also come after the file has its final name and before the line is printed. The file is then a complete backup, although no
  line names it. So an end by a signal does not tell whether there is a new backup. Whoever starts the command counts it as none.

The command opens no listening port.

<a id="starting-the-command"></a>

#### Starting the command

Requirements for whoever starts the command, by hand or with a scheduler. The app checks only `--disable-sigusr1`, `NODE_DEBUG`, that there is
no argument, and that the two variables and the directory can be used:

- Node.js gets `--disable-sigusr1` on its command line. Other options that open the inspector, such as `--inspect`, are not used, not even
  through `NODE_OPTIONS`. Nor are options that write the memory or a report of the process to a file, because the memory holds both keys and
  a copy of the store, and nor is `NODE_DEBUG_NATIVE`, a second variable with which Node.js prints lines of its own
  [L, `src/check-command/SPEC.md` §Starting the command].
- A scheduler or service manager runs `node --disable-sigusr1 <repository>/src/backup-command/main.ts` itself and does not go through `pnpm`.
  It then sees the exit code, or the signal, of the command itself. The `package.json` script is for use by hand.
- The environment has `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. No secret is put in the environment or in an argument.
- The directory `backup.dir` exists, and the system user that runs the command may write in it. When it is on a disk of its own, that disk is
  mounted before the start. If it is not, but `backup.dir` still exists as an empty mount point, the backup lands there with exit code 0, and
  the app does not notice it (§Out of scope). A `backup.dir` that is a directory below the mount point avoids this: it is then missing, and the
  command gives `directory-missing`.
- The clock of the machine is right, because it gives the file its name (§Input from outside).
- The command may use memory of a few times the size of the store (`src/store/SPEC.md` §Backup).
- It is best started after the import command has ended, so that the backup holds the newest data. Starting it during an import is safe for the
  backup and for the store (§Effect on the store and the directory). But the command holds a read lock while it checks and copies the store. If
  that takes longer than the busy timeout of the other command, a write of that command fails [L] (§Open questions).
- Every exit code but 0, and an end by a signal, counts as no new backup. The command is then not started again at once, but at the next
  planned time.
- It can be ended at any time. A service manager needs no waiting time after its stop signal.

<a id="check-by-hand"></a>

#### Check by hand

The user of the app does this check once, **before first use**. It does not hold back the merge. No AI session and no automated test does it.
It uses synthetic data only: a test store, for example the one of the check by hand of the import command (`src/import-command/SPEC.md` §Check
by hand), and a test config with the section `backup`. Its directory is an existing one outside the repository, made for this check. The
backup key is made for this check too, and is another one than the store key.

The result of each step (`ok`, or a generic description of the problem) and the date go in the table of the task file of T120: never a path,
host, key, file size or real value. Lines that `pnpm` itself adds do not count in any step.

| # | Step | Expected |
|---|---|---|
| H1 | `pnpm finance:backup` in a terminal, then `echo $?` | only the line `backup written: <file name>, <n> bytes`, with the present time in UTC in the name; 0 |
| H2 | List the backup directory with hidden files, modes and sizes | one new file, with the name and size of H1 and mode `-rw-------`; no temporary file |
| H3 | Give the backup directory another name, run `node --disable-sigusr1 src/backup-command/main.ts` and `echo $?`, then give it its name back | only `finance backup: no backup written: directory-missing, backup.dir is not an existing directory, and it is never created`; 2; the command has not made the directory |
| H4 | The scheduler starts the command as §Starting the command says, once as in H1 and once as in H3 | the scheduler reports 0 and then 2; the first start has made one new file as in H2; the log has the line of each start |
| H5 | Read the output of H1, H3 and H4, also in the scheduler's log | no path, key, account, amount or other financial data |

If a step fails, a new task repairs it before first use.

<a id="restore-command"></a>

### Restore command

The composition root of one restore (T121). The user of the app starts it by hand and names one backup. It reads the same config and secrets as
the backup command, calls `restoreStoreBackup` (`src/store/SPEC.md` §Restore) once, and gives lines and an exit code. How the backup is opened
and checked and how the store is written is the work of that function; this module repeats none of it.

```ts
/** Everything the restore command takes from the process; injected so tests need no real one. */
export type RestoreCommandIo = {
  /** The command-line arguments after the program: exactly one, the name of a backup in `backup.dir`. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository, no `..` segment; a secrets or backup directory inside it is refused. */
  readonly repoDir: string;
  /** Writes one line to stdout: the store that was restored, what it does not know, and the next steps. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals and errors. */
  readonly err: (line: string) => void;
};

/** Makes the store again from one backup in `backup.dir`, where no store exists; resolves with the exit code. Never rejects. */
export function runRestoreCommand(io: RestoreCommandIo): Promise<0 | 1 | 2>;
```

`src/backup-command/index.ts` exports both. There is no clock: a restore needs no time.

Internal, in `src/backup-command/output.ts`, for the same reason as `backupErrorLine`:

```ts
/** The line for an error of `restoreStoreBackup`, without the prefix (§Messages of a restore). Pure. */
export function restoreErrorLine(error: StoreRestoreError): string;
```

#### Name of the backup

The only argument is the name of a file in `backup.dir`, in the form that `src/store/SPEC.md` §Backup gives to backups: `store-backup-`, 8 digits,
`T`, 6 digits, `Z.enc`, and nothing before or after it. Digits are `0` to `9`, and upper and lower case differ. Whether the digits are a real time
is not checked: a file with that name exists or not.

- Everything else is refused: no argument, more than one, a path, an option, another name. So the argument can never lead out of `backup.dir`.
- An argument is never repeated in a line, because it could be a pasted secret. That holds for a good name too.
- The command never chooses a file itself, for example the newest, and gives no list. The user of the app decides which state comes back.
- A backup that was kept in another place is first copied to `backup.dir` by the user of the app, under its own name.

#### Order of a restore

A failure in steps 1 to 5 is a refusal: exit code 1 and its message. The first one is reported.

1. **Argument** (§Name of the backup).
2. **Config**: as step 2 of §Order of a command.
3. **No section**: a config without `backup` is refused.
4. **Directory in the repository**: as step 4 there.
5. **Secrets**: as step 5 there, in the same order: `store.path_ref`, `store.key_ref`, `backup.key_ref`.
6. **Restore**: `restoreStoreBackup`, called once. Both keys are overwritten with zeros.
7. **Lines** and exit code: those of the restored store (§Output of a restore), or that of the error (§Messages of a restore).

The arguments of `restoreStoreBackup`:

| Argument | Value |
|---|---|
| `backupPath` | `backup.dir` as it is in the config, then `/`, then the argument |
| `storePath`, `storeKey` | the two store secrets |
| `backupKey` | the secret of `backup.key_ref` |
| `maxStoreBytes` | the constant `MAX_STORE_BYTES` of the backup command, so that every backup of that command is accepted |

**Keys.** §Keys holds here too, with `restoreStoreBackup` in the place of `writeStoreBackup`; §Restore of `src/store` allows it. Both arrays are
overwritten as soon as the function has returned its promise, also when the call throws, and the store key also when the backup key cannot be
read.

#### Effect of a restore

- With exit code 0 there is one new file: the store at the path of `store.path_ref`. With exit code 1 or 2 nothing is new, changed or gone.
- The command never replaces, moves or deletes a store or a journal, and never creates the directory of the store. When something is in the way,
  its message says that the user of the app moves it away first. No outcome changes a backup or `backup.dir`.
- It never calls `openStore`. A store of an older version comes back as it is, and the next command that opens it migrates it.
- It has no lock of its own. Another command that opens the store after the old one was moved away makes a new, empty store there; the restore then
  gives `already-exists`. That no other command runs during a restore is a requirement for whoever starts it (§Starting a restore).
- It takes no stop signal. A process that is ended in the middle leaves no incomplete file under the name of the store. It can leave a temporary
  file `.store-restore-<16 hex digits>.tmp` beside it, which does not stop a later restore [L] (read in `src/store/SPEC.md` §Restore and §Open
  questions, not tried). Nothing removes it; the user of the app may delete it.

#### Output of a restore

On `out`, only when a store was restored, exactly these 14 lines, each one call of `out`:

```text
store restored: <n> bytes
This store does not know what happened after the backup was written:
- Consents: a consent that was given or renewed since then is unknown, and the app cannot end its session. The older one here may have ended.
- Imports: the next import asks for the days since then, and a bank may not give days that far back. Fetches since then do not count for the daily limit.
- Pushes: an entry that was pushed since then and deleted in Actual can come back. An entry of a pending item that is unknown here stays in Actual.
- Alerts: an alert that was sent since then can be sent again.
- Scenarios: changes since then are gone.
- Loan balances: entries since then are gone, corrections and withdrawals included, so an older balance can count again. Enter them again.
- Investments: entries since then are gone, corrections and withdrawals included, so an older entry can count again. Enter them again.
Next steps, in this order, before a scheduler runs any command again:
1. pnpm finance:consent status --check, and give a consent again where it is not active
2. pnpm finance:import
3. pnpm finance:check
4. pnpm finance:push, only when the steps before it show no problem
```

`<n>` is `bytes` of the result, a decimal integer without separators. All other text is fixed: the command does not look into the store, so it
names every point also when it does not apply. The points are those of `src/store/SPEC.md` §Restore, "What an older store means".

The lines about loan balances and investments were added by T145; before it there were 12 lines. They are printed too when the store holds no such
entries, and when its version has no table for them. They name no command, and entering the entries again is not one of the next steps: the
import, the check and the push do not read them.

Step 1 has `--check` for a reason. Renewing a consent ends the session of the earlier one. So when a consent was renewed after the backup, this
store holds a session that has ended, with an end date that may still be to come. `status` alone then calls it usable [V] (read in
`src/consent-command/SPEC.md` §Give and renew and §Status).

#### Messages of a restore

On `err`, each line starts with `finance restore: `. A message of several lines is one call of `err` per line. Nothing but these messages is
written on `err`.

| Cause | Rest of the line | Exit code |
|---|---|---|
| Argument | `give the name of one backup in backup.dir, without a path: store-backup-<YYYYMMDD>T<HHMMSS>Z.enc` (with the angle brackets, as written here) | 1 |
| Config, no section, directory in the repository, secrets, exception | the text of §Messages for the same cause | 1 |
| Error of `restoreStoreBackup` | `no store restored: <kind>, <text>`, from the table below | 2 |

| `kind` | `<text>` |
|---|---|
| `same-key` | `the store key and the backup key are the same` |
| `directory-missing` | `the directory of the store does not exist, and it is never created` |
| `already-exists` | `something has the name of the store already; move it away first, together with its files that end in -journal, -wal or -shm` |
| `journal-exists` | `a file of an older store that ends in -journal, -wal or -shm is still there; move it away first` |
| `backup-missing` | `there is no backup with this name in backup.dir` |
| `backup-unreadable` | `the backup cannot be read or is not a regular file` |
| `backup-too-large` | `the backup is larger than the size limit` |
| `not-a-backup` | `the file is not a backup of this app` |
| `backup-not-opened` | `the backup was written with another backup key, or it was changed or cut off` |
| `not-a-store` | `the backup does not hold a store of this app` |
| `wrong-store-key` | `the store key does not open the store in the backup` |
| `damaged` | `the store in the backup is damaged` |
| `write-failed` | `the store could not be written; its directory must be writable, on a file system with hard links` |
| `format-too-new` | `the backup has format version <found>, and this app knows up to version <supported>` |
| `schema-too-new` | `the store in the backup has version <found>, and this app knows up to version <supported>` |

What §Messages says about paths, keys, arguments, the store and exceptions holds for every line on `out` and `err` here too.

#### Exit codes of a restore

- **0**: a store was restored.
- **1**: refused before `restoreStoreBackup` was called, or ended by an exception.
- **2**: `restoreStoreBackup` gave an error. No store was restored.

#### Failures of a restore

- `runRestoreCommand` never rejects and never throws. An exception from `out` or `err` is ignored, the other lines are still written, and the exit
  code does not change.
- Any other exception, a rejected `restoreStoreBackup` included, gives `unexpected error` and exit code 1; its text is never used. The function
  rejects only for a wrong argument, before it touches the disk. One such cause is left: the `backup.dir` with a `..` between backslashes of
  §Failures.
- The command does not try again.

| Input from outside | Missing, malformed or too large |
|---|---|
| Argument | refused (step 1) |
| Config and secrets | refused; the limits are those of `src/config` and `src/secret-refs` |
| Backup file, place of the store | an error of `restoreStoreBackup`, exit code 2; the checks are those of `src/store` |

<a id="restore-entry-file"></a>

### Entry file of the restore

`restore-main.ts` is the program behind the restore (T122). It exports nothing, and no other file imports it. It holds no logic of the restore:
it gives `RestoreCommandIo` the parts of the real process, and everything else is `runRestoreCommand`. It is a program of its own and not a mode
of `main.ts`, so a scheduler that starts the backup can never start a restore by a wrong argument.

| Command | Runs |
|---|---|
| `pnpm finance:restore <name of the backup>` | `node --disable-sigusr1 src/backup-command/restore-main.ts <name of the backup>` |

```ts
// ---- restore-main.ts: the program. It exports nothing. ----
```

It does the steps of §Entry file, in the same order and for the same reasons, with these texts and values:

1. **Check the start.** Two checks, in this order. Each one that fails writes one line to stderr and ends with exit code 1, so there is never
   more than one line. No other file of the app has been loaded then, and no argument or file has been read.
   - **The flag.** When `process.execArgv` does not hold `--disable-sigusr1`, the line is `finance restore: start Node.js with
     --disable-sigusr1` (ADR 0017: the process holds the store key and the backup key). The flag in `NODE_OPTIONS` alone is refused too.
   - **The environment.** When `NODE_DEBUG` is set, whatever its value, the line is `finance restore: unset NODE_DEBUG`. It never repeats the
     value.
2. **Output.** An error of the standard output or standard error is ignored, so it does not change the exit code.
3. **Load** `src/backup-command/index.ts`, with the same second try of a relative `.js` specifier as `.ts`. When loading fails, it writes
   `finance restore: unexpected error` and ends with exit code 1, without the error's text.
4. **Run** `runRestoreCommand` with:

   | Field | Value |
   |---|---|
   | `args` | the arguments after the program file, all of them and unchanged |
   | `env` | the process's environment |
   | `repoDir` | the repository's directory, from the location of `restore-main.ts` and never from the working directory |
   | `out`, `err` | one line plus a line feed to stdout and stderr |

   There is no `now`: a restore needs no time.
5. **End** with its result as the exit code. Steps 1 and 3 end in the same way. It needs no `process.exit`.

`main.ts` does not change. `restore-main.ts` repeats its few small functions, because an entry file imports no file of the app but the index file,
and that one only after the checks of step 1.

**Stop signal.** `restore-main.ts` has no handler for any signal, so SIGINT, SIGTERM and SIGHUP end the process at once, by that signal and without
an exit code of its own. What is then in the directory of the store is one of these [L] (read in `src/store/SPEC.md` §Restore, steps 8 and 9, and
`src/store/restore.ts`, not tried; RP7 tests it):

| New in the directory of the store | Meaning | What the user of the app does |
|---|---|---|
| nothing | no store was restored | starts the restore again |
| only `.store-restore-<16 hex digits>.tmp` | no store was restored; the file can be incomplete | starts the restore again; that file does not stop it |
| the store | the restore is complete, also when no line says so | goes on with the next steps of §Output of a restore |
| the store and such a temporary file | the same; the two names belong to one file | the same |

So an end by a signal does not tell whether there is a store, but a file under the name of the store is always complete. A second start then
gives `already-exists` and changes nothing. Nothing removes the temporary file. The user of the app may delete it when no restore is running; the
store under its own name stays [L].

The command makes no connection and opens no listening port.

<a id="starting-a-restore"></a>

#### Starting a restore

Requirements for the user of the app, who starts the command. The app checks only `--disable-sigusr1`, `NODE_DEBUG`, the argument, the two
variables, the config, the secrets, the backup, and that nothing is in the way at the place of the store.

- **By hand only.** No timer, service or other program starts this command. Which state comes back, and whether an old store may go, is a decision
  of a person.
- **What it needs.** The config and the secrets are those of the instance: `store.path_ref` names the place where the store will be, `store.key_ref`
  is the key of the store in the backup, and `backup.key_ref` is the key that the backup was written with. A lost key cannot be replaced. The
  backup does not hold the config or the secrets.
- **Nothing else runs.** Before the old store is moved, every scheduler that starts a command of the app is stopped, and so is the planner page.
  No other command of the app runs until the restore has ended. A program that has the old store open would go on writing to the file that was
  moved away [L], and a command that is started before the restore makes a new, empty store.
- **The old store is moved away, not deleted**, together with its files that end in `-journal`, `-wal` or `-shm`, when there are any. They go to
  another directory outside this repository and keep their names, because a journal belongs to the store with its name [L]. The old store is kept at
  least until the next steps of §Output of a restore are done.
- **The directory of the store** exists, and it is on a file system with hard links. When it is on a disk of its own, that disk is mounted.
- **The system user** is the one that runs the other commands. The new store belongs to that user, with mode `0o600`, so a store that another user
  has restored cannot be opened by the other commands.
- **The name** of the backup is the only argument and follows directly after the command, without a path and without `--` before it. No secret is put
  in an argument or in the environment. The environment has `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`.
- **Options of Node.js.** Those that §Starting the command rules out are not used here either: other options that open the inspector, options that
  write the memory or a report of the process to a file, and `NODE_DEBUG_NATIVE`.
- The command may use memory of a few times the size of the store (`src/store/SPEC.md` §Restore).
- **After exit code 0** the user of the app does the next steps that the command prints, in their order. The schedulers and the planner page are
  started again only after them. After every other exit code no store was restored, and the message names the cause.

<a id="check-by-hand-restore"></a>

#### Check by hand of a restore

The user of the app does this check once, **before first use**, after §Check by hand of the backup. It does not hold back the merge. No AI session
and no automated test does it. It uses synthetic data only: the test store, the test config, the backup directory and the keys of that check. No
scheduler and no planner page uses the test store.

The result of each step (`ok`, or a generic description of the problem) and the date go in the table of the task file of T122: never a path, host,
key, file size or real value. Lines that `pnpm` itself adds do not count in any step. Row R3 of that table still says 12 lines, the number before
T145; the 14 lines in the table below hold.

| # | Step | Expected |
|---|---|---|
| R1 | In a terminal, run `pnpm finance:check --show-imports` and `pnpm finance:consent status` and keep what they show. Then `pnpm finance:backup` | the backup command prints its one line with the name of the new backup |
| R2 | `node --disable-sigusr1 src/backup-command/restore-main.ts <that name>`, then `echo $?`, while the test store is still there | only the line of `already-exists` (§Messages of a restore); 2; the test store is unchanged |
| R3 | Move the test store to another directory, with its journal when there is one. Run no other command. Then `pnpm finance:restore <that name>` and `echo $?` | only the 14 lines of §Output of a restore; 0 |
| R4 | List the directory of the store with hidden files, modes and sizes | the new store has mode `-rw-------` and the size of the first line of R3; no temporary file |
| R5 | Run the two commands of R1 that show the store again, on the same day | the same lines as in R1 |
| R6 | Read the output of R2 and R3 | no path, key, account, amount or other financial data |

The next steps that R3 prints are not part of the check. If a step fails, a new task repairs it before first use.

## Acceptance criteria

### Backup command (T118)

Specified in T118, made more exact in BC4, BC7 and BC10 by T119, which builds it. Tests use temporary directories for the config, the secrets,
the store, the backups and `repoDir`, a real store with synthetic data, and synthetic keys made in the test. No test uses the internet, a real key or the instance config. "Unchanged" for a
directory means the same names, kinds, contents and modes of everything in it. "Refused" means: exit code 1, exactly the message of
§Messages on `err`, nothing on `out`, and the directory of the store and the backup directory unchanged. A "wrapper" is a test double around
an exported function of `src/store` or `src/secret-refs` that records its calls.

- [ ] BC1 (amended by BE1, BR1 and RP1) `src/backup-command/index.ts` exports exactly `runBackupCommand` and the type `BackupCommandIo`. A test that reads the module's source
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
      store key (`wrong-key`); and a store with `user_version` 6 (`schema-too-new`). Amended in T128: the two versions are 7 and 6, and the
      store that is too new has `user_version` 7. Amended in T137: they are 8 and 7, and that store has `user_version` 8.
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

### Entry file (T120)

Tests start `main.ts` as a child process from an unrelated working directory, with `--disable-sigusr1` unless stated, and with temporary
directories, keys made by the test and synthetic values. They compare the whole of stdout and stderr. The command contacts nothing, so they can
start the repository's own `main.ts`, also with a store. "A copy" is the program files in a temporary directory with a link to the installed
packages; "a stand-in" is a copy whose module index file is replaced by one of the test. The clock is the real one, so "the line of E1" means:
the line of §Output, with the size of E1 and a name whose time in UTC is not before the second in which the test started the process and not
after the one in which it ended. BC2 to BC12 still hold.

- [ ] BE1 (amends BC1, amended by RP1) `src/backup-command/main.ts` exists, exports nothing and is imported by no file. It imports only what §Imports and disk
      names for it. Every other file of the module still meets BC1, and `index.ts` exports no new name. The test-writer changes the approved
      import tests of BC1 only so that they leave out `main.ts`. `package.json` has the script `finance:backup` with exactly
      `node --disable-sigusr1 src/backup-command/main.ts`, no other changed script and no new dependency.
- [ ] BE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the command gives 1, an
      empty stdout and on stderr only `finance backup: start Node.js with --disable-sigusr1`, and the backup directory stays empty. This also
      holds with an argument, without `FINANCE_CONFIG`, with `NODE_DEBUG=http`, and in a directory that holds no file of the app but `main.ts`.
- [ ] BE3 With the flag and with `NODE_DEBUG` set to `http`, `tls`, `undici` or an empty text, the command gives 1, an empty stdout and on
      stderr only `finance backup: unset NODE_DEBUG`, and the backup directory stays empty. This also holds with an argument, without
      `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`. With `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, the
      setup of E1 gives 0 and the line of E1.
- [ ] BE4 With the setup of E1, the repository's own `main.ts` gives 0, the line of E1 and nothing on stderr, also with `TZ` set to
      `Pacific/Kiritimati`. The backup directory holds exactly the file that the line names, with mode `0o600`, and `restoreStoreBackup` makes a
      store from it that reads the same as the original. The directory of the store is unchanged.
- [ ] BE5 The repository's own `main.ts` gives the stdout, stderr and exit code of E3, E4 and E6 to E10 (stderr with its prefix). With
      `backup.dir` a path directly below the repository at which nothing exists, it gives those of E5, and nothing has been made there. An unset
      `FINANCE_CONFIG` gives 1 with its message, and so does a secrets directory inside the repository.
- [ ] BE6 While a stand-in that has written a line waits for a timer of 60 s, each of SIGINT, SIGTERM and SIGHUP, sent once, ends the process by
      that signal within 5 s, and stderr is empty. The same holds while the stand-in is in a synchronous loop.
- [ ] BE7 The repository's own `main.ts` is ended with SIGTERM at 10 or more moments, spread over the time that a whole command takes, with a
      store that free pages make at least 16 MiB large. Each time the directory of the store is unchanged, and the backup directory holds at
      most one new file: a backup that `restoreStoreBackup` accepts, or a temporary file with the name of §Stop signal. A command that is
      started in a later second then gives 0, and the file of the ended command is still there and unchanged.
- [ ] BE8 While a stand-in waits, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the process listens on no port, and it goes on
      and ends by itself with the result of the stand-in. The same check on a small test program that runs without the flag does see an
      inspector, so the test can fail. Both use a free inspector port.
- [ ] BE9 When the reading ends of stdout and stderr are closed before the first line, the setup of E1 still gives 0 and one new backup, that of
      E8 gives 2 and that of E3 gives 1.
- [ ] BE10 In a copy without the link to the packages, and in one without `src/store`, the command gives 1, an empty stdout and on stderr only
      `finance backup: unexpected error`, with no path.
- [ ] BE11 A stand-in gets exactly the fields of `BackupCommandIo`: `args` are the arguments given, `env` has a variable set by the test, and
      `repoDir` is the directory of the copy. Two calls of `now` with a wait of 50 ms between them give two valid times, the second one later,
      and both between the start and the end of the process. Its results 0, 1 and 2 each become the exit code. When it writes 1 MiB of lines to
      `out` and to `err` just before its result, every line arrives, also with a slow reader.
- [ ] BE12 The examples E11 to E15 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

Not a test: every step of §Check by hand is done by the user of the app before first use.

### Restore command (T121)

Tests are set up as in Backup command (T118), and "unchanged" is meant as there. "Refused" means: exit code 1, exactly the message of §Messages of a
restore on `err`, nothing on `out`, and the backup directory and the directory of the store unchanged. "Moved away" means that the test has given
the original store another name in another directory. Unless stated, the backup was written by `runBackupCommand` and the store then moved away.
BC2 to BC12 and BE1 to BE12 still hold.

- [ ] BR1 (amends BC1) `src/backup-command/index.ts` exports exactly `runBackupCommand`, `runRestoreCommand` and the types `BackupCommandIo` and
      `RestoreCommandIo`, with the signatures above. From `src/store` the module uses only the values `writeStoreBackup` and `restoreStoreBackup`.
      Everything else of BC1 holds: no use of `openStore`, `start.ts` as the only file that imports `src/secret-refs`, and no new dependency.
      `package.json` and `main.ts` do not change. The test-writer changes only these approved tests, in
      `src/backup-command/backup-command.exports.test.ts`: the two lists of exported names and the list of values from `src/store`, their titles
      included.
- [ ] BR2 Each of these `args` is refused with the message for the argument, also with `FINANCE_CONFIG` unset, and no marker in them is in a line:
      `[]`; `[""]`; `["--help"]`; a good name twice; `["--", <good name>]`; a good name after `./`, `../`, `/` or the path of `backup.dir`; a good
      name with a space or a line feed after it, with `z` for `Z`, with one digit less, with a digit that is not ASCII, or without `.enc`; the
      name of a temporary file of a backup; and one argument with a marker.
- [ ] BR3 Refused with the message of their cause: an unset `FINANCE_CONFIG`, a config that is not valid, a valid config without `backup`, and a
      `backup.dir` that is `repoDir` or a directory below it. The last two also with `FINANCE_SECRETS_DIR` unset. A `backup.dir` beside the
      repository whose name starts with the same letters passes this step: with `FINANCE_SECRETS_DIR` unset, the message is that for the secrets
      directory.
- [ ] BR4 Refused with the text of `formatSecretError`: an unset `FINANCE_SECRETS_DIR`; a secrets directory inside `repoDir`; a missing store path,
      store key and backup key; a store key and a backup key of 31 bytes. With two causes of BR2 to BR4, the first one in §Order of a restore is
      reported.
- [ ] BR5 `runBackupCommand` writes a backup of a synthetic store with data in every repository, and the store is moved away. The restore gives 0,
      exactly the lines of §Output of a restore on `out` with the size of the new file, and nothing on `err`. Every repository of the new store
      reads the same as the original. The directory of the store holds that one new file and nothing else new, and the backup directory is
      unchanged. The same holds with no account in the config.
- [ ] BR6 With two backups of two different states in the directory, the store that comes back is that of the name in the argument, for the older
      and for the newer one. A backup of a store of version 4 gives 0, and the new file still has version 4.
- [ ] BR7 `restoreErrorLine` gives exactly the text of §Messages of a restore for every `kind`, with `<found>` 2 and `<supported>` 1 for
      `format-too-new`, and 6 and 5 for `schema-too-new` (7 and 6 since T128, 8 and 7 since T137).
- [ ] BR8 A command gives 2, the line of the error on `err` and nothing on `out`, with both directories unchanged, for: equal keys in the two secret
      files (`same-key`); a missing directory of the store, which is still missing afterwards (`directory-missing`); a store that was not moved
      away (`already-exists`); only an empty file at the path of the store followed by `-journal` (`journal-exists`); a good name without a file,
      and a missing backup directory (`backup-missing`); a directory with a good name (`backup-unreadable`); synthetic text under a good name
      (`not-a-backup`); a backup without its last byte, and another backup key (`backup-not-opened`); another store key (`wrong-store-key`); and a
      backup in which byte 15 (counted from 0) is 2 (`format-too-new`).
- [ ] BR9 With a wrapper around `restoreStoreBackup`, a command calls it once, with exactly the arguments of §Order of a restore. When the command
      is refused, it is not called. `writeStoreBackup` is never called.
- [ ] BR10 With a wrapper around `restoreStoreBackup` that returns a promise which is not settled yet, both key arrays of the call hold only zeros
      as soon as the test runs again, before it settles the promise. With wrappers that keep the key arrays, the ones that were read hold only
      zeros after a command whose `restoreStoreBackup` throws, and after one whose backup key is missing.
- [ ] BR11 The command resolves with 0, 1 or 2 and never rejects. When `out` and `err` throw on every call, the code and the number of calls are the
      same as when they do not, for a restore, a refusal and an error. When reading `io.args` or `io.env` throws, when `backup.dir` is
      `/srv/x\..\y`, and when a wrapper of `restoreStoreBackup` throws or rejects, the result is 1 with only `unexpected error`. With distinctive
      markers in the arguments, the account and bank ids, the documents of the store, the text of the exceptions, the keys and every path but that
      of the config file, no line of BR2 to BR8 and of this criterion holds a marker, the name of a backup or a key as hex.
- [ ] BR12 The examples E16 to E25 and a property test for each invariant of the restore below pass, and every fixture carries `"_synthetic": true`
      where it has a place for it.

### Entry file of the restore (T122)

Tests are set up as in Entry file (T120), with `restore-main.ts` in the place of `main.ts`; "a copy" and "a stand-in" are meant as there. Unless
stated, each test starts from the setup of E16: a backup with the name `F`, written by `runBackupCommand` with the time of E1, and the store then
moved away. "Unchanged" is meant as in Backup command (T118). BC2 to BC12, BE2 to BE12 and BR1 to BR12 still hold.

- [ ] RP1 (amends BC1 and BE1) `src/backup-command/restore-main.ts` exists, exports nothing and is imported by no file. It imports only what §Imports
      and disk names for it, and uses no clock, no timer and no `fetch`. `index.ts` exports no new name, and `main.ts` does not change.
      `package.json` has the script `finance:restore` with exactly `node --disable-sigusr1 src/backup-command/restore-main.ts`, no other changed
      script and no new dependency. The test-writer changes only these approved tests, in `src/backup-command/backup-command.exports.test.ts`: the
      tests of BC1 leave out `restore-main.ts` as they leave out `main.ts`, and the test of BE1 about the global `process`, `import.meta` and the
      clock expects both entry files for the first two and only `main.ts` for the clock, its title included.
- [ ] RP2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the command gives 1, an
      empty stdout and on stderr only `finance restore: start Node.js with --disable-sigusr1`, and the directory of the store and the backup
      directory are unchanged. This also holds without an argument, without `FINANCE_CONFIG`, with `NODE_DEBUG=http`, and in a directory that holds
      no file of the app but `restore-main.ts`.
- [ ] RP3 With the flag and with `NODE_DEBUG` set to `http`, `tls`, `undici` or an empty text, the command gives 1, an empty stdout and on stderr
      only `finance restore: unset NODE_DEBUG`, with both directories unchanged. This also holds without an argument, without `FINANCE_CONFIG`, and
      in a directory that holds no file of the app but `restore-main.ts`.
- [ ] RP4 The repository's own `main.ts` writes a backup of a synthetic store with data in every repository, and the store is moved away. The
      repository's own `restore-main.ts`, started with the name in the line of the first program, gives 0, exactly the lines of §Output of a restore
      with the size of the new file, and nothing on stderr. Every repository of the new store reads the same as the original. The new store has mode
      `0o600`, nothing else in its directory is new, and the backup directory is unchanged.
- [ ] RP5 The repository's own `restore-main.ts` gives the stdout, stderr and exit code of E17 to E25 (stderr with its prefix), and the directory of
      the store and the backup directory are unchanged. With `backup.dir` a path directly below the repository at which nothing exists, it gives 1
      with the message for the repository, and nothing has been made there. An unset `FINANCE_CONFIG` gives 1 with its message, and so does a secrets
      directory inside the repository.
- [ ] RP6 While a stand-in that has written a line waits for a timer of 60 s, each of SIGINT, SIGTERM and SIGHUP, sent once, ends the process by
      that signal within 5 s, and stderr is empty. The same holds while the stand-in is in a synchronous loop.
- [ ] RP7 The repository's own `restore-main.ts` is ended with SIGTERM at 10 or more moments, spread over the time that a whole command takes, with a
      store that free pages make at least 16 MiB large. In more tries the signal is sent as soon as there is a temporary file, and as soon as there
      is a store. Each time the backup directory is unchanged, and what is new in the directory of the store is one row of the table in §Entry file
      of the restore: a store there reads the same as the original, and a temporary file has the name given there. The same command, started again,
      gives 0 when there was no store, and otherwise 2 with `already-exists` and that store unchanged. A temporary file of the ended command is
      then still there and unchanged.
- [ ] RP8 While a stand-in waits, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the process listens on no port, and it goes on and
      ends by itself with the result of the stand-in. The same check on a small test program that runs without the flag does see an inspector, so the
      test can fail. Both use a free inspector port.
- [ ] RP9 When the reading ends of stdout and stderr are closed before the first line, the setup of E16 still gives 0 and the store, that of E22
      gives 2 and that of E18 gives 1.
- [ ] RP10 In a copy without the link to the packages, and in one without `src/store`, the command gives 1, an empty stdout and on stderr only
      `finance restore: unexpected error`, with no path, and both directories are unchanged.
- [ ] RP11 A stand-in for `runRestoreCommand` gets exactly the fields of `RestoreCommandIo`, so no `now`: `args` are the arguments given, unchanged
      and in their order, with an empty one and one with a space among them; `env` has a variable set by the test; and `repoDir` is the directory of
      the copy. The stand-in's `runBackupCommand` is not called. Its results 0, 1 and 2 each become the exit code. When it writes 1 MiB of lines to
      `out` and to `err` just before its result, every line arrives, also with a slow reader.
- [ ] RP12 The examples E26 to E30 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

Not a test: every step of §Check by hand of a restore is done by the user of the app before first use.

### Lines about entered data after a restore (T145)

Tests are set up as in Restore command (T121) and Entry file of the restore (T122). BC2 to BC12, BE2 to BE12, BR1 to BR12 and RP1 to RP12 still
hold; where they, E16 or E29 name the lines of §Output of a restore, the 14 lines are meant. No signature, message, exit code or import changes.

The test-writer changes these approved files, and only for the two new lines and for 14 in the place of 12. The implementer changes no test.

- `tests/helpers/restore-command.ts`: the list in `restoredLines`, and its comment.
- `tests/helpers/restore-entry.ts`: the comment of `expectRestored`.
- `fixtures/backup-command/restore-entry-examples.json`: `out` of E29.
- `src/backup-command/restore.run.test.ts`: the title of the test of BR5, and the number of lines it expects.
- `src/backup-command/restore-entry.start.test.ts`: the title of the test of RP4.
- `src/backup-command/restore-entry.signals.test.ts`: the message in the test of RP7 that names the 12 lines.

New tests for RN1 to RN3 go in a new test file or in `src/backup-command/restore.output.test.ts`, whose tests stay as they are.

- [ ] RN1 A restore with code 0 calls `out` exactly 14 times, with exactly the lines of §Output of a restore in that order: line 7 is about scenarios,
      line 8 about loan balances, line 9 about investments, and line 10 begins the next steps. The test has the text of lines 8 and 9 written out.
- [ ] RN2 Lines 2 to 14 are the same after the restore of a store with one scenario and no loan balance or investment entry, of a store with data in
      every repository, and of a store of version 4, which has no table for such entries.
- [ ] RN3 After the restore of a store with data in every repository, no line holds the marker in the documents of its loan balances and investment
      entries, or the marker that is the id of its loan.
- [ ] RN4 The repository's own `restore-main.ts` gives the 14 lines on stdout, nothing on stderr and exit code 0 for E29.
- [ ] RN5 The refusal of E18 and the error of E17 still give nothing on `out`, and their line and exit code are unchanged.

## Invariants

Property tests with generated arguments, environments, configs with and without `backup`, paths, keys and times:

- `runBackupCommand` resolves with 0, 1 or 2 and never rejects.
- With code 0 there is exactly one line on `out` and none on `err`, and the backup directory holds exactly one new file: the one that the line
  names, with the size that the line names.
- With code 1 or 2 there is no line on `out` and at least one on `err`, and the backup directory is unchanged. With code 2 there is exactly
  one.
- The directory of the store is the same before and after a command, whatever its code.
- With at least one argument, the result is the refusal for arguments, whatever the argument, the environment and the config are.
- For any two absolute paths without a `..` segment, where only `/` separates segments, `backup.dir` is refused as inside the repository
  exactly when the list of its segments begins with that of `repoDir`, both without empty segments and `.`. Adding such segments to either
  path changes nothing.
- No line holds a key as hex, or a marker from a path (but that of the config file), an argument or the store.

Of the entry file (T120; BE2, BE3 and BE7 test these, no property test is needed):

- Without `--disable-sigusr1` in `process.execArgv`, or with `NODE_DEBUG` set, nothing of the app but `main.ts` is loaded and no file of the
  instance is read or written.
- Whenever the process ends, by itself or by a signal, the store is unchanged, and every new file in `backup.dir` whose name ends in `.enc` is a
  complete backup.

Of the restore command (T121), property tests with generated arguments, scenarios and environments:

- `runRestoreCommand` resolves with 0, 1 or 2 and never rejects.
- For any set of scenarios, a store that is backed up with `runBackupCommand`, moved away and restored with `runRestoreCommand` lists the same
  scenarios as the original.
- For any list of arguments that is not exactly one name of the form of §Name of the backup, the result is the refusal for the argument, whatever
  the environment and the config are.
- With code 0 there are exactly the lines of §Output of a restore on `out` and none on `err`. With code 1 or 2 there is no line on `out` and at
  least one on `err`, with code 2 exactly one, and the directory of the store is unchanged.
- With code 0 every line but the first is the same, whatever the store holds (T145). The property tests that compare a restore with the lines of
  §Output of a restore cover this, so no new one is needed.
- The backup directory is the same before and after a command, whatever its code.
- No line holds an argument that has a marker, or a key as hex.

Of the entry file of the restore (T122; RP2, RP3 and RP7 test these, no property test is needed):

- Without `--disable-sigusr1` in `process.execArgv`, or with `NODE_DEBUG` set, nothing of the app but `restore-main.ts` is loaded and no file of the
  instance is read or written.
- Whenever the process ends, by itself or by a signal, every backup is unchanged, a store that was there before is unchanged, and a new file under the
  name of the store is a complete store.

The commands handle no amount of money. No rate, limit or tax literal in code.

## Synthetic examples

Every file and fixture carries `"_synthetic": true` where it has a place for it. All values are invented. Setup, unless stated:

- The config is `fixtures/config/valid.json` with `backup` `{ "dir": <B>, "key_ref": "secret:backup-key" }`. `<B>` is an existing empty temporary
  directory outside `repoDir`.
- The secrets: `store-path` is the path of a store file with one scenario, `store-key` is `07` repeated 32 times, and `backup-key` is `09`
  repeated 32 times. `N` is the size of the store file in bytes.
- `args` is `[]`, and `now` gives `2026-03-10T04:05:06.789Z`. Lines on stderr are shown without `finance backup: `. Each row starts from this
  setup, E2 excepted.

| # | Situation | stdout | stderr | Exit |
|---|---|---|---|---|
| E1 a backup | the setup | `backup written: store-backup-20260310T040506Z.enc, <N + 44> bytes` | nothing | 0 |
| E2 the same second | E1 again, directly after it | nothing | `no backup written: already-exists, there is already a backup or a temporary file of this second` | 2 |
| E3 an argument | `args` is `["--now"]` | nothing | `the command takes no arguments` | 1 |
| E4 no section | the config has no `backup` | nothing | `the config has no section "backup"` | 1 |
| E5 in the repository | `backup.dir` is `repoDir` followed by `/backups`, an existing directory | nothing; that directory stays empty | `backup.dir is inside this repository` | 1 |
| E6 no backup key | there is no file `backup-key` | nothing | the text of `formatSecretError` for `{ kind: "missing", name: "backup-key" }` | 1 |
| E7 one key for both | `backup-key` is `07` repeated 32 times | nothing | `no backup written: same-key, the store key and the backup key are the same` | 2 |
| E8 disk not mounted | `<B>` does not exist | nothing; `<B>` still does not exist | `no backup written: directory-missing, backup.dir is not an existing directory, and it is never created` | 2 |
| E9 no store | `store-path` names a file that does not exist | nothing; no store has been made | `no backup written: store-missing, there is no store file` | 2 |
| E10 newer store | the test has set `user_version` of the store to 8 (6 before T128, 7 before T137) | nothing | `no backup written: schema-too-new, the store has version 8, and this app knows up to version 7` (6 and 5 before T128, 7 and 6 before T137) | 2 |

Entry file (T120), started as a process with the same setup, but with the real clock. Lines on stderr are shown without `finance backup: `:

| # | Start | stdout | stderr | Exit |
|---|---|---|---|---|
| E11 no flag | `node src/backup-command/main.ts` | nothing | `start Node.js with --disable-sigusr1` | 1 |
| E12 Node.js would print | with the flag and `NODE_DEBUG=http` | nothing | `unset NODE_DEBUG` | 1 |
| E13 both | without the flag, with `NODE_DEBUG=http` | nothing | as E11, and no other line | 1 |
| E14 a backup | with the flag | `backup written: store-backup-<the present time in UTC>.enc, <N + 44> bytes` | nothing | 0 |
| E15 an argument | with the flag, and `--now` after the program file | nothing | `the command takes no arguments` | 1 |

Restore command (T121), with the setup of E1. First E1 has run, so `backup.dir` holds `F`, which is `store-backup-20260310T040506Z.enc`, and then the
store was moved away. `args` is `[F]`. Lines on stderr are shown without `finance restore: `. Each row starts from this setup, E17 excepted.

| # | Situation | stdout | stderr | Exit |
|---|---|---|---|---|
| E16 a restore | the setup | the 14 lines of §Output of a restore, the first one `store restored: <N> bytes` | nothing | 0 |
| E17 a store is there | E16 again, directly after it | nothing; the store is unchanged | `no store restored: already-exists, something has the name of the store already; move it away first, together with its files that end in -journal, -wal or -shm` | 2 |
| E18 no name | `args` is `[]` | nothing | `give the name of one backup in backup.dir, without a path: store-backup-<YYYYMMDD>T<HHMMSS>Z.enc` | 1 |
| E19 a path | `args` is one argument, the path of `F` | nothing | as E18 | 1 |
| E20 no section | the config has no `backup` | nothing | `the config has no section "backup"` | 1 |
| E21 no backup key | there is no file `backup-key` | nothing | the text of `formatSecretError` for `{ kind: "missing", name: "backup-key" }` | 1 |
| E22 no such backup | `args` is `["store-backup-20260311T040506Z.enc"]` | nothing | `no store restored: backup-missing, there is no backup with this name in backup.dir` | 2 |
| E23 another backup key | `backup-key` is `0b` repeated 32 times | nothing | `no store restored: backup-not-opened, the backup was written with another backup key, or it was changed or cut off` | 2 |
| E24 another store key | `store-key` is `0b` repeated 32 times | nothing | `no store restored: wrong-store-key, the store key does not open the store in the backup` | 2 |
| E25 an old journal | an empty file at the path of the store followed by `-journal` | nothing; that file is still there | `no store restored: journal-exists, a file of an older store that ends in -journal, -wal or -shm is still there; move it away first` | 2 |

Entry file of the restore (T122), started as a process with the setup of E16. Lines on stderr are shown without `finance restore: `:

| # | Start | stdout | stderr | Exit |
|---|---|---|---|---|
| E26 no flag | `node src/backup-command/restore-main.ts <F>` | nothing | `start Node.js with --disable-sigusr1` | 1 |
| E27 Node.js would print | with the flag, `<F>` and `NODE_DEBUG=http` | nothing | `unset NODE_DEBUG` | 1 |
| E28 both | without the flag, with `<F>` and `NODE_DEBUG=http` | nothing | as E26, and no other line | 1 |
| E29 a restore | with the flag and `<F>` | as E16 | nothing | 0 |
| E30 no name | with the flag, without an argument | nothing | as E18 | 1 |

## Config options

No new config option and no new fact. Both commands read these existing fields (`src/config/SPEC.md`); all values are synthetic:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `store.path_ref`, `store.key_ref` | secret references | required | the store that is copied; for a restore, the path and the key of the store that is made | `"secret:store-path"`, `"secret:store-key"` |
| `backup.dir` | absolute path | absent with the section: refused | the directory for the file, and for a restore the one it is read from; it must exist, outside this repository | `"/var/lib/example-app/backups"` |
| `backup.key_ref` | secret reference | absent with the section: refused | the backup key, 64 hex digits | `"secret:backup-key"` |

The two environment variables are `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. The backup command has no argument. The restore
command has one, the name of a backup, for example `store-backup-20260310T040506Z.enc`.

## Out of scope

Built later, in this order:

- Follow-up task: Backup command: read the config and the secrets and write one backup (T119, BC1 to BC12).
- Follow-up task: Backup command: entry file and script (T120, BE1 to BE12).
- Follow-up task: Backup command: read the config and the secrets and restore one backup (T121, §Restore command, BR1 to BR12).
- Follow-up task: Backup command: entry file and script for the restore (T122, §Entry file of the restore, RP1 to RP12).

Not part of the backup command:

- Any change to the file format or to the rules of `writeStoreBackup` and `restoreStoreBackup` (`src/store`).
- Deleting old backups, a number of backups to keep, removing a temporary file that a stopped command left behind, and copying backups to
  another place.
- Making, storing, changing or checking the strength of a key.
- Reading the file again after it was written, and restoring it as a test.
- Backing up the config, the secrets, the baseline file or the withholding tables.
- Checking the mode of the directory, whether it is on another disk than the store, or whether it is in another repository or a synchronised
  folder.
- An argument for another directory, another name or a preview, and output in another format such as JSON.
- Service, timer or other installation files, the install guide, and a schedule inside the app.
- An alert when a backup fails or when the last one is old.

Not part of the restore command:

- Replacing, moving or deleting a store or a journal that exists, and creating the directory of the store.
- Choosing a backup, listing the backups, a file outside `backup.dir`, and an argument for another place of the store.
- Correcting the content of a restored store, restoring a part of it, migrating it, and only checking a backup.
- Looking at what the store holds, to name only the points that apply or to count entries, and running the next steps.
- Naming a command or page that enters loan balances or investment entries (T145; §Open questions).
- Removing a temporary file that a stopped restore left behind.
- Starting a restore without a person, a question to confirm it, and a service or timer file for it (T122).
- Finding out whether another command of the app or the planner page is running, and stopping it (T122).

## Open questions

- A symbolic link that leads into the repository is not seen, because the paths are compared as text [U]. Accepted for now: the file is
  encrypted, the user of the app chooses the directory, and following links needs access to the disk, which belongs in `src/store`.
- `store-unreadable` has several causes that the function does not tell apart: a lock, an error of the disk, a file that is no database, or the
  journal of a command that was killed (`src/store/SPEC.md` §Backup, "The store stays as it is"). In the last case the next command that opens the
  store repairs it [L]. Whether the message must name this shows in use [U].
- A `backup.dir` with a `..` between backslashes loads in the config and then gives only `unexpected error` (§Failures). Accepted for now: no
  backup is written, the exit code says so, and such a path hardly occurs. A clear message needs one rule for both modules [U].
- An empty store that a wrong path once made is a valid store, so it is backed up with exit code 0 [L]. The size in the line is the only sign.
- Nothing warns when no backup has been written for a long time, for example because the scheduler does not run [U]. The exit code tells only
  about a command that was started.
- The keys pass through text when `src/secret-refs` reads them, and text cannot be overwritten (`src/secret-refs/SPEC.md` §Out of scope). So the
  zeros of §Keys shorten the time that the keys are in memory, but do not guarantee that no copy is left [L].
- The command holds a read lock on the store while it checks and copies the pages, and a write of another command waits for it. With a very
  large store that can take longer than the busy timeout of that command, 1 s, and its write then fails as with any other lock [L]. How long it
  takes for a store of ordinary size is not measured [U]. Accepted for now: §Starting the command advises to start the backup after the import.
- A temporary file that a stopped command left behind stays until the user of the app deletes it (§Stop signal). Many stops could fill the
  disk, and nothing warns about it [U]. Accepted for now: a stop in the middle is rare, and the command deletes no file of another start.
- That the command works beside another connection that has begun to write follows from how SQLite locks its file with the default journal
  mode [L]. BC11 tests it.
- How far back a bank gives transactions is unknown here [?] (`src/store/SPEC.md` §Open questions). The line about imports says only that it may not
  be far enough, so no fact is needed (T121).
- The restore command does not check whether the path of the store lies inside this repository, and nor does the backup command [U]. Accepted for
  now: a rule for one command alone would refuse a place that the others may use (T121).
- `backup-missing` does not tell a wrong name from a missing `backup.dir`, for example on a disk that is not mounted: `restoreStoreBackup` gives one
  kind for both [V] (read in `src/store/SPEC.md`, RS8). Whether the message must name the directory shows in use [U] (T121).
- The fixed lines after a restore name commands of `package.json`. When a script gets another name, the lines must change too, and no test notices
  it [U] (T121).
- Whether the lines about loan balances and investments should name the command or page that enters them, once there is one [U]. Recommended: not
  now. The lines say what to do without it, and a name in a fixed text can go out of date (T145).
- A restore that a signal ends after the store has its name prints none or only some of its lines, so the user of the app may miss the next steps [L].
  Accepted for now: the moment is short, and §Entry file of the restore says what to do then [U] (T122).
- Nothing checks that no other command or planner page runs during a restore; it is only a requirement (§Starting a restore) [U]. Accepted for now: a
  store that such a command has made gives `already-exists`, and no file is replaced (T122).
- `pnpm` prints the command that it runs, with the name of the backup [L]. The name holds only a time. A text that was pasted there by mistake would be
  shown too; the app cannot prevent that, and the message never repeats it (T122).
- `pnpm` gives a `--` before the name on to the program [L], and the command then refuses it (BR2). §Starting a restore says to leave it out (T122).
