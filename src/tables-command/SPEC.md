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
2. The entry file, its script, how to start the command and the check by hand. A follow-up task specifies and builds them (§ Out of scope). Until then
   nothing starts the function.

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

Only the later entry file will be an exception, and only it gives the function the real `fetch`.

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

Of `pinnedTables`: `src/facts/SPEC.md` § Invariants.

The command handles no amount of money. No rate, limit or tax literal in code, and no pinned value: they are read from `data/` by fact id.

## Synthetic examples

Every file and fixture carries `"_synthetic": true` where it has a place for it. All values are invented. Setup, unless stated:

- The config is `fixtures/config/valid.json` with `tax.income_year` 2030 and `store.tables_dir` `<D>`, a temporary directory outside `repoDir` that exists and is empty.
- `Z` is a zip with the one entry `tables.txt`, made by the test. `N` is its size in bytes.
- The facts file has the six facts for 2030: the address `https://tables.example/2030/tables.zip — an invented file`, and the sizes, checksums and name of `Z`.
- `args` is `[]`, and `io.fetch` answers 200 with `Z`. Lines on stderr are shown without `finance tables: `. Each row starts from this setup, E2
  excepted.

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

## Config options

No new config option and no new fact. The command reads these existing fields (`src/config/SPEC.md`); all values are synthetic:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `store.tables_dir` | absolute path | absent: refused | the directory for the file, outside this repository; created when it is missing | `"/var/lib/example-app/tables"` |
| `tax.income_year` | integer 2000–2100 | required | the year of the tables | `2030` |

The environment variable is `FINANCE_CONFIG`. The command has no argument. The facts are `tax.text_tables.<year>.url`, `.zip_sha256`, `.zip_bytes`,
`.entry_name`, `.entry_sha256` and `.entry_bytes`.

## Out of scope

Built later, in this order:

- Follow-up task: Tables command: read the config and the facts and download the tables (T159, WT1 to WT12).
- Follow-up task: Tables command: entry file, script and check by hand. It has no task file yet. It writes its own section here first, as T120 did for the backup
  command. It decides which start options and variables of Node.js are refused, among them one that switches off the check of certificates.

Not part of the tables command:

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
