# Import command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The composition root of one import run. An outside scheduler starts it often (ADR 0019). It reads the instance config, the
facts and the secrets, builds one route per configured bank, calls `runImport` once (`src/ingest/SPEC.md` §Schedule), prints
one line per account without financial data, and gives an exit code. Which accounts are due, the daily limit, pauses and
crashes are the work of `runImport`; this module repeats none of it.

T079 specifies everything. The code is built in two tasks, each tested and merged on its own:

1. T080: `runImportCommand`, with everything from the process injected (§Import command).
2. T081: the entry file `main.ts` and the `package.json` script (§Entry file), and how to start the command.

Below, "a bank on the route" is a configured bank with `adapter: "enable-banking"`.

## Public API (TypeScript signatures)

<a id="import-command"></a>

### Import command

All exports go through `src/import-command/index.ts`.

```ts
import type { HttpClient } from "../adapters/enable-banking/index.js";

/** Everything the import command takes from the process; injected so tests need no real one. */
export type ImportCommandIo = {
  /** The command-line arguments after the program; the command takes none. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Absolute path of the facts file. */
  readonly factsPath: string;
  /** Writes one line to stdout: the outcome of an account. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals, problems of a bank and the log of requests. */
  readonly err: (line: string) => void;
  /** True once a stop signal has come. */
  readonly stopped: () => boolean;
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
  readonly http: HttpClient;
};

/** Runs one import over every configured bank; resolves with the exit code. Never rejects. */
export function runImportCommand(io: ImportCommandIo): Promise<0 | 1 | 2>;
```

Internal (T080), in `src/import-command/output.ts`. They are not exported from `index.ts`; only this module and its tests
import them, because some outcomes, such as `busy`, cannot be brought about at will through `io`:

```ts
/** The line of one account (§Output). `bankProblem`: its bank had a problem in step 2 or 3 of §One bank. Pure. */
export function accountLine(outcome: AccountOutcome, bankProblem: boolean): string;

/** Whether the outcome gives exit code 2 (§Exit codes). Pure. */
export function needsAttention(outcome: AccountOutcome): boolean;
```

#### Order of a command

A failure in steps 1 to 6, 8 or 9 is a refusal: exit code 1 and its message (§Messages). The first one is reported, no
request has then been sent, no line was written on `out`, and no row of the import data or of `bank_consents` has changed.
Opening the store can create or migrate its file.

1. **Arguments.** The command takes none. Any argument is refused without being repeated, because it could be a pasted secret.
2. **Config**: `configPathFromEnv(env)`, then `loadConfig`. Then `ingest.fetch` must be there.
3. **Nothing to import.** When no configured account belongs to a bank on the route, the command reads no fact and no secret,
   opens no store and sends no request. It prints the lines of §Accounts without a route, or `no account is configured` when
   there is no account at all, and ends with the exit code of §Exit codes.
4. **Facts**: `loadFacts(factsPath)`, then `aggregatorOptions` (`src/consent-command/SPEC.md` §Start of a command), then the
   two facts of §Input of the run, in the order given there.
5. **Secrets**: `openSecrets(env, repoDir)`, then `store.path_ref` as a path and `store.key_ref` as a key of 32 bytes.
6. **Store**: `openStore`. The key is overwritten with zeros once `openStore` has returned. From here on the store is closed
   before the command resolves, whatever happens.
7. **Banks** (§One bank), in config order. A problem of one bank is not a refusal.
8. **Stop before the run.** When `stopped()` is true, the command is refused.
9. **Run**: `runImport`, called once. `limit-above-fact` and `too-many-sync-times` are refusals.
10. **Accounts without a route**: their lines, then the exit code.

<a id="one-bank"></a>

#### One bank

A bank on the route that has no configured account is left out: none of its secrets is read, and it has no line. For every
other bank on the route, in this order:

1. **Profile**: `checkBank(bank, profiles)`. An error is a problem of the bank, and the bank is **left out** of the run:
   without valid rules nothing of it can be parsed. Steps 2 and 3 are not done.
2. **Credentials**: the bank's `credentials_ref` as text, then `createSigner`. An error is a problem of the bank.
3. **Consent**: `readBankConsent(store.consents, bank.id, accountIds)`, with the configured accounts of the bank in config
   order. This is also done after a problem in step 2. An error is a problem of the bank.
4. **Route**: `createEnableBankingRoute` with the adapter of `createEnableBankingAdapter`, the profile of step 1, the
   config's `ingest` and the links of step 3. Each bank has its own signer.

After a problem in step 2 or 3, the bank still goes to `runImport`, but with `consent` null and no links. So no request is
sent for it, and a response left over from an earlier run is still imported. Each problem is written on `err` when it is
found, so a bank can have two such lines. A consent that is simply not there (`consent` null without an error) is not a
problem of the bank: its accounts get `no-consent`.

Each secret and each bank's stored consent is read once per command. The adapter gets `http`, `now` and `sleep` from `io`, and its
log writes one line per request.

#### Input of the run

| Field of `ImportRunInput` | From |
|---|---|
| `banks` | the banks of §One bank that are not left out, in config order. `accounts` holds the configured accounts of the bank in config order; `linked` is true when `links` has the account |
| `times`, `timezone` | config `sync.times`, `sync.timezone` |
| `factMaxPerDay` | fact `enable_banking.background_fetches_per_day` |
| `configMaxPerDay` | config `sync.max_fetches_per_day`, or null when it is absent |
| `window` | config `ingest.fetch.overlap_days` and `ingest.fetch.first_fetch_days` |
| `rawRetentionDays` | config `ingest.fetch.raw_retention_days` |
| `rateLimitPauseMinutes` | fact `enable_banking.rate_limit_pause` |

- The first of the two facts must have the unit `fetches_per_day`, the second `minutes`, and each value must be at least 1;
  else the fact is `invalid`. A fact with the value "unknown", or that the file does not have, is `unknown`. There is no
  default in code for either.
- `ImportDeps` are `store.imports`, `io.now`, `io.stopped` and a `report` that writes the account's line at once.

#### Accounts without a route

They are the configured accounts of every bank on another route, and of every bank that §One bank left out. Each gets one
line, in config order of the accounts, after the lines of the run: `skipped, no-route` for a bank on another route, and
`skipped, bank-problem` for a bank that was left out. No request is sent for them. A route for the SB1 adapter does not
exist yet (§Out of scope).

#### Stop signal

- `stopped()` is read once in step 8, and then by `runImport` before each account. The account that has started is finished,
  and the later ones get `stopped`. Waiting requests are not cut off, and retries go on.
- When at least one account got `stopped`, `stopped by a signal` is written on `err` after the last line of the run. A signal
  after the last account has started changes nothing, not even the exit code.
- **Longest time.** After a signal, the command needs at most the time of one account's fetch, plus the store's short work:

  `(max_pages + 1) × ((max_retries + 1) × request_timeout_ms + max_retries × retry_backoff_ms)` milliseconds,

  with the fields of `adapters.enable_banking`: at most `max_pages` pages of transactions and one balance, each with its
  retries. With the synthetic values 50, 2, 10000 and 1000 this is 51 × 32000 = 1632000 ms, about 27 minutes. That is
  the case where every try but the last one of each page runs into its time limit; a normal fetch takes seconds [L].

#### Output

Every line of `out` and `err` is one of the forms below. `<account>` and `<bank>` are ids from the config, `<n>` is a decimal
integer, and `<reason>`, `<kind>` and `<code>` are values of the types in `src/ingest`, `src/adapters/enable-banking`,
`src/secret-refs`, `src/consent-command` and `src/store`. Nothing else is printed: no amount, balance, date, description,
record id, consent id, `uid`, session id, address, token or secret, and no text from a bank. The one path is that of the
config file, in the lines of `formatConfigIssues`.

On `out`: one line per configured account, unless the command was refused or ended by an exception.

| When | Line |
|---|---|
| each account | `<account>: <fetch><leftover><import>` |
| there is no account | `no account is configured` |

`<fetch>` is the outcome of the fetch:

| `FetchOutcome` | Text |
|---|---|
| `skipped` | `skipped, <reason>` |
| `attempted` | `fetched, transactions <ok, kind or code>, balance <ok, kind or code>` |
| `error` | `error, <code>` |

- `<reason>` is a `SkipReason`, or `bank-problem` or `no-route`. For an account of a bank with a problem in step 2 or 3 of
  §One bank, `bank-problem` is written in place of `no-consent`: the consent can be fine, and the line about the bank tells
  the cause.
- `<leftover>` is empty when `retried` is null; else `; leftover: <parts>`.
- `<import>` is empty when `imported` is null; else `; import: <parts>`.
- `<parts>` is `transactions <t>, balance <b>`. `<t>` is `none`, `inserted <n> updated <n> events <n> left out <n>`, or
  `failed <code>`. `<b>` is `none`, `saved` or `failed <code>`.

On `err`, each line starts with `finance import: `:

| When | Rest of the line |
|---|---|
| each request (the adapter's log) | `call <op>, status <n or ->, attempt <n>` |
| step 1 of §One bank | `<bank>: <kind>` |
| step 2 of §One bank | `<bank>: the credentials cannot be used: <kind>`, with the kind of the secret's error or `invalid-credentials` |
| step 3 of §One bank | `<bank>: the stored consent cannot be read: <storage or stored-invalid>` |
| an account got `stopped` | `stopped by a signal` |
| refusals and exceptions | the messages of §Messages |

#### Messages

After `finance import: `. A message of several lines is one call of `err` per line.

| Cause | Message |
|---|---|
| Arguments | `the command takes no arguments` |
| Config | the lines of `formatConfigIssues` |
| No `ingest.fetch` | `ingest.fetch is not in the config` |
| Facts | `facts: cannot be read`; `fact <id>: <unknown or invalid>` |
| Secrets | the text of `formatSecretError` |
| Store | `store: <kind>` |
| Stop before the run | `stopped by a signal before the run` |
| `limit-above-fact` | `sync.max_fetches_per_day is above the fact enable_banking.background_fetches_per_day` |
| `too-many-sync-times` | `sync.times has <n> times, but the daily limit is <n>` |
| Exception | `unexpected error` |

#### Exit codes

- **0**: every configured account was imported or had nothing to do. For each account all of this holds: the fetch is
  `skipped` with `not-due`, `daily-limit`, `paused` or `busy`, or `attempted` with `ok` for both parts; and neither
  `retried` nor `imported` has a `failed` part. Also 0 when no account is configured.
- **1**: refused (§Order of a command). No request was sent.
- **2**: everything else. So also: a `no-route` or `bank-problem`, `no-consent`, `consent-expired`, `not-linked`, `clock`,
  `stopped`, an `error`, a fetch of which one part failed, a failed import, and a failed import of a leftover response.

Counts never change the code: neither events nor items that were left out. After a rate limit, the run that got it gives 2,
and the later ones that only wait give 0.

#### Failures

- `runImportCommand` never rejects and never throws. An exception from `out` or `err` is ignored, and the command goes on.
- Any other exception ends the command with `unexpected error` and no further line. The text of the exception is never used.
  The exit code is 1 when no request was given to `http` and no account's line was written before it; else 2.
- A `RangeError` of `runImport`, for example when `now` gives no valid time at the start of the run, is such an exception
  and gives 1. An `http` that throws is handled by the run (`unexpected` for both parts), and so is a `stopped` or a `now`
  that throws during it (`src/ingest/SPEC.md` §Order of a run).
- An exception from closing the store is ignored: the exit code tells what was done.
- The command has no lock of its own. Two commands at the same time are safe (`busy`), and so is a command that is ended by
  force: an attempt that was saved counts, so its sync time is then not fetched again, and a response that was stored is
  imported by the next run (`src/ingest/SPEC.md` §Order of a run).

#### Input from outside

| Input | Missing, malformed or too large |
|---|---|
| Arguments, config, facts, secrets, store file | refused (§Messages); the limits are those of `src/config`, `src/facts`, `src/secret-refs` and `src/store` |
| Profile, credentials, stored consent | a problem of that bank only (§One bank) |
| Stored state, raw responses, records | an outcome of that account (`src/ingest/SPEC.md` §Order of a run) |
| Answers of the aggregator | an outcome of that account; a body above `MAX_RESPONSE_BYTES` is a `network` error (`src/adapters/enable-banking/SPEC.md`) |

#### Imports and disk

`src/import-command` imports only the index files of `src/core`, `src/config`, `src/facts`, `src/secret-refs`, `src/store`,
`src/adapters/enable-banking`, `src/ingest` and `src/consent-command`. From the last one it uses only `readBankConsent` and
`aggregatorOptions`. It imports no package and no `node:` built-in, and adds no dependency. Only the file
`src/import-command/start.ts` imports `src/secret-refs` (`src/secret-refs/SPEC.md` SR1). The one exception to these rules is
the entry file `main.ts` (T081).

<a id="entry-file"></a>

### Entry file

`main.ts` is the program behind the command (T081). It exports nothing, no other file imports it, and it holds no logic of
the import.

| Command | Runs |
|---|---|
| `pnpm finance:import` | `node --disable-sigusr1 src/import-command/main.ts` |

It does these steps in order, as `src/push-command/SPEC.md` §Entry file does, with the prefix `finance import: `:

1. **Check the start.** When `process.execArgv` does not hold `--disable-sigusr1`, it writes `finance import: start Node.js
   with --disable-sigusr1` to stderr and ends with exit code 1. It has then read no argument, variable or file, and has
   loaded no other file of the app. The flag in `NODE_OPTIONS` alone is refused too.
2. **Output.** An error of the standard output or standard error is ignored, so a closed output never ends a run halfway.
3. **Signals.** The first SIGINT, SIGTERM or SIGHUP makes `stopped()` true. The handlers stay, so later ones are ignored
   until the command is done. Node.js takes the handlers away about 2 ms before the process is gone [L, tried for the push
   command]; a signal in those last moments ends the process by the signal, when everything is already done.
4. **Load** `src/import-command/index.ts` and `src/adapters/enable-banking/index.ts`, with a relative `.js` specifier retried
   as `.ts`. When loading fails, it writes `finance import: unexpected error` and ends with exit code 1, without the error's
   text.
5. **Run** `runImportCommand` with: `args` = the arguments after the program file; `env` = the process's environment;
   `repoDir` = the repository's directory, from the location of `main.ts` and never from the working directory;
   `factsPath` = `<repoDir>/data/facts.json`; `out` and `err` = one line plus a line feed to stdout and stderr; `stopped`;
   `now` = the system clock; `sleep` = a timer; and `http` = `createHttpClient(globalThis.fetch)`.
6. **End** with its result as the exit code. The process is not ended by force: it ends when nothing is left to do.

`main.ts` may import `node:module` and `node:path` besides the two index files, and is the only file of the module that uses
the global `process`, `globalThis` and `import.meta`.

<a id="starting-the-command"></a>

#### Starting the command

Requirements for whoever starts the command. The app checks only the first one:

- Node.js gets `--disable-sigusr1` on its command line. No option that opens the inspector is used, not even through
  `NODE_OPTIONS`.
- A scheduler or script runs `node --disable-sigusr1 <repository>/src/import-command/main.ts` itself and does not go through
  `pnpm`, which can lose the exit code after a signal (`src/push-command/SPEC.md` §Starting the command). The `package.json`
  script is for use by hand.
- `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` are in its environment. No secret is, and none is an argument.
- It is started often, for example every 10 minutes. The time between two starts is how late a fetch can be after its sync
  time. A start when nothing is due sends no request. A sync time that was missed is caught up (`src/ingest/SPEC.md` §When a
  fetch is due).
- A new start while an earlier one still runs is safe, but not useful. A scheduler that can leave it out does so.
- Exit code 2 is not a crash: starting again at once does not help, because the next try waits for the next sync time. A
  scheduler that reports failures reports 1 and 2.
- After its stop signal, a service manager waits for the longest time of §Stop signal before it sends SIGKILL. A shorter wait
  does no harm to the stored data (§Failures), but the fetch in progress can then be lost until the next sync time.

<a id="check-by-hand"></a>

#### Check by hand

Done by the user of the app before first use, never by an AI session or a test. It does not hold back the merge. It uses the
aggregator's test bank with synthetic data [V] (fact `enable_banking.mock_aspsp`), a test store, a test config, and a consent
given with the consent command. The results go in the task file of T081: `ok` or a generic description, never a host, address,
id, key, path or real value.

| # | Step | Expected |
|---|---|---|
| H1 | The command with a new test store that holds only the consent | exit 0; each linked account `fetched, transactions ok, balance ok`, with an `import:` part |
| H2 | The same command again at once | exit 0; each account `skipped, not-due`; no `call` line |
| H3 | The command with a test store without a consent | exit 2; each account `skipped, no-consent`; no `call` line |
| H4 | Ctrl+C right after the first `call` line, with `node` directly, a new test store and at least two linked accounts | the first account is finished; the later ones `skipped, stopped`; exit 2 |
| H5 | A start by the scheduler that will be used | the scheduler reports the same exit code as a start by hand |
| H6 | Read the output of every step, also where the scheduler keeps it | no amount, token, name, address or other personal detail |

## Acceptance criteria

### Import command (T080)

Tests use temporary directories for the config, the secrets, the store and a synthetic facts file, RSA keys made by the test,
a fixed clock, a real store, and a fake `HttpClient` that plays the aggregator. The real adapter runs on top of it. The
consents are saved with `consents.save`. No test uses the internet, a real key or the instance config.

- [ ] IC1 `src/import-command/index.ts` exports exactly `runImportCommand` and the type `ImportCommandIo`. The module imports
      only what §Imports and disk allows, `start.ts` is its only file that imports `src/secret-refs`, and `package.json` has
      no new dependency. The test-writer adds `src/import-command/start.ts` to the list of importers in the approved test of
      SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included.
- [ ] IC2 Each of these gives 1 with its message of §Messages, nothing on `out`, no request and no changed row of the import
      data or `bank_consents`: an argument; an unset `FINANCE_CONFIG`; a config that is not valid; a config without
      `ingest.fetch`; a facts file that is missing; each of the eight facts of step 4 with the value "unknown", left out of
      the file, and with a value or unit of the wrong form in a file that `loadFacts` accepts; each of the two facts of
      §Input of the run with the value 0; an unset
      `FINANCE_SECRETS_DIR`; a missing store path and store key; a wrong store key; a `sync.max_fetches_per_day` above the
      fact; and more `sync.times` than the daily limit. With two causes, the first one in the order of §Order of a command is
      reported.
- [ ] IC3 With accounts only at a bank on another route, the command prints `skipped, no-route` for each and gives 2. Without
      any account it prints `no account is configured` and gives 0. Both hold with `FINANCE_SECRETS_DIR` unset, without
      `adapters.enable_banking` and with a `factsPath` that does not exist; no store file is made and no request is sent.
- [ ] IC4 The run uses the values of §Input of the run. The first request of an account without data has `date_from` =
      today − `first_fetch_days` and `date_to` = today in `sync.timezone`, and a later one starts `overlap_days` before the
      end of the last imported window. An account is due at a time of `sync.times` and not one minute before. With four
      `sync.times`, `sync.max_fetches_per_day` 4 and the fact at 4 the command runs; without `sync.max_fetches_per_day` the
      fact is the limit. After a rate limit without a time, the account is `paused` for the minutes of the fact. A raw
      response older than `raw_retention_days` is gone after a command.
- [ ] IC5 Every request is a `GET` under the base URL of the facts, for the `uid` of a linked account. With two banks that have
      different credentials, each request's token has the `kid` of its own bank. Retries, pages and time limits are those of
      `adapters.enable_banking`: with `max_retries` 1, a 503 is followed by `sleep(retry_backoff_ms)` and one more request.
- [ ] IC6 After N1, `storedRecords` has the records of the answers, and each balance is saved for the day. A second command at
      once sends no request and changes no record. The rows of `bank_consents` are unchanged by every command. A renewed
      consent (a new id and new uids for the same accounts) is used by the next command.
- [ ] IC7 For each of these, the bank's line of §Output is written, its accounts get `skipped, bank-problem`, no request is
      sent for it, another bank on the route is imported as usual, and the result is 2: a `dedup_fields` entry that
      `checkBank` refuses; a missing credentials file; credentials without a key; a stored consent that is not valid. With both
      wrong credentials and an invalid stored consent, both lines are written, the credentials first.
- [ ] IC8 A response left over from an earlier run is imported, and shows as `leftover`, when the bank has a problem with its
      credentials or its stored consent. With a problem of `checkBank` it stays in the store unchanged, and the first command
      after the repair of the config imports it.
- [ ] IC9 Every line of `out` and `err` has a form of §Output or §Messages. The accounts of the run come first, in the order of
      banks and accounts in the config, each line written before the first request of the next account; then come the accounts
      without a route. When the command is neither refused nor ended by an exception, each configured account has exactly one
      line. With markers in amounts, descriptions, the `uid`s, the consent id, the session id, the credentials, the error
      texts of the answers, the arguments, the institution and every path but that of the config file, no line holds a marker.
- [ ] IC10 The exit code follows §Exit codes: 0 for each of `not-due`, `daily-limit`, `paused`, `busy` and a complete import,
      alone and together, also with events and with items left out; 2 for each other reason, for `error`, for one failed part
      of a fetch, for a failed import and for a failed leftover with `not-due`, each beside an account that was imported.
      `accountLine` and `needsAttention` are tested for every `SkipReason`, every kind of `FetchOutcome`, and every kind of
      both parts of `retried` and `imported`. A command is run for those that a fake clock, `http` or stored data can give.
- [ ] IC11 A stop signal that has come before step 8 gives 1 and no request. One during a request gives N9, and one during the
      last account changes neither the lines nor the code. The command resolves with 0, 1 or 2, and the store is closed (the
      process has no open file at the store's path), also when `out` and `err` throw on every line, when `http` rejects, when
      `now` or `stopped` throws at its first call (1, `unexpected error`), and after every refusal from step 7 on.
- [ ] IC12 The examples N1 to N12 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

### Entry file (T081)

Tests start `main.ts` as a child process with `--disable-sigusr1` unless stated, from another working directory. They must
never reach the aggregator. So every test that gets past step 3 of §Order of a command starts a **copy of the program** in a
temporary directory, with the packages of the repository and a synthetic `data/facts.json`. Its base URL is
`https://127.0.0.1:<port>`, a small TCP server of the test. "The closing server" ends each connection at once. "The silent
server" accepts connections and never answers, so a request ends at `request_timeout_ms`. Neither needs a certificate.
IC2 to IC12 still hold.

- [ ] IE1 (amends IC1) `src/import-command/main.ts` exists, exports nothing and is imported by no file. It imports only
      `node:module`, `node:path` and the index files of its own module and of `src/adapters/enable-banking`. Every other file
      of the module still meets IC1: no built-in, no global `process`, no `import.meta`. `index.ts` exports no new name.
      `package.json` has the script `finance:import` with exactly `node --disable-sigusr1 src/import-command/main.ts` and no
      new dependency, and its other scripts are unchanged.
- [ ] IE2 Without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS`, the command gives 1, an empty stdout and on
      stderr only `finance import: start Node.js with --disable-sigusr1`. This also holds with an argument and without
      `FINANCE_CONFIG`.
- [ ] IE3 The repository's own `main.ts` gives 1 with the message of §Messages for an argument and for an unset
      `FINANCE_CONFIG`, and 2 with `skipped, no-route` for a config with accounts only at a bank on another route.
- [ ] IE4 The copy, with a bank without a stored consent, gives 2 and `skipped, no-consent` for each account, and the server
      gets no connection. With a secrets directory inside the copy it is refused with 1. So `factsPath` and `repoDir` come
      from the location of `main.ts`.
- [ ] IE5 With a linked account and the closing server, the command gives 2, `fetched, transactions network, balance network`
      for that account, and a `call` line with status `-` for each request. So the real HTTP client is used. Started again at
      once, it gives 0 and `skipped, not-due`, and the server gets no further connection: the real clock and the store are
      used. The test's `sync.times` are not within the minutes after its start.
- [ ] IE6 While the command waits for the silent server, each of SIGINT, SIGTERM and SIGHUP, sent once, lets the first account
      end with `network` for both parts. The second account gets `skipped, stopped`, stderr has `finance import: stopped by a
      signal`, and the process ends by itself with exit code 2. The same holds when the three signals are sent again and again
      while the first request waits.
- [ ] IE7 While the command waits for the silent server, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the
      process listens on no port, and it goes on running. The same check on a small test program without the flag does see an
      inspector.
- [ ] IE8 When the reading ends of stdout and stderr are closed before the first line, the command with the closing server
      still gives 2, and the store holds the attempt of each linked account.
- [ ] IE9 In a copy of the program files where a needed package cannot be found, the command gives 1 and on stderr only
      `finance import: unexpected error`, with no path.
- [ ] IE10 The examples M1 to M5 pass as tests; every fixture carries `"_synthetic": true` where it has a place for it.

Not a test, but needed before first use: the steps of §Check by hand.

## Invariants

Property tests with generated configs, stored consents, answers of the fake `HttpClient`, clocks and stop signals:

- `runImportCommand` resolves with 0, 1 or 2 and never rejects.
- Exit code 1 means that no request was given to `http`, and that no row of the import data or of `bank_consents` changed.
- When the code is 0, or 2 without `unexpected error`, `out` has exactly one line per configured account (or the one line
  `no account is configured`).
- For any sequence of commands, also with stops and answers that fail, each account has at most as many attempts per local day
  as the daily limit. No store call fails in these tests, so an attempt is one line with `fetched`.
- Every request is a `GET` whose URL starts with the base URL and holds the `uid` of an account that is linked in the consent
  of its bank. No request is sent for an account whose line is `skipped`.
- A problem of one bank changes no line of another bank's accounts.
- No line holds a marker from an amount, a text, an id of the aggregator, a secret, an argument or an answer.

For the entry file (checked by IE2 to IE9, because every case starts a process): the exit code is always 0, 1 or 2, unless
the process is ended by a signal that it does not handle, or by a stop signal in the last moments.

## Synthetic examples

Every file and fixture carries `"_synthetic": true` where it has a place for it. All values are invented. Setup, unless
stated:

- Config: `bank-b` on the route with the accounts `acc-003` and `acc-004`; `sync.times` `["06:00", "16:00"]`, `sync.timezone`
  `"Europe/Oslo"`, no `sync.max_fetches_per_day`; `ingest.fetch` with overlap 10, first fetch 90 and retention 30; the profile
  has `balance_type` `"ITAV"` and the dedup fields of `config/example.json`; `max_retries` 0, `max_pages` 50.
- Facts file: the six facts of `aggregatorOptions`, `enable_banking.background_fetches_per_day` 4 and
  `enable_banking.rate_limit_pause` 60. These are test values; the app reads the real ones from `data/facts.json`.
- Store: a consent of `bank-b` until 2026-12-31T00:00:00.000Z that links `acc-003` to `uid-3` and `acc-004` to `uid-4`.
- Answers: `acc-003` has booked 2026-03-09 −45.00 NOK "COFFEE 1" and the balance 1200.00 NOK; `acc-004` has no items and the
  balance 0.00 NOK.
- Times are local, on 2026-03-10. Lines on stderr are shown without `finance import: `; `call` lines are left out except in N1.

| # | Situation | stdout | stderr | Exit |
|---|---|---|---|---|
| N1 first import | 06:05 | `acc-003: fetched, transactions ok, balance ok; import: transactions inserted 1 updated 0 events 0 left out 0, balance saved`; `acc-004: fetched, transactions ok, balance ok; import: transactions inserted 0 updated 0 events 0 left out 0, balance saved` | `call transactions, status 200, attempt 1`; `call balances, status 200, attempt 1`; the same two again | 0; `date_from` 2025-12-10, `date_to` 2026-03-10 |
| N2 not due | N1, then 06:20 | `acc-003: skipped, not-due`; `acc-004: skipped, not-due` | nothing; no request | 0 |
| N3 rate limit | N1, then 16:00, both requests for `acc-003` get 429 without a time; then 16:15 | 16:00: `acc-003: fetched, transactions rate-limited, balance rate-limited`; `acc-004: fetched, …` as in N1. 16:15: `acc-003: skipped, paused`; `acc-004: skipped, not-due` | nothing else | 2; then 0 |
| N4 no consent | 06:05, no stored consent | `acc-003: skipped, no-consent`; `acc-004: skipped, no-consent` | nothing; no request | 2 |
| N5 consent ended | 06:05, the first request gets 401 with the code `EXPIRED_SESSION` | `acc-003: fetched, transactions consent-expired, balance consent-expired`; `acc-004: skipped, consent-expired` | nothing else; one request | 2 |
| N6 one bank's credentials | 06:05; the secret of `bank-b` is `not a key`; `bank-c`, also on the route, has `acc-005` with its own secret, a consent and the answers of `acc-004` | `acc-003: skipped, bank-problem`; `acc-004: skipped, bank-problem`; `acc-005: fetched, …` as `acc-004` in N1 | `bank-b: the credentials cannot be used: invalid-credentials` | 2 |
| N7 no route | 06:05; the config begins with `bank-a`, adapter `sb1`, with `acc-001` | the two lines of N1, then `acc-001: skipped, no-route` | nothing else | 2 |
| N8 failed import | 06:05, the item of `acc-003` is in `EUR`; then 06:20 | 06:05: `acc-003: fetched, transactions ok, balance ok; import: transactions failed unsupported-currency, balance saved`; `acc-004` as in N1. 06:20: `acc-003: skipped, not-due; leftover: transactions failed unsupported-currency, balance none`; `acc-004: skipped, not-due` | nothing else | 2; then 2 |
| N9 stop | 06:05; the signal comes during the first request for `acc-003` | `acc-003` as in N1; `acc-004: skipped, stopped` | `stopped by a signal`; two requests | 2 |
| N10 limits | `sync.max_fetches_per_day` 5; then 1 | nothing | `sync.max_fetches_per_day is above the fact enable_banking.background_fetches_per_day`; then `sync.times has 2 times, but the daily limit is 1` | 1; then 1 |
| N11 broken clock | `now` gives an invalid `Date` from the start | nothing | `unexpected error`; no request | 1 |
| N12 unknown fact | `enable_banking.rate_limit_pause` has the value "unknown" | nothing | `fact enable_banking.rate_limit_pause: unknown` | 1 |

Entry file (T081): the same config and consent, with `request_timeout_ms` 3000, the consent's end 30 days after the real time
of the test, and `main.ts` started with `--disable-sigusr1` unless stated.

| # | Situation | stdout | stderr has | Exit |
|---|---|---|---|---|
| M1 no flag | `node src/import-command/main.ts` | nothing | only `finance import: start Node.js with --disable-sigusr1` | 1 |
| M2 argument | the argument `bank-b` | nothing | only `finance import: the command takes no arguments` | 1 |
| M3 no consent | the copy, no stored consent | `acc-003: skipped, no-consent`; `acc-004: skipped, no-consent` | nothing from the command | 2 |
| M4 no answer | the copy, the closing server | `acc-003: fetched, transactions network, balance network`; the same for `acc-004` | 4 lines, each a `call` with status `-` and attempt 1 | 2 |
| M5 stopped | the copy, the silent server, SIGTERM during the first request | `acc-003: fetched, transactions network, balance network`; `acc-004: skipped, stopped` | `finance import: stopped by a signal` | 2 |

## Config options

No new config option and no argument. The command reads these existing fields (`src/config/SPEC.md`); all values are synthetic:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `banks[]`, `profiles`, `accounts[]` | lists, object | required | the banks on the route, their rules, `credentials_ref` and accounts | see `config/example.json` |
| `ingest.fetch` | object | absent: the command refuses to start | windows and retention | `{ "overlap_days": 10, "first_fetch_days": 90, "raw_retention_days": 30 }` |
| `ingest.pending_*` | integers | required | matching rules, passed to the route | `5` |
| `sync.times`, `sync.timezone` | `HH:MM[]`, zone | required | when an account is due | `["06:00", "16:00"]`, `"Europe/Oslo"` |
| `sync.max_fetches_per_day` | integer ≥ 1 | the fact `enable_banking.background_fetches_per_day` | lowers the daily limit | `2` |
| `adapters.enable_banking` | object | required with a bank on the route | retries, pages and time limits | see `config/example.json` |
| `store.path_ref`, `store.key_ref` | secret references | required | the store | `"secret:store-path"` |

Facts, by id: the six of `aggregatorOptions` (`enable_banking.api.base_url`, `.jwt_issuer`, `.jwt_audience`,
`.jwt_max_lifetime_seconds`, `.rate_limited_codes`, `.consent_expired_codes`), `enable_banking.background_fetches_per_day` and
`enable_banking.rate_limit_pause`. All eight have a value [V]. When a later check sets one to unknown, the command refuses to
start until it is known.

The store's busy timeout and `maxScenarioBytes` are technical constants that the plan chooses, as in the other commands.

## Out of scope

- A route for the SB1 adapter, until that adapter has a spec. Until then its accounts are `no-route`.
- Any change to the due rule, the order of a run, the import of a stored response or the aggregator route (`src/ingest`).
- Fetching on demand, importing one bank only, and a preview: the command takes no arguments.
- Service, timer or other installation files, and a schedule inside the app.
- Cutting off a request at a stop signal.
- Sending an outcome or an event anywhere (alerts), the balance check (reconcile), and reading stored records in the push
  command.
- Printing when a consent ends or an account is due next: `status` of the consent command shows the first.
- Repairing a stored state or consent that is not valid, and removing the data of accounts that are no longer configured.
- One shared file for the start check, the resolve hook and the signals of the entry files, and one for the start of the
  commands.

## Open questions

- An instance with an account at a bank without a route gets exit code 2 from every run, so its exit code cannot show a new
  problem; the lines still do. A config option to accept such accounts could change that [U]. The planned route for the SB1
  adapter would remove the case.
- What counts against a bank's daily limit is unknown [?] (fact `enable_banking.access_limit_unit`). While it is, the command
  counts attempts, as `src/ingest/SPEC.md` §When a fetch is due says; when a bank is stricter, its accounts get
  `rate-limited` and then `paused`.
- The HTTP client of Node.js has a time limit of its own for making a connection [L]. When it is shorter than
  `request_timeout_ms`, a request ends earlier, with the same kind `network`. The longest time of §Stop signal still holds.
- Whether a scheduler or its log keeps the output for long is part of the installation [U]. The lines hold no financial data,
  but the ids of accounts and banks from the config, and when the accounts were fetched.
