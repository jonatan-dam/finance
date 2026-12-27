# Check command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The composition root of one balance check. The user of the app or an outside scheduler starts it. It reads the instance config
and the two store secrets, opens the store, calls `checkBalances` (`src/reconcile/SPEC.md` §Balance check) and `findTransfers`
(§Transfer matching there), prints one line per configured account and one for the transfers, by default without amounts and dates,
and gives an exit code. How balances are compared and transfers are matched is the work of these two functions; this module repeats
none of it.

The command comes in parts, each tested and merged on its own:

1. `runCheckCommand`, with everything from the process injected (§Check command). T090 specifies it, T093 builds it.
2. The entry file `main.ts`, the `package.json` script, how to start the command and the check by hand (§Entry file). T094
   specifies and builds them.
3. The line of the transfers and `--show-transfers` (§Output, CT1 to CT11). T095 specifies and builds them.

## Public API (TypeScript signatures)

<a id="check-command"></a>

### Check command

All exports go through `src/check-command/index.ts`.

```ts
/** Everything the check command takes from the process; injected so tests need no real one. */
export type CheckCommandIo = {
  /** The command-line arguments after the program, for example ["--show-amounts"]. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Whether stdout is a terminal. Amounts and single transfers are printed only when it is. */
  readonly stdoutIsTerminal: boolean;
  /** Writes one line to stdout: the result of an account or of the transfers. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals. */
  readonly err: (line: string) => void;
};

/** Checks the stored balances and finds the transfers of the configured accounts; resolves with the exit code. Never rejects. */
export function runCheckCommand(io: CheckCommandIo): Promise<0 | 1 | 2>;
```

Internal, in `src/check-command/output.ts`. They are not exported from `index.ts`; only this module and its tests import them,
because some results cannot be brought about at will through `io`:

```ts
/** The lines of one account (§Output): one, and with `showAmounts` one more for each gap. Pure. */
export function accountLines(check: AccountBalanceCheck, showAmounts: boolean): readonly string[];

/** Whether the result gives exit code 2 (§Exit codes). Pure. */
export function needsAttention(check: AccountBalanceCheck): boolean;

/** The lines of the transfers (§Output): one, and with `showTransfers` those of the pairs and the groups. Pure. */
export function transferLines(check: TransferCheck, showTransfers: boolean): readonly string[];
```

#### Order of a command

A failure in steps 1 to 3, 5 or 6 is a refusal: exit code 1 and its message (§Messages). The first one is reported, and nothing
has been written on `out`.

1. **Arguments.** The only arguments are the two options `--show-amounts` and `--show-transfers`, each at most once, alone or
   together, in any order. Anything else, a repeated option included, is refused without being repeated in the message, because it
   could be a pasted secret.
2. **Terminal.** With one of the options, or both, `stdoutIsTerminal` must be true, so that amounts do not end up in a log file or
   in a mail of the scheduler. The message names the option; with both, the one that comes first in `args`. Nothing of the config,
   the secrets or the store has been read yet. Without an option, `stdoutIsTerminal` has no effect.
3. **Config**: `configPathFromEnv(env)`, then `loadConfig`.
4. **No account.** When no account is configured, the command prints only `no account is configured` and gives 0, with every
   option. It reads no secret and opens no store, and there is no line of the transfers.
5. **Secrets**: `openSecrets(env, repoDir)`, then `store.path_ref` as a path and `store.key_ref` as a key of 32 bytes.
6. **Store**: `openStore`. The key is overwritten with zeros once `openStore` has returned. From here on the store is closed
   before the command resolves, whatever happens.
7. **Check**: `checkBalances(store.imports, config)`, called once. When it is done, `findTransfers(store.imports, config)`, also
   called once, whatever the first one gave and with or without an option.
8. **Lines** of every account, in config order, then those of the transfers (§Output), then the exit code (§Exit codes). All lines
   are made before the first one is written.

The command reads no fact, sends no request and contacts no bank and no Actual server.

#### Effect on the store

The command writes no row of the store. Opening the store can create or migrate its file, as with every command of the app
(`src/store/SPEC.md` §Scenarios, Open):

- When there is no store file at the path, an empty one is made. Every account that can be checked is then `unknown` with
  `too-few-balances`, never `equal`. So a wrong store path does not look like a good result, but the exit code is 0
  (§Open questions).
- A store file of an older version is migrated, as the next import would do.

The command can run at any time, also during an import, and has no lock of its own. `checkBalances` reads in an order in which an
import at the same time does no harm (`src/reconcile/SPEC.md` §Reading the stored data). SQLite lets it read while another
connection has begun to write, but not in the short moment in which that write is completed [L]. It then waits, at most for the
store's busy timeout. After that the store gives an error: `store: open-failed` in step 6, or in step 7 `error, storage` for the
account or `error, <account>, storage` for the transfers.

The two calls of step 7 read one after the other. An import that commits in between can add records that only the transfers see.
That does no harm: the lines of the accounts say nothing about single records, and the next command sees both.

#### Stop signal

The function takes no stop signal. It only reads, sends nothing and leaves nothing half done, so a process that is ended in the
middle loses only its output. A new or older store file is created or migrated in transactions of SQLite, so ending the process
there leaves a file that the next command can open [L]. So the entry file handles no signal (§Entry file).

#### Output

Every line of `out` and `err` is one of the forms below. `<account>` is an id from the config, `<n>` is a decimal integer, and
`<reason>` and `<code>` are values of the types in `src/reconcile`. Nothing else is printed: no balance, description, record id,
`rawRef`, nickname, bank, secret or path, and of a record only what `--show-transfers` adds. The one path is that of the config
file, in the lines of `formatConfigIssues`.

On `out`, for each configured account, by the `kind` of its result:

| `kind` | Line |
|---|---|
| `equal`, `mismatch`, `unconfirmed` | `<account>: <kind>, compared <n>, newer not compared <n>, gaps <n>` |
| `unknown` | `<account>: unknown, <reason>` |
| `error` | `<account>: error, <code>` |

The numbers are `compared`, `newerNotCompared` and the length of `gaps`. When no account is configured, the only line is
`no account is configured`.

With `--show-amounts`, more is printed for `equal`, `mismatch` and `unconfirmed`:

- The line of the account goes on with `, from <day> to <day>, difference <amount> kr`: the result's `from`, `to` and
  `difference`.
- Right after it comes one line for each gap, in the order of `gaps` (oldest first):
  `<account>: gap from <day> to <day>, difference <amount> kr, <state>`. `<state>` is `confirmed` or `not confirmed`.

`<day>` is the `YYYY-MM-DD` of the result. `<amount>` is `toDecimalString` of `src/core`: kroner with two decimals, a point and
no separators, with `-` when it is negative and no sign otherwise. It is made from the integer øre as text, never through
floating point. A positive difference means that the bank's balance is higher than the records explain
(`src/reconcile/SPEC.md` §Balance check). `unknown` and `error` have the same line with and without the option.

<a id="transfers"></a>

**Transfers** (T095). After the lines of all accounts comes one line for the result of `findTransfers`, by its `kind`. It is the
same with and without the options and has no amount and no day:

| `kind` | Line |
|---|---|
| `matched` | `transfers: matched, pairs <n>, ambiguous groups <n>` |
| `not-configured` | `transfers: not-configured` |
| `error` | `transfers: error, <account>, <code>` |

The numbers are the lengths of `pairs` and `ambiguous`. With `--show-transfers`, more lines follow for `matched`, in this order:

- One line for each pair, in the order of `pairs`:
  `transfer from <account> on <day> to <account> on <day>, <amount> kr`. The first account and day are those of `from`, the second
  those of `to`. The one amount is that of `to`, so it is positive and has no sign.
- For each ambiguous group, in the order of `ambiguous`, one line for each of its records, in the order of the group:
  `ambiguous group <n>: <account> on <day>, <amount> kr`. `<n>` counts the groups from 1. The amount is that of the record: with `-`
  when money went out.

`<day>` is the record's `bookingDate`, and `<amount>` is as above. For `not-configured` and `error`, `--show-transfers` adds nothing.
There is no limit on the number of lines, and no line says that something was left out.

The two options do not depend on each other: `--show-amounts` changes only the lines of the accounts, and `--show-transfers` only
adds lines after that of the transfers. A pair means "these two look like one transfer", not a proof (`src/reconcile/SPEC.md`
§Transfer matching).

#### Messages

On `err`, each line starts with `finance check: `. A message of several lines is one call of `err` per line. Nothing but these
messages is written on `err`.

| Cause | Rest of the line |
|---|---|
| Arguments | `usage: [--show-amounts] [--show-transfers]` |
| Terminal | `<option> needs a terminal as standard output`, with `--show-amounts` or `--show-transfers` (step 2) |
| Config | the lines of `formatConfigIssues` |
| Secrets | the text of `formatSecretError` |
| Store | `store: <kind>`, with the kind of `StoreOpenError` |
| Exception | `unexpected error` |

#### Exit codes

- **0**: every account is `equal`, `unconfirmed` or `unknown`, and the transfers are `matched` or `not-configured`. Also 0 when no
  account is configured.
- **1**: refused (§Order of a command), or ended by an exception. No line was written on `out`.
- **2**: at least one account is `mismatch` or `error`, or the transfers are `error`, also when every account is `equal`.

Neither the options nor the counts change the code. So 0 does not mean that every balance is right: an account of which
nothing could be compared is named `unknown` in its line. Nor does it mean that every transfer was paired: a group can stay
ambiguous forever, and that is not a fault (`src/reconcile/SPEC.md` §What shows the pairs).

#### Failures

- `runCheckCommand` never rejects and never throws. An exception from `out` or `err` is ignored, and the command goes on with the
  next line.
- Any other exception gives `unexpected error` and exit code 1. The text of the exception is never used. No line has been written
  on `out` then, because all lines are made before the first is written.
- An exception from closing the store is ignored.
- A failure of one account is its `error` line; the other accounts are still checked (`src/reconcile/SPEC.md` §Reading the stored
  data).
- When the records of one account cannot be read, the transfers are `error` with that account, without any pair. The lines of the
  accounts stay as they are. An account without balance check settings can have this failure too: the balance check does not read
  its records, so its own line is still `unknown, not-configured`.

#### Input from outside

| Input | Missing, malformed or too large |
|---|---|
| Arguments | refused (step 1) |
| Config, secrets, store file | refused (§Messages); the limits are those of `src/config`, `src/secret-refs` and `src/store`. A missing store file is created (§Effect on the store) |
| Stored balances, state and records | `error` for that account, or for the transfers; nothing is skipped or repaired. Their number has no limit here, as in `src/reconcile` |

#### Imports and disk

`src/check-command` imports only the index files of `src/core`, `src/config`, `src/secret-refs`, `src/store` and `src/reconcile`.
From the last one it uses only `checkBalances`, `findTransfers` and types. It imports no package and no `node:` built-in, adds no dependency and
does not use the global `process`. Disk is reached only through those modules. Only the file `src/check-command/start.ts` imports
`src/secret-refs` (`src/secret-refs/SPEC.md` SR1).

The one exception is the entry file `main.ts` (T094). It imports only this module's index file, `node:module` and `node:path`. It
is the only file of the module that uses the global `process` and `import.meta`. It uses no clock, no timer and no `fetch`.

<a id="entry-file"></a>

### Entry file

`main.ts` is the program behind the command (T094). It exports nothing, and no other file imports it. It holds no logic of the
check: it gives `CheckCommandIo` the parts of the real process, and everything else is `runCheckCommand`.

| Command | Runs |
|---|---|
| `pnpm finance:check` | `node --disable-sigusr1 src/check-command/main.ts` |

```ts
// ---- main.ts: the program. It exports nothing. ----
```

It does these steps in order:

1. **Check the start.** Two checks, in this order. Each one that fails writes one line to stderr and ends with exit code 1, so
   there is never more than one line. No other file of the app has been loaded then.
   - **The flag.** When `process.execArgv` does not hold `--disable-sigusr1`, the line is `finance check: start Node.js with
     --disable-sigusr1` (ADR 0017: the process holds the store key). It has then read no argument, variable or file. The flag in
     `NODE_OPTIONS` alone is refused too, because it is not in `process.execArgv` [L, `src/push-command/SPEC.md` §Entry file].
   - **The environment.** When `NODE_DEBUG` is set, the line is `finance check: unset NODE_DEBUG`. Node.js then writes lines of its
     own to stderr, with paths in them for some values [L], and stderr often goes to a log. "Set" means that the variable
     exists, whatever its value: an empty text is refused too. The line never repeats the value. It has then read only this
     variable, and no argument or file. With `module`, `esm` or `*`, Node.js writes lines before `main.ts` runs
     [L, `src/import-command/SPEC.md` §Entry file]. The app cannot prevent that; it still refuses.

   `NODE_TLS_REJECT_UNAUTHORIZED`, which the import command refuses too, has no effect here and is not checked: this command makes
   no connection.
2. **Output.** An error of the standard output or standard error, for example because the reading program is gone, is ignored.
   Without a listener it would end the process with exit code 1 [L, `src/import-command/SPEC.md` §Entry file], which would say
   "refused" where the result is 0 or 2.
3. **Load** `src/check-command/index.ts`. As in `src/import-command/main.ts`, a relative `.js` specifier is retried as `.ts`. When
   loading fails, it writes `finance check: unexpected error` and ends with exit code 1, without the error's text.
4. **Run** `runCheckCommand` with:

   | Field | Value |
   |---|---|
   | `args` | the arguments after the program file |
   | `env` | the process's environment |
   | `repoDir` | the repository's directory, from the location of `main.ts` and never from the working directory |
   | `stdoutIsTerminal` | `process.stdout.isTTY === true`, read in this step |
   | `out`, `err` | one line plus a line feed to stdout and stderr |

5. **End** with its result as the exit code. Steps 1 and 3 end in the same way. As in the push command, the process ends when
   nothing is left to do, so all output is written. It needs no `process.exit`: the store is closed, and the command has no
   connection, no timer and no open input that could keep the process alive.

**Terminal.** Only the value `true` counts. A pipe, a file, `/dev/null` and a closed stdout have no such value [L], and anything
unexpected counts as no terminal. So a doubt never prints amounts. Only stdout matters, because amounts are never written to
stderr.

**Stop signal.** `main.ts` has no handler for any signal, so SIGINT, SIGTERM and SIGHUP end the process at once, by that signal and
without an exit code of its own. That is safe (§Stop signal):

- A handler would not run in time: `node:sqlite` works synchronously, so a wait for the store blocks it until that is over [V, read
  from `src/store/SPEC.md` §Scenarios].
- A new store file starts empty, and each migration is one transaction with its version number. An empty file, and one between two
  migrations, are both states that `openStore` goes on from [V, read from `src/store/open.ts`]. A transaction that was cut off is
  rolled back by SQLite at the next opening [L].
- Lines that were already printed stay. All lines are made before the first one, so none of them is wrong, but some can be missing.
  Whoever reads the output needs exit code 0 or 2 to know that it is complete.

The command opens no listening port.

<a id="starting-the-command"></a>

#### Starting the command

Requirements for whoever starts the command, by hand or with a scheduler. The app checks only `--disable-sigusr1` and `NODE_DEBUG`:

- Node.js gets `--disable-sigusr1` on its command line. Other options that open the inspector, such as `--inspect`, are not used,
  not even through `NODE_OPTIONS`. Nor are options that write the memory or a report of the process to a file, because the memory
  holds the store key and financial data, and nor is `NODE_DEBUG_NATIVE`, a second variable with which Node.js prints lines of
  its own [L].
- A scheduler or service manager runs `node --disable-sigusr1 <repository>/src/check-command/main.ts` itself and does not go
  through `pnpm`. It then sees the exit code, or the signal, of the command itself. The `package.json` script is for use by hand.
- A scheduler gives no arguments. `--show-amounts` and `--show-transfers` are for use by hand, and a scheduler that gives the command
  a terminal would get the amounts in its log.
- The environment has `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. No secret is put in the environment or in an argument.
- It is best started after the import command has ended, because it checks what is stored at that moment. Starting it during an
  import is safe (§Effect on the store).
- Exit code 2 stays until its cause is gone, so every start gives it again. After exit code 1 or 2 the command is not started again
  at once, but at the next planned time.
- It can be ended at any time. A service manager needs no waiting time after its stop signal.

<a id="check-by-hand"></a>

#### Check by hand

The user of the app does this check once, **before first use**. It does not hold back the merge. No AI session and no automated
test does it. It uses synthetic data only: the test store and the test config of the check by hand of the import command
(`src/import-command/SPEC.md` §Check by hand), after its step H1. The profile in the test config has `balance_type` and
`balance_check`. A comparison needs balances of two days, so the import has run on two days. When the test bank's data
give no comparison, H2 can only show that the lines are the same as in H1; the result then says so.

For H6, the test config also has the section `reconcile` (§Config options). When the test bank's data give no pair and no group, H6
can only show that the lines are the same as in H1; the result then says so.

The result of each step (`ok`, or a generic description of the problem) and the date go in the table of the task file of T094 for H1
to H5 and of T095 for H6 and H7: never an amount, date of a balance or a record, account, path or real value. Lines that `pnpm`
itself adds do not count in any step.

| # | Step | Expected |
|---|---|---|
| H1 | `pnpm finance:check` in a terminal | one line for each configured account, in the order of the config, then the line of the transfers, all without an amount or a day |
| H2 | `pnpm finance:check --show-amounts` in a terminal | the lines of H1; an account that was compared also has its days and its difference, and its gaps follow |
| H3 | `node --disable-sigusr1 src/check-command/main.ts --show-amounts`, once with stdout to a file and once through a pipe to `cat` | both times only `finance check: --show-amounts needs a terminal as standard output`; the file is empty |
| H4 | The scheduler starts the command as §Starting the command says | the scheduler reports 0, or 2 when a line of H1 says `mismatch` or `error`; its log has the lines of H1 |
| H5 | Read the output of H1, H3 and H4, also in the scheduler's log | no amount, day, balance, description, nickname or path |
| H6 | `pnpm finance:check --show-transfers` in a terminal | the lines of H1, then as many pairs and ambiguous groups as the line of the transfers says; each has its accounts, booking dates and amounts, and no description or record id |
| H7 | H3 with `--show-transfers` | both times only `finance check: --show-transfers needs a terminal as standard output`; the file is empty |

If a step fails, a new task repairs it before first use.

## Acceptance criteria

### Check command (T090)

Specified in T090, built by T093. Tests use temporary directories for the config, the secrets
and the store, and a real store that is filled through `imports.commit` with synthetic data in the forms of `src/ingest`. No test
uses the internet, a real key or the instance config.

- [ ] CK1 `src/check-command/index.ts` exports exactly `runCheckCommand` and the type `CheckCommandIo`. A test that reads the
      module's source files (not its tests) finds only the imports that §Imports and disk allows, and `start.ts` is the only one
      that imports `src/secret-refs`. `package.json` has no new dependency. The test-writer adds `src/check-command/start.ts` to
      the list of importers in the approved test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included.
- [ ] CK2 (amended by CT2) Each of these `args` gives 1, the usage line of §Messages and nothing on `out`:
      `["--show-amount"]`, `["--show-amounts", "--show-amounts"]`, `["--show-amounts=1"]`, `[""]`,
      `["--show-amounts", "x"]` and an argument with a marker, which is in no line. The result is the same with
      `stdoutIsTerminal` false and with `FINANCE_CONFIG` unset.
- [ ] CK3 `["--show-amounts"]` with `stdoutIsTerminal` false gives 1, the terminal message of §Messages and nothing on `out`, also
      with `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` unset. With a valid config and secrets, no store file has been made. Without
      the option, `stdoutIsTerminal` true and false give the same lines and the same exit code.
- [ ] CK4 Each of these gives 1 with its message of §Messages and nothing on `out`: an unset `FINANCE_CONFIG`; a config that is not
      valid; an unset `FINANCE_SECRETS_DIR`; a secrets directory inside `repoDir`; a missing store path; a missing store key; a
      store key of 31 bytes; a wrong store key (`wrong-key`); a store file that is not a database (`open-failed`); one of a newer
      schema version (`schema-too-new`); and one of version 0 that has a table (`corrupt`). With two causes, the first one in
      §Order of a command is reported.
- [ ] CK5 With no account in the config, the command prints exactly `no account is configured`, writes nothing on `err` and gives 0,
      with and without `--show-amounts` in a terminal. This also holds with `FINANCE_SECRETS_DIR` unset, and no store file is made.
- [ ] CK6 A command changes no row of a store that holds import data, a consent, a pushed list and a scenario. Without a store file,
      one is made, each account with balance check settings has the line `unknown, too-few-balances`, and the code is 0. While
      another connection holds a transaction begun with `BEGIN IMMEDIATE` in which it has changed rows, the command gives the
      result of the data before that transaction.
- [ ] CK7 Without `--show-amounts`, `accountLines` gives exactly the one line of §Output for each `kind`, each `reason` of `unknown`,
      each `code` of `error`, and for 0, 1 and 2 gaps, with different values for the three counts. A command prints the lines for
      the results that `checkBalances` gives for the stored data, one per configured account and in config order.
- [ ] CK8 With `--show-amounts` in a terminal, the line of an account that was compared goes on with its days and difference, and the
      lines of its gaps follow directly, oldest first, before the next account, as in §Output. `accountLines` is tested with the
      differences 0, 5, −5, 123456, −12000 and ±`Number.MAX_SAFE_INTEGER` øre, which give `0.00`, `0.05`, `-0.05`, `1234.56`,
      `-120.00` and `±90071992547409.91` (the positive one without a sign), and with a confirmed and a not confirmed gap. The lines
      of `unknown` and `error` are the same as without the option.
- [ ] CK9 (amended by CT10) Every line of `out` and `err` has a form of §Output or §Messages. With distinctive markers in the balances' amounts and
      types, the records' amounts, ids and descriptions, the nicknames, the institution, the secrets, the arguments and every path
      but that of the config file, no line holds a marker, with and without `--show-amounts`. With
      `--show-transfers`, CT10 says which amounts of records are shown. Without `--show-amounts`, and with differences of at least five digits in øre, no line on `out` holds a day or a difference of a result, in øre or in
      kroner.
- [ ] CK10 (amended by CT9) `needsAttention` is true for `mismatch` and for each `code` of `error`, and false for `equal`, `unconfirmed` and each
      `reason` of `unknown`. A command gives 2 when one account needs attention, whatever its place in the config, or when the
      transfers are `error`, and else 0. The code is the same with and without `--show-amounts`.
- [ ] CK11 The command resolves with 0, 1 or 2 and never rejects. When `out` and `err` throw on every line, the code is the same as
      when they do not, and `out` has been called for every line. When reading `io.args` or `io.env` throws, the result is 1 with
      `unexpected error` and nothing on `out`, and the text of the exception is in no line. After every command that opened the
      store, the process has no open file at the store's path.
- [ ] CK12 The examples K1 to K12 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

### Entry file (T094)

Tests start `main.ts` as a child process from an unrelated working directory, with `--disable-sigusr1` unless stated, and with
temporary directories, keys made by the test and synthetic values. They compare the whole of stdout and stderr. The command contacts
nothing, so they can start the repository's own `main.ts`, also with a store. "A copy" is the program files in a temporary directory
with a link to the installed packages; "a stand-in" is a copy whose module index file is replaced by one of the test. CK2 to CK12
still hold.

- [ ] CE1 (amends CK1) `src/check-command/main.ts` exists, exports nothing and is imported by no file. It imports only what §Imports
      and disk names for it. Every other file of the module still meets CK1, and `index.ts` exports no new name. The test-writer
      changes the approved import tests of CK1 only so that they leave out `main.ts`. `package.json` has the script `finance:check`
      with exactly `node --disable-sigusr1 src/check-command/main.ts`, no other changed script and no new dependency.
- [ ] CE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the command
      gives 1, an empty stdout and on stderr only `finance check: start Node.js with --disable-sigusr1`. This also holds with a wrong
      argument, without `FINANCE_CONFIG`, with `NODE_DEBUG=http`, and in a directory that holds no file of the app but `main.ts`.
- [ ] CE3 With the flag and with `NODE_DEBUG` set to `http`, `tls`, `undici` or an empty text, the command gives 1, an empty stdout
      and on stderr only `finance check: unset NODE_DEBUG`. This also holds with a wrong argument, without `FINANCE_CONFIG`, and in a
      directory that holds no file of the app but `main.ts`. With `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, K1 gives its result.
- [ ] CE4 The repository's own `main.ts` gives the stdout, stderr and exit code of K1, K2, K9, K10 and K12 (stderr with its prefix).
      An unset `FINANCE_CONFIG` gives 1 with its message of §Messages, and so does a secrets directory inside the repository.
- [ ] CE5 With `--show-amounts` and with stdout as a pipe, a regular file and `/dev/null`, the repository's own `main.ts` gives K4:
      exit code 1, nothing on stdout and only the terminal message on stderr. When the store path names no file, none has been made.
- [ ] CE6 In a copy whose index file sets `process.stdout.isTTY` to `true` while it is loaded and then gives the real
      `runCheckCommand`, K3 gives its lines and exit code 2. With a stand-in that sets it to `true`, `stdoutIsTerminal` is `true`; with
      `false`, `1`, `"true"` and without setting it, `stdoutIsTerminal` is `false`.
- [ ] CE7 While a stand-in that has written a line waits for a timer of 60 s, each of SIGINT, SIGTERM and SIGHUP, sent once, ends the
      process by that signal within 5 s, and stderr is empty. The same holds while the stand-in is in a synchronous loop.
- [ ] CE8 The repository's own `main.ts` is ended with SIGTERM at 10 or more moments, spread over the time that a whole command takes.
      With no store file at the start, the next command gives K11 each time. With the store of K1, the next command gives K1 each
      time, and the rows of the store have not changed.
- [ ] CE9 While a stand-in waits, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the process listens on no port, and
      it goes on and ends by itself with the result of the stand-in. The same check on a small test program that runs without the
      flag does see an inspector, so the test can fail. Both use a free inspector port.
- [ ] CE10 When the reading ends of stdout and stderr are closed before the first line, K1 still gives 0, K2 gives 2 and K10 gives 1.
- [ ] CE11 In a copy without the link to the packages, and in one without `src/reconcile`, the command gives 1, an empty stdout and on
      stderr only `finance check: unexpected error`, with no path.
- [ ] CE12 A stand-in gets exactly the fields of `CheckCommandIo`: `args` are the arguments given, `env` has a variable set by the
      test, and `repoDir` is the directory of the copy. Its results 0, 1 and 2 each become the exit code. When it writes 1 MiB of
      lines to `out` and to `err` just before its result, every line arrives, also with a slow reader. The examples K13 to K17 pass
      as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

### Transfers (T095)

Tests as in §Check command (T090), with synthetic records in the store. CK3 to CK12 and CE1 to CE12 still hold, CK9 and CK10 as
amended by CT10 and CT9, with the line of the transfers after the lines of the accounts. "With the section" means that the config has `reconcile`.

- [ ] CT1 (amends CK1) `src/check-command` imports from `src/reconcile` only `checkBalances`, `findTransfers` and types. `index.ts`
      exports no new name, `CheckCommandIo` has the same fields, and every other import rule of CK1 and CE1 still holds.
- [ ] CT2 (amends CK2) The usage line is `finance check: usage: [--show-amounts] [--show-transfers]`. Besides the `args` of CK2, each
      of these gives 1, that line and nothing on `out`: `["--show-transfer"]`, `["--show-transfers=1"]`,
      `["--show-transfers", "--show-transfers"]`, `["--show-transfers", "x"]`,
      `["--show-amounts", "--show-transfers", "--show-amounts"]` and `["--show-transfers", <marker>]`, with the marker in no line. The
      result is the same with `stdoutIsTerminal` false and with `FINANCE_CONFIG` unset.
- [ ] CT3 With `stdoutIsTerminal` false, `["--show-transfers"]` gives 1, only the terminal message with `--show-transfers`, and
      nothing on `out`. With both options the message names the first one in `args`, in both orders. This also holds with
      `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` unset. With a valid config and secrets, no store file has been made.
- [ ] CT4 With no account in the config, the command prints exactly `no account is configured` and gives 0, with
      `--show-transfers` and with both options in a terminal, also with `FINANCE_SECRETS_DIR` unset. No store file is made.
- [ ] CT5 `transferLines` without `showTransfers` gives exactly the one line of §Output for `matched` with different numbers of pairs
      and groups, 0 of each included, for `not-configured`, and for `error` with each code. With `showTransfers` it gives the same
      line first. For `not-configured`, `error` and `matched` with two empty lists nothing follows.
- [ ] CT6 With `showTransfers`, the lines of two pairs and of two groups, one with three and one with four records, follow as in
      §Output: pairs first, each list in the order of the result, and the groups counted from 1. The amounts 5, 123456 and
      `Number.MAX_SAFE_INTEGER` øre of a pair give `0.05`, `1234.56` and `90071992547409.91`, never with a sign. A record in a group
      with −12000 øre gives `-120.00`.
- [ ] CT7 A command prints the line of the transfers once, after the lines of all accounts and their gaps, for the result that
      `findTransfers` gives for the stored data: with the section, without it, and with an account whose records cannot be read
      (`storage` and `stored-invalid`). `stdoutIsTerminal` true and false give the same lines when there is no option.
- [ ] CT8 For the same stored data with a gap, a pair and an ambiguous group, all combinations of the two options in a terminal, both
      orders included, give the same exit code. `--show-amounts` changes only the lines of the accounts and adds those of the gaps.
      `--show-transfers` only adds the lines of the pairs and groups at the end.
- [ ] CT9 (amends CK10) The code is 2 when the transfers are `error`, also when no account is `mismatch` or `error`, with and
      without the options. `not-configured`, `matched` with pairs, and `matched` with ambiguous groups leave the code as the accounts give it, 0
      and 2.
- [ ] CT10 (amends CK9) With distinctive markers in the ids, descriptions, source fields and `rawRef`s of the records in a pair, in a group and
      without a partner, and in the nicknames, no line holds a marker, with every combination of the options. The booking dates and
      amounts are different from every day and difference of the balance check, with at least five digits in øre. Without
      `--show-transfers`, no line on `out` holds a booking date or an amount of a record, in øre or in kroner. With it, no line holds
      those of a record that is in no pair and no group.
- [ ] CT11 With `--show-transfers` and with stdout as a pipe, a regular file and `/dev/null`, the repository's own `main.ts` gives K22:
      exit code 1, nothing on stdout and only the terminal message on stderr; when the store path names no file, none has been made.
      In a copy that sets `isTTY` as in CE6, K20 gives its lines and exit code. The examples K18 to K25 pass as tests, and every
      fixture carries `"_synthetic": true` where it has a place for it.

**Approved tests that this part changes.** The test-writer changes them only as listed. Everything else in them stays:

| File | Change |
|---|---|
| `src/check-command/check-command.exports.test.ts` | the values used from `src/reconcile`, with the title of that test (CT1) |
| `tests/helpers/check-command.ts` | the text of the usage message; the forms of lines on stdout and stderr; the checks after each command and the functions that read lines, so that they know the lines of the transfers and their `error` with exit code 2 |
| `src/check-command/run.refusals.test.ts` | `["--show-transfers"]` leaves the list of CK2; one line more in the numbers of lines of a complete command |
| `src/check-command/run.results.test.ts` | the line `transfers: not-configured` at the end of the lines of a complete command; one more in the numbers of lines |
| `src/check-command/run.properties.test.ts` | only what the lines of the transfers need, and the invariants below |
| `fixtures/check-command/examples.json` | the same last line in K1 to K3, K5 to K8 and K11; the usage message in K10; its comment |
| `fixtures/check-command/entry-examples.json` | the same last line in K16; its comment |

When K18 to K25 are put in `fixtures/check-command/examples.json`, two more files change, only to read them:
`src/check-command/run.examples.test.ts`, with its check that the fixture holds exactly K1 to K12, and `tests/helpers/check-entry.ts`.
They do not go in `entry-examples.json`: `src/check-command/entry.start.test.ts` checks that it holds exactly K13 to K17, and that
check stays. New tests can be added to the module's test files; that changes no approved test.

Not a test: every step of §Check by hand is done by the user of the app before first use. A real terminal is part of it (H2, H6).

## Invariants

Property tests with generated configs, with and without the section `reconcile`, and stored data, with every combination of
`--show-amounts` and `--show-transfers`:

- `runCheckCommand` resolves with 0, 1 or 2 and never rejects.
- With code 1 nothing is written on `out`. With code 0 or 2 nothing is written on `err`.
- With code 0 or 2 every configured account has exactly one line that is not the line of a gap, in config order, and after all of
  them comes exactly one line that starts with `transfers: ` and has a form of §Output for the transfers (or there is only the line
  `no account is configured`).
- The code is 2 exactly when a line of an account says `mismatch` or `error`, or the line of the transfers says `error`.
- An account of which nothing could be compared is never shown as `equal`.
- The output without `--show-amounts` is the output with it, without the lines of the gaps and without everything from `, from ` on
  in the lines of the accounts.
- The output without `--show-transfers` is the output with it, without the lines after that of the transfers.
- With `--show-transfers`, the numbers of pairs and of different groups that are shown are those in the line of the transfers.
- Reading each `<amount>` back with `parseMoney` gives the øre of the result, and the lines of the transfers read back are the result
  of `findTransfers` without the record ids.
- The rows of the store are the same before and after a command.
- The same stored data and config give the same output.

Of the entry file (T094; CE2, CE3, CE5 and CE6 test these, no property test is needed):

- Without `--disable-sigusr1` in `process.execArgv`, or with `NODE_DEBUG` set, nothing of the app but `main.ts` is loaded and no
  file of the instance is read.
- When `process.stdout.isTTY` is not exactly `true`, no amount and no day of a result or a record is printed (also CT11).

Money is integer øre; no floating point for money. No rate, limit or tax literal in code.

## Synthetic examples

Every file and fixture carries `"_synthetic": true` where it has a place for it. All values are invented. Setup, unless stated:

- Config: `bank-a` without a profile, with the account `acc-001`; `bank-b` with the accounts `acc-003` and `acc-004`, and a profile
  with `balance_type` `"ITBD"` and `balance_check` `{ "includes_pending": false, "sign": "owed_negative" }`. The accounts are in the
  order `acc-001`, `acc-003`, `acc-004`. `alerts.balance_mismatch_tolerance_ore` is 0, and no account has `balance_check_from`.
- "as B3" means that the store holds the balances, the records and the imported day of example B3 of `src/reconcile/SPEC.md`
  §Synthetic examples for that account.
- The first line on stdout is always `acc-001: unknown, not-configured`. The table leaves it out where another line is shown.
- For K1 to K17 the config has no section `reconcile`. So the last line on stdout is always `transfers: not-configured` when a line of
  an account is shown, and the table leaves it out.
- `stdoutIsTerminal` is true. Lines on stderr are shown without `finance check: `.

| # | Situation | stdout | stderr | Exit |
|---|---|---|---|---|
| K1 all explained | `acc-003` as B1, `acc-004` as B4 | `acc-003: equal, compared 2, newer not compared 0, gaps 0`; `acc-004: equal, compared 3, newer not compared 0, gaps 0` | nothing | 0 |
| K2 a record is missing | `acc-003` as B3, `acc-004` as B2 | `acc-003: mismatch, compared 3, newer not compared 0, gaps 1`; `acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1` | nothing | 2 |
| K3 K2 with amounts | K2 with `--show-amounts` | `acc-003: mismatch, compared 3, newer not compared 0, gaps 1, from 2026-03-01 to 2026-03-03, difference -120.00 kr`; `acc-003: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, confirmed`; `acc-004: unconfirmed, compared 2, newer not compared 0, gaps 1, from 2026-03-01 to 2026-03-02, difference -120.00 kr`; `acc-004: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, not confirmed` | nothing | 2 |
| K4 no terminal | K3 with `stdoutIsTerminal` false | nothing, also not for `acc-001` | `--show-amounts needs a terminal as standard output` | 1 |
| K5 not confirmed, no data | `acc-003` as B2, nothing stored for `acc-004` | `acc-003: unconfirmed, compared 2, newer not compared 0, gaps 1`; `acc-004: unknown, too-few-balances` | nothing | 0 |
| K6 newer balance, two gaps | `acc-003` as B12, `acc-004` as B6, with `--show-amounts` | `acc-003: equal, compared 2, newer not compared 1, gaps 0, from 2026-03-01 to 2026-03-02, difference 0.00 kr`; `acc-004: mismatch, compared 5, newer not compared 0, gaps 2, from 2026-03-01 to 2026-03-05, difference -150.00 kr`; `acc-004: gap from 2026-03-01 to 2026-03-02, difference -120.00 kr, confirmed`; `acc-004: gap from 2026-03-03 to 2026-03-04, difference -30.00 kr, confirmed` | nothing | 2 |
| K7 pending in the balance | K2 with `includes_pending` true | `acc-003: unknown, balance-includes-pending`; `acc-004: unknown, balance-includes-pending` | nothing | 0 |
| K8 wrong stored data | `acc-003` as B1, but the `rawRef` of its record of 03-02 is `raw:acc-004:2`; `acc-004` as B1 | `acc-003: error, stored-invalid`; `acc-004: equal, compared 2, newer not compared 0, gaps 0` | nothing | 2 |
| K9 no account | `accounts` is `[]` | only `no account is configured` | nothing | 0 |
| K10 unknown argument | `--show-amount` | nothing, also not for `acc-001` | `usage: [--show-amounts] [--show-transfers]` | 1 |
| K11 no store file | the store path names a file that does not exist | `acc-003: unknown, too-few-balances`; `acc-004: unknown, too-few-balances` | nothing; an empty store has been made | 0 |
| K12 wrong key | K1 with another store key of 32 bytes | nothing, also not for `acc-001` | `store: wrong-key` | 1 |

Entry file (T094), started as a process with the setup of K2; stderr is shown without its prefix:

| # | Start | stdout | stderr | Exit |
|---|---|---|---|---|
| K13 no flag | `node src/check-command/main.ts` | nothing | `start Node.js with --disable-sigusr1` | 1 |
| K14 Node.js would print | with the flag and `NODE_DEBUG=http` | nothing | `unset NODE_DEBUG` | 1 |
| K15 both | without the flag, with `NODE_DEBUG=http` | nothing | as K13, and no other line | 1 |
| K16 to a pipe | with the flag | the lines of K2 | nothing | 2 |
| K17 amounts to a pipe | with the flag and `--show-amounts` | nothing | as K4 | 1 |

Transfers (T095). The setup is the same, but the config has `reconcile` `{ "transfer_match_days": 3 }` unless stated. A record is
`(booking date, amount in øre)`, with dates as month-day of 2026; all are booked and have the number 1 in their `rawRef`. "The records
of K19" are, without any stored balance: `acc-001` (03-10, 20000); `acc-003` (03-02, −50000) and (03-10, −20000); `acc-004`
(03-03, 50000) and (03-10, 20000). Here the table shows all lines, `acc-001` included; "the lines of K1" are those of its three
accounts.

| # | Situation | stdout | stderr | Exit |
|---|---|---|---|---|
| K18 no transfer | K1 | the lines of K1; `transfers: matched, pairs 0, ambiguous groups 0` | nothing | 0 |
| K19 a pair and a group | the records of K19 | `acc-001: unknown, not-configured`; `acc-003: unknown, too-few-balances`; `acc-004: unknown, too-few-balances`; `transfers: matched, pairs 1, ambiguous groups 1` | nothing | 0 |
| K20 K19 with the transfers | K19 with `--show-transfers` | the lines of K19; `transfer from acc-003 on 2026-03-02 to acc-004 on 2026-03-03, 500.00 kr`; `ambiguous group 1: acc-001 on 2026-03-10, 200.00 kr`; `ambiguous group 1: acc-003 on 2026-03-10, -200.00 kr`; `ambiguous group 1: acc-004 on 2026-03-10, 200.00 kr` | nothing | 0 |
| K21 both options | K2 and two more records, `acc-003` (03-01, −50000) and `acc-004` (02-28, 50000), with `["--show-transfers", "--show-amounts"]` | the lines of K3 (`acc-001` first); `transfers: matched, pairs 1, ambiguous groups 0`; `transfer from acc-003 on 2026-03-01 to acc-004 on 2026-02-28, 500.00 kr` | nothing | 2 |
| K22 no terminal | K20 with `stdoutIsTerminal` false | nothing | `--show-transfers needs a terminal as standard output` | 1 |
| K23 both, no terminal | K21 with `stdoutIsTerminal` false | nothing | as K22 | 1 |
| K24 records that cannot be read | K1, and `acc-001` has a stored document that is not a record | the lines of K1; `transfers: error, acc-001, stored-invalid` | nothing | 2 |
| K25 no section | K1 without `reconcile`, with `--show-transfers` | the lines of K1; `transfers: not-configured` | nothing | 0 |

## Config options

No new config option and no fact. The command reads these existing fields (`src/config/SPEC.md`); all values are synthetic:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `accounts[]` | list | required | one line per account, in this order | see `config/example.json` |
| `store.path_ref`, `store.key_ref` | secret references | required | the store | `"secret:store-path"` |

`checkBalances` reads the settings of the balance check itself, and `findTransfers` the optional section `reconcile`
(`src/reconcile/SPEC.md` §Config options). The two environment variables are `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. The two
arguments:

| Name | Default | Description |
|---|---|---|
| `--show-amounts` | absent: no amounts and no days in the lines of the accounts | also prints the days and the differences; only when stdout is a terminal |
| `--show-transfers` | absent: only the numbers of pairs and groups | also prints each pair and each ambiguous group; only when stdout is a terminal |

The store's busy timeout and `maxScenarioBytes` are technical constants that the plan chooses, as in the other commands.

## Out of scope

The three parts of the command (§Purpose) have their own tasks: T093, T094 and T095. No part is left for a later task.

Not part of the command:

- Any change to the rules or the results of the balance check or the matching, and correcting a record, a balance or an entry in
  Actual.
- Creating or linking transfers in Actual, storing pairs, and letting the user of the app confirm, reject or settle one.
- Naming records without a partner, and a shorter list of transfers, for example of one account, of a period or up to a number.
- Comparing Actual's balance with the bank's balance: the push command, with a spec of its own.
- Alerts (`src/alerts/SPEC.md` §What runs the alerts): their own command calls `checkBalances` itself, not this command.
- Checking one account only, a period, and output in another format such as JSON.
- Opening the store without creating or migrating its file: that needs a change to `src/store`.
- Remembering earlier results: each command computes them again.
- Service, timer or other installation files, and a schedule inside the app.
- Checking for `--inspect` and similar options, for `NODE_DEBUG_NATIVE`, for options that write memory or a report to a file, or for
  the content of `NODE_OPTIONS` (§Starting the command states the requirements).
- One shared file for the start check, the resolve hook and the outputs of the entry files.

## Open questions

- What `NODE_DEBUG` prints for each value, and whether it can hold stored data, was not tried [?]. It does not matter for the app: the
  command refuses every value.
- That SIGINT, SIGTERM and SIGHUP also end the process during synchronous work, and that `isTTY` has no value for a pipe, a file and
  `/dev/null`, was not tried in the spec phase [L]. CE5 and CE7 test it.
- No automated test uses a real terminal: the repository has no helper that makes one, and a tool of the operating system for it is
  not known to be there in every test environment [U]. CE6 sets the value that a terminal gives, and H2 uses a real one.
- Ending the command by a signal through `pnpm` can give another exit code than starting it with `node` [L]. The command by hand needs
  no exit code then.

- With a wrong store path in the secret, the command makes an empty store there, and every account is `unknown` with exit code 0. The
  lines show it, but the exit code does not [U]. The import command and the push command create a store in the same way.
- An account that stays `unknown` for a long time never changes the exit code and gives no alert (`src/alerts/SPEC.md`
  §Balance that does not match) [U]. Only its line shows it.
- A terminal can keep what it shows, for example in its scroll-back or in a recording. The two options cannot prevent that; the check
  for a terminal only keeps amounts out of files and pipes [U].
- `--show-transfers` prints every pair that the stored records give, so the list grows with the store [L]. Whether a limit to a period
  is needed shows in use [U]; it would be a new task.
- How often a pair that is shown is no real transfer is unknown [?] (`src/reconcile/SPEC.md` §Open questions). The command only shows
  it.
- That a read works while another connection has begun to write follows from how SQLite locks its file with the default journal
  mode [L]. CK6 tests it.
