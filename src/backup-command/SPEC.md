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
3. The command that restores a backup. It gets a section of its own in this SPEC and belongs to this module, because it needs the same
   config, secrets and messages.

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
`writeStoreBackup` and types. It imports no package and no `node:` built-in, adds no dependency and does not use the global `process`, a
timer, `fetch` or the clock of the machine. Disk is reached only through those modules. Only the file `src/backup-command/start.ts` imports
`src/secret-refs` (`src/secret-refs/SPEC.md` SR1).

The one exception is the entry file `main.ts` (T120). It imports only this module's index file, `node:module` and `node:path`. It is the only
file of the module that uses the global `process`, `import.meta` and the clock of the machine. It uses no timer and no `fetch`.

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

## Acceptance criteria

### Backup command (T118)

Specified in T118, made more exact in BC4, BC7 and BC10 by T119, which builds it. Tests use temporary directories for the config, the secrets,
the store, the backups and `repoDir`, a real store with synthetic data, and synthetic keys made in the test. No test uses the internet, a real key or the instance config. "Unchanged" for a
directory means the same names, kinds, contents and modes of everything in it. "Refused" means: exit code 1, exactly the message of
§Messages on `err`, nothing on `out`, and the directory of the store and the backup directory unchanged. A "wrapper" is a test double around
an exported function of `src/store` or `src/secret-refs` that records its calls.

- [ ] BC1 (amended by BE1) `src/backup-command/index.ts` exports exactly `runBackupCommand` and the type `BackupCommandIo`. A test that reads the module's source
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

### Entry file (T120)

Tests start `main.ts` as a child process from an unrelated working directory, with `--disable-sigusr1` unless stated, and with temporary
directories, keys made by the test and synthetic values. They compare the whole of stdout and stderr. The command contacts nothing, so they can
start the repository's own `main.ts`, also with a store. "A copy" is the program files in a temporary directory with a link to the installed
packages; "a stand-in" is a copy whose module index file is replaced by one of the test. The clock is the real one, so "the line of E1" means:
the line of §Output, with the size of E1 and a name whose time in UTC is not before the second in which the test started the process and not
after the one in which it ended. BC2 to BC12 still hold.

- [ ] BE1 (amends BC1) `src/backup-command/main.ts` exists, exports nothing and is imported by no file. It imports only what §Imports and disk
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

The command handles no amount of money. No rate, limit or tax literal in code.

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
| E10 newer store | the test has set `user_version` of the store to 6 | nothing | `no backup written: schema-too-new, the store has version 6, and this app knows up to version 5` | 2 |

Entry file (T120), started as a process with the same setup, but with the real clock. Lines on stderr are shown without `finance backup: `:

| # | Start | stdout | stderr | Exit |
|---|---|---|---|---|
| E11 no flag | `node src/backup-command/main.ts` | nothing | `start Node.js with --disable-sigusr1` | 1 |
| E12 Node.js would print | with the flag and `NODE_DEBUG=http` | nothing | `unset NODE_DEBUG` | 1 |
| E13 both | without the flag, with `NODE_DEBUG=http` | nothing | as E11, and no other line | 1 |
| E14 a backup | with the flag | `backup written: store-backup-<the present time in UTC>.enc, <N + 44> bytes` | nothing | 0 |
| E15 an argument | with the flag, and `--now` after the program file | nothing | `the command takes no arguments` | 1 |

## Config options

No new config option and no new fact. The command reads these existing fields (`src/config/SPEC.md`); all values are synthetic:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `store.path_ref`, `store.key_ref` | secret references | required | the store that is copied | `"secret:store-path"`, `"secret:store-key"` |
| `backup.dir` | absolute path | absent with the section: refused | the directory for the file; it must exist, outside this repository | `"/var/lib/example-app/backups"` |
| `backup.key_ref` | secret reference | absent with the section: refused | the backup key, 64 hex digits | `"secret:backup-key"` |

The two environment variables are `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. There is no argument.

## Out of scope

Built later, in this order:

- Follow-up task: Backup command: read the config and the secrets and write one backup (T119, BC1 to BC12).
- Follow-up task: Backup command: entry file and script (T120, BE1 to BE12).
- Follow-up task: Backup command: restore a backup. Its spec phase writes a section of its own in this SPEC first: how the user of the app
  names the file, the messages, the warnings of `src/store/SPEC.md` §Restore, "What an older store means", the exit codes and the script.
  It uses the same `MAX_STORE_BYTES`, so that it accepts every backup of this command.

Not part of the command:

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
