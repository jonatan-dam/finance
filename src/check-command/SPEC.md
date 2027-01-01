# Check command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The composition root of one balance check. The user of the app or an outside scheduler starts it. It reads the instance config
and the two store secrets, opens the store, calls `checkBalances` (`src/reconcile/SPEC.md` §Balance check) and `findTransfers`
(§Transfer matching there), prints one line per configured account and one for the transfers, by default without amounts and dates,
and gives an exit code. It also reads the public facts and tax rules in `data/`, calls `taxCardGap` (`src/tax/SPEC.md` §Tax-card gap)
and prints one line for the tax card. When asked, it also calls `storedImportProgress` (`src/ingest/SPEC.md` §Import progress) and prints
how far the import of each account has come. How balances are compared, transfers are matched, the gap is computed and a stored import
state is read is the work of these four functions; this module repeats none of it.

The command comes in parts, each tested and merged on its own:

1. `runCheckCommand`, with everything from the process injected (§Check command). T090 specifies it, T093 builds it.
2. The entry file `main.ts`, the `package.json` script, how to start the command and the check by hand (§Entry file). T094
   specifies and builds them.
3. The line of the transfers and `--show-transfers` (§Output, CT1 to CT11). T095 specifies and builds them.
4. The line of the tax card (§Output, CG1 to CG12). T102 specifies and builds it.
5. The lines of the imports and `--show-imports` (§Output, CP1 to CP12). T107 specifies and builds them.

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
  /** Absolute path of the repository's `data` directory, with the facts and the tax files. Only read. */
  readonly dataDir: string;
  /** Whether stdout is a terminal. Amounts, single transfers and days of an import are printed only when it is. */
  readonly stdoutIsTerminal: boolean;
  /** Writes one line to stdout: the result of an account, of an import, of the transfers or of the tax card. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals. */
  readonly err: (line: string) => void;
};

/** Checks the stored balances, finds the transfers and computes the tax-card gap; resolves with the exit code. Never rejects. */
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

/** The result of `taxCardGap`, or that `data/` could not be loaded. */
export type TaxCardCheck = TaxCardGap | { readonly kind: "error"; readonly code: "data-not-loaded" };

/** The one line of the tax card (§Output). Pure. */
export function taxCardLine(check: TaxCardCheck, showAmounts: boolean): string;

/** How far the import of one account has come, or why that could not be read. */
export type AccountImportCheck = {
  readonly accountId: string;
  readonly result: StoredImportProgress | { readonly kind: "error"; readonly code: "storage" | "stored-invalid" };
};

/** The one line of the import of an account (§Output); only for `--show-imports`. Pure. */
export function importLine(check: AccountImportCheck): string;
```

Internal too, in `src/check-command/import-progress.ts` (T107), because `io` cannot make the store reject a call:

```ts
/** Calls `storedImportProgress` once for this account (§Failures). Only reads the store. Never rejects. */
export function checkImport(imports: ImportRepository, accountId: string): Promise<AccountImportCheck>;
```

#### Order of a command

A failure in steps 1 to 3, 5 or 6 is a refusal: exit code 1 and its message (§Messages). The first one is reported, and nothing
has been written on `out`.

1. **Arguments.** The only arguments are the three options `--show-amounts`, `--show-transfers` and `--show-imports`, each at most
   once, alone or together, in any order. Anything else, a repeated option included, is refused without being repeated in the
   message, because it could be a pasted secret.
2. **Terminal.** With at least one option, `stdoutIsTerminal` must be true, so that amounts and days do not end up in a log file or
   in a mail of the scheduler. The message names the option; with more than one, the one that comes first in `args`. Nothing of the
   config, the secrets or the store has been read yet. Without an option, `stdoutIsTerminal` has no effect.
3. **Config**: `configPathFromEnv(env)`, then `loadConfig`.
4. **No account.** When no account is configured, the command prints `no account is configured` and then the line of the tax card
   (step 8), because the tax card does not depend on an account. It reads no secret and opens no store, and there is no line of the
   transfers or, with `--show-imports`, of an import. The code is 0, or 2 when the tax card is `error`.
5. **Secrets**: `openSecrets(env, repoDir)`, then `store.path_ref` as a path and `store.key_ref` as a key of 32 bytes.
6. **Store**: `openStore`. The key is overwritten with zeros once `openStore` has returned. From here on the store is closed
   before the command resolves, whatever happens.
7. **Check**: `checkBalances(store.imports, config)`, called once. When it is done, `findTransfers(store.imports, config)`, also
   called once, whatever the first one gave and with or without an option. After that, only with `--show-imports`,
   `storedImportProgress(store.imports, <account>)`, once for each configured account, one after the other in config order, whatever
   the calls before gave.
8. **Tax card**: `loadData(dataDir)` of `src/facts`, called once. When it succeeds, `taxCardGap` is called once with its result and the
   config's `tax`. When it fails, the tax card is `error, data-not-loaded`. That is no refusal: all other lines are still printed. The
   store can be closed before this step.
9. **Lines** of every account, in config order, then, only with `--show-imports`, those of the imports, also in config order, then
   those of the transfers, then that of the tax card (§Output), then the exit code (§Exit codes). All lines are made before the first one is written.

`data/` is not looked at before every refusal is ruled out, so a refusal has the same message with a broken `data/`. The files hold
only public facts. The command does not write to them, sends no request and contacts no bank and no Actual server.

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
account or the import of an account, or `error, <account>, storage` for the transfers.

The calls of step 7 read one after the other. An import that commits in between can add records that only the transfers see, and can
move on the imported day after the balances were compared. That does no harm: the lines of the accounts say nothing about single
records, and the next command sees everything. The progress of one account comes from one read, so it is never a mix of two states.

#### Stop signal

The function takes no stop signal. It only reads, sends nothing and leaves nothing half done, so a process that is ended in the
middle loses only its output. A new or older store file is created or migrated in transactions of SQLite, so ending the process
there leaves a file that the next command can open [L]. So the entry file handles no signal (§Entry file).

#### Output

Every line of `out` and `err` is one of the forms below. `<account>` is an id from the config, `<n>` is a decimal integer, and
`<reason>` and `<code>` are values of the types in `src/reconcile`, or for the imports and the tax card those of §Imports and §Tax card
below. Nothing else is printed: no balance, description, record id, `rawRef`, nickname, bank, secret or path, of a record only what
`--show-transfers` adds, of a stored import state only what `--show-imports` adds, and of the config's `tax` only what `--show-amounts`
adds. The one path of the machine is that of the config file, in the lines of
`formatConfigIssues`.

On `out`, for each configured account, by the `kind` of its result:

| `kind` | Line |
|---|---|
| `equal`, `mismatch`, `unconfirmed` | `<account>: <kind>, compared <n>, newer not compared <n>, gaps <n>` |
| `unknown` | `<account>: unknown, <reason>` |
| `error` | `<account>: error, <code>` |

The numbers are `compared`, `newerNotCompared` and the length of `gaps`. When no account is configured, the only lines are
`no account is configured` and, after it, that of the tax card.

With `--show-amounts`, more is printed for `equal`, `mismatch` and `unconfirmed`:

- The line of the account goes on with `, from <day> to <day>, difference <amount> kr`: the result's `from`, `to` and
  `difference`.
- Right after it comes one line for each gap, in the order of `gaps` (oldest first):
  `<account>: gap from <day> to <day>, difference <amount> kr, <state>`. `<state>` is `confirmed` or `not confirmed`.

`<day>` is the `YYYY-MM-DD` of the result. `<amount>` is `toDecimalString` of `src/core`: kroner with two decimals, a point and
no separators, with `-` when it is negative and no sign otherwise. It is made from the integer øre as text, never through
floating point. A positive difference means that the bank's balance is higher than the records explain
(`src/reconcile/SPEC.md` §Balance check). `unknown` and `error` have the same line with and without the option.

<a id="imports"></a>

**Imports** (T107). Only with `--show-imports`, and after the lines of all accounts and their gaps, comes one line for each configured
account, in config order, by the `kind` of what `storedImportProgress` gives, or for its error:

| `kind` | Line |
|---|---|
| `imported` | `import of <account>: transactions up to <day>`, with the day `to` |
| `never-imported` | `import of <account>: never imported, last tried on <day>`, with the day `lastTried` |
| `never-tried` | `import of <account>: never tried` |
| `error` | `import of <account>: error, <code>`, with `storage` or `stored-invalid` (§Failures) |

- `<day>` is the stored `YYYY-MM-DD`, as it is. More transactions of the day `to` can still come (`src/ingest/SPEC.md` §Imported day).
- `never imported` means that no complete answer was imported yet. Records of an answer that was not complete can be stored (T182,
  `src/ingest/SPEC.md` § Incomplete answer).
- The line is the same for both values of `triedOnOtherDay`. Nothing else of the stored state is known here: no number of attempts, time
  of day, pause, consent or raw response.
- Every configured account has the line, also one without balance check settings. An account for which no fetch was ever
  tried, for example because its bank has a problem or no consent, is `never tried`. This command does not know why; the import command
  names such an account in every run (`src/import-command/SPEC.md` §Output). If a state is stored for it all the same, that is what the
  line says. Since T186 the import command has a route for every configured bank.
- The command shows the import and does not judge it. It reads no consent, no clock and not `alerts.import_max_age_days`, so the line of a
  day long ago or far ahead has the same form as any other. Judging it is the work of the alert (`src/alerts/SPEC.md` §Import that
  fails or stops).

<a id="transfers"></a>

**Transfers** (T095). After the lines of all accounts, and of the imports if they are shown, comes one line for the result of
`findTransfers`, by its `kind`. It is the same with and without the options and has no amount and no day:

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

The three options do not depend on each other: `--show-amounts` changes only the lines of the accounts and that of the tax card,
`--show-transfers` only adds lines between that of the transfers and that of the tax card, and `--show-imports` only adds its lines
directly before that of the transfers. A pair means "these two look like one
transfer", not a proof (`src/reconcile/SPEC.md` §Transfer matching).

<a id="tax-card"></a>

**Tax card** (T102). The last line on `out` is always that of the tax card, one line by the `kind` of its result:

| `kind` | Line | With `--show-amounts` |
|---|---|---|
| `gap`, `gap` above 0 | `tax card: gap computed` | that, then `<amounts>, too much is withheld` |
| `gap`, `gap` below 0 | `tax card: gap computed` | that, then `<amounts>, too little is withheld` |
| `gap`, `gap` 0 | `tax card: gap computed` | that, then `<amounts>` |
| `unknown`, reason `unknown-value` | `tax card: unknown, unknown-value` | that, then `, <source>` |
| `unknown`, any other reason | `tax card: unknown, <reason>` | the same line |
| `error` | `tax card: error, data-not-loaded` | the same line |

`<amounts>` is `, income year <year>, interest on the card <amount> kr, expected interest <amount> kr, gap <amount> kr in yearly tax`,
with the result's `year`, `cardInterest`, `expectedInterest` and `gap`. `<amount>` is as above, so only a gap below 0 has a sign.
`<reason>` is the `kind` of the result's `reason`, and `<source>` its `source`: a fact id, or a place in a tax file such as
`data/tax/2030.json#ordinary_income.rate`. That is a fixed name and never a path of the machine.

- Without the option the line is the same for every gap, 0 included, so it tells no size and no direction. `computed` is there because
  the gap can be 0.
- The source of an unknown value is shown only with the option, because it names the income year and which of the two zone rates applies.
- The command shows the gap and does not judge it: it does not read `alerts.tax_card_gap_ore`. The gap is an estimate
  (`src/tax/SPEC.md` §How the gap is computed).
- `data-not-loaded` does not say what is wrong. `pnpm facts:due` loads the same files and names each problem.

#### Messages

On `err`, each line starts with `finance check: `. A message of several lines is one call of `err` per line. Nothing but these
messages is written on `err`.

| Cause | Rest of the line |
|---|---|
| Arguments | `usage: [--show-amounts] [--show-transfers] [--show-imports]` |
| Terminal | `<option> needs a terminal as standard output`, with `--show-amounts`, `--show-transfers` or `--show-imports` (step 2) |
| Config | the lines of `formatConfigIssues` |
| Secrets | the text of `formatSecretError` |
| Store | `store: <kind>`, with the kind of `StoreOpenError` |
| Exception | `unexpected error` |

#### Exit codes

- **0**: every account is `equal`, `unconfirmed` or `unknown`, the transfers are `matched` or `not-configured`, the tax card is
  `gap` or `unknown`, and with `--show-imports` no import is `error`. Without a configured account only the tax card counts.
- **1**: refused (§Order of a command), or ended by an exception. No line was written on `out`.
- **2**: at least one account is `mismatch` or `error`, or the transfers or the tax card are `error`, also when every account is
  `equal`; or, with `--show-imports`, at least one import is `error`.

A gap of any size and an `unknown` tax card do not change the code, as in `src/alerts/SPEC.md` §Tax-card gap: judging the gap is the
work of the alert. For the same reason `never tried`, `never imported` and any imported day do not change it. The counts never change the
code, and neither do `--show-amounts` and `--show-transfers`. `--show-imports` can make a 0 a 2, but only when an import is `error` and
nothing else needs attention: only with it is the state of every account read, and a line that says `error` always goes with code 2.
Without it, the stored state counts only as far as the balance check reads it. So 0 does not mean that every balance is right: an account of which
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
- When the import state of an account cannot be read, the line of its import is an error, and those of the other accounts stay as they
  are. The code is `stored-invalid` when `storedImportProgress` says so, and `storage` for any other error, a call that throws and one that
  rejects. The balance check reads the same state, so an account that is checked can say `error` in both of its lines.
- When a file of `data/` is missing or not valid, the tax card is `error, data-not-loaded`, also when the config has no interest amounts.
  The other lines stay as they are. Neither the issues of `loadData` nor a path is printed.

#### Input from outside

| Input | Missing, malformed or too large |
|---|---|
| Arguments | refused (step 1) |
| Config, secrets, store file | refused (§Messages); the limits are those of `src/config`, `src/secret-refs` and `src/store`. A missing store file is created (§Effect on the store) |
| Stored balances, state and records | `error` for that account, for the transfers, or with `--show-imports` for the import of that account. Nothing saved for an account is no error: `never tried`. Nothing is skipped or repaired. Their number has no limit here, as in `src/reconcile` |
| Files of `data/` | `error` for the tax card; the checks are those of `src/facts`. They are files of the repository, so their size has no limit here |

#### Imports and disk

`src/check-command` imports only the index files of `src/core`, `src/config`, `src/secret-refs`, `src/store`, `src/ingest`,
`src/reconcile`, `src/facts` and `src/tax`. From `src/ingest` it uses only `storedImportProgress` and types (T107), from `src/reconcile`
only `checkBalances`, `findTransfers` and types, from `src/facts` only `loadData` and types, and from `src/tax` only `taxCardGap` and
types. It imports no package and no `node:` built-in, adds no dependency and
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
   | `dataDir` | the directory `data` in `repoDir` |
   | `stdoutIsTerminal` | `process.stdout.isTTY === true`, read in this step |
   | `out`, `err` | one line plus a line feed to stdout and stderr |

5. **End** with its result as the exit code. Steps 1 and 3 end in the same way. As in the push command, the process ends when
   nothing is left to do, so all output is written. It needs no `process.exit`: the store is closed, and the command has no
   connection, no timer and no open input that could keep the process alive.

**Terminal.** Only the value `true` counts. A pipe, a file, `/dev/null` and a closed stdout have no such value [L], and anything
unexpected counts as no terminal. So a doubt never prints amounts or days. Only stdout matters, because these are never written to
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
- A scheduler gives no arguments. The three options are for use by hand, and a scheduler that gives the command a terminal would get the
  amounts and days in its log.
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

For H8, the test config has invented amounts in `tax.card_interest_ore` and `tax.expected_interest_ore`, with the expected one higher,
and an `income_year` whose tax file is adopted.

For H9, the test config also has an account at a bank with the adapter `sb1`, as `acc-001` in §Synthetic examples, and
no access is stored for that bank (T185). If it has none, the result says that this part was not seen.

The result of each step (`ok`, or a generic description of the problem) and the date go in the table of the task file of T094 for H1
to H5, of T095 for H6 and H7, of T102 for H8, and of T107 for H9 and H10: never an amount, date of a balance or a record, account, path or real value. Lines that `pnpm`
itself adds do not count in any step.

| # | Step | Expected |
|---|---|---|
| H1 | `pnpm finance:check` in a terminal | one line for each configured account, in the order of the config, then the line of the transfers and that of the tax card, all without an amount or a day |
| H2 | `pnpm finance:check --show-amounts` in a terminal | the lines of H1; an account that was compared also has its days and its difference, and its gaps follow. The line of the tax card can say more (H8) |
| H3 | `node --disable-sigusr1 src/check-command/main.ts --show-amounts`, once with stdout to a file and once through a pipe to `cat` | both times only `finance check: --show-amounts needs a terminal as standard output`; the file is empty |
| H4 | The scheduler starts the command as §Starting the command says | the scheduler reports 0, or 2 when a line of H1 says `mismatch` or `error`; its log has the lines of H1 |
| H5 | Read the output of H1, H3 and H4, also in the scheduler's log | no amount, day, balance, description, nickname or path |
| H6 | `pnpm finance:check --show-transfers` in a terminal | the lines of H1, and after that of the transfers as many pairs and ambiguous groups as it says; each has its accounts, booking dates and amounts, and no description or record id |
| H7 | H3 with `--show-transfers` | both times only `finance check: --show-transfers needs a terminal as standard output`; the file is empty |
| H8 | `pnpm finance:check` and `pnpm finance:check --show-amounts` in a terminal | the last line is `tax card: gap computed`; with the option it goes on with the year, the two amounts as typed in, a gap without a sign, and `too much is withheld` |
| H9 | `pnpm finance:check --show-imports` in a terminal, on the day of an import | the lines of H1, and directly before that of the transfers one line for each configured account, in the order of the config: `transactions up to` that day for each account that the import command imported, and `never tried` for the account at the bank with the adapter `sb1`, for which nothing could be fetched (T185) |
| H10 | H3 with `--show-imports` | both times only `finance check: --show-imports needs a terminal as standard output`; the file is empty |

If a step fails, a new task repairs it before first use.

## Acceptance criteria

### Check command (T090)

Specified in T090, built by T093. Tests use temporary directories for the config, the secrets
and the store, and a real store that is filled through `imports.commit` with synthetic data in the forms of `src/ingest`. No test
uses the internet, a real key or the instance config.

- [ ] CK1 (amended by CE1, CT1, CG1 and CP1) `src/check-command/index.ts` exports exactly `runCheckCommand` and the type `CheckCommandIo`. A test that reads the
      module's source files (not its tests) finds only the imports that §Imports and disk allows, and `start.ts` is the only one
      that imports `src/secret-refs`. `package.json` has no new dependency. The test-writer adds `src/check-command/start.ts` to
      the list of importers in the approved test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included.
- [ ] CK2 (amended by CT2 and CP2) Each of these `args` gives 1, the usage line of §Messages and nothing on `out`:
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
- [ ] CK5 (amended by CG5) With no account in the config, the command prints exactly `no account is configured`, writes nothing on `err` and gives 0,
      with and without `--show-amounts` in a terminal. This also holds with `FINANCE_SECRETS_DIR` unset, and no store file is made.
- [ ] CK6 A command changes no row of a store that holds import data, a consent, a pushed list and a scenario. Without a store file,
      one is made, each account with balance check settings has the line `unknown, too-few-balances`, and the code is 0. While
      another connection holds a transaction begun with `BEGIN IMMEDIATE` in which it has changed rows, the command gives the
      result of the data before that transaction. Amended in T109: the store also holds a list of sent alerts.
      Amended in T128: it also holds an entered loan balance. Amended in T137: it also holds an investment entry.
- [ ] CK7 Without `--show-amounts`, `accountLines` gives exactly the one line of §Output for each `kind`, each `reason` of `unknown`,
      each `code` of `error`, and for 0, 1 and 2 gaps, with different values for the three counts. A command prints the lines for
      the results that `checkBalances` gives for the stored data, one per configured account and in config order.
- [ ] CK8 With `--show-amounts` in a terminal, the line of an account that was compared goes on with its days and difference, and the
      lines of its gaps follow directly, oldest first, before the next account, as in §Output. `accountLines` is tested with the
      differences 0, 5, −5, 123456, −12000 and ±`Number.MAX_SAFE_INTEGER` øre, which give `0.00`, `0.05`, `-0.05`, `1234.56`,
      `-120.00` and `±90071992547409.91` (the positive one without a sign), and with a confirmed and a not confirmed gap. The lines
      of `unknown` and `error` are the same as without the option.
- [ ] CK9 (amended by CT10, CG8 and CP10) Every line of `out` and `err` has a form of §Output or §Messages. With distinctive markers in the balances' amounts and
      types, the records' amounts, ids and descriptions, the nicknames, the institution, the secrets, the arguments and every path
      but that of the config file, no line holds a marker, with and without `--show-amounts`. With
      `--show-transfers`, CT10 says which amounts of records are shown. Without `--show-amounts`, and with differences of at least five digits in øre, no line on `out` holds a day or a difference of a result, in øre or in
      kroner.
- [ ] CK10 (amended by CT9, CG7 and CP8) `needsAttention` is true for `mismatch` and for each `code` of `error`, and false for `equal`, `unconfirmed` and each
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
- [ ] CE12 (amended by CG1) A stand-in gets exactly the fields of `CheckCommandIo`: `args` are the arguments given, `env` has a variable set by the
      test, and `repoDir` is the directory of the copy. Its results 0, 1 and 2 each become the exit code. When it writes 1 MiB of
      lines to `out` and to `err` just before its result, every line arrives, also with a slow reader. The examples K13 to K17 pass
      as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

### Transfers (T095)

Tests as in §Check command (T090), with synthetic records in the store. CK3 to CK12 and CE1 to CE12 still hold, CK9 and CK10 as
amended by CT10 and CT9, with the line of the transfers after the lines of the accounts. "With the section" means that the config has `reconcile`.

- [ ] CT1 (amends CK1; amended by CG1 and CP1) `src/check-command` imports from `src/reconcile` only `checkBalances`, `findTransfers` and types. `index.ts`
      exports no new name, `CheckCommandIo` has the same fields, and every other import rule of CK1 and CE1 still holds.
- [ ] CT2 (amends CK2; amended by CP2) The usage line is `finance check: usage: [--show-amounts] [--show-transfers]`. Besides the `args` of CK2, each
      of these gives 1, that line and nothing on `out`: `["--show-transfer"]`, `["--show-transfers=1"]`,
      `["--show-transfers", "--show-transfers"]`, `["--show-transfers", "x"]`,
      `["--show-amounts", "--show-transfers", "--show-amounts"]` and `["--show-transfers", <marker>]`, with the marker in no line. The
      result is the same with `stdoutIsTerminal` false and with `FINANCE_CONFIG` unset.
- [ ] CT3 With `stdoutIsTerminal` false, `["--show-transfers"]` gives 1, only the terminal message with `--show-transfers`, and
      nothing on `out`. With both options the message names the first one in `args`, in both orders. This also holds with
      `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` unset. With a valid config and secrets, no store file has been made.
- [ ] CT4 (amended by CG5) With no account in the config, the command prints exactly `no account is configured` and gives 0, with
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
- [ ] CT8 (amended by CG9) For the same stored data with a gap, a pair and an ambiguous group, all combinations of the two options in a terminal, both
      orders included, give the same exit code. `--show-amounts` changes only the lines of the accounts and adds those of the gaps.
      `--show-transfers` only adds the lines of the pairs and groups at the end.
- [ ] CT9 (amends CK10; amended by CG7 and CP8) The code is 2 when the transfers are `error`, also when no account is `mismatch` or `error`, with and
      without the options. `not-configured`, `matched` with pairs, and `matched` with ambiguous groups leave the code as the accounts give it, 0
      and 2.
- [ ] CT10 (amends CK9; amended by CG8 and CP10) With distinctive markers in the ids, descriptions, source fields and `rawRef`s of the records in a pair, in a group and
      without a partner, and in the nicknames, no line holds a marker, with every combination of the options. The booking dates and
      amounts are different from every day and difference of the balance check, with at least five digits in øre. Without
      `--show-transfers`, no line on `out` holds a booking date or an amount of a record, in øre or in kroner. With it, no line holds
      those of a record that is in no pair and no group.
- [ ] CT11 With `--show-transfers` and with stdout as a pipe, a regular file and `/dev/null`, the repository's own `main.ts` gives K22:
      exit code 1, nothing on stdout and only the terminal message on stderr; when the store path names no file, none has been made.
      In a copy that sets `isTTY` as in CE6, K20 gives its lines and exit code. The examples K18 to K25 pass as tests, and every
      fixture carries `"_synthetic": true` where it has a place for it.

**Approved tests that this part (T095) changes.** The test-writer changes them only as listed. Everything else in them stays:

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

### Tax card (T102)

Tests as in §Check command (T090). `dataDir` is a directory with synthetic facts and tax files, unless a criterion says otherwise.
The criteria above still hold with the line of the tax card as the last line on `out`, and as amended here. "Nothing on `out`" in them
stays as it is. "A copy" of T094 now also has a directory `data`.

- [ ] CG1 (amends CK1, CT1 and CE12; amended by CP1) `CheckCommandIo` has the field `dataDir` of §Check command and no other new one, and `main.ts` gives
      exactly these fields. The module also imports the index files of `src/facts` and `src/tax`: from the first only `loadData` and
      types, from the second only `taxCardGap` and types. `index.ts` exports no new name, every other import rule of CK1, CT1 and CE1
      still holds, and there is no new dependency.
- [ ] CG2 `taxCardLine` without `showAmounts` gives exactly `tax card: gap computed` for a gap above 0, below 0 and of 0,
      `tax card: unknown, <reason>` for each of the five reasons, without the source, and `tax card: error, data-not-loaded`.
- [ ] CG3 `taxCardLine` with `showAmounts` gives the lines of §Output. The gaps 5, −5, 0, 123456 and ±`Number.MAX_SAFE_INTEGER` øre give
      `0.05`, `-0.05`, `0.00`, `1234.56` and `±90071992547409.91` (the positive one without a sign). Above 0 the line ends with
      `, too much is withheld`, below 0 with `, too little is withheld`, and at 0 with ` kr in yearly tax`, also when the two interest
      amounts differ. `unknown-value` goes on with its source; the other reasons and `error` have the same line as without the option.
- [ ] CG4 A command prints the line of the tax card once, as the last line, with every combination of the two options, also after pairs and
      ambiguous groups. It says what `taxCardGap` gives for the loaded data and the config's `tax`: for a gap in both directions, with
      `finnmark_zone` true and false and different rates, and for each reason of `unknown`.
- [ ] CG5 (amends CK5 and CT4) With no account in the config, the command prints exactly `no account is configured` and the line of the
      tax card, with every combination of the options in a terminal, also with `FINANCE_SECRETS_DIR` unset. The code is 0 for a gap and
      for `unknown`, and 2 when `data/` cannot be loaded. No store file is made.
- [ ] CG6 `data/` cannot be loaded when `dataDir` does not exist, has no `facts.json`, has no directory `tax`, or has a tax file that is
      not JSON or not valid. Each gives `tax card: error, data-not-loaded` and code 2, with and without interest amounts in the config.
      The other lines are the same as with good data. With markers in the path and in the wrong file, no line holds one.
- [ ] CG7 (amends CK10 and CT9; amended by CP8) The code is 2 when the tax card is `error`, also when nothing else needs attention. A gap in either
      direction, one of 0, one larger than `alerts.tax_card_gap_ore`, and `unknown` with each reason leave the code as the accounts and
      the transfers give it, 0 and 2.
- [ ] CG8 (amends CK9 and CT10; amended by CP10) With interest amounts and a gap of at least five digits in øre, all different from each other and from every other
      amount, no line without `--show-amounts` holds one of them, in øre or in kroner, or the income year, a source, `too much` or
      `too little`; also with `--show-transfers` alone. With `--show-amounts`, no line holds the table number, the holiday pay rate or
      the threshold `alerts.tax_card_gap_ore` of the config.
- [ ] CG9 (amends CT8) For the same data with a gap in an account, a pair, an ambiguous group and a tax-card gap, `--show-amounts` changes
      only the lines of the accounts and that of the tax card and adds those of the gaps. `--show-transfers` only adds the lines of the
      pairs and groups, directly after the line of the transfers. All combinations give the same exit code.
- [ ] CG10 With a `dataDir` that does not exist, each refusal of CK2, CK3, CK4 and CT3 still gives 1, only its own message and nothing on
      `out`. When reading `io.dataDir` throws, the result is 1 with `unexpected error` and nothing on `out`. A command changes no file in
      `dataDir`.
- [ ] CG11 `main.ts` gives as `dataDir` the directory `data` of its own repository, also when it is started from another working directory:
      a copy whose `data` is the synthetic data gives K26 through a pipe, and K27 when it sets `isTTY` as in CE6. A copy without `data`
      gives K32. The repository's own `main.ts` gives K1 with its last line `tax card: unknown, no-card-interest`.
- [ ] CG12 The examples K26 to K35 pass as tests, and K1 to K25 with the line of the tax card. Every fixture carries
      `"_synthetic": true` where it has a place for it. No expected amount comes from the real files in `data/`.

**Approved tests that this part (T102) changes.** The test-writer changes them only as listed. Everything else in them stays. "The last
line" is `tax card: unknown, no-card-interest`, because `fixtures/config/valid.json` has no interest amounts and does not change:

| File | Change |
|---|---|
| `src/check-command/check-command.exports.test.ts` | the field `dataDir`; the allowed index files and the values used from the two new ones, with the titles of those tests (CG1) |
| `src/check-command/entry.stand-in.test.ts` | `dataDir` in the list of fields (CG1) |
| `tests/helpers/check-command.ts` | `dataDir` in `io`; the forms of the line of the tax card; the checks after each command and the functions that read or cut lines, so that they know this line, its `error` with exit code 2, and two lines when there is no account |
| `tests/helpers/check-entry.ts` | a copy also has `data`; the setup of the new examples |
| `tests/helpers/check-transfers.ts` | only what the setup of the new examples needs |
| `src/check-command/run.refusals.test.ts`, `src/check-command/run.transfers.refusals.test.ts` | the last line where no account is configured (CG5); one line more in the numbers of lines of a complete command |
| `src/check-command/run.results.test.ts`, `src/check-command/run.transfers.test.ts` | the last line of a complete command and where no account is configured; one more in the numbers of lines |
| `src/check-command/run.properties.test.ts`, `src/check-command/run.transfers.properties.test.ts` | only what the line of the tax card needs, one more in the numbers of lines, and the invariants below |
| `src/check-command/run.examples.test.ts` | the list of examples, with K26 to K35, and their setup |
| `src/push-command/push-command.chain.test.ts` | the last line in the expected lines of the check command, and the place of the line of the transfers before it |
| `fixtures/check-command/examples.json` | the last line in every example with lines on stdout; K26 to K35; its comment |
| `fixtures/check-command/entry-examples.json` | the last line in K16; its comment |

### Imports (T107)

Tests as in §Check command (T090), with synthetic import states in the store. The criteria above still hold, as amended here. "Every
combination of the three options" includes every order. "U" is the state of that name in `src/ingest/SPEC.md` §Synthetic examples: tried on
two days, the last one 2026-03-10, and never imported.

- [ ] CP1 (amends CK1, CT1 and CG1) The module also imports the index file of `src/ingest`, and from it only `storedImportProgress` and
      types. `index.ts` exports no new name, `CheckCommandIo` has the same fields, every other import rule of CK1, CT1, CG1 and CE1 still
      holds, and there is no new dependency.
- [ ] CP2 (amends CK2 and CT2) The usage line is `finance check: usage: [--show-amounts] [--show-transfers] [--show-imports]`. Besides the
      `args` of CK2 and CT2, each of these gives 1, that line and nothing on `out`: `["--show-import"]`, `["--show-imports=1"]`,
      `["--show-imports", "--show-imports"]`, `["--show-imports", "x"]`,
      `["--show-amounts", "--show-transfers", "--show-imports", "--show-amounts"]` and `["--show-imports", <marker>]`, with the marker in no
      line. The result is the same with `stdoutIsTerminal` false and with `FINANCE_CONFIG` unset.
- [ ] CP3 With `stdoutIsTerminal` false, every combination of the three options that has `--show-imports` gives 1, only the terminal message
      with the first option in `args`, and nothing on `out`. This also holds with `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` unset, and with
      a `dataDir` that does not exist. With a valid config and secrets, no store file has been made.
- [ ] CP4 With no account in the config, `--show-imports` changes nothing: every combination of the three options gives the same lines and
      the same code as without it, also with `FINANCE_SECRETS_DIR` unset, and no store file is made.
- [ ] CP5 `importLine` gives exactly the line of §Output for `imported`, `never-imported`, `never-tried` and `error` with each code. The days
      0000-01-01 and 9999-12-31 are printed as they are. `triedOnOtherDay` true and false give the same line.
- [ ] CP6 With `--show-imports` in a terminal, a command prints one line for each configured account, in config order, directly after the lines
      of all accounts and their gaps and directly before that of the transfers. Each says what `storedImportProgress` gives for the
      stored data. Tested with each kind; for an account with and one without balance check settings; for one at a bank with the adapter `sb1`,
      with nothing stored and with U; and without a store file, where every account is `never tried`.
- [ ] CP7 `checkImport` gives the progress of the account asked for. It gives `error` with `stored-invalid` for a state that is not valid,
      and with `storage` when `state` of the repository gives `storage` or `not-found`, throws or rejects. It never rejects, and no
      result holds a marker in the text of the exception. In a command, a state that is not valid and one whose stored bytes are damaged
      give `error, stored-invalid` and `error, storage` in the import line of that account, and the import lines of the other accounts are as
      without the fault.
- [ ] CP8 (amends CK10, CT9 and CG7) With `--show-imports`, the code is 2 when an import is `error`, whatever the place of its account in the config, also
      when nothing else needs attention. `never tried`, `never imported` and an imported day of 2000-01-01, 2026-03-10 or 2099-12-31 leave the
      code as the rest gives it, 0 and 2. Without `--show-imports`, a state that is not valid of an account without balance check
      settings changes neither a line nor the code.
- [ ] CP9 For the same data with a gap in an account, a pair, an ambiguous group, a tax-card gap and an imported, a never imported and a never
      tried account, `--show-imports` only adds the lines of the imports, with every combination of the two other options. What CT8 and CG9
      say of those two also holds with `--show-imports`, and all combinations of the three options give the same exit code.
- [ ] CP10 (amends CK9, CT10 and CG8) With markers in `expiredConsent`, in `pausedUntil`, in the time of `lastAttempt` and in the days of `raws`,
      and with an `attempts` of six digits, no line holds one of them, with every combination of the three options. The imported days and those
      of the last attempt are different from every other day and not in the income year. Without `--show-imports`, no line on `out` holds one
      of them. With it, no line holds the last attempt's day of an account that is imported, and what CK9, CT10 and CG8 hide without
      `--show-amounts` or `--show-transfers` stays hidden.
- [ ] CP11 With `--show-imports` and with stdout as a pipe, a regular file and `/dev/null`, the repository's own `main.ts` gives K41: exit code
      1, nothing on stdout and only the terminal message on stderr; when the store path names no file, none has been made. In a copy that
      sets `isTTY` as in CE6, K37 gives its lines and exit code.
- [ ] CP12 The examples K36 to K45 pass as tests, and K10 with the usage line of CP2. Every fixture carries `"_synthetic": true` where it has a
      place for it.

**Approved tests that this part (T107) changes.** The test-writer changes them only as listed. Everything else in them stays:

| File | Change |
|---|---|
| `src/check-command/check-command.exports.test.ts` | the allowed index files and the value used from `src/ingest`, with the titles of those tests (CP1) |
| `tests/helpers/check-command.ts` | the text of the usage message; the forms of the terminal message and of the lines of the imports; the checks after each command and the functions that read or cut lines, so that they know these lines, that they are there only with the option, and their `error` with exit code 2 |
| `src/check-command/run.transfers.refusals.test.ts` | the text of the usage message in the test that names the options, and its title |
| `src/check-command/run.examples.test.ts` | the list of examples, with K36 to K45, and their setup |
| `tests/helpers/check-entry.ts` | the setup of the new examples, and the comment that names them |
| `fixtures/check-command/examples.json` | the usage message in K10; K36 to K45; its comment |

`OPTION_LISTS` in `tests/helpers/check-transfers.ts` stays the list of the combinations of the two older options, because approved tests
count its runs. The combinations of the three get a list of their own.

Not a test: every step of §Check by hand is done by the user of the app before first use. A real terminal is part of it (H2, H6, H8, H9).

## Invariants

Property tests with generated configs, with and without the section `reconcile` and the two interest amounts, stored data and synthetic
tax files, with every combination of `--show-amounts` and `--show-transfers`, and those that name the imports also with `--show-imports`:

- `runCheckCommand` resolves with 0, 1 or 2 and never rejects.
- With code 1 nothing is written on `out`. With code 0 or 2 nothing is written on `err`.
- With code 0 or 2 every configured account has exactly one line that is not the line of a gap or of an import, in config order, and after
  all of them comes exactly one line that starts with `transfers: ` and has a form of §Output for the transfers (or there is only the line
  `no account is configured` instead of all these).
- With `--show-imports` and code 0 or 2, the lines directly before that of the transfers are those of the imports: exactly one for each
  configured account, in config order. Read back, they are the results of `storedImportProgress` without `triedOnOtherDay`. Without the
  option no line starts with `import of `.
- With code 0 or 2 the last line, and no other, starts with `tax card: `, and it has a form of §Output for the tax card.
- The code is 2 exactly when a line of an account says `mismatch` or `error`, or the line of an import, of the transfers or of the tax
  card says `error`.
- An account of which nothing could be compared is never shown as `equal`, and an unknown gap is never shown as a gap.
- The output without `--show-amounts` is the output with it, without the lines of the gaps, without everything from `, from ` on
  in the lines of the accounts, and without everything after `gap computed` or `unknown-value` in the line of the tax card.
- The output without `--show-transfers` is the output with it, without the lines between that of the transfers and that of the tax card.
- The output without `--show-imports` is the output with it, without the lines that start with `import of `. The code is the same too,
  unless one of these lines says `error`.
- Two configs that differ only in `alerts.import_max_age_days` give the same output and code, with and without `--show-imports`.
- Without `--show-amounts`, two configs that differ only in interest amounts that are not null give the same output.
- With `--show-transfers`, the numbers of pairs and of different groups that are shown are those in the line of the transfers.
- Reading each `<amount>` back with `parseMoney` gives the øre of the result, and the lines of the transfers read back are the result
  of `findTransfers` without the record ids. The line of the tax card with `--show-amounts` read back is the result of `taxCardGap`, for
  a gap without its `sources` and for `unknown` without its `year`.
- The rows of the store are the same before and after a command.
- The same stored data, config and files of `data/` give the same output.

Of the entry file (T094; CE2, CE3, CE5 and CE6 test these, no property test is needed):

- Without `--disable-sigusr1` in `process.execArgv`, or with `NODE_DEBUG` set, nothing of the app but `main.ts` is loaded and no
  file of the instance is read.
- When `process.stdout.isTTY` is not exactly `true`, no amount and no day of a result, a record or an import is printed (also CT11 and
  CP11), and no amount of interest or tax (CG8).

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
- For K1 to K25 the config has no interest amounts, and `data/` can be loaded. So whenever stdout has a line, K9 included, its very last
  line is `tax card: unknown, no-card-interest` (T102), and the tables leave it out.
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
| K10 unknown argument | `--show-amount` | nothing, also not for `acc-001` | `usage: [--show-amounts] [--show-transfers] [--show-imports]` | 1 |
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
(03-03, 50000) and (03-10, 20000). Here the table shows all lines but that of the tax card, `acc-001` included; "the lines of K1" are those of its three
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

Tax card (T102). The setup is that of K1 unless stated, so without `reconcile`. The config has `income_year` 2030 and `finnmark_zone`
false. The synthetic data are those of `src/tax/SPEC.md` §Synthetic examples, Tax-card gap: the file for 2030 is adopted, with the
invented rate 20 %. "Card" and "expected" are `tax.card_interest_ore` and `tax.expected_interest_ore` in øre. The table shows the last
line only; before it come the lines of K1, or those that are named. The lines of the three accounts are always followed by
`transfers: not-configured`, but in K35 by the lines of the transfers of K21.

| # | Card, expected | Situation | Last line on stdout | stderr | Exit |
|---|---|---|---|---|---|
| K26 a gap | 10_000_000, 15_000_000 | – | `tax card: gap computed` | nothing | 0 |
| K27 too much | as K26 | `--show-amounts` | `tax card: gap computed, income year 2030, interest on the card 100000.00 kr, expected interest 150000.00 kr, gap 10000.00 kr in yearly tax, too much is withheld`; before it the lines of K1 with their days and differences | nothing | 0 |
| K28 too little | 15_000_000, 10_000_000 | the data of K2, `--show-amounts` | `tax card: gap computed, income year 2030, interest on the card 150000.00 kr, expected interest 100000.00 kr, gap -10000.00 kr in yearly tax, too little is withheld`; before it the lines of K3 | nothing | 2 |
| K29 as expected | 10_000_000, 10_000_000 | `--show-amounts` | `tax card: gap computed, income year 2030, interest on the card 100000.00 kr, expected interest 100000.00 kr, gap 0.00 kr in yearly tax`; before it as K27 | nothing | 0 |
| K30 no estimate | 10_000_000, null | `--show-amounts` | `tax card: unknown, no-expected-interest`; before it as K27 | nothing | 0 |
| K31 unknown rate | as K26 | the rate for 2030 is unknown, `--show-amounts` | `tax card: unknown, unknown-value, data/tax/2030.json#ordinary_income.rate`; before it as K27 | nothing | 0 |
| K32 no data | null, null | `dataDir` does not exist | `tax card: error, data-not-loaded` | nothing | 2 |
| K33 no account | as K26 | `accounts` is `[]`, `--show-amounts` | that of K27; before it only `no account is configured` | nothing | 0 |
| K34 no terminal | as K26 | K27 with `stdoutIsTerminal` false | nothing on stdout | `--show-amounts needs a terminal as standard output` | 1 |
| K35 all together | as K26 | K21 with these amounts | that of K27; before it the lines of K21 | nothing | 2 |

Imports (T107). The setup is that of K1 to K17, so without `reconcile` and without interest amounts, unless stated. An account "as Bn" also
has the imported day of that example: for B1 and B2 2026-03-02, for B3 and B4 2026-03-03. In K1 nothing is stored for `acc-001`. The table
shows all lines but the last one, which is `tax card: unknown, no-card-interest` whenever stdout has a line. "The lines of K1" are those of
its three accounts. U is the state that "Imports (T107)" in §Acceptance criteria names; "not valid" is U with one more key, `note`.

| # | Situation | stdout | stderr | Exit |
|---|---|---|---|---|
| K36 imported | K1 with `--show-imports` | the lines of K1; `import of acc-001: never tried`; `import of acc-003: transactions up to 2026-03-02`; `import of acc-004: transactions up to 2026-03-03`; `transfers: not-configured` | nothing | 0 |
| K37 never imported | K36, and `acc-001` has the state U | as K36, but `import of acc-001: never imported, last tried on 2026-03-10` | nothing | 0 |
| K38 not valid, not checked | K36, and `acc-001` has the state that is not valid | as K36, but `import of acc-001: error, stored-invalid` | nothing | 2 |
| K39 K38 without the option | K38 without arguments | the lines of K1; `transfers: not-configured` | nothing | 0 |
| K40 not valid, checked | K36, but `acc-003` has the state that is not valid | as K36, but `acc-003: error, stored-invalid` and `import of acc-003: error, stored-invalid` | nothing | 2 |
| K41 no terminal | K36 with `stdoutIsTerminal` false | nothing | `--show-imports needs a terminal as standard output` | 1 |
| K42 all options | K21 with `["--show-imports", "--show-transfers", "--show-amounts"]` | the lines of K3 (`acc-001` first); `import of acc-001: never tried`; `import of acc-003: transactions up to 2026-03-03`; `import of acc-004: transactions up to 2026-03-02`; then those of K21 from the line of the transfers on | nothing | 2 |
| K43 all options, no terminal | K42 with `stdoutIsTerminal` false | nothing | as K41 | 1 |
| K44 no account | K9 with `--show-imports` | only `no account is configured` | nothing | 0 |
| K45 no store file | K11 with `--show-imports` | the lines of K11 (`acc-001` first); `import of acc-001: never tried`; `import of acc-003: never tried`; `import of acc-004: never tried`; `transfers: not-configured` | nothing; an empty store has been made | 0 |

## Config options

No new config option and no new fact. The command reads these existing fields (`src/config/SPEC.md`); all values are synthetic:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `accounts[]` | list | required | one line per account, in this order | see `config/example.json` |
| `store.path_ref`, `store.key_ref` | secret references | required | the store | `"secret:store-path"` |

`checkBalances` reads the settings of the balance check itself, and `findTransfers` the optional section `reconcile`
(`src/reconcile/SPEC.md` §Config options). `taxCardGap` reads `tax.card_interest_ore`, `tax.expected_interest_ore`, `tax.income_year` and
`tax.finnmark_zone`, the rate in the tax file of that year and the fact `tax.interest_deduction.scope` (`src/tax/SPEC.md` §Config
options). `alerts.import_max_age_days` is not read. The two environment variables are `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. The
three arguments:

| Name | Default | Description |
|---|---|---|
| `--show-amounts` | absent: no amounts and no days in the lines of the accounts and of the tax card | also prints the days and the differences, and of the tax card the income year, the two interest amounts and the gap; only when stdout is a terminal |
| `--show-transfers` | absent: only the numbers of pairs and groups | also prints each pair and each ambiguous group; only when stdout is a terminal |
| `--show-imports` | absent: nothing about the imports | also prints for each account up to which day its transactions are imported, or why there is no such day; only when stdout is a terminal |

The store's busy timeout and `maxScenarioBytes` are technical constants that the plan chooses, as in the other commands.

## Out of scope

The five parts of the command (§Purpose) have their own tasks: T093, T094, T095, T102 and T107. No part is left for a later task.

Not part of the command:

- Any change to the rules or the results of the balance check or the matching, and correcting a record, a balance or an entry in
  Actual.
- Creating or linking transfers in Actual, storing pairs, and letting the user of the app confirm, reject or settle one.
- Naming records without a partner, and a shorter list of transfers, for example of one account, of a period or up to a number.
- Comparing Actual's balance with the bank's balance: the push command (`src/push-command/SPEC.md` §Balance in Actual, T111).
- Alerts (`src/alerts/SPEC.md` §What runs the alerts): their own command calls `checkBalances` itself, not this command.
- Judging the tax-card gap, with `alerts.tax_card_gap_ore` or otherwise: the alert for it (T104). Changing how it is computed
  (`src/tax`), what was already withheld, and what to do about a gap: the runbook `docs/runbooks/tax-card-check.md`.
- Judging the import of an account, by its age, its consent or a problem of its bank: the alert for it (`src/alerts/SPEC.md`
  §Import that fails or stops). Why an import fails, and repairing a stored state that is not valid (`src/ingest`).
- An option for the tax card alone, and naming the problems in `data/`: `pnpm facts:due` does that.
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
- A terminal can keep what it shows, for example in its scroll-back or in a recording. The options cannot prevent that; the check
  for a terminal only keeps amounts and days out of files and pipes [U].
- `never tried` does not say why nothing was fetched for the account, for example that its bank has a problem or no consent [U]. The
  account's line in the import command does (amended in T185).
- `--show-imports` shows up to which day an account is imported, but not whether that is too long ago, nor that a stored response still
  waits for its import [U]. The user of the app compares the day with today's.
- A state that is not valid, of an account without balance check settings, is seen only with `--show-imports`; without it the exit code
  stays 0 [U]. The import command reports it at every run, and the alert will (`src/alerts/SPEC.md` §Import that fails or stops).
- `--show-transfers` prints every pair that the stored records give, so the list grows with the store [L]. Whether a limit to a period
  is needed shows in use [U]; it would be a new task.
- How often a pair that is shown is no real transfer is unknown [?] (`src/reconcile/SPEC.md` §Open questions). The command only shows
  it.
- Without `--show-amounts` the line of the tax card is the same for every gap, so a log cannot tell a large gap from none [U]. The alert
  is for that.
- A problem in any file of `data/`, also one that the gap does not need, gives `data-not-loaded` and exit code 2 [U]. `loadData` checks
  all files together, and a broken file there means a damaged installation.
- The user of the app can forget to change the interest amounts for a new income year (`src/tax/SPEC.md` §Config options). The line
  with `--show-amounts` names the year, so that this can be seen [U].
- That a read works while another connection has begun to write follows from how SQLite locks its file with the default journal
  mode [L]. CK6 tests it.
