# Tables command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The composition root of one download of the published withholding tables (roadmap G11). The user of the app starts it by hand, once for each income
year. It reads the instance config and the facts, calls `fetchWithholdingTables` (`src/store/SPEC.md` § Withholding tables) once, prints one line and
gives an exit code. How the file is requested, checked and written is the work of that function; this module repeats none of it. The planner page
reads the stored file when it starts (`src/planner-web/SPEC.md` § Startup), and never downloads it.

The command comes in parts, each tested and merged on its own:

1. `runTablesCommand`, with everything from the process injected (§ Tables command), and the shared reader of the pinned values, `pinnedTables`
   (`src/facts/SPEC.md` § Pinned tables). T158 specifies them, T159 builds them.
2. The entry file, its script, how to start the command and the check by hand (§ Entry file). T208 specifies and builds them.

## Public API (TypeScript signatures)

<a id="tables-command"></a>

### Tables command

All exports go through `src/tables-command/index.ts`.

```ts
import type { FetchLike } from "../store/index.js";

/** Everything the tables command takes from the process; injected so tests need no real one. */
export type TablesCommandIo = {
  /** The command-line arguments after the program. The command takes none, so anything here is refused. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG is read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository, no `..` segment; a tables directory inside it is refused. */
  readonly repoDir: string;
  /** Absolute path of the facts file. Only read. */
  readonly factsPath: string;
  /** The network. Only passed on to `fetchWithholdingTables`; the command never calls it itself. */
  readonly fetch: FetchLike;
  /** Writes one line to stdout: the tables that are there. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals and errors. */
  readonly err: (line: string) => void;
};

/** Makes sure that the tables of `tax.income_year` are in `store.tables_dir`; resolves with the exit code. Never rejects. */
export function runTablesCommand(io: TablesCommandIo): Promise<0 | 1 | 2>;
```

Internal, in `src/tables-command/output.ts`. It is not exported from `index.ts`; only this module and its tests import it, because some errors cannot
be brought about through `io`:

```ts
/** The line for an error of `fetchWithholdingTables`, without the prefix (§ Messages). Pure. */
export function tablesErrorLine(error: TablesError, year: number): string;
```

#### Order of a command

A failure in steps 1 to 6 is a refusal: exit code 1 and its message (§ Messages). The first one is reported. Nothing has been requested or written then.

1. **Arguments.** Any argument is refused, an empty one included. It is not repeated in the message, because it could be a pasted secret.
2. **Config**: `configPathFromEnv(env)`, then `loadConfig`.
3. **No directory.** A config without `store.tables_dir` is refused. It is never a silent 0: whoever starts this command expects the tables.
4. **Directory in the repository.** `store.tables_dir` is refused when it is `repoDir` or lies anywhere below it (§ Directory in the repository).
5. **Facts**: `loadFacts(factsPath)`.
6. **Pinned values**: `pinnedTables` with these facts and the year `tax.income_year` of the config.
7. **Download**: `fetchWithholdingTables`, called once.
8. **Line** and exit code: that of the tables (§ Output), or that of the error (§ Messages).

The arguments of `fetchWithholdingTables`:

| Argument | Value |
|---|---|
| `dir` | `store.tables_dir`, as it is in the config |
| `source` | the value of `pinnedTables`, unchanged |
| `options.fetch` | `io.fetch` |
| `options.timeoutMs` | the constant `FETCH_TIMEOUT_MS`, 120000 |
| `options.maxRedirects` | the constant `MAX_REDIRECTS`, 3 |

Both constants are in `src/tables-command/limits.ts`. They are technical limits of the program, not config and not facts. The time limit covers the whole
download. The file for 2026 has 5573779 bytes [V] (fact `tax.text_tables.2026.zip_bytes`), so a line of about 0.4 Mbit/s is fast enough. That file
came without a redirect [V] (read in the notes of the same fact). A few redirects are allowed because `src/store` follows them only over `https:` and on the
same host, and the pinned checksums hold for whatever is downloaded.

#### The tax card

The value of `tax.withholding` has no effect. With a percentage card and a `store.tables_dir`, the tables are downloaded as with a table card, because an
income in the planner's baseline can have a table card of its own, and the page then needs them. With a percentage card and no `store.tables_dir` the
command is refused like any other config without one. A user of the app who needs no tables leaves the option out and does not start the command.

#### The pinned values

`pinnedTables` of `src/facts` is the one place that reads the facts `tax.text_tables.<year>.*`. The planner page uses it too, from T159 on, in place of its
own internal function `pinnedSource`. Its messages and behaviour stay the same. So the command cannot accept a set of facts that the page then
refuses, or the other way round.

- A year of which one of the six facts is missing, unknown or malformed is refused in step 6, with the id of the first such fact. Only the
  year 2026 has pinned values today [V] (ids in `data/facts.json`). Another year needs new facts and no new code.
- `pinnedTables` checks only what it needs to read a value. A value with another fault, for example a checksum in upper case or an address with `http:`,
  gives the error `invalid-source` of `fetchWithholdingTables`, exit code 2, before anything is requested.
- The command never uses values of another year, a value from the config or a default.

#### Directory in the repository

The reuse terms of the tables are unknown [?] (fact `tax.text_tables.reuse_terms`), so the file does not belong in the directory of a public repository.
The repository ignores no name for it [V] (read in `.gitignore`). So step 4 refuses every directory there.

The two paths are compared as text, by the rule of `src/backup-command/SPEC.md` § Directory in the repository: by whole segments that only `/` separates;
empty segments and segments `.` do not count; upper and lower case differ. The directory is refused when its segments begin with all those of `repoDir`.
A directory beside or above the repository is accepted. A symbolic link that leads into the repository is not seen (§ Open questions). That
module exports no function for this and may not be imported, so this module has a small one of its own.

#### Effect on the directory

- When a valid file of the year is already there, nothing is requested and nothing is written. So the command can be started again at any time.
- A file that is there but not valid is replaced only by a download that has passed every check. After an error it is as it was.
- The command writes at most one file, `withholding-tables-<year>.zip`. `fetchWithholdingTables` creates a missing directory, so a wrong path in the
  config makes a new directory there. The files of other years stay.
- The function takes no stop signal. A process that is ended in the middle can leave a temporary file `.withholding-tables-<year>.<random id>.tmp`,
  and never an incomplete file under the final name [L] (read in `src/store/fetch.ts`, not tried). Nothing removes it; the user of the app may delete it.
- Two commands at the same time do not disturb each other: each writes its own temporary file, and both rename a checked file to the same name [L].
- A planner page that already runs does not see the new file. It reads the tables when it starts.

#### What goes over the network

At most the requests of `fetchWithholdingTables`: a `GET` to the pinned address, and to at most `MAX_REDIRECTS` further addresses on the same host. They
hold nothing from the config but, through the choice of the address, the income year. The publisher sees the network address of the machine, as with any
download.

#### Output

On `out`, only with exit code 0, exactly one line:

| Result | Line |
|---|---|
| `fetched` | `withholding tables for <year>: downloaded, <n> bytes` |
| `already-present` | `withholding tables for <year>: already present and valid, <n> bytes` |

`<year>` is `tax.income_year` and `<n>` is `zipBytes` of the pinned values, which is the size of a valid file. Both are decimal integers without
separators.

#### Messages

On `err`, each line starts with `finance tables: `. A message of several lines is one call of `err` per line. Nothing but these messages is written on
`err`.

| Cause | Rest of the line | Exit code |
|---|---|---|
| Arguments | `the command takes no arguments` | 1 |
| Config | the lines of `formatConfigIssues` | 1 |
| No directory | `the config has no store.tables_dir` | 1 |
| Directory in the repository | `store.tables_dir is inside this repository` | 1 |
| Facts | `facts: cannot be read` | 1 |
| Pinned values | `no pinned values for <year>: the fact <id> is missing, unknown or malformed` | 1 |
| Exception | `unexpected error` | 1 |
| Error of `fetchWithholdingTables` | `no withholding tables for <year>: <kind>, <text>`, from the table below | 2 |

| `kind` | `<text>` |
|---|---|
| `invalid-source` | `the pinned value <field> is not valid` |
| `invalid-dir` | `store.tables_dir is not a valid directory path` |
| `missing` | `there is no stored file` |
| `unreadable` | `the stored file cannot be read` |
| `size-mismatch` | `the <part> does not have the pinned size: <expected> bytes expected, <actual> found` |
| `checksum-mismatch` | `the <part> does not have the pinned checksum` |
| `bad-zip` | `the zip cannot be used: <reason>` |
| `http-status` | `the server answered with status <status>` |
| `redirect-refused` | `the server sent a redirect that is not followed: <reason>` |
| `network` | `the server cannot be reached, or the connection was lost` |
| `timeout` | `the download took longer than 120 seconds` |
| `write-failed` | `the file could not be written to store.tables_dir` |

- `<id>` is the id of a fact, `<field>`, `<part>` and `<reason>` are the fixed words of `TablesError`, and `<expected>`, `<actual>` and `<status>` are its
  integers. The year in the line is the argument `year`, because two kinds have none.
- `<actual>` can come from a header of the server. When it is not a safe integer, the text is `more` in its place.
- When a body is longer than the pinned size, the download stops there, so `<actual>` is what was counted until then.
- `120` is `FETCH_TIMEOUT_MS` in seconds, computed from the constant.
- `missing` and `unreadable` come only from `loadWithholdingTables`. They have a text so that every kind has one.
- `store.tables_dir` in a message is the name of the config field, never its value.

No line on `out` or `err` holds the tables directory, the path of the facts file or of the repository, an argument, an address, a checksum, a header or
body of the server, or the text of an exception. The one path is that of the config file, in the lines of `formatConfigIssues`.

A size or checksum that does not match means that the publisher has changed the file, or that something else answered. The command never accepts such a
file, and has no option to do so. The way forward is a new check of the facts and a new version of the app.

#### Exit codes

- **0**: the file of the year is there and valid, downloaded now or before.
- **1**: refused before `fetchWithholdingTables` was called (§ Order of a command), or ended by an exception.
- **2**: `fetchWithholdingTables` gave an error. No valid file of the year was found or stored.

#### Failures

- `runTablesCommand` never rejects and never throws. An exception from `out` or `err` is ignored and does not change the exit code.
- Any other exception, a rejected `fetchWithholdingTables` included, gives `unexpected error` and exit code 1. The text of the exception is never used.
- An `io.fetch` that throws or rejects is no exception here: `src/store` turns it into `network` or `timeout`.
- The command does not try again. The next start is the next try.

#### Input from outside

| Input | Missing, malformed or too large |
|---|---|
| Arguments | refused (step 1) |
| Config | refused (§ Messages); the limits are those of `src/config` |
| Facts file | refused (steps 5 and 6) |
| Answer of the server | an error of `fetchWithholdingTables`, exit code 2; the size cap and the checks are those of `src/store` |
| File that is already there | checked by `src/store`; when it is not valid, it is downloaded again |

#### Imports and disk

`src/tables-command` imports only the index files of `src/core`, `src/config`, `src/facts` (only `loadFacts`, `pinnedTables` and types) and `src/store` (only
`fetchWithholdingTables` and types). It imports no package and no `node:` built-in, adds no dependency and does not use the global `process`, the global
`fetch`, a timer or the clock of the machine. Disk is reached only through those modules. It needs no secret and never opens the encrypted store, so
it does not import `src/secret-refs` or use `openStore`. It does not import `src/tax`: the checksum fixes the content, and the page parses it.

The entry file `main.ts` is the one exception (§ Entry file, T208). It imports `registerHooks` of `node:module` and `join` of `node:path`; of the app only
this module's index file, and that not statically. It is the only file of the module that uses the global `process`, `import.meta` and the global
`fetch`. It uses no timer and no clock. Nothing imports it, and nothing but it and the tests imports this module.

<a id="entry-file"></a>

### Entry file

`main.ts` is the program behind the command (T208). It exports nothing. It holds no logic of the download: it gives `TablesCommandIo` the parts of the real
process, and everything else is `runTablesCommand`.

| Command | Runs |
|---|---|
| `pnpm finance:tables` | `node --disable-sigusr1 src/tables-command/main.ts` |

```ts
// ---- main.ts: the program. It exports nothing. ----
```

It does these steps in order:

1. **Check the start.** Two checks, in this order. Each one that fails writes one line to stderr and ends with exit code 1, so there is never more than
   one line. No other file of the app has been loaded then, and nothing has been requested.
   - **The flag.** When `process.execArgv` does not hold `--disable-sigusr1`, the line is `finance tables: start Node.js with --disable-sigusr1`. It has
     then read no argument, variable or file. The flag in `NODE_OPTIONS` alone is refused too, because it is not in `process.execArgv` [L,
     `src/push-command/SPEC.md` §Entry file]. This command holds no secret, but without the flag SIGUSR1 opens the inspector, through which another
     program can run code in the process (ADR 0017) [L]. So all commands start in the same way [U: decision].
   - **The environment.** When `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` is set, the line is `finance tables: unset
     NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG`. "Set" means that the variable exists, whatever its value: `1` and an empty text are refused too. The
     line is always the same: it does not tell which of the two is set, and never repeats a value. It has then read only these two variables, and no
     argument or file.

   Why these two: the first can turn off the check of certificates [L]. A wrong file would still be refused, because the sizes and checksums are pinned,
   so this is a second lock. With the second, Node.js writes lines of its own to stderr, which can name addresses [L]. With `module`, `esm` or `*` it
   does so before `main.ts` runs [L, `src/import-command/SPEC.md` §Entry file]. The app cannot prevent that; it still refuses.
2. **Output.** An error of the standard output or standard error, for example because the reading program is gone, is ignored. Without a listener it would
   end the process with exit code 1 [L, `src/import-command/SPEC.md` §Entry file], which would say "refused", also after a download that was stored.
3. **Load** `src/tables-command/index.ts`. As in `src/import-command/main.ts`, a relative `.js` specifier is retried as `.ts`. When loading fails, it writes
   `finance tables: unexpected error` and ends with exit code 1, without the error's text.
4. **Run** `runTablesCommand` with:

   | Field | Value |
   |---|---|
   | `args` | the arguments after the program file |
   | `env` | the process's environment |
   | `repoDir` | the repository's directory, from the location of `main.ts` and never from the working directory |
   | `factsPath` | `<repoDir>/data/facts.json` |
   | `fetch` | the global `fetch`, the function itself and no wrapper |
   | `out`, `err` | one line plus a line feed to stdout and stderr |

5. **End** with its result as the exit code. Steps 1 and 3 end in the same way. As in the import command, it first waits until both outputs have taken
   everything that was written, or have failed, and then ends the process at once with `process.exit`. Without that, a connection that the server keeps
   open, or one that was still being made when the time limit was over, can keep the process alive for some seconds [L, `src/import-command/SPEC.md`
   §Entry file]. By now the file is written, or nothing is.

The address comes from the facts file only. No argument, config option or variable of the app names another one, the program has no switch for tests, and
the command opens no listening port.

#### Stop signal and longest time

**Stop signal.** `main.ts` has no handler for any signal, so SIGINT, SIGTERM and SIGHUP end the process at once, by that signal and without an exit code of its
own. What that costs:

| The process ends | Effect |
|---|---|
| before or during the download | nothing: the bytes are in memory only, and the tables directory is unchanged |
| while the file is written | at most a directory that was missing, and a temporary file `.withholding-tables-<year>.<random id>.tmp` (§ Effect on the directory) |
| after the file has its final name | nothing; at most the line on stdout is missing |

In each case the file of the year is as it was, or it is the new and valid one. The next command does what is left. A handler could only remove the
temporary file, and SIGKILL or a loss of power would leave it there all the same, so there is none [U: decision].

**Longest time.** The download takes at most `FETCH_TIMEOUT_MS`, 120 seconds, all redirects included. On top come loading the program, the check of a file
that is already there, and the check and writing of the new one: normally a few seconds on a local disk [L]. The function waits for no other program and
does not try again.

<a id="starting-the-command"></a>

#### Starting the command

Requirements for the user of the app, who starts the command by hand, once for each income year. The app checks only `--disable-sigusr1` and the two variables
of § Entry file, step 1:

- Use `pnpm finance:tables`, or `node --disable-sigusr1 <repository>/src/tables-command/main.ts` directly. Other options that open the inspector, such as
  `--inspect`, are not used, not even through `NODE_OPTIONS`.
- It gets no arguments. The environment has `FINANCE_CONFIG`. It needs no `FINANCE_SECRETS_DIR`, and no secret is put in the environment or in an argument.
- Nothing weakens or shows the connection: not `NODE_EXTRA_CA_CERTS`, which makes Node.js trust more certificates [L], and not `--tls-keylog`,
  `--trace-tls` or `NODE_DEBUG_NATIVE` [L]. The app does not check them. A wrong file is refused in any case, by its checksum.
- It runs as the same user of the system as the planner page. The file gets the mode 0600, and a directory that the command creates 0700 [V] (read in
  `src/store/fetch.ts`), so the page cannot read a file that another user downloaded.
- The network is there. Without it the result is `network`, and the command is started again later.
- After exit code 0 a planner page that already runs is started again, because it reads the tables only when it starts.
- After exit code 2 with `size-mismatch`, `checksum-mismatch`, `bad-zip` or `redirect-refused`, starting again seldom helps: the facts need a new check (§ Messages).

No service or timer starts it (§ Out of scope).

<a id="check-by-hand"></a>

#### Check by hand

The user of the app does this check once, **before first use**. It does not hold back the merge. No AI session and no automated test does it. H1 is the one
real download from the publisher; every other step sends the publisher nothing.

It uses a test config with synthetic data, a table card, and an income year whose six facts are known, today 2026. Its `store.tables_dir` is a new, empty
directory outside this repository.

The result of each step (`ok`, or the failure word) and the date go in the table of the task file of T208: never a path, address or other real value.

| # | Step | Expected |
|---|---|---|
| H1 | `pnpm finance:tables` | `withholding tables for 2026: downloaded, 5573779 bytes`, exit 0 |
| H2 | Look in the tables directory | exactly one file, `withholding-tables-2026.zip`, and no name that ends with `.tmp` |
| H3 | The same command again | `already present and valid` with the same size, at once, exit 0 |
| H4 | Name another new, empty directory in the config, switch the network of the machine off, and start the command. Then switch the network on, and name the first directory again | one line with `network`, exit 2, and that directory is empty |
| H5 | Where the planner page can be started with this test config: start it | no warning that the withholding tables are not loaded |
| H6 | Read the output of every step | no address, no checksum, and no path |

If a step fails, a new task repairs it before first use.

## Acceptance criteria

### Tables command (T158)

Specified in T158, built by T159. Tests use temporary directories for the config, the facts file, the tables directory and `repoDir`, a synthetic facts file
with pinned values for a synthetic year, a synthetic zip, and an invented `io.fetch` that records its calls. No test uses the internet, the publisher's
address or file, or the instance config. "Unchanged" for a directory means the same names, kinds, contents and modes of everything in it, or that it is
still missing. "Refused" means: exit code 1, exactly the message of § Messages on `err`, nothing on `out`, `io.fetch` not called and the tables
directory unchanged. A "wrapper" is a test double around an exported function of `src/store` that records its calls.

- [ ] WT1 `src/tables-command/index.ts` exports exactly `runTablesCommand` and the type `TablesCommandIo`. A test that reads the module's source files (not
      its tests) finds only the imports and names that § Imports and disk allows, and no use of the global `process`, `fetch`, a timer or the
      clock. `package.json` has no new dependency.
- [ ] WT2 `pinnedTables` is exported from `src/facts/index.ts` with its two types and gives every result in the table of `src/facts/SPEC.md` § Synthetic
      examples, Pinned tables. For the repository's own `data/facts.json` and the year 2026 it gives a value. `src/planner-web/run.ts` uses it and has
      no reader of its own: outside `src/facts`, no source file (tests and comments not counted) holds the text `tax.text_tables`. The approved tests of W43 pass unchanged.
- [ ] WT3 Each of these `args` is refused with the message for arguments: `[""]`, `["--help"]`, `["--"]`, `["x", "y"]` and one argument with a marker, which
      is in no line. The result is the same with `FINANCE_CONFIG` unset.
- [ ] WT4 Refused with the message of their cause: an unset `FINANCE_CONFIG`, a config that is not valid, and a valid config without
      `store.tables_dir`. The last one with a table card and with a percentage card, also with a `factsPath` that does not exist.
- [ ] WT5 With `repoDir` `/srv/example-app/repo`, each of these as `store.tables_dir` is refused with the message for the repository, also with a `factsPath` that
      does not exist: `/srv/example-app/repo`, `/srv/example-app/repo/`, `/srv/example-app/repo/tables`, `/srv/example-app/repo/a/b` and
      `/srv//example-app/./repo/tables`. With `repoDir` `/srv/example-app/repo/` the results are the same. `/srv/example-app/repo-tables`,
      `/srv/example-app/repo\tables`, `/srv/example-app/Repo/tables`, `/srv/example-app` and `/` pass this step: with a `factsPath` that does not
      exist, the message is that for the facts.
- [ ] WT6 Refused with `facts: cannot be read`: a missing facts file and one that is not valid. Refused with the message for pinned values: a year without any of
      the six facts, which names the `url` fact; and for each of the six, a facts file in which only that one is left out, and one in which only that
      one has the value "unknown", which names its id. The same for each of the two sizes with the value `1 000`. With two causes of WT3 to WT6, the
      first one in § Order of a command is reported.
- [ ] WT7 With an answer 200 that holds the zip, the command gives 0, exactly the line `downloaded` of § Output on `out` and nothing on `err`. The tables
      directory, also when it did not exist, holds exactly one new file, `withholding-tables-<year>.zip`, with the bytes of the zip. `loadWithholdingTables`
      with the value of `pinnedTables` reads it, and `parseWithholdingTables` parses its text. The result is the same with a percentage card, and a
      file of another year in the directory is unchanged.
- [ ] WT8 A second command after WT7 gives 0 and exactly the line `already present and valid`, `io.fetch` is not called, and the directory is unchanged. When
      one byte of the stored file is changed first, the command downloads it again, gives the line `downloaded`, and the file holds the bytes of the zip.
- [ ] WT9 `tablesErrorLine` gives exactly the text of § Messages for every `kind`, every `field`, both parts and every `reason`, and `more` for an `<actual>` of 2^53
      and of `Infinity`.
- [ ] WT10 A command gives 2, the line of its error on `err` and nothing on `out`, with the tables directory unchanged, both when it is empty and when it holds a file
      of the year that is not valid, for: an answer that is one byte short (`size-mismatch`); one changed byte (`checksum-mismatch`); a zip with two
      entries that has the pinned size and checksum (`bad-zip`); status 404 (`http-status`); a redirect to another host, and a fourth redirect on the
      same host (`redirect-refused`); an `io.fetch` that rejects (`network`); and one that never answers, with fake timers at 120000 ms and not at
      119999 ms (`timeout`). Also, without a call of `io.fetch`: a pinned address with `http:` (`invalid-source`), and the directory `/srv/x\..\y`
      (`invalid-dir`). Also a file that stands where the directory should be, which is unchanged (`write-failed`).
- [ ] WT11 With a wrapper around `fetchWithholdingTables`, a command calls it once, with exactly the arguments of § Order of a command, and not at all when it is
      refused. The command never rejects: when `out` and `err` throw on every call, the code is the same as when they do not, for a download, a refusal
      and an error. When reading `io.args` or `io.env` throws, and when the wrapper throws or rejects, the result is 1 with only `unexpected
      error`. With distinctive markers in the arguments, the exceptions, the pinned address, the headers and body of the answer, the account and bank ids
      and every path but that of the config file, no line of WT3 to WT10 holds a marker or a checksum.
- [ ] WT12 The examples E1 to E12 and a property test for each invariant below pass, and every fixture carries `"_synthetic": true` where it has a place for it.

### Entry file (T208)

Tests start `main.ts` as a child process from an unrelated working directory, with `--disable-sigusr1` unless stated, and with temporary directories and
synthetic values. They compare the whole of stdout and stderr. WT2 to WT12 still hold.

**No test contacts the publisher or any other machine.** The repository's own facts name the publisher, so every start of the program gets the test's **start
file**, a module that Node.js loads before `main.ts` (`--import`). It prints nothing, and the program itself is never changed:

- It replaces `lookup` of `node:dns`: `localhost` becomes `127.0.0.1`, and every other name is an error. That this works for a connection was tried for the
  alert command [L] (`src/alert-command/SPEC.md` § Entry file (T193)), not with `fetch`.
- For the repository's own `main.ts` it also replaces the global `fetch` by "the recording fetch", which writes the address to a file of the test and rejects.
  So not even a fault in the program can send a request there.

Every other test starts **a copy**: the program files in a temporary directory, with a link to the installed packages and a synthetic `data/facts.json` with the
six facts for 2030 and the address `https://localhost:<port>/2030/tables.zip`. It uses the real `fetch`. On that port "the test server" speaks TLS with a
certificate for `localhost` from "the test authority"; keys and certificates are made at run time (`src/alerts/SPEC.md` §How the certificate check is
tested). The copy knows that authority through `NODE_EXTRA_CA_CERTS`, which names a file with its certificate. That the real `fetch` accepts it in this way is
likely and was not tried [L]; if it does not, the start file adds the authority with `setDefaultCACertificates` of `node:tls`.

The server answers 200 with the zip unless stated. "The half server" sends the headers and the first 1000 bytes of it, and then nothing more. "A stand-in" is a
copy whose module index file is replaced by one of the test. "Unchanged" has the meaning of § Tables command (T158).

- [ ] TE1 (amends WT1) `src/tables-command/main.ts` exists, exports nothing and is imported by no file. It imports and uses only what § Imports and disk names
      for it. Every other file of the module still meets WT1, and `index.ts` exports no new name. `package.json` has the script `finance:tables` with exactly
      `node --disable-sigusr1 src/tables-command/main.ts`, no other changed script and no new dependency.
- [ ] TE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the command gives 1, an empty stdout and
      on stderr only `finance tables: start Node.js with --disable-sigusr1`. This also holds with an argument, without `FINANCE_CONFIG`, with each of the two
      variables of TE3, and in a directory that holds no file of the app but `main.ts`.
- [ ] TE3 With the flag, and with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, `1` or an empty text, with `NODE_DEBUG` set to `http`, `tls`, `undici` or an empty
      text, or with both set, the command gives 1, an empty stdout and on stderr only `finance tables: unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG`. For
      each of the two variables this also holds with an argument, without `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`.
- [ ] TE4 The repository's own `main.ts`, with the recording fetch: an argument, an unset `FINANCE_CONFIG`, a config without `store.tables_dir`, a tables directory
      inside the repository that does not exist, and the year 2100 (E19) each give 1 with the message of § Messages and nothing on stdout. No address is
      recorded, and no directory is made. The year 2026 gives E20: the one recorded address is that of `pinnedTables` for the repository's own facts. A copy
      without `data/facts.json` gives 1 and only `facts: cannot be read`, also when the working directory has a valid `data/facts.json`.
- [ ] TE5 A copy gives E15 and then E16, with one request in all. The file has the bytes of the zip and the mode 0600, and is the only one in the tables
      directory. The request is a `GET` of `/2030/tables.zip` without a body, with the `user-agent` of `src/store`, and nothing in its headers holds the host name
      of the machine, the name of its user, a path of the test or a marker that the test puts in the environment and in the ids of the config.
- [ ] TE6 Each of these gives E17, although the server would send the right zip: the test authority is not known to the copy; the certificate is for another
      name; the certificate has expired. The server has received no request, and the tables directory is unchanged.
- [ ] TE7 With the real `fetch`, a copy follows a redirect to another path of the test server and gives the line of E15. Each of these gives 2 and only the line of
      its error, with the tables directory unchanged: status 404; one changed byte; one byte more than the pinned size, without a `content-length`; a connection
      that the server closes in the middle of the body (`network`); a port on which nothing listens (`network`); and a redirect to a second server of the
      test on another port (`redirect-refused`, `host`), which gets no connection. In the cases with an answer the process is gone within 5 s after its last
      line, although the server keeps the connection open where it did not have to close it.
- [ ] TE8 While a copy waits for the rest of the body from the half server, each of SIGINT, SIGTERM and SIGHUP, sent once, ends the process by that signal within
      5 s (E18). Stdout and stderr are empty, and the tables directory is unchanged, both when it is empty and when it holds a file of the year that is not
      valid. The next command, with the whole zip, gives the line of E15.
- [ ] TE9 A copy with a zip of more than 1 MiB is ended with SIGTERM at 10 or more moments, spread over the time that a whole command takes, each time with a new, empty
      tables directory. Each time the file of the year is missing or valid, and besides it there is at most one file, with the name of a temporary file of
      § Effect on the directory. The next command gives 0, and the file is then valid.
- [ ] TE10 While a copy waits for the half server, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the process listens on no port, and it goes on
      running. The same check on a small test program that runs without the flag does see an inspector, so the test can fail. Both use a free inspector port.
- [ ] TE11 When the reading ends of stdout and stderr are closed before the first line, a copy still gives 0 with the file stored, 2 for status 404, and 1 for an
      argument. In a copy without the link to the packages, and in one without `src/store`, the command gives 1, an empty stdout and on stderr only
      `finance tables: unexpected error`, with no path.
- [ ] TE12 A stand-in gets exactly the fields of `TablesCommandIo`: `args` are the arguments given; `env` has a variable set by the test; `repoDir` is the directory
      of the copy, and `factsPath` its `data/facts.json`; and `fetch` is the same function as the global `fetch` of the process. Its results 0, 1 and 2
      each become the exit code. When it writes 1 MiB of lines to `out` and to `err` just before its result and leaves a timer of 60 s open, every line
      arrives, also with a slow reader, and the process is gone within 5 s after the last one. The examples E13 to E20 pass as tests, and every fixture carries
      `"_synthetic": true` where it has a place for it.

Not a test: the `package.json` part of TE1, which the review checks by reading; that the process ends at the time limit, which would take 2 minutes (WT10 tests the
limit itself with fake timers); and every step of § Check by hand.

**Approved test that changes.** `src/tables-command/tables-command.exports.test.ts` checks every source file of the module, so the new `main.ts` would break it. In the
tests phase it leaves out `main.ts`, and only that file, as the same test of the alert command does; what `main.ts` may import and use is checked by the test
of TE1. No other approved test changes.

## Invariants

Property tests with generated arguments, environments, configs with and without `store.tables_dir`, years, facts, answers and stored files:

- `runTablesCommand` resolves with 0, 1 or 2 and never rejects.
- With code 0 there is exactly one line on `out` and none on `err`, and `loadWithholdingTables` with the pinned values of the year reads the file.
- With code 1 or 2 there is no line on `out` and at least one on `err`, with code 2 exactly one, and the tables directory is unchanged. The one exception is
  `write-failed`, where a missing directory may have been created; no file is left in it.
- With code 1 `io.fetch` was not called, unless the line is `unexpected error`.
- Every address that `io.fetch` gets has the scheme `https:` and the host and port of the pinned address. There are at most `MAX_REDIRECTS` + 1 calls.
- With at least one argument, the result is the refusal for arguments, whatever the argument, the environment and the config are.
- For any two absolute paths without a `..` segment, where only `/` separates segments, `store.tables_dir` is refused as inside the repository exactly when the
  list of its segments begins with that of `repoDir`, both without empty segments and `.`.
- No line holds a marker from an argument, an answer, an address or a path (but that of the config file).

For the entry file (checked by TE2 to TE11, not by property tests, because every case starts a process):

- The exit code is always 0, 1 or 2, unless a signal ends the process.
- Every line that the app writes has a form of § Output or § Messages, or is one of the two lines of § Entry file, step 1.
- Without `--disable-sigusr1` in `process.execArgv`, or with `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` set, no config and no fact is read, nothing is requested and
  nothing is written.
- However the process ends, the file of the year is as it was before, or it is valid.

Of `pinnedTables`: `src/facts/SPEC.md` § Invariants.

The command handles no amount of money. No rate, limit or tax literal in code, and no pinned value: they are read from `data/` by fact id.

## Synthetic examples

Every file and fixture carries `"_synthetic": true` where it has a place for it. All values are invented. Setup, unless stated:

- The config is `fixtures/config/valid.json` with `tax.income_year` 2030 and `store.tables_dir` `<D>`, a temporary directory outside `repoDir` that exists and is empty.
- `Z` is a zip with the one entry `tables.txt`, made by the test. `N` is its size in bytes.
- The facts file has the six facts for 2030: the address `https://tables.example/2030/tables.zip — an invented file`, and the sizes, checksums and name of `Z`.
- `args` is `[]`, and `io.fetch` answers 200 with `Z`. Lines on stderr are shown without `finance tables: `. Each row starts from this setup, E2
  and E16 excepted.

| # | Situation | stdout | stderr | Exit |
|---|---|---|---|---|
| E1 a download | the setup | `withholding tables for 2030: downloaded, <N> bytes` | nothing | 0 |
| E2 once more | E1 again, directly after it | `withholding tables for 2030: already present and valid, <N> bytes`; no request | nothing | 0 |
| E3 an argument | `args` is `["2030"]` | nothing | `the command takes no arguments` | 1 |
| E4 no directory | the config has no `store.tables_dir` | nothing | `the config has no store.tables_dir` | 1 |
| E5 in the repository | `store.tables_dir` is `repoDir` followed by `/tables` | nothing | `store.tables_dir is inside this repository` | 1 |
| E6 another year | `tax.income_year` is 2031 | nothing; no request | `no pinned values for 2031: the fact tax.text_tables.2031.url is missing, unknown or malformed` | 1 |
| E7 an unknown fact | the value of `tax.text_tables.2030.zip_sha256` is "unknown" | nothing; no request | `no pinned values for 2030: the fact tax.text_tables.2030.zip_sha256 is missing, unknown or malformed` | 1 |
| E8 not found | the answer is 404 | nothing | `no withholding tables for 2030: http-status, the server answered with status 404` | 2 |
| E9 a changed file | the answer is `Z` with one byte changed | nothing; `<D>` stays empty | `no withholding tables for 2030: checksum-mismatch, the zip does not have the pinned checksum` | 2 |
| E10 a shorter file | the answer is `Z` without its last byte | nothing; `<D>` stays empty | `no withholding tables for 2030: size-mismatch, the zip does not have the pinned size: <N> bytes expected, <N - 1> found` | 2 |
| E11 another host | the answer is 302 to `https://other.example/tables.zip` | nothing; one request | `no withholding tables for 2030: redirect-refused, the server sent a redirect that is not followed: host` | 2 |
| E12 no connection | `io.fetch` rejects | nothing | `no withholding tables for 2030: network, the server cannot be reached, or the connection was lost` | 2 |

Of the entry file (T208), with the same config. E15 to E18 start a copy with the test server, whose zip is `Z`; E13, E14, E19 and E20 start the repository's own `main.ts`
with the recording fetch:

| # | Situation | stdout | stderr | End |
|---|---|---|---|---|
| E13 no flag | started without `--disable-sigusr1` | nothing | `start Node.js with --disable-sigusr1` | 1 |
| E14 a variable | `NODE_TLS_REJECT_UNAUTHORIZED` is `0` | nothing | `unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG` | 1 |
| E15 a download | the setup | `withholding tables for 2030: downloaded, <N> bytes` | nothing | 0 |
| E16 once more | E15 again, directly after it | `withholding tables for 2030: already present and valid, <N> bytes`; no connection | nothing | 0 |
| E17 an unknown certificate | the copy does not know the test authority | nothing; `<D>` stays empty | `no withholding tables for 2030: network, the server cannot be reached, or the connection was lost` | 2 |
| E18 a stop signal | SIGTERM while the half server is silent | nothing; `<D>` stays empty | nothing | by SIGTERM |
| E19 a year without facts | `tax.income_year` is 2100 | nothing; no address recorded | `no pinned values for 2100: the fact tax.text_tables.2100.url is missing, unknown or malformed` | 1 |
| E20 the repository's own facts | `tax.income_year` is 2026 | nothing; one address recorded; `<D>` stays empty | `no withholding tables for 2026: network, the server cannot be reached, or the connection was lost` | 2 |

## Config options

No new config option and no new fact. The command reads these existing fields (`src/config/SPEC.md`); all values are synthetic:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `store.tables_dir` | absolute path | absent: refused | the directory for the file, outside this repository; created when it is missing | `"/var/lib/example-app/tables"` |
| `tax.income_year` | integer 2000–2100 | required | the year of the tables | `2030` |

The environment variable is `FINANCE_CONFIG`. The command has no argument. The facts are `tax.text_tables.<year>.url`, `.zip_sha256`, `.zip_bytes`,
`.entry_name`, `.entry_sha256` and `.entry_bytes`.

## Out of scope

The parts of the command, in the order in which they are built:

- The function and `pinnedTables` (WT1 to WT12): built by T159.
- The entry file, the script and the check by hand (TE1 to TE12): specified and built by T208.
- Follow-up task: Runbook: download the withholding tables of a new income year. It has no task file yet. It tells when to start the command, as which user of the
  system, and what to do after each error. `docs/runbooks/install-linux.md` names the command from then on.

Not part of the tables command:

- A check for `--inspect`, `NODE_EXTRA_CA_CERTS`, `--tls-keylog` or the content of `NODE_OPTIONS` (§ Starting the command states the requirements).
- A handler for stop signals, and a stop that leaves no temporary file.
- One shared file for the start check, the resolve hook and the outputs of the entry files.
- A switch, variable or argument for tests in the program.

- Any change to the rules of `fetchWithholdingTables` and `loadWithholdingTables` (`src/store`), or to what the page does with missing tables.
- The pinned values of another income year: a change to the facts, without code.
- An argument for another year, directory or address, and an option to accept a file that does not match the pinned values.
- Downloading when the page starts, or by a timer, and trying again after an error.
- Deleting the files of old years, or a temporary file that a stopped command left behind.
- Parsing the tables, computing with them, and telling a running page that they are there.
- `pnpm golden:fetch`, which fetches the file for the golden tests only.
- The yearly projection of tax and withholding (T157).

## Open questions

- The reuse terms of the tables are unknown [?] (fact `tax.text_tables.reuse_terms`). Accepted for now: each user of the app downloads the file from the publisher into
  a private directory, and it is never committed or passed on [U].
- A symbolic link that leads into the repository is not seen, because the paths are compared as text [U]. Accepted for now, as for the backup command: following
  links needs access to the disk, which belongs in `src/store`.
- Whether the publisher redirects the address later is unknown [?]. A redirect on the same host is followed. A move to another host needs a new fact.
- Whether 120 seconds is enough on a slow line shows in use [U]. After `timeout` the user of the app starts the command again; it then begins from the start.
- The page and the command use the pinned values whatever the label of the fact is [U]. Accepted for now: a wrong size or checksum makes the check of the
  file fail, and facts change only by a pull request after a fact check.

Of the entry file (T208). None of them holds back the tests or the code:

- Two things about the real `fetch` of Node.js were not tried in the spec phase [L]: that it uses the replaced `lookup`, and that it trusts an authority from
  `NODE_EXTRA_CA_CERTS`. The tests phase tries them first. Without the first, a copy still asks only `localhost`, and the recording fetch protects the repository's own
  `main.ts`. For the second, § Entry file (T208) names another way. That a redirect can be read with `redirect: "manual"` is tested already, by A46 of
  `src/adapters/enable-banking` with a server on localhost [L].
- That the global `fetch` fits the type `FetchLike` without a wrapper was not tried [L]. If the type check refuses it, a type assertion is right and a wrapper is not.
- Whether `process.exit` ends the process at once while a name lookup still runs was not tried [?], as for the alert command. If it does not, a command without a
  working lookup takes longer than the longest time above. Nothing is lost: the line is printed, and nothing was to be written.
- On a machine that reaches the internet only through a proxy, the command gives `network`, unless Node.js itself is told to use the proxy [U]. Accepted for now: the
  app has no option for it.
