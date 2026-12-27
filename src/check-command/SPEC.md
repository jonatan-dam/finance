# Check command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The composition root of one balance check. The user of the app or an outside scheduler starts it. It reads the instance config
and the two store secrets, opens the store, calls `checkBalances` (`src/reconcile/SPEC.md` §Balance check) and prints one line
per configured account, by default without amounts and dates, and gives an exit code. How balances are compared is the work of
`checkBalances`; this module repeats none of it.

The command comes in parts, each tested and merged on its own:

1. `runCheckCommand`, with everything from the process injected (§Check command). T090 specifies it, T093 builds it.
2. The entry file, the `package.json` script and how to start the command. A later task specifies and builds them.
3. The line of the transfers, after transfer matching is built.

§Out of scope lists the tasks in this order.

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
  /** Whether stdout is a terminal. Amounts are printed only when it is. */
  readonly stdoutIsTerminal: boolean;
  /** Writes one line to stdout: the result of an account. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals. */
  readonly err: (line: string) => void;
};

/** Checks the stored balances of every configured account; resolves with the exit code. Never rejects. */
export function runCheckCommand(io: CheckCommandIo): Promise<0 | 1 | 2>;
```

Internal, in `src/check-command/output.ts`. They are not exported from `index.ts`; only this module and its tests import them,
because some results cannot be brought about at will through `io`:

```ts
/** The lines of one account (§Output): one, and with `showAmounts` one more for each gap. Pure. */
export function accountLines(check: AccountBalanceCheck, showAmounts: boolean): readonly string[];

/** Whether the result gives exit code 2 (§Exit codes). Pure. */
export function needsAttention(check: AccountBalanceCheck): boolean;
```

#### Order of a command

A failure in steps 1 to 3, 5 or 6 is a refusal: exit code 1 and its message (§Messages). The first one is reported, and nothing
has been written on `out`.

1. **Arguments.** The only argument is `--show-amounts`, at most once. Anything else, a repeated `--show-amounts` included, is
   refused without being repeated in the message, because it could be a pasted secret.
2. **Terminal.** With `--show-amounts`, `stdoutIsTerminal` must be true, so that amounts do not end up in a log file or in a
   mail of the scheduler. Nothing of the config, the secrets or the store has been read yet. Without the option,
   `stdoutIsTerminal` has no effect.
3. **Config**: `configPathFromEnv(env)`, then `loadConfig`.
4. **No account.** When no account is configured, the command prints `no account is configured` and gives 0. It reads no secret
   and opens no store.
5. **Secrets**: `openSecrets(env, repoDir)`, then `store.path_ref` as a path and `store.key_ref` as a key of 32 bytes.
6. **Store**: `openStore`. The key is overwritten with zeros once `openStore` has returned. From here on the store is closed
   before the command resolves, whatever happens.
7. **Check**: `checkBalances(store.imports, config)`, called once.
8. **Lines** of every account, in config order (§Output), then the exit code (§Exit codes). All lines are made before the first
   one is written.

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
store's busy timeout. After that the store gives an error: `store: open-failed` in step 6, or `error, storage` for the account in
step 7.

#### Stop signal

The function takes no stop signal. It only reads, sends nothing and leaves nothing half done, so a process that is ended in the
middle loses only its output. A new or older store file is created or migrated in transactions of SQLite, so ending the process
there leaves a file that the next command can open [L]. What the entry file does with a signal is part of its own task.

#### Output

Every line of `out` and `err` is one of the forms below. `<account>` is an id from the config, `<n>` is a decimal integer, and
`<reason>` and `<code>` are values of the types in `src/reconcile`. Nothing else is printed: no balance, record, description,
record id, `rawRef`, nickname, bank, secret or path. The one path is that of the config file, in the lines of
`formatConfigIssues`.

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

#### Messages

On `err`, each line starts with `finance check: `. A message of several lines is one call of `err` per line. Nothing but these
messages is written on `err`.

| Cause | Rest of the line |
|---|---|
| Arguments | `usage: [--show-amounts]` |
| Terminal | `--show-amounts needs a terminal as standard output` |
| Config | the lines of `formatConfigIssues` |
| Secrets | the text of `formatSecretError` |
| Store | `store: <kind>`, with the kind of `StoreOpenError` |
| Exception | `unexpected error` |

#### Exit codes

- **0**: every account is `equal`, `unconfirmed` or `unknown`. Also 0 when no account is configured.
- **1**: refused (§Order of a command), or ended by an exception. No line was written on `out`.
- **2**: at least one account is `mismatch` or `error`.

Neither `--show-amounts` nor the counts change the code. So 0 does not mean that every balance is right: an account of which
nothing could be compared is named `unknown` in its line.

#### Failures

- `runCheckCommand` never rejects and never throws. An exception from `out` or `err` is ignored, and the command goes on with the
  next line.
- Any other exception gives `unexpected error` and exit code 1. The text of the exception is never used. No line has been written
  on `out` then, because all lines are made before the first is written.
- An exception from closing the store is ignored.
- A failure of one account is its `error` line; the other accounts are still checked (`src/reconcile/SPEC.md` §Reading the stored
  data).

#### Input from outside

| Input | Missing, malformed or too large |
|---|---|
| Arguments | refused (step 1) |
| Config, secrets, store file | refused (§Messages); the limits are those of `src/config`, `src/secret-refs` and `src/store`. A missing store file is created (§Effect on the store) |
| Stored balances, state and records | `error` for that account; nothing is skipped or repaired. Their number has no limit here, as in `src/reconcile` |

#### Imports and disk

`src/check-command` imports only the index files of `src/core`, `src/config`, `src/secret-refs`, `src/store` and `src/reconcile`.
From the last one it uses only `checkBalances` and types. It imports no package and no `node:` built-in, adds no dependency and
does not use the global `process`. Disk is reached only through those modules. Only the file `src/check-command/start.ts` imports
`src/secret-refs` (`src/secret-refs/SPEC.md` SR1).

The entry file will be the one exception; its own task says what it may use.

## Acceptance criteria

### Check command (T090)

Specified in T090, built by T093. Tests use temporary directories for the config, the secrets
and the store, and a real store that is filled through `imports.commit` with synthetic data in the forms of `src/ingest`. No test
uses the internet, a real key or the instance config.

- [ ] CK1 `src/check-command/index.ts` exports exactly `runCheckCommand` and the type `CheckCommandIo`. A test that reads the
      module's source files (not its tests) finds only the imports that §Imports and disk allows, and `start.ts` is the only one
      that imports `src/secret-refs`. `package.json` has no new dependency. The test-writer adds `src/check-command/start.ts` to
      the list of importers in the approved test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included.
- [ ] CK2 Each of these `args` gives 1, the line `finance check: usage: [--show-amounts]` and nothing on `out`:
      `["--show-amount"]`, `["--show-amounts", "--show-amounts"]`, `["--show-amounts=1"]`, `[""]`, `["--show-transfers"]`,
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
- [ ] CK9 Every line of `out` and `err` has a form of §Output or §Messages. With distinctive markers in the balances' amounts and
      types, the records' amounts, ids and descriptions, the nicknames, the institution, the secrets, the arguments and every path
      but that of the config file, no line holds a marker, with and without `--show-amounts`. Without the option, and
      with differences of at least five digits in øre, no line on `out` holds a day or a difference of a result, in øre or in
      kroner.
- [ ] CK10 `needsAttention` is true for `mismatch` and for each `code` of `error`, and false for `equal`, `unconfirmed` and each
      `reason` of `unknown`. A command gives 2 when one account needs attention, whatever its place in the config, and else 0. The
      code is the same with and without `--show-amounts`.
- [ ] CK11 The command resolves with 0, 1 or 2 and never rejects. When `out` and `err` throw on every line, the code is the same as
      when they do not, and `out` has been called for every line. When reading `io.args` or `io.env` throws, the result is 1 with
      `unexpected error` and nothing on `out`, and the text of the exception is in no line. After every command that opened the
      store, the process has no open file at the store's path.
- [ ] CK12 The examples K1 to K12 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

## Invariants

Property tests with generated configs and stored data, with and without `--show-amounts`:

- `runCheckCommand` resolves with 0, 1 or 2 and never rejects.
- With code 1 nothing is written on `out`. With code 0 or 2 nothing is written on `err`.
- With code 0 or 2 every configured account has exactly one line that is not the line of a gap, in config order (or there is the
  one line `no account is configured`).
- The code is 2 exactly when a line of an account says `mismatch` or `error`.
- An account of which nothing could be compared is never shown as `equal`.
- The output without the option is the output with it, without the lines of the gaps and without everything from `, from ` on.
- Reading each `<amount>` back with `parseMoney` gives the øre of the result.
- The rows of the store are the same before and after a command.
- The same stored data and config give the same output.

Money is integer øre; no floating point for money. No rate, limit or tax literal in code.

## Synthetic examples

Every file and fixture carries `"_synthetic": true` where it has a place for it. All values are invented. Setup, unless stated:

- Config: `bank-a` without a profile, with the account `acc-001`; `bank-b` with the accounts `acc-003` and `acc-004`, and a profile
  with `balance_type` `"ITBD"` and `balance_check` `{ "includes_pending": false, "sign": "owed_negative" }`. The accounts are in the
  order `acc-001`, `acc-003`, `acc-004`. `alerts.balance_mismatch_tolerance_ore` is 0, and no account has `balance_check_from`.
- "as B3" means that the store holds the balances, the records and the imported day of example B3 of `src/reconcile/SPEC.md`
  §Synthetic examples for that account.
- The first line on stdout is always `acc-001: unknown, not-configured`. The table leaves it out where another line is shown.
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
| K10 unknown argument | `--show-amount` | nothing, also not for `acc-001` | `usage: [--show-amounts]` | 1 |
| K11 no store file | the store path names a file that does not exist | `acc-003: unknown, too-few-balances`; `acc-004: unknown, too-few-balances` | nothing; an empty store has been made | 0 |
| K12 wrong key | K1 with another store key of 32 bytes | nothing, also not for `acc-001` | `store: wrong-key` | 1 |

## Config options

No new config option and no fact. The command reads these existing fields (`src/config/SPEC.md`); all values are synthetic:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `accounts[]` | list | required | one line per account, in this order | see `config/example.json` |
| `store.path_ref`, `store.key_ref` | secret references | required | the store | `"secret:store-path"` |

`checkBalances` reads the settings of the balance check itself (`src/reconcile/SPEC.md` §Config options). The two environment
variables are `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. The one argument:

| Name | Default | Description |
|---|---|---|
| `--show-amounts` | absent: no amounts and no days | also prints the days and the differences; only when stdout is a terminal |

The store's busy timeout and `maxScenarioBytes` are technical constants that the plan chooses, as in the other commands.

## Out of scope

Built later, in this order:

- The function that runs the balance check (CK1 to CK12): T093.
- Follow-up task: Check command: the entry file and the script `finance:check`. Its spec phase writes the section "Entry file" in
  this SPEC first: the steps, `--disable-sigusr1` (ADR 0017), how it finds out whether stdout is a terminal, a stop signal, closed
  outputs, how the command is started and the check by hand. It also amends CK1 for the entry file.
- Follow-up task: Check command: show the transfers, by `src/reconcile/SPEC.md` §What shows the pairs. It comes after the config
  section (T091) and the matching (T092). Its spec phase adds the line, `--show-transfers` and the exit codes here, and names the
  approved tests that this changes, such as the usage message and `["--show-transfers"]` in CK2.

Not part of the command:

- Any change to the rules or the results of the balance check, and correcting a record, a balance or an entry in Actual.
- Comparing Actual's balance with the bank's balance: the push command, with a spec of its own.
- Alerts (roadmap G5): they call `checkBalances` themselves, not this command.
- Checking one account only, a period, and output in another format such as JSON.
- Opening the store without creating or migrating its file: that needs a change to `src/store`.
- Remembering earlier results: each command computes them again.
- Service, timer or other installation files.

## Open questions

- With a wrong store path in the secret, the command makes an empty store there, and every account is `unknown` with exit code 0. The
  lines show it, but the exit code does not [U]. The import command and the push command create a store in the same way.
- An account that stays `unknown` for a long time never changes the exit code. Whether that needs attention is for the alerts to
  decide (`src/reconcile/SPEC.md` §What alerts read) [U].
- A terminal can keep what it shows, for example in its scroll-back or in a recording. `--show-amounts` cannot prevent that; it only
  keeps amounts out of files and pipes [U].
- That a read works while another connection has begun to write follows from how SQLite locks its file with the default journal
  mode [L]. CK6 tests it.
