# Import command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The composition root of one import run. An outside scheduler starts it often (ADR 0019). It reads the instance config, the
facts and the secrets, builds one route per configured bank, calls `runImport` once (`src/ingest/SPEC.md` §Schedule), prints
one line per account without financial data, and gives an exit code. Which accounts are due, the daily limit, pauses and
crashes are the work of `runImport`; this module repeats none of it.

The command comes in two parts, each specified, tested and merged on its own:

1. `runImportCommand`, with everything from the process injected (§Import command). T079 specifies it, and T080 builds it.
2. The entry file `main.ts`, the `package.json` script and how to start the command (§Entry file). T081 specifies and builds
   them.

Below, an "aggregator bank" is a configured bank with `adapter: "enable-banking"`, and an "SB1 bank" one with the adapter `sb1`. Both
adapters have a route, and one run imports both kinds. What differs for an SB1 bank is in § Banks on the SB1 route (specified in T185,
built by T186).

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
  /** Cryptographically secure random bytes; only the refresh of an SB1 bank uses them. */
  readonly randomBytes: (count: number) => Uint8Array;
};

/** Runs one import over every configured bank; resolves with the exit code. Never rejects. */
export function runImportCommand(io: ImportCommandIo): Promise<0 | 1 | 2>;
```

Internal (T080), in `src/import-command/output.ts`. They are not exported from `index.ts`; only this module and its tests
import them, because some outcomes, such as `busy`, cannot be brought about at will through `io`:

```ts
/** The line of one account (§Output). `bankProblem`: its bank had a problem in step 2 or 3 of §One bank, or in step 2, 3 or 4 of §One SB1 bank. Pure. */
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
3. **Nothing to import.** When no account is configured, the command reads no fact and no secret, opens no store and sends no
   request. It prints `no account is configured` and ends with exit code 0.
4. **Facts**: `loadFacts(factsPath)`; then, when an aggregator bank has an account, `aggregatorOptions`
   (`src/consent-command/SPEC.md` §Start of a command); then the two facts of §Input of the run, in the order given there. The facts
   that only an SB1 bank needs are used in step 7 (§ Which banks, facts and secrets).
5. **Secrets**: `openSecrets(env, repoDir)`, then `store.path_ref` as a path and `store.key_ref` as a key of 32 bytes.
6. **Store**: `openStore`. The key is overwritten with zeros once `openStore` has returned. From here on the store is closed
   before the command resolves, whatever happens.
7. **Banks** (§One bank, § One SB1 bank), in config order, whatever their route. A problem of one bank is not a refusal.
8. **Stop before the run.** When `stopped()` is true, the command is refused.
9. **Run**: `runImport`, called once. `limit-above-fact` and `too-many-sync-times` are refusals.
10. **After the run**: the lines about a new login (§ Lines and exit codes of the SB1 route), those of §Accounts that are not in the
    run, then the exit code.

<a id="one-bank"></a>

#### One bank

This part is about aggregator banks; § One SB1 bank has the steps for the others. An aggregator bank that has no configured account is
left out: none of its secrets is read, and it has no line. For every other aggregator bank, in this order:

1. **Profile**: `checkBank(bank, profiles)`. An error is a problem of the bank, and the bank is **left out** of the run:
   without valid rules nothing of it can be parsed. Steps 2 and 3 are not done.
2. **Credentials**: the bank's `credentials_ref` as text, then `createSigner`. An error is a problem of the bank.
3. **Consent**: `readBankConsent(store.consents, bank.id, accountIds)`, with the configured accounts of the bank in config
   order. This is also done after a problem in step 2. An error is a problem of the bank.
4. **Route**: `createEnableBankingRoute` with the adapter of `createEnableBankingAdapter`, the profile of step 1, the
   config's `ingest` and the links of step 3. Each bank has its own signer.

After a problem in step 2 or 3, the bank still goes to `runImport`, but with `consent` null and no links, and the adapter of its
route refuses every fetch, because without credentials there is no signer to make the real one with. So no request is sent
for it, and a response left over from an earlier run is still imported. Each problem is written on `err` when it is found, so a bank can have two such lines. A consent that is simply not there (`consent` null without an error) is not a
problem of the bank: its accounts get `no-consent`.

The store path and the store key are read once per command, and the credentials and the stored consent once per bank. Banks may
name the same `credentials_ref`: it is then read for each of them, and when it cannot be used, each of them has the problem and
its own line. The adapter gets `http`, `now` and `sleep` from `io`, and its log writes one line per request.

#### Input of the run

| Field of `ImportRunInput` | From |
|---|---|
| `banks` | the banks of §One bank and of § One SB1 bank that are not left out, in config order. `accounts` holds the configured accounts of the bank in config order; `linked` is true when `links` has the account |
| `times`, `timezone` | config `sync.times`, `sync.timezone` |
| `factMaxPerDay` | fact `enable_banking.background_fetches_per_day` |
| `configMaxPerDay` | config `sync.max_fetches_per_day`, or null when it is absent |
| `window` | config `ingest.fetch.overlap_days` and `ingest.fetch.first_fetch_days` |
| `rawRetentionDays` | config `ingest.fetch.raw_retention_days` |
| `rateLimitPauseMinutes` | fact `enable_banking.rate_limit_pause` |

- The first of the two facts must have the unit `fetches_per_day`, the second `minutes`, and each value must be at least 1;
  else the fact is `invalid`. A fact with the value "unknown", whatever its unit, or that the file does not have, is
  `unknown`. There is no default in code for either.
- `ImportDeps` are `store.imports`, `io.now`, `io.stopped` and a `report` that writes the account's line at once.

#### Accounts that are not in the run

They are the configured accounts of every bank that was left out: by step 1 of §One bank, or by step 1 of § One SB1 bank. Each gets the
line `skipped, bank-problem`, in config order of the accounts, after the lines of the run. No request is sent for them. Before T186
this part was called "Accounts without a route".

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

  That is the time for an account at an aggregator bank. § Stop signal on the SB1 route has the one for an account at an SB1 bank. The
  longest time of the command is the higher of the two.

#### Output

Every line of `out` and `err` is one of the forms below, or for an SB1 bank one of § Lines and exit codes of the SB1 route. `<account>`
and `<bank>` are ids from the config, `<n>` is a decimal integer, and `<reason>`, `<kind>` and `<code>` are values of the types in
`src/ingest`, `src/adapters/enable-banking`, `src/adapters/sb1`, `src/secret-refs`, `src/consent-command` and `src/store`. Nothing else is printed: no amount, balance, date, description,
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

- `<reason>` is a `SkipReason`, or `bank-problem`. For an account of a bank with a problem in step 2 or 3 of §One bank, or in step
  2, 3 or 4 of § One SB1 bank, `bank-problem` is written in place of `no-consent`: the consent can be fine, and the line about the
  bank tells the cause.
- `<leftover>` is empty when `retried` is null; else `; leftover: <parts>`.
- `<import>` is empty when `imported` is null; else `; import: <parts>`.
- `<parts>` is `transactions <t>, balance <b>`. `<t>` is `none`, `inserted <n> updated <n> events <n> left out <n>`, or
  `failed <code>`. `<b>` is `none`, `saved` or `failed <code>`. After an answer that is not complete, ` incomplete` and its reasons
  follow the counts (§ Lines and exit codes of the SB1 route, Incomplete answers).

On `err`, each line starts with `finance import: `:

| When | Rest of the line |
|---|---|
| each request (the log of the bank's adapter) | `call <op>, status <n or ->, attempt <n>` |
| step 1 of §One bank | `<bank>: <kind>` |
| step 2 of §One bank | `<bank>: the credentials cannot be used: <kind>`, with the kind of the secret's error or `invalid-credentials` |
| step 3 of §One bank | `<bank>: the stored consent cannot be read: <storage or stored-invalid>` |
| steps 1 to 4 of § One SB1 bank | the forms of § Lines and exit codes of the SB1 route |
| an account got `stopped` | `stopped by a signal` |
| an SB1 bank needs a new login | the two forms of § Lines and exit codes of the SB1 route |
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
  `retried` nor `imported` has a `failed` part or a reason in `incomplete`. Also 0 when no account is configured.
- **1**: refused (§Order of a command). No request was sent.
- **2**: everything else. So also: a `bank-problem`, `no-consent`, `consent-expired`, `not-linked`, `clock`, `stopped`, an
  `error`, a fetch of which one part failed, a failed import, a failed import of a leftover response, and an answer that is not
  complete.

Counts never change the code: neither events nor items that were left out. On the SB1 route an answer with an item that was left out is
also not complete, and that is what gives 2. After a rate limit, the run that got it gives 2, and the later ones that only wait give 0.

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
  imported by the next run (`src/ingest/SPEC.md` §Order of a run). That is about the imported data. Ended by force during a refresh,
  an SB1 bank can need a new login (§ Stop signal on the SB1 route).

#### Input from outside

| Input | Missing, malformed or too large |
|---|---|
| Arguments, config, facts, secrets, store file | refused (§Messages); the limits are those of `src/config`, `src/facts`, `src/secret-refs` and `src/store` |
| Profile, credentials, stored consent | a problem of that bank only (§One bank, § One SB1 bank) |
| A setting or fact that only an SB1 bank needs | a problem of that bank only (§ One SB1 bank) |
| Stored state, raw responses, records | an outcome of that account (`src/ingest/SPEC.md` §Order of a run) |
| Answers of the aggregator | an outcome of that account; a body above `MAX_RESPONSE_BYTES` is a `network` error (`src/adapters/enable-banking/SPEC.md`) |
| Answers of an SB1 bank | an outcome of that account (§ Lines and exit codes of the SB1 route, Codes of the route) |

#### Imports and disk

`src/import-command` imports only the index files of `src/core`, `src/config`, `src/facts`, `src/secret-refs`, `src/store`,
`src/adapters/enable-banking`, `src/adapters/sb1`, `src/ingest` and `src/consent-command`. From the last one it uses only the six
names of § Imports for the SB1 route. It imports no package and no `node:` built-in, and adds no dependency. Only the file
`src/import-command/start.ts` imports `src/secret-refs` (`src/secret-refs/SPEC.md` SR1).

The one exception is the entry file `main.ts` (T081). It imports only this module's index file, the index file of
`src/adapters/enable-banking`, `node:module`, `node:path` and `node:crypto`. It is the only file of the module that uses the global `process`,
`import.meta`, the global `fetch`, the real clock and a timer.

<a id="entry-file"></a>

### Entry file

`main.ts` is the program behind the command (T081). It exports nothing, and no other file imports it. It holds no logic of the
import: it gives `ImportCommandIo` the parts of the real process, and everything else is `runImportCommand`.

| Command | Runs |
|---|---|
| `pnpm finance:import` | `node --disable-sigusr1 src/import-command/main.ts` |

```ts
// ---- main.ts: the program. It exports nothing. ----
```

It does these steps in order:

1. **Check the start.** Two checks, in this order. Each one that fails writes one line to stderr and ends with exit code 1, so
   there is never more than one line. No other file of the app has been loaded then.
   - **The flag.** When `process.execArgv` does not hold `--disable-sigusr1`, the line is `finance import: start Node.js with
     --disable-sigusr1` (ADR 0017: the process holds the store key and the signing key). It has then read no argument, variable
     or file. The flag in `NODE_OPTIONS` alone is refused too, because it is not in `process.execArgv` [L,
     `src/push-command/SPEC.md` §Entry file].
   - **The environment** (T082). When `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` is set, the line is `finance import: unset
     NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG`. The first can turn off the check of certificates, so that the signed token
     and the bank data could go to another server [L]. The second can print the path of each request, and so the `uid` of an
     account, to stderr [L]. "Set" means that the variable exists, whatever its value: `1` and an empty text are refused too.
     The line is always the same: it does not tell which of the two is set, and never repeats a value. It has then read only
     these two variables, and no argument or file.

   With `NODE_DEBUG` set to `module`, `esm` or `*`, Node.js itself writes lines to stderr before `main.ts` runs [L, tried on
   Node.js 26.13.1 on 2026-12-26]. The app cannot prevent that. It still refuses, and no request has been made by then.
2. **Output.** An error of the standard output or standard error, for example because the reading program is gone, is ignored.
   Without a listener it would end the process in the middle of the run with exit code 1 [L, tried on Node.js 26.13.1 on
   2026-12-26].
3. **Signals.** After the first SIGINT, SIGTERM or SIGHUP, `stopped()` is true for good. The handlers are never removed, so
   every later one of these signals is ignored: the account that has started is finished and its answer is stored (§Stop
   signal). Only SIGKILL, or another signal without a handler, ends the command at once; §Failures says what that can cost.
4. **Load** `src/import-command/index.ts` and `src/adapters/enable-banking/index.ts`. They are loaded only now, so a signal
   while they load counts as a stop before the run. As in `src/push-command/main.ts`, a relative `.js` specifier is retried as
   `.ts`. When loading fails, it writes `finance import: unexpected error` and ends with exit code 1, without the error's text.
5. **Run** `runImportCommand` with:

   | Field | Value |
   |---|---|
   | `args` | the arguments after the program file |
   | `env` | the process's environment |
   | `repoDir` | the repository's directory, from the location of `main.ts` and never from the working directory |
   | `factsPath` | `<repoDir>/data/facts.json` |
   | `out`, `err` | one line plus a line feed to stdout and stderr |
   | `stopped` | step 3 |
   | `now` | the current time |
   | `sleep` | resolves after that many milliseconds, by a timer |
   | `http` | `createHttpClient(globalThis.fetch)` |
   | `randomBytes` | `randomBytes` of `node:crypto` |

6. **End** with its result as the exit code. Steps 1 and 4 end in the same way. The command first waits until both outputs have
   taken everything that was written, or have failed, and then ends the process at once with `process.exit`. This differs from
   the push command, which ends when nothing is left to do. Here that can take long: after a request that ran into its time
   limit before the connection was made, Node.js goes on trying to connect, for about 10 s per such request [L, tried on
   26.13.1 on 2026-12-26]. The longest time of §Stop signal would then not hold. By now the store is closed and nothing else is
   left to finish.

The base URL of the aggregator and the addresses of an SB1 bank come from the facts file only. No config option, argument or
variable of the app names another one, and the command opens no listening port.

<a id="starting-the-command"></a>

#### Starting the command

Requirements for whoever starts the command, by hand or with a scheduler. The app checks only `--disable-sigusr1` and the two
variables of §Entry file, step 1:

- Node.js gets `--disable-sigusr1` on its command line. Other options that open the inspector, such as `--inspect`, are not
  used, not even through `NODE_OPTIONS`.
- A scheduler or service manager runs `node --disable-sigusr1 <repository>/src/import-command/main.ts` itself and does not go
  through `pnpm`, which can lose the exit code after a stop signal [L, `src/push-command/SPEC.md` §Starting the command]. The
  `package.json` script is for use by hand.
- The environment has `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. No secret is put in the environment or in an argument.
- The environment and the options hold nothing that weakens or shows the connection:
  - not `NODE_TLS_REJECT_UNAUTHORIZED`, which can turn off the check of certificates [L]. The app refuses to start with it;
  - not `NODE_DEBUG`, which can print the path of each request, and so the `uid` of an account, to stderr [L, tried on Node.js
    26.13.1 on 2026-12-26]. The app refuses to start with it;
  - not `NODE_EXTRA_CA_CERTS`, which makes Node.js trust more certificates [L]. The app does not check it;
  - not `--tls-keylog`. The app does not check it.
- It is started often, for example every 15 minutes. The time between two starts is how late a fetch can be after its sync
  time; most starts find nothing due, send no request and give 0. Starts that overlap are safe (§Failures).
- After exit code 1 or 2 it is not started again at once, but at the next planned time. A new start does not repeat a fetch
  that failed: that account is not due before its next sync time.
- After its stop signal, a service manager waits longer than the longest time of §Stop signal before it sends SIGKILL. Ending
  it earlier is safe for the imported data, but the answer that was on its way is lost, and that attempt counts for the day. During a
  refresh for an SB1 bank it can also cost the login, so that `give` is needed again (§ Stop signal on the SB1 route).

<a id="check-by-hand"></a>

#### Check by hand

The user of the app does this check once, **before first use**. It does not hold back the merge. No AI session and no automated
test does it. It uses the aggregator's test bank with synthetic data [V] (fact `enable_banking.mock_aspsp`), a test store and a
test config with at least two linked accounts, and a consent given with the consent command, whose entry file must exist first.

The result of each step (`ok`, or a generic description of the problem) and the date go in the table of the task file of T081:
never a host, address, id, key, path or real value. An account that was fetched is due again once a time of `sync.times` in the
test config has passed; the user of the app sets the times to fit the steps.

| # | Step | Expected |
|---|---|---|
| H1 | `pnpm finance:import` when every account is due | exit 0; each account `fetched, transactions ok, balance ok` with its import |
| H2 | The same command again at once | exit 0; each account `skipped, not-due`; no `call` line, so no request |
| H3 | `revoke` of the consent command, then the import | exit 2; each account `skipped, no-consent`; no `call` line |
| H4 | A new consent; when the accounts are due, start with `node` directly and press Ctrl+C at the first `call` line. When every account was done before that, repeat it once they are due again | the command ends by itself with exit 2; the account that had started is complete, a later one `skipped, stopped`; `stopped by a signal` |
| H5 | The scheduler starts the command as §Starting the command says, once when an account is due and once when none is | the scheduler reports exit code 0 both times, and its log has the lines of H1 and H2 |
| H6 | Read the output of every step, also in the scheduler's log | no amount, balance, description, token, address or personal detail |

If a step fails, a new task repairs it before first use.

## Acceptance criteria

### Import command (T080)

Tests use temporary directories for the config, the secrets, the store and a synthetic facts file, RSA keys made by the test,
a fixed clock, a real store, and a fake `HttpClient` that plays the aggregator. The real adapter runs on top of it. The
consents are saved with `consents.save`. No test uses the internet, a real key or the instance config. IC1 to IC3, IC5 to IC7, IC9, IE1,
IE3, IE11 and N7 are amended by T186 (§ Approved text and tests that change).

- [ ] IC1 `src/import-command/index.ts` exports exactly `runImportCommand` and the type `ImportCommandIo`. The module imports
      only what §Imports and disk allows, `start.ts` is its only file that imports `src/secret-refs`, and `package.json` has
      no new dependency. The test-writer adds `src/import-command/start.ts` to the list of importers in the approved test of
      SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included. Amended by T081: the entry file `main.ts`
      and its script are the exception (IE1). Amended by T186: the lists have the additions of § Imports for the SB1 route (IB1).
- [ ] IC2 Each of these gives 1 with its message of §Messages, nothing on `out`, no request and no changed row of the import
      data or `bank_consents`: an argument; an unset `FINANCE_CONFIG`; a config that is not valid; a config without
      `ingest.fetch`; a facts file that is missing; with an account at an aggregator bank, each of the eight facts of step 4 with the
      value "unknown", left out of the file, and with a value or unit of the wrong form in a file that `loadFacts` accepts (with
      accounts only at SB1 banks IB2 says which facts count); each of the two facts of
      §Input of the run with the value 0; an unset
      `FINANCE_SECRETS_DIR`; a missing store path and store key; a wrong store key; a `sync.max_fetches_per_day` above the
      fact; and more `sync.times` than the daily limit. With two causes, the first one in the order of §Order of a command is
      reported.
- [ ] IC3 Without any account the command prints `no account is configured` and gives 0. This holds with `FINANCE_SECRETS_DIR`
      unset, without `adapters.enable_banking` and with a `factsPath` that does not exist; no store file is made and no request is
      sent. With accounts only at an SB1 bank the command goes on (IB2), so without a facts file it is refused with `facts: cannot be
      read`.
- [ ] IC4 The run uses the values of §Input of the run. The first request of an account without data has `date_from` =
      today − `first_fetch_days` and `date_to` = today in `sync.timezone`, and a later one starts `overlap_days` before the
      end of the last imported window. An account is due at a time of `sync.times` and not one minute before. With four
      `sync.times`, `sync.max_fetches_per_day` 4 and the fact at 4 the command runs; without `sync.max_fetches_per_day` the
      fact is the limit. After a rate limit without a time, the account is `paused` for the minutes of the fact. A raw
      response older than `raw_retention_days` is gone after a command.
- [ ] IC5 (aggregator banks; IB3 is about SB1 banks) Every request is a `GET` under the base URL of the facts, for the `uid` of a linked account. With two banks that have
      different credentials, each request's token has the `kid` of its own bank. Two banks with the same `credentials_ref` are
      both imported. Retries, pages and time limits are those of `adapters.enable_banking`: with `max_retries` 1, a 503 is
      followed by `sleep(retry_backoff_ms)` and one more request.
- [ ] IC6 After N1, `storedRecords` has the records of the answers, and each balance is saved for the day. A second command at
      once sends no request and changes no record. The row of an aggregator bank in `bank_consents` is unchanged by every command;
      that of an SB1 bank changes only at a refresh (IB3). A renewed
      consent (a new id and new uids for the same accounts) is used by the next command.
- [ ] IC7 For each of these, the bank's line of §Output is written, its accounts get `skipped, bank-problem`, no request is
      sent for it, another aggregator bank is imported as usual, and the result is 2: a `dedup_fields` entry that
      `checkBank` refuses; a missing credentials file; credentials without a key; a stored consent that is not valid
      (`stored-invalid`); a stored consent that the store cannot open, because its row was changed (`storage`). With both wrong
      credentials and an invalid stored consent, both lines are written, the credentials first. When two banks name the same
      missing credentials file, each has its line, and the accounts of both get `bank-problem`.
- [ ] IC8 A response left over from an earlier run is imported, and shows as `leftover`, when the bank has a problem with its
      credentials or its stored consent. With a problem of `checkBank` it stays in the store unchanged, and the first command
      after the repair of the config imports it.
- [ ] IC9 Every line of `out` and `err` has a form of §Output, §Messages or § Lines and exit codes of the SB1 route (IB6, IB11). The
      accounts of the run come first, in the order of banks and accounts in the config, each line written before the first request of
      the next account; then come the accounts of the banks that were left out. When the command is neither refused nor ended by an
      exception, each configured account has exactly one line. With markers in amounts, descriptions, the `uid`s, the consent id, the session id, the credentials, the error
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

Tests start `main.ts` as a child process from an unrelated working directory, with `--disable-sigusr1` unless stated, and with
temporary directories, keys made by the test and synthetic values. IC2 to IC12 still hold.

No test may reach the aggregator, and the repository's own facts name it. So a test starts the repository's own `main.ts` only
where the command ends before the store is opened (IE2 and IE3). Every other test starts a **copy**: the program files in a
temporary directory, with a link to the installed packages and a synthetic `data/facts.json` whose base URL is
`https://127.0.0.1:<port>`. On that port, a small TCP server of the test never completes a TLS handshake, so no certificate is
needed. "The closing server" ends each connection after the first bytes, and gets one connection per request. "The silent
server" keeps it open and never answers; a request then ends at `request_timeout_ms`, and the next one can use the same
connection, so requests are counted by their `call` lines there [L, both tried on Node.js 26.13.1 on 2026-12-26 with
`createHttpClient`]. The account gets `network` for that part in both cases.

- [ ] IE1 (amends IC1) `src/import-command/main.ts` exists, exports nothing and is imported by no file. It imports only what
      §Imports and disk names for it, since T186 also `node:crypto`. Every other file of the module still meets IC1, and `index.ts` exports no new name.
      `package.json` has the script `finance:import` with exactly `node --disable-sigusr1 src/import-command/main.ts`, no other
      changed script and no new dependency.
- [ ] IE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the
      command gives 1, an empty stdout and on stderr only `finance import: start Node.js with --disable-sigusr1`. This also
      holds with an argument, without `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`.
- [ ] IE3 The repository's own `main.ts`: a config without any account gives 0 and `no account is configured`; an argument and an
      unset `FINANCE_CONFIG` each give 1 with the message of §Messages. With accounts at an aggregator bank and a secrets directory
      inside the repository, the command gives 1 and only the message of `formatSecretError` for that directory, so it has found
      the repository's own facts file and all eight facts have the right form. With accounts only at an SB1 bank and the same
      secrets directory the result is the same, so the two facts of §Input of the run have the right form there too. No case has a
      `call` line.
- [ ] IE4 A copy with the closing server gives E4: exit code 2, and the server got one connection for each `call` line. A second
      start at once gives E5: exit code 0 and no connection. A copy without `data/facts.json` gives 1 and `facts: cannot be
      read`, also when the working directory has a valid `data/facts.json`.
- [ ] IE5 With the closing server, `max_retries` 1 and `retry_backoff_ms` 500, each of the four parts has a `call` line for
      attempt 1 and one for attempt 2, and the command takes at least 4 × 500 ms.
- [ ] IE6 While the first request waits for the silent server, each of SIGINT, SIGTERM and SIGHUP, sent once, gives E6: exit
      code 2, not ended by a signal, the first account finished with both its requests, and no request for the second one. The
      same holds when all three signals are sent every few milliseconds until the first `call` line is on stderr (E7). In each
      case the process is gone within 5 s after its last line, although the silent server still holds a connection open.
- [ ] IE7 A stop signal that comes while the files are loaded gives 1, an empty stdout, `finance import: stopped by a signal
      before the run` and no connection. The test uses a copy in which the module's index file first sends SIGTERM to its own
      process and lets it arrive, and then gives the real `runImportCommand`.
- [ ] IE8 While the first request waits for the silent server, SIGUSR1 opens no inspector: stderr has no `Debugger listening`,
      the process listens on no port, and it goes on running. After a SIGTERM it then ends by itself with exit code 2. The same
      check on a small test program that runs without the flag does see an inspector, so the test can fail. Both use a free
      inspector port, and `request_timeout_ms` outlasts the check.
- [ ] IE9 When the reading ends of stdout and stderr are closed before the first line, the command with the closing server still
      gives 2 and has sent both requests of both accounts. The next start gives E5, so the attempts were stored.
- [ ] IE10 In a copy without the link to the packages, and in one without `src/ingest`, the command gives 1, an empty stdout and
      on stderr only `finance import: unexpected error`, with no path.
- [ ] IE11 In a copy whose module index file is a stand-in for `runImportCommand`, the stand-in gets exactly the fields of
      `ImportCommandIo`: `args` are the arguments given; `env` has a variable set by the test; `repoDir` is the directory of the
      copy, and `factsPath` its `data/facts.json`; `now()` lies between the start and the end of the child process; `sleep(300)`
      takes at least 300 ms (less a few for the timer's rounding); `randomBytes` is that of IB12; `stopped()` is false before a SIGTERM
      and true after it; and `http` gives the status and body of a plain HTTP server of the test on localhost. The results 0, 1 and 2 each become the
      exit code. When the stand-in writes 1 MiB of lines to `out` and `err` just before its result and leaves a timer of 60 s
      open, every line arrives and the process is gone within 5 s after the last one.
- [ ] IE12 The examples E1 to E7 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

Unsafe environment (T082). IE1 to IE12 still hold. These tests start the repository's own `main.ts`, or a directory that holds
only that file: it ends before a file of the app is loaded, as in IE2. They compare the whole of stderr, so they use values of
`NODE_DEBUG` with which Node.js itself prints nothing before the check: `http`, `tls` and `undici` [L], and an empty text [U].

- [ ] IE13 Started with `--disable-sigusr1` and with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, `1` or an empty text, with
      `NODE_DEBUG` set to `http`, `tls`, `undici` or an empty text, or with both variables set, the command gives 1, an empty
      stdout and on stderr only `finance import: unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG`. This covers E8 and E9.
- [ ] IE14 The result of IE13 is the same, for each of the two variables, with an argument, without `FINANCE_CONFIG`, and in a
      directory that holds no file of the app but `main.ts`. Without `--disable-sigusr1`, with either variable set, the
      command gives the result of IE2: the line about the flag, and no other (E10).

Not a test: every step of §Check by hand is done by the user of the app before first use.

## Invariants

Property tests with generated configs, stored consents, answers of the fake `HttpClient`, clocks and stop signals:

- `runImportCommand` resolves with 0, 1 or 2 and never rejects.
- Exit code 1 means that no request was given to `http`, and that no row of the import data or of `bank_consents` changed.
- When the code is 0, or 2 without `unexpected error`, `out` has exactly one line per configured account (or the one line
  `no account is configured`).
- For any sequence of commands, also with stops and answers that fail, each account has at most as many attempts per local day
  as the daily limit. No store call fails in these tests, so an attempt is one line with `fetched`.
- Every request for an aggregator bank is a `GET` whose URL starts with the base URL and holds the `uid` of an account that is linked
  in the consent of its bank (§ Invariants of the SB1 route has those of an SB1 bank). No request is sent for an account whose line
  is `skipped`.
- A problem of one bank changes no line of another bank's accounts.
- No line holds a marker from an amount, a text, an id of the aggregator, a secret, an argument or an answer.

For the entry file (checked by IE2 to IE11, IE13 and IE14, not by property tests, because every case starts a process):

- The exit code is always 0, 1 or 2, unless the process is ended by SIGKILL or another signal that it does not handle.
- Every line that the app writes has a form of §Output, §Messages or § Lines and exit codes of the SB1 route, or is one of the two lines
  of §Entry file, step 1.
- Without `--disable-sigusr1` in `process.execArgv`, or with `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` set, nothing of the
  config, the secrets, the store or the facts is read, and no request is sent.

## Synthetic examples

Every file and fixture carries `"_synthetic": true` where it has a place for it. All values are invented. Setup, unless
stated:

- Config: the aggregator bank `bank-b` with the accounts `acc-003` and `acc-004`; `sync.times` `["06:00", "16:00"]`, `sync.timezone`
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
| N6 one bank's credentials | 06:05; the secret of `bank-b` is `not a key`; `bank-c`, also an aggregator bank, has `acc-005` with its own secret, a consent and the answers of `acc-004` | `acc-003: skipped, bank-problem`; `acc-004: skipped, bank-problem`; `acc-005: fetched, …` as `acc-004` in N1 | `bank-b: the credentials cannot be used: invalid-credentials` | 2 |
| N7 an SB1 bank without settings | 06:05; the config begins with `bank-a`, adapter `sb1`, with `acc-001`, and has no `adapters.sb1` | `acc-001: skipped, bank-problem`, then the two lines of N1 | `bank-a: adapters.sb1 is not set` | 2 |
| N8 failed import | 06:05, the item of `acc-003` is in `EUR`; then 06:20 | 06:05: `acc-003: fetched, transactions ok, balance ok; import: transactions failed unsupported-currency, balance saved`; `acc-004` as in N1. 06:20: `acc-003: skipped, not-due; leftover: transactions failed unsupported-currency, balance none`; `acc-004: skipped, not-due` | nothing else | 2; then 2 |
| N9 stop | 06:05; the signal comes during the first request for `acc-003` | `acc-003` as in N1; `acc-004: skipped, stopped` | `stopped by a signal`; two requests | 2 |
| N10 limits | `sync.max_fetches_per_day` 5; then 1 | nothing | `sync.max_fetches_per_day is above the fact enable_banking.background_fetches_per_day`; then `sync.times has 2 times, but the daily limit is 1` | 1; then 1 |
| N11 broken clock | `now` gives an invalid `Date` from the start | nothing | `unexpected error`; no request | 1 |
| N12 unknown fact | `enable_banking.rate_limit_pause` has the value "unknown" | nothing | `fact enable_banking.rate_limit_pause: unknown` | 1 |

Entry file (T081). The same config, but `main.ts` is started as a child process with `--disable-sigusr1` unless stated, and:

- the clock is the real one, so the stored consent of `bank-b` ends 30 days after the start of the test, and `sync.times` has
  one time, about 12 hours from then in `sync.timezone`. An account without an attempt is due, and after an attempt it is not
  due again while the test runs;
- in E4 to E7, a copy with the closing or the silent server as base URL is used, with `request_timeout_ms` 2000 and
  `max_retries` 0. E8 to E10 are those of T082.

Lines on stderr are shown without `finance import: `.

| # | Situation | stdout | stderr | Exit |
|---|---|---|---|---|
| E1 no flag | `node src/import-command/main.ts` | nothing | `start Node.js with --disable-sigusr1` | 1 |
| E2 flag in the environment | as E1, with `NODE_OPTIONS=--disable-sigusr1` | nothing | as E1 | 1 |
| E3 an argument | `main.ts --now` | nothing | `the command takes no arguments` | 1 |
| E4 no connection | the closing server | `acc-003: fetched, transactions network, balance network`; `acc-004: fetched, transactions network, balance network` | `call transactions, status -, attempt 1`; `call balances, status -, attempt 1`; the same two again | 2; four connections |
| E5 again | E4, then the same command at once | `acc-003: skipped, not-due`; `acc-004: skipped, not-due` | nothing | 0; no connection |
| E6 stopped | the silent server; SIGTERM once the first request has reached it | `acc-003: fetched, transactions network, balance network`; `acc-004: skipped, stopped` | `call transactions, status -, attempt 1`; `call balances, status -, attempt 1`; `stopped by a signal` | 2 |
| E7 stopped many times | as E6, with the three signals every few milliseconds until the first `call` line | as E6 | as E6 | 2 |
| E8 certificates not checked | the repository's own `main.ts`, with `NODE_TLS_REJECT_UNAUTHORIZED=0` | nothing | `unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG` | 1 |
| E9 requests printed | as E8, with `NODE_DEBUG=http` instead | nothing | as E8 | 1 |
| E10 no flag either | as E8, without `--disable-sigusr1` | nothing | as E1 | 1 |

## Config options

No new config option and no argument, also not in T081 or T186. The command reads these existing fields (`src/config/SPEC.md`); all
values are synthetic. § Config options of the SB1 route has those that only an SB1 bank needs:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `banks[]`, `profiles`, `accounts[]` | lists, object | required | the banks of both routes, their rules, `credentials_ref` and accounts | see `config/example.json` |
| `ingest.fetch` | object | absent: the command refuses to start | windows and retention | `{ "overlap_days": 10, "first_fetch_days": 90, "raw_retention_days": 30 }` |
| `ingest.pending_*` | integers | required | matching rules, passed to the route | `5` |
| `sync.times`, `sync.timezone` | `HH:MM[]`, zone | required | when an account is due | `["06:00", "16:00"]`, `"Europe/Oslo"` |
| `sync.max_fetches_per_day` | integer ≥ 1 | the fact `enable_banking.background_fetches_per_day` | lowers the daily limit | `2` |
| `adapters.enable_banking` | object | required with an aggregator bank | retries, pages and time limits | see `config/example.json` |
| `store.path_ref`, `store.key_ref` | secret references | required | the store | `"secret:store-path"` |

Facts, by id: the six of `aggregatorOptions` (`enable_banking.api.base_url`, `.jwt_issuer`, `.jwt_audience`,
`.jwt_max_lifetime_seconds`, `.rate_limited_codes`, `.consent_expired_codes`), `enable_banking.background_fetches_per_day` and
`enable_banking.rate_limit_pause`. All eight have a value [V]. When a later check sets one to unknown, the command refuses to
start until it is known; for one of the six, only when an aggregator bank has an account. The facts that only an SB1 bank needs are in
§ Which banks, facts and secrets.

The store's busy timeout and `maxScenarioBytes` are technical constants that the plan chooses, as in the other commands.

## Out of scope

- Checking for `--inspect` and similar options, for a later option that turns `--disable-sigusr1` off again, for
  `NODE_EXTRA_CA_CERTS` or `--tls-keylog`, or for the content of `NODE_OPTIONS` (§Starting the command states the requirements).
- The check of the two variables in the push command and the planner page (T082 covers this command and the consent command).
- An upper limit for `retry_backoff_ms` and `request_timeout_ms`. A timer of Node.js above 2147483647 ms, about 24 days, ends
  after 1 ms [L, tried on 26.13.1 on 2026-12-26]; the config accepts such a value.
- For SB1 banks: what § Out of scope of this section, at the end of § Banks on the SB1 route, leaves out.
- Any change to the due rule, the order of a run, the import of a stored response or the aggregator route (`src/ingest`).
- Fetching on demand, importing one bank only, and a preview: the command takes no arguments.
- Service, timer or other installation files, and a schedule inside the app.
- Cutting off a request at a stop signal.
- Sending an outcome or an event anywhere (alerts), and the balance check (`src/reconcile/SPEC.md` §Balance check, T085). The alert for
  an import that fails or stops for too long reads the store and not this command's output (`src/alerts/SPEC.md` §Import that fails or
  stops, T103, built by T108).
- Pushing the stored records to Actual: the push command (`src/push-command/SPEC.md` §Source of the records, T084).
- Printing when a consent ends or an account is due next: `status` of the consent command shows the first.
- Repairing a stored state or consent that is not valid, and removing the data of accounts that are no longer configured.
- One shared file for the start check, the resolve hook and the signals of the entry files, and one for the start of the
  commands.

## Open questions

- What counts against a bank's daily limit is unknown [?] (fact `enable_banking.access_limit_unit`). While it is, the command
  counts attempts, as `src/ingest/SPEC.md` §When a fetch is due says; when a bank is stricter, its accounts get
  `rate-limited` and then `paused`.
- The HTTP client of Node.js has a time limit of its own for making a connection [L]. When it is shorter than
  `request_timeout_ms`, a request ends earlier, with the same kind `network`. The longest time of §Stop signal still holds.
- Whether a scheduler or its log keeps the output for long is part of the installation [U]. The lines hold no financial data,
  but the ids of accounts and banks from the config, and when the accounts were fetched.
- No automated test runs a complete import through `main.ts`: that needs a server with a certificate that Node.js trusts. IE4
  shows that the real client sends the requests, IE11 that it gives an answer back, IC6 that answers are imported, and H1 that
  it works together [U].
- When someone starts the command by hand, a second Ctrl+C does nothing until the account in progress is finished, which can
  take as long as §Stop signal says. SIGKILL is safe for the imported data, but loses the answer. During a refresh for an SB1 bank it
  can also cost the refresh token, so that a new login is needed (§ Stop signal on the SB1 route). Ending at the second signal would be
  possible; it is not done, so that neither is lost and all commands behave the same [U].

<a id="sb1-banks"></a>

## Banks on the SB1 route

Specified in T185 and built by T186. The sections above hold for both routes, together with what is said here; § Approved text and tests that change lists each place that T186 changed.

A configured bank with the adapter `sb1` is an "SB1 bank" here, and one with `enable-banking` an "aggregator bank". One run imports both kinds. For an aggregator bank
nothing changed: its lines, exit codes, requests, facts and secrets are those from before T186. The parts come from `src/adapters/sb1/SPEC.md`, `src/consent-command/SPEC.md` § Login on the
SB1 route and `src/ingest/SPEC.md` § SB1 route; their rules are not repeated here. ADR 0019 and ADR 0024 hold as they are.

### Types for the SB1 route

```ts
export type ImportCommandIo = {
  // … the fields from before T186, unchanged, and one more:
  /** Cryptographically secure random bytes; only the refresh of an SB1 bank uses them. */
  readonly randomBytes: (count: number) => Uint8Array;
};
```

- `index.ts` exports no new name. `accountLine` and `needsAttention` keep their signatures: the reasons of an incomplete answer are in the outcome already.
- **One HTTP client for both routes.** `io.http` stays the client of the aggregator's adapter, as in the consent command. It takes every request that the SB1 adapter sends
  (`GET` and `POST`) and follows the same rules. So there is no second field, and `createHttpClient` of the SB1 adapter is not used.

### Which banks, facts and secrets

A command has the steps of § Order of a command. For the two routes together:

- **Step 3** ends the command only when no account is configured at all. The config allows two adapters, and both have a route, so there is no reason `no-route`.
- **Step 4** reads only what the banks that have an account need:

| Facts | Read when | When one is unknown or invalid |
|---|---|---|
| the file itself, `enable_banking.background_fetches_per_day`, `enable_banking.rate_limit_pause` | any account is configured | the command is refused; they hold for the run of every bank (`src/ingest/SPEC.md` § SB1 route, Quota) |
| the six of `aggregatorOptions` | an aggregator bank has an account | the command is refused, as before T186 |
| those of `sb1LoginOptions` and `sb1ReaderOptions` | an SB1 bank has an account; used in step 7 | a problem of that bank only |
| `sb1.personal_client.pending_transactions` | the same | no problem: `pendingComplete` is then false |

- **Step 5** is unchanged. In step 7 each bank's `credentials_ref` is read by the rules of its route.

| Accounts at | Then |
|---|---|
| aggregator banks only | as before T186; nothing of an SB1 bank is read, also when one is configured without an account |
| SB1 banks only | `adapters.enable_banking` may be absent, and the six facts of `aggregatorOptions` may be unknown |
| both | all of it; a problem of a bank on one route changes nothing for the other |
| none | `no account is configured` and 0; no facts, secrets or store |

A fact that the aggregator needs still refuses the whole command, also when an SB1 bank could be imported. That is the approved rule, and it stays [U].

### One SB1 bank

Step 7 handles all banks in config order, whatever their route. An SB1 bank without an account is left out without a line. For every other one, in this order:

1. **Profile and overlap.** `checkBank(bank, profiles, refreshTokenDays)`, then the check of the overlap in `createSb1Route`. That check needs no secret and no consent: with
   `consentId` null and no links it gives the same answer. An error of either is a problem of the bank, and the bank is **left out** of the run. The steps below are not done, so it
   has exactly one line.
2. **Settings and facts.** The first that fails is a problem of the bank, and only that one is told: `adapters.sb1` is in the config; `sb1LoginOptions` (its facts, then `bank_key`);
   `sb1ReaderOptions`. After a problem here steps 3 and 4 are not done: neither the secret nor the consent is read, because nothing could use them.
3. **Secret.** `credentials_ref` as text, then `createClient`. An error is a problem of the bank.
4. **Consent.** `readSb1Consent` with the configured accounts of the bank in config order, also after a problem in step 3. An error is a problem of the bank.
5. **Route.** `createSb1Route` with the profile, `ingest` and `ingest.fetch.overlap_days` of the config and `pendingComplete`, and with the consent id and the links of step 4.
   `ImportBank.consent` is the consent of the same step 4, and `linked` is true when the links have the account.
   - `reader` is `createSb1Reader`, and `access` calls `refreshSb1Access` for this bank with the login of `createSb1Login`. They use `io.http`, `io.now`, `io.sleep` and
     `io.randomBytes`. Each bank has its own client, login and route.
   - The log of both writes the line of § Output for each request: `call <op>, status <n or ->, attempt <n>`, with `refresh-tokens`, `transactions` or `balance` as `<op>`.

- **After a problem in step 2, 3 or 4** the bank still goes to `runImport`, with `consent` null, `consentId` null, no links, and an `access` and a reader that only reject. So nothing is
  sent, the stored access is not touched, and a response left from an earlier run is still imported. Its accounts get `bank-problem` in place of `no-consent`.
- **After a problem in step 1** there are no rules to import with. A response that was left waits, and the first run after the repair imports it.
- **`refreshTokenDays`** is that of `sb1LoginOptions`. When there are no such options, the command passes 1, the lowest number that the setting allows. This is a stand-in and no default for
  the fact: it only fills `consent_days` of the default profile, which nothing in an import reads, and step 2 then keeps every request of the bank from being sent.
- **`pendingComplete`** is true only when the fact `sb1.personal_client.pending_transactions` has the unit `text` and a value that begins with `yes, all`
  (`src/adapters/sb1/SPEC.md` § Fact of the parser).
- **What is written.** A refresh changes the stored access (ADR 0024). It is the only way in which this command changes `bank_consents`: only for an SB1 bank, and only after the attempt
  of one of its accounts was saved. An access token is only in memory, in the route.
- **With the facts of today** (2026-12-31) no fact that an SB1 bank needs is unknown. `sb1.personal_client.api.row_limit` is [?], but it is not read (T201): whatever it holds, the import sends its
  requests (IX4).
- **Lists of transactions** (`src/adapters/sb1/SPEC.md` § Cut lists, T201). An account with items normally costs one more request for transactions, after its balance. It is complete when the bank has
  more items of it in a longer period. When that was not shown, its line has the reason `not-shown`, and the next fetch asks for the same days again.
  Once the code task of T203 is built, a list whose items are all within three days in a row is also complete, without that request, when an account of the bank that comes before it in the config got a longer
  answer in the same run (`src/ingest/SPEC.md` § Numbers of other accounts, OX7 and OX8).

### Lines and exit codes of the SB1 route

All forms of § Output hold for both routes. For an SB1 bank these come on `err`, after `finance import: `:

| When | Rest of the line |
|---|---|
| step 1, `checkBank` | `<bank>: <kind>`, as for an aggregator bank |
| step 1, the overlap | `<bank>: ingest.fetch.overlap_days must be at least <n> on this route, and not below ingest.pending_match_window_days or the profile's pending_match.window_days`, with `needed` of the route as `<n>` |
| step 2 | `<bank>: adapters.sb1 is not set`; `<bank>: fact <id>: <unknown or invalid>`; `<bank>: bank_key is not set` |
| step 3 | `<bank>: the credentials cannot be used: <kind>`, as for an aggregator bank |
| step 4 | `<bank>: the stored consent cannot be read: <storage or stored-invalid>`, as for an aggregator bank |
| a new login is needed | `<bank>: a new login is needed: finance:consent give <bank>` |
| the same, when the stored document cannot be used | `<bank>: a new login is needed: finance:consent revoke --forget <bank>, then give <bank>` |

**Incomplete answers.** When an outcome has a non-empty `incomplete`, `<t>` goes on after its counts with ` incomplete` and each reason after a space, in the order of the outcome:
`inserted 1 updated 0 events 0 left out 1 incomplete errors skipped`. That holds for `leftover` and for `import`. The reasons are kind names; `errors`, `not-shown` and
`skipped` exist now, and the adapter never gives the first two together. Such an outcome gives exit code 2, because transactions can be missing. The next command, for which nothing is due, gives 0 again. An answer that
stays incomplete at every fetch is told by the alert (`src/alerts/SPEC.md` § Import that fails or stops).

**Codes of the route.** The line of the account shows them as they are in the outcome:

| In the line of the account | Exit code | Line about a new login |
|---|---|---|
| `skipped, no-consent` | 2 | `give` |
| `skipped, consent-expired`; `consent-expired` for a part | 2 | `give`, with the exception below |
| `skipped, bank-problem` | 2 | only after `stored-invalid` in step 4: `revoke --forget`, then `give` |
| `access-stored-invalid` for a part | 2 | `revoke --forget`, then `give` |
| `rate-limited`, `access-busy`, `access-conflict`, `access-not-saved`, `access-storage`, `access-refresh-failed`, `access-refused`, `account-not-listed`, `unexpected`, or another kind of the reader, for a part | 2 | none: a later run tries again |
| `skipped, not-linked` | 2 | none |
| `skipped` with `not-due`, `daily-limit`, `paused` or `busy` | 0 | none |

- The line about a new login is written at most once per SB1 bank and command, in config order. It comes after the last line of the run, after `stopped by a signal`, and before the lines
  of the accounts that are not in the run. When both forms apply, only the one with `revoke --forget` is written. An aggregator bank never has it.
- **Exception**: `skipped, consent-expired` alone does not give the line when this command got an access token for the bank. The end that the run read can pass although the refresh has moved it
  (`src/ingest/SPEC.md` § The consent id), and the next run goes on.
- A stored document of the other route reads as no consent, so the line says `give`. That command then says what to remove first.
- A refusal, or an exception that ends the command, gives no line about a new login.

**Accounts that are not in the run** are only those of a bank that was left out, by step 1 of § One bank or of § One SB1 bank. Their line is `skipped, bank-problem`.

### Stop signal on the SB1 route

One account of an SB1 bank needs at most this many milliseconds, plus the store's short work, with the fields of `adapters.sb1`:

`2 × (request_timeout_ms + 4000) + 3 × ((max_retries + 1) × request_timeout_ms + max_retries × retry_backoff_ms)`

- at most two refreshes. Each is one `POST` without a retry, and at most 4 waits of 1000 ms between the 5 tries to save its answer (`src/consent-command/SPEC.md` § Getting an access token);
- at most twice the transactions and once the balance, each with its retries (`src/ingest/SPEC.md` § Quota);
- the request for a longer period takes the place of a retry and has no wait before it (`src/adapters/sb1/SPEC.md` § Cut lists, Requests). So the formula holds for `max_retries` of at least 1. With
  `max_retries` 0 there is no retry to take the place of, and one `request_timeout_ms` is added.

With the values of `config/example.json` (2, 10000 and 1000) that is 2 × 14000 + 3 × 32000 = 124000 ms, about 2 minutes. Only one account is in progress at a time, so the longest
time of the command is the higher of this one and that of § Stop signal, which is 1632 s with those values. **`TimeoutStopSec=30min` still fits**, and the files in `src/deployment` do not
change. With higher values in the config the user of the app raises it, as before.

Ending the process by force stays safe for the imported data. But during a refresh it can cost the new refresh token (ADR 0024). The next refresh of that bank gives `access-busy` until the
claim has run out, at most 11 minutes later, and the user of the app may have to log in again. So the wait of § Starting the command matters more on this route.

### Entry file for the SB1 route

`main.ts` passes `randomBytes` of `node:crypto` as the new field; that is its only new import. Everything else stays. The addresses of an SB1 bank come from the facts file only
(`sb1.personal_client.api.token_url` and `.api.base_url`), like the base URL of the aggregator.

### Imports for the SB1 route

The module may also import the index file of `src/adapters/sb1`, and `main.ts` also `node:crypto`. From `src/consent-command` the module uses exactly these six names: `aggregatorOptions`,
`readBankConsent`, `readSb1Consent`, `refreshSb1Access`, `sb1LoginOptions` and `sb1ReaderOptions`. `start.ts` stays the only file that imports `src/secret-refs`. No dependency is added.

### Acceptance criteria of the SB1 route

The tests are set up as in § Acceptance criteria, with a fake `HttpClient` that plays both the aggregator and the bank, the real adapters, and a stored access that is saved through the store.
Every token, key and answer is invented. IC1 to IC12 and IE1 to IE14 hold as amended in § Approved text and tests that change.

- [ ] IB1 **Wiring.** `ImportCommandIo` has exactly the fields of § Import command and `randomBytes`. `index.ts` exports no new name. The module and `main.ts` import only what the lists allow with the
      additions of § Imports for the SB1 route, and exactly the six names of `src/consent-command`.
- [ ] IB2 **What is read.** Each row of the table "Accounts at" holds. With SB1 banks only, the import works without `adapters.enable_banking` and without the six facts of `aggregatorOptions`, and each
      of the two run facts, when unknown, still gives 1 and its message. With aggregator accounts only, and an SB1 bank without an account whose facts, `adapters.sb1` and secret are missing, the
      result is that of N1. Without any account the result is that of IC3.
- [ ] IB3 **Import.** IX1, IX2 and IX5 give the named lines, requests and stored records. The refresh has the client id and secret of the bank's own secret and its stored refresh token, and each `GET` has
      the access token of that refresh. All accounts of a bank share one refresh while its token is valid. After the command the stored access has the refresh token of the answer and no
      claim, and the next refresh sends that one. With `adapters.sb1.max_retries` 1, a 503 for a `GET` is followed by `sleep(retry_backoff_ms)` and one more request; one for the `POST` is not.
- [ ] IB4 **Problems of step 2.** Without `adapters.sb1`; with each needed fact of the login and of the reader (four for the reader) unknown, missing, and of a wrong form; and without the `bank_key` that the facts ask for:
      the bank has exactly the line of the table, its accounts get `skipped, bank-problem`, nothing is sent for it, its row of `bank_consents` does not change, an aggregator bank and an SB1
      bank without the problem are imported as usual, and the code is 2. A missing secret and an invalid stored document give no line then. With two causes only the first is told. IX3
      gives the named lines. IX4 is no problem but a usual import.
- [ ] IB5 **Problems of steps 3 and 4.** The result is the same for a missing secret, one that `createClient` refuses, a stored document that is not valid (`stored-invalid`), and one that the store cannot open
      (`storage`). With a wrong secret and a document that is not valid, both lines are written, the secret first. Two SB1 banks with the same missing secret each have their line.
- [ ] IB6 **Left out.** A profile that `checkBank` refuses and an overlap that is too short (IX7) each give their one line, also with an unknown fact and a missing secret beside it. The accounts get
      `skipped, bank-problem` after the lines of the run, in config order together with those of an aggregator bank that was left out. With the overlap equal to `<n>` the bank is imported.
- [ ] IB7 **Leftover.** After a problem of step 2, 3 or 4, without a stored access, and with one that has ended, a response left from an earlier run is imported and shown as `leftover`, and nothing is
      sent (IX11). With `profile` null this also holds while `sb1.personal_client.refresh_token_lifetime` is unknown. After a problem of step 1 the response stays unchanged, and the first
      command after the repair imports it.
- [ ] IB8 **Incomplete.** `accountLine` and `needsAttention` give the text and `true` for each reason alone and for all three, for `retried` and for `imported`; an empty list gives the line and result of a
      complete answer. IX6 gives the named lines and codes. With `pending_transactions` `yes, all of them`, a stored pending item that a complete answer lacks counts as an event; with
      another value, with "unknown" and without the fact it does not.
- [ ] IB9 **Codes and new login.** For each row of the table "Codes of the route" the line of the account, the exit code and the line about a new login are as named. Where a command cannot bring a code about
      at will, `accountLine` and `needsAttention` are tested with it. IX8 to IX10 give the named lines, once for both accounts. When the end that the run read passes after a refresh has
      moved it (fact `refresh_rolls_forward` `yes`), the later account is `skipped, consent-expired` and there is no line about a new login.
- [ ] IB10 **Stop and exceptions.** IX12 gives the named lines and requests. A stop signal before step 8 gives 1 and changes no row. An `http` that throws gives `unexpected` for both parts of the SB1
      accounts and 2. So does a `randomBytes` that throws; nothing is then sent for the bank, and its row does not change. `out` and `err` that throw change neither requests nor code. After each
      of these the store is closed.
- [ ] IB11 **Secrecy.** Every line has a form of § Output, § Messages or this section. With markers as client id and secret, access and refresh tokens, account keys, consent id, claim, `bank_key`, the addresses
      of the facts, and the amounts, names and texts of every answer, and in what `http` throws, no line holds one, and no file in the directory of the store holds a token as UTF-8.
- [ ] IB12 **Entry file, examples and invariants.** The `randomBytes` that `main.ts` passes gives 16 bytes for 16, and another value at the next call. IX13 to IX15 pass with a copy of the program. No test sends a
      request outside the machine. Every example passes as a test, property tests check the invariants below, and every fixture carries `"_synthetic": true` where it has a place for it.

Not a test: the user of the app tries an import with their own access **before first use**. The runbook gets the steps (`src/adapters/sb1/SPEC.md` § Out of scope).

### Approved text and tests that change

T186 changes these: the text in its spec phase, which is done, and the tests in its tests phase. No check gets weaker for an aggregator bank. The first table names the text as
it was before T186.

| Text | Change |
|---|---|
| § Purpose, "a bank on the route"; § Order of a command, steps 3, 4 and 10; § Input of the run, row `banks` | both adapters have a route, and the banks come from § One bank and § One SB1 bank; § Which banks, facts and secrets |
| the comment on `accountLine` (`bankProblem`) in § Import command; § Input from outside | also steps 2 to 4 of § One SB1 bank. A fact, setting, secret or stored access that only an SB1 bank needs is a problem of that bank; its answers give an outcome of the account |
| `ImportCommandIo` in § Import command; § Imports and disk; § Entry file, step 5 | the new field; the lists of allowed imports and names |
| § Accounts without a route | only the banks that were left out, no `no-route`; its new title is "Accounts that are not in the run" |
| § Output, § Exit codes | `no-route` goes; the forms of § Lines and exit codes of the SB1 route come in |
| § Stop signal, § Starting the command | the time of § Stop signal on the SB1 route, and what ending by force can cost |
| § Failures (a command that is ended by force); § Entry file, step 3; § Open questions (the one on a second Ctrl+C, "SIGKILL is safe") | ending by force is safe for the imported data only: during a refresh it can cost the refresh token of an SB1 bank, so that a new login is needed (§ Stop signal on the SB1 route) |
| IC1, IE1, IE11 | the lists of imports, names and fields (IB1, IB12) |
| IC2 | its facts of `aggregatorOptions` refuse only with an account at an aggregator bank |
| IC3 | accounts only at an SB1 bank no longer end the command; the part without any account stays |
| IC9 | "then come the accounts without a route" becomes "then come the accounts of the banks that were left out"; a line can also have a form of this section (IB6, IB11) |
| IC5, IC6, and the invariants on `GET` requests and on the `uid` | for aggregator banks. An SB1 bank has the `POST` too, and its row of `bank_consents` changes at a refresh |
| IE3 | the case with accounts only at another route goes. In its place: with accounts only at an SB1 bank, a secrets directory inside the repository gives 1 and only the message for that directory. So the two run facts of the repository have the right form, and the command still ends before the store is opened |
| N7 | `bank-a` has no `adapters.sb1`: stdout `acc-001: skipped, bank-problem` and then the two lines of N1, because the bank is now in the run and first in the config; stderr `bank-a: adapters.sb1 is not set`; exit code 2 |
| § Config options, § Out of scope, § Open questions (the first one) | the fields and facts of this section; the lines about the missing route go |
| `src/import-command/CLAUDE.md` | "also one without a route"; "only read, through `readBankConsent`"; "an unknown fact is a refusal"; the lists of imports and names |
| `src/check-command/SPEC.md` §Output, Imports, CP6, and § Out of scope ("whether its bank has a route"); `src/alerts/SPEC.md` §Import that fails or stops (the comment on `AccountImport`, and step 1 of "What the alert command does with it") and § Out of scope ("an account at a bank without a route") | they speak of a bank with or without a route, and the first names § Accounts without a route by its title. No bank is without one any more; an SB1 account that was never fetched stays `never tried`. No code and no result changes; the comment in `src/alerts/types.ts` stays true |
| `src/check-command/SPEC.md` § Open questions, `never tried` | amended in T185: the import command tells why nothing was fetched, which holds before and after |
| `src/consent-command/SPEC.md` § Imports and disk | amended in T185: the six names that this module may use from then on. CC1 and its test stay: they check what the consent command imports and exports, and it exports all six already |
| `src/ingest/SPEC.md` § Open questions (where a run gets consent and links), and the row on `output.test.ts` in § Incomplete answer | amended in T185: `readSb1Consent` for an SB1 bank; the line of an account shows `incomplete` |
| `src/check-command/SPEC.md` § Check by hand, H9 | amended in T185: `never tried` is about an SB1 bank without a stored access, which holds before and after |

| Test | Change |
|---|---|
| `src/import-command/import-command.exports.test.ts` | the type of `ImportCommandIo`; the list `ALLOWED` and "eight" in a title; the names from `src/consent-command`; `node:crypto` for `main.ts` |
| `run.refusals.test.ts`, in the same folder as those below | the two cases that expect `no-route`: without a facts file they are now refused with `facts: cannot be read`. The cases without an account and the one on arguments and config stay |
| `run.examples.test.ts` | N7 |
| `run.output.test.ts` | the case on the order of the last accounts, because those of `bank-a` are now in the run; the case "not-linked, no-consent and no-route" |
| `run.failures.test.ts` | the case on the line after the last one of the run: `acc-001` is now `stopped` and comes first; the case "in a command without a route" |
| `run.properties.test.ts` | `no-route` leaves the list of cases that must occur. Its SB1 bank has no `adapters.sb1`, so its accounts are `bank-problem` |
| `entry.start.test.ts` | the case of IE3 |
| `entry.stand-in.test.ts` | the list of fields of IE11 |
| `tests/helpers/import-command.ts` | `command` passes `randomBytes`; the forms of lines; the stored consent of an aggregator bank still never changes, and that of an SB1 bank only in a command that gave `http` a request for it. `withBankA` stays as it is, but for its comment ("on another route") |

### Invariants of the SB1 route

- For any config, facts, secrets, stored documents, answers, clocks and stop signals the code is 0, 1 or 2, and without a refusal or an exception each configured account has exactly one line.
- Exit code 1 means that nothing was sent and that no row of the import data or of `bank_consents` has changed, that of an SB1 bank included.
- For any problem of an SB1 bank, the lines, requests and stored data of every other bank are those of a command without that problem. The same holds for a problem of an aggregator bank in § One bank.
- For an SB1 bank with a problem no request is sent, and its stored document does not change.
- An SB1 bank gets no request but a `POST` to the address of the token fact and `GET`s under `sb1.personal_client.api.base_url`. No token of one route goes to the other.
- Each account has at most as many attempts per local day as the daily limit, on both routes.
- A line about a new login comes only for an SB1 bank, at most once per bank, and only in a command with exit code 2.

### Synthetic examples of the SB1 route

All values are invented. The setup is that of § Synthetic examples, with these additions:

- Config: before `bank-b` comes `bank-a` with the adapter `sb1`, `profile` null, `credentials_ref` `"secret:bank-a"` and the accounts `acc-001` and `acc-002`. `adapters.sb1` is that of
  `config/example.json` with `max_retries` 0, and `ingest.pending_match_window_days` is 5.
- Facts file: also the facts of `fixtures/consent-command/sb1.json`, without a row limit, and `sb1.personal_client.pending_transactions` "unknown".
- Store: also the document `A` of `src/consent-command/SPEC.md` § Synthetic examples of this section for `bank-a`. It links both accounts and ends on 2026-03-21. Each refresh gives a new token pair.
- Answers: `acc-001` has one booked item of 2026-03-09, −45.00 "COFFEE 1", and the balance 1200.00; `acc-002` has no items and the balance 0.00. The bank also has more, older items
  of `acc-001`. It gives them only for the longer period, and they are never imported.
- "N1" stands for the lines of N1 on that output. "SB1 calls" are six lines: `call refresh-tokens, status 200, attempt 1`; for `acc-001` the pair `call transactions, status 200, attempt 1` and
  `call balance, status 200, attempt 1`, and then `call transactions, status 200, attempt 1` once more, for the longer period; for `acc-002` the pair only. Times are local, on 2026-03-10. Lines on stderr are shown without `finance import: `, and in the order in which they come.

| # | Situation | stdout | stderr | Exit |
|---|---|---|---|---|
| IX1 both routes | 06:05 | `acc-001: fetched, transactions ok, balance ok; import: transactions inserted 1 updated 0 events 0 left out 0, balance saved`; `acc-002:` the same with inserted 0; N1 | SB1 calls; N1 | 0 |
| IX2 not due | IX1, then 06:20 | the four accounts `skipped, not-due` | nothing; no request, and no row of `bank_consents` changes | 0 |
| IX3 unknown fact | 06:05; `api.login_scope` is "unknown" | `acc-001: skipped, bank-problem`; `acc-002: skipped, bank-problem`; N1 | `bank-a: fact sb1.personal_client.api.login_scope: unknown`; N1 | 2 |
| IX4 row limit | 06:05; `api.row_limit` is added as "unknown" | as IX1 | as IX1 | 0 |
| IX5 SB1 only | 06:05; no `bank-b`, no `adapters.enable_banking` and no facts of `aggregatorOptions` | the first two lines of IX1 | SB1 calls | 0 |
| IX6 incomplete | 06:05, the answer with the transactions of `acc-001` also has `"errors": ["E"]`; then 06:20 | as IX1, but `acc-001: … left out 0 incomplete errors, balance saved`; then as IX2 | as IX1 without the fourth SB1 call, because an answer with errors costs no extra request; then nothing | 2; then 0 |
| IX7 overlap | 06:05; `ingest.pending_match_window_days` 12 | N1; `acc-001: skipped, bank-problem`; `acc-002: skipped, bank-problem` | `bank-a: ingest.fetch.overlap_days must be at least 12 on this route, and not below ingest.pending_match_window_days or the profile's pending_match.window_days`; N1 | 2 |
| IX8 login ended | 06:05; the refresh gets 400 with `invalid_grant` | `acc-001: fetched, transactions consent-expired, balance consent-expired`; `acc-002: skipped, consent-expired`; N1 | `call refresh-tokens, status 400, attempt 1`; N1; `bank-a: a new login is needed: finance:consent give bank-a` | 2 |
| IX9 no login yet | 06:05; nothing is stored for `bank-a` | `acc-001: skipped, no-consent`; `acc-002: skipped, no-consent`; N1 | N1; the last line of IX8 | 2 |
| IX10 not valid | 06:05; the stored document of `bank-a` has one key more | as IX3 | `bank-a: the stored consent cannot be read: stored-invalid`; N1; `bank-a: a new login is needed: finance:consent revoke --forget bank-a, then give bank-a` | 2 |
| IX11 leftover | 06:05; an earlier run stored both answers for `acc-001`, the transactions with `longer` 100, and ended before the import; the secret of `bank-a` is missing | `acc-001: skipped, bank-problem; leftover: transactions inserted 1 updated 0 events 0 left out 0, balance saved`; `acc-002: skipped, bank-problem`; N1 | `bank-a: the credentials cannot be used: missing`; N1 | 2 |
| IX12 stop | 06:05; the signal comes during the refresh | `acc-001` as in IX1; the other three `skipped, stopped` | the first four SB1 calls; `stopped by a signal` | 2 |

Entry file: a copy of the program as in E4 to E7, with only `bank-a` in the config, `adapters.sb1.request_timeout_ms` 2000, and a stored access that ends 30 days after the start of the test. The
facts `api.token_url` and `api.base_url` name the server of the test.

| # | Situation | stdout | stderr | Exit |
|---|---|---|---|---|
| IX13 no connection | the closing server | `acc-001: fetched, transactions access-refresh-failed, balance access-refresh-failed`; `acc-002:` the same | `call refresh-tokens, status -, attempt 1` | 2; one connection |
| IX14 again | IX13, then the same command at once | `acc-001: skipped, not-due`; `acc-002: skipped, not-due` | nothing | 0; no new connection |
| IX15 stopped | the silent server; SIGTERM once the first request has reached it | `acc-001` as in IX13; `acc-002: skipped, stopped` | as IX13; `stopped by a signal` | 2 |

### Config options of the SB1 route

No new option and no argument. These existing ones count here (types and defaults are in `src/config/SPEC.md`); all values are synthetic:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `adapters.sb1` | object | absent: each SB1 bank with an account has a problem | the three settings below. `redirect_url` and `max_pages` are not used by this command | see `config/example.json` |
| `adapters.sb1.max_retries`, `adapters.sb1.retry_backoff_ms`, `adapters.sb1.request_timeout_ms` | integers | required in `adapters.sb1` | how often a `GET` is sent again, the wait before it, and the time limit of a request; also the longest time after a stop signal | `2`, `1000`, `10000` |
| `banks[].bank_key` | text | absent | never sent by this command, but the bank has a problem without it when the fact `sb1.personal_client.api.bank_parameter` names a parameter | `"bank-x"` |
| `banks[].credentials_ref` | secret reference | required | the secret with the client id and the client secret | `"secret:bank-a"` |
| `ingest.fetch.overlap_days` | integer | required in `ingest.fetch` | on this route at least 1 and at least the match window of the bank | `10` |
| `ingest.pending_match_window_days`, `profiles.<id>.pending_match.window_days` | integers | required; absent | the match window | `5`, `3` |

`sync`, the other fields of `ingest.fetch`, and `store` are the same for both routes (§ Config options). No new fact is needed.

### Out of scope of this section

- The balance check on this route, credit cards, and the runbook with the checks by hand: the follow-up tasks in `src/adapters/sb1/SPEC.md` § Out of scope.
- An answer that never becomes complete, and the first day from which the records are complete: the follow-up tasks in `src/ingest/SPEC.md` § Out of scope of an incomplete answer.
- Any change to the route, the order of a run, the adapter or the consent command.
- Importing an SB1 bank when a fact that the aggregator needs refuses the command.
- Refreshing when no account is due, checking the quota, and waiting for another process that refreshes.
- Naming the bank in a `call` line, and a line about a new login for an aggregator bank.

### Open questions of this section

None holds up the code.

- An account whose list is not shown to be whole gives exit code 2 at every fetch (`src/adapters/sb1/SPEC.md` § Open questions of cut lists) [U: accepted]. A quiet account can stay so for long. The code
  task of T203 changes that only for some lists, and only when a busier account of the bank comes before it in the config (`src/ingest/SPEC.md` § Numbers of other accounts, The order of the accounts). The reason `not-shown` in its line tells this apart from another problem.
- Whether automatic calls without the user are allowed [?] (fact `sb1.personal_client.api.request_limits`). To be settled before first use.
- An account that stays `account-not-listed` or `client-error` may need a new link with `give` [?]. The command cannot tell that from a fault that passes, so it gives no line about it; the alert for an
  import that stops covers it [U].
