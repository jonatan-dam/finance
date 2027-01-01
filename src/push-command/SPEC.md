# Push command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The composition root of a push to Actual Budget. It reads the instance config, the records to push, the secrets and
the saved `pushed` lists. It makes the client, runs `runPush` (`src/actual-sync/SPEC.md` §Connection), and saves the
`pushed` list of every account that is `done`. It then prints a summary without financial data and gives an exit code.

The records come from one of two sources, never from both (§Source of the records):

- **Stored records**, the normal case: what the import command has stored (`src/import-command/SPEC.md`), read from the store
  with `storedRecords` (`src/ingest/SPEC.md` §Stored records). T084.
- **A records file**, for tests and the check by hand only: `--records <path>`, a file marked `"_synthetic": true`
  (§Records file).

The command contacts no bank and does no fetch or import.

The command is built in three tasks, each tested and merged on its own:

1. T061: `runPushCommand`, with everything from the process injected, and the `pushed` lists in the store
   (`src/store/SPEC.md` §Pushed lists).
2. T062: the entry file `main.ts` and the `package.json` script (§Entry file). They start Node.js with
   `--disable-sigusr1` (ADR 0017), turn stop signals into `stopped`, and pass `createActualClient`. T062 also covers how
   to start the command (§Starting the command) and the check by hand before first use (§Check by hand).
3. T084: the stored records as the source, and `--records` as an option. `main.ts`, the `package.json` script and the
   types of the public API stay as they are.

T111 specified a further part: comparing the balance that is read back from Actual with the bank's stored balance (§Balance in Actual).
T113 built its functions in `src/reconcile`, and T114 builds the command's part: one line for each mapped account after a push of stored
records, the exit code for it, and the argument `--show-amounts`.

## Public API (TypeScript signatures)

<a id="push-command"></a>

### Push command

All exports go through `src/push-command/index.ts`.

```ts
import type { ActualClient, ActualClientOptions } from "../actual-sync/index.js";

/** Everything the push command takes from the process; injected so tests need no real one. */
export type PushCommandIo = {
  /** The command-line arguments after the program, for example ["--preview", "--records", "/tmp/r.json"]. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory or work directory inside it is refused. */
  readonly repoDir: string;
  /** Writes one line to stdout: the summary. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals, the log of client calls and problems of the run. */
  readonly err: (line: string) => void;
  /** True only when stdout is a terminal; `--show-amounts` is refused without it. */
  readonly stdoutIsTerminal: boolean;
  /** Resolves at the first stop signal (SIGINT, SIGTERM or SIGHUP); the entry file wires it. */
  readonly stopped: Promise<void>;
  /** Makes the client for one run; the entry file passes `createActualClient`, tests a fake. */
  readonly createClient: (options: ActualClientOptions) => ActualClient;
};

/** Pushes or previews the stored records, or those of a synthetic file; resolves with the exit code. Never rejects. */
export function runPushCommand(io: PushCommandIo): Promise<0 | 1 | 2>;
```

#### Arguments

- `--records <path>`: optional, at most once (T084). The path is the next argument. It must be absolute and have no `..`
  segment, as for `createBaselineSource` (`src/store/SPEC.md` §Scenarios, Rules).
- `--preview`: optional, at most once. The run then has mode `"preview"`; otherwise `"push"`.
- `--show-amounts`: optional, at most once (T114). The lines about a balance then also have the day and the difference (§Balance in
  Actual, "Lines"). It needs `stdoutIsTerminal`, so that amounts and days do not end up in a log file. This is checked after all other
  rules of this section, and also with `--preview` or `--records`, where the argument changes nothing. Without the argument,
  `stdoutIsTerminal` has no effect.
- The order is free, and no arguments at all is valid: that pushes the stored records. Anything else gives exit code 1: an
  unknown argument, a repeated one, `--records` as the last argument, and the form `--records=<path>`. A refusal never
  repeats an argument, because it could be a pasted secret.

<a id="source-of-the-records"></a>

#### Source of the records

(T084) Without `--records`, the source is the store:

- For each mapped account, in config order, the command calls `storedRecords(store.imports, account.id)`. The records go to
  `runPush` as they are and in that order. Nothing is filtered, changed, sorted or added.
- Accounts that are not mapped to Actual are not read, so a problem in their stored data changes nothing.
- An account with no stored record is not an error. It is pushed with `[]`: nothing is created. Why an account has no data
  is reported by the import command.
- **Records that cannot be read.** When `storedRecords` gives an error for an account (`stored-invalid` or a store error),
  the account is **left out of the run**: it is not given to `runPush`, no client call is made for it, and its saved
  `pushed` list stays as it is. It is never pushed with an empty or partial list, because it would then look `done`. A
  rejection counts as kind `storage`, as for the saved lists. The other accounts are still read and pushed.
- When this happens to **every** mapped account, there is nothing to push, and the command gives 1 without making a client.
- The command only reads the import data. It changes no record, event, balance, raw response or state.

With `--records`, the source is the file (§Records file), and the command does not read the stored records at all, nor the stored
balances.

#### Records file

This is a test input (T084). It is used only with a test store and an invented budget: the entries and the saved lists that it
makes cannot be told from real ones. The command cannot check this.

The file is read with `createBaselineSource` of `src/store` (read-only, no symbolic link as the last part, at most
`MAX_RECORDS_FILE_BYTES`, a leading byte order mark dropped). `MAX_RECORDS_FILE_BYTES` is 16_777_216: a technical
limit of the module, not a config option. The content must be exactly this form:

```json
{
  "_synthetic": true,
  "records": [
    {
      "id": "r1",
      "accountId": "acc-001",
      "status": "booked",
      "amount": -12000,
      "bookingDate": "2026-03-12",
      "transactionDate": "2026-03-10",
      "description": "GROCERY 1"
    }
  ]
}
```

Rules, checked in this order. The first one that fails gives exit code 1 and its message from §Messages:

1. The file can be read: `missing`, `unreadable` or `invalid-json` from the source is refused with that kind.
2. The top level is an object with exactly the keys `_synthetic` and `records`, and `records` is an array.
3. `_synthetic` is exactly `true`.
4. Each item of `records`, in order, is an object with exactly the seven keys of `PushRecord`
   (`src/actual-sync/SPEC.md` §Push): `id` a non-empty string, `accountId` a string, `status` one of `"pending"`,
   `"booked"` and `"vanished"`, `amount` a safe integer, `bookingDate` a string or null, `transactionDate` a string,
   and `description` a string.
5. Each item's `accountId` is the `id` of a configured account.

Dates, booking dates and repeated record ids are not checked here: `planPush` checks them per account, and the account
is then `invalid` (§Output). Records of accounts that are not mapped to Actual are allowed and are not pushed.

#### Order of a command

1. **Arguments** (§Arguments), and last among them the terminal for `--show-amounts`.
2. **Config**: the path from `configPathFromEnv(env)`, then `loadConfig`. An error gives 1, with the lines of
   `formatConfigIssues`.
3. **Records file** (§Records file), only with `--records`.
4. **Nothing to do.** When no account has `actual`, the command prints `no account is mapped to Actual` and gives 0.
   It reads no secret, opens no store and makes no client.
5. **Secrets**: `openSecrets(env, repoDir)`, then, in this order, `actual.budget_ref` and `actual.api_key_ref` as text,
   `actual.encryption_password_ref` as text when it is configured, `store.path_ref` as a path and `store.key_ref` as a
   key of 32 bytes. The first error gives 1, with the message of `formatSecretError`.
6. **Store**: `openStore` with that path and key. An error gives 1, with its kind. From here on the store is closed
   before the command resolves, whatever happens.
7. **Pushed lists**: `pushedLists.get(account.id, account.actual.account_id)` for each mapped account, in config order.
   An error gives 1. **Then the stored records**, only without `--records`, for each mapped account in config order
   (§Source of the records). In a push, `readStoredBalances` of an account comes right before its `storedRecords`, and its result holds
   nothing back (T114, §Balance in Actual). Each account whose records cannot be read gets its line on `err` at once. When that is
   every mapped account, the command gives 1.
8. **Stop before the run.** When `stopped` has resolved by now, the command prints `stopped by a signal before the
   run` and gives 1. No client is made.
9. **Client**: `createClient` with the options below. If it throws, the command gives 1 (`unexpected error`).
10. **Run**: `runPush(client, accounts, { mode, maxDeletes }, log)`, with the accounts below and
    `maxDeletes` = `actual.max_deletes_per_account`. `log` writes one line per client call (§Output).
11. **Save**: in mode `"push"`, for each `done` outcome in order, `pushedLists.save(accountId, actual.account_id,
    pushed)`, where `actual.account_id` comes from the config. A failed save is reported, and the other saves still
    happen. In mode `"preview"` nothing is saved.
12. **Summary** (§Output). In a push of stored records, `checkActualBalance` for each `done` account and the lines about the balances
    follow the account lines (T114, §Balance in Actual). Then the exit code (§Exit codes).

The client options are: `serverUrl` = `actual.server_url`, `budgetId` = the budget secret, `apiKey` = the API key
secret, `encryptionPassword` = the password secret or null when the field is absent, `workDir` = `actual.work_dir`,
`repoDir` = `io.repoDir` and `stepTimeoutMs` = `actual.step_timeout_ms`.

The accounts are every configured account, in config order, except those left out in step 7. Each has `config` = the
`AccountConfig`, `records` = its stored records, or with `--records` the file's records with its `accountId`, in file order,
and `pushed` = the list from step 7. An account without `actual` has `pushed` `[]`, and without `--records` also `records` `[]`.

#### Stop signal during the run

When `stopped` resolves after step 8, the command calls `client.close()` at once, without waiting for the call in
progress, and only once. The call in progress then fails, `runPush` stops and calls `close` itself, which gives the
same result (`src/actual-sync/SPEC.md` §Library process, Closing). Accounts that were already `done` are saved in step
11; that is safe by §Push, Repeated and interrupted pushes. The command prints `stopped by a signal` and gives 2. A
signal after `runPush` has resolved changes nothing but this line and the exit code 2.

#### Failures

- `runPushCommand` never rejects and never throws. An exception from `out` or `err` is ignored, and the command goes on.
- An exception before step 9 gives 1 with `unexpected error`. An exception after `createClient` has returned gives 2
  with `unexpected error`. If `open` had been called and `runPush` did not call `close`, the command calls `close`
  first.
- A failed `close` (`closeError`) is reported on stderr, because an unencrypted budget copy may be left in the work
  directory (`src/actual-sync/SPEC.md` §Connection, Failures).

#### Output

Every line of `out` and `err` is one of the fixed forms below. `<id>` is a configured account id, `<n>` a decimal
integer, and `<kind>`, `<step>`, `<reason>` and `<code>` are the values of the types in `src/actual-sync`, `src/store`,
`src/ingest` (only `stored-invalid`), `src/secret-refs` and `src/reconcile`. Nothing else is printed: no record id, description, amount,
date, balance, Actual account id, budget id, server address, path or secret. The one exception is `--show-amounts` (T114): the lines about
the balances then have a day and a difference, and still no balance.

Summary on `out`, in this order:

| When | Line |
|---|---|
| `serverVersion` is not null | `server version <version>` |
| `done` | `<id>: done, created <n>, updated <n>, deleted <n>, kept <n>, differences <n><kept>` |
| `planned` | `<id>: planned, create <n>, update <n>, delete <n>, kept <n><kept>` |
| `invalid` with an index | `<id>: invalid, <kind>, record <n>` |
| `invalid-date` of the target | `<id>: invalid, invalid-date, start date` |
| `too-many-deletes` | `<id>: too many deletes, delete <n>, limit <n>` |
| `not-done` | `<id>: not done` |
| an issue | `<id>: not pushed, <reason>` |
| left out, because its stored records could not be read (T084) | `<id>: not pushed, records not read` |
| no mapped account | `no account is mapped to Actual` |

There is one account line per configured account, in config order. `<kept>` is empty when `kept` is 0. Otherwise it is
` (` plus the reasons with a count above 0, as `<reason> <n>`, joined by `, `, in the order `duplicate`, `locked`,
`split`, `transfer`, `deleted`, and then `)`. The `record <n>` of an `invalid` line is the position of that record in
the file's `records`, counted from 0, not in the account's own list. For stored records it is the position in the account's own
list, from 0. That line is not expected there, because `storedRecords` has already checked what `planPush` checks.

A left-out account has the same line on `out` whether the run then succeeds or stops, so it is never `not done`.

After all account lines, a push of stored records has one line for each mapped account, in config order, that starts with `balance of <id>: `
(T114). Its forms are in the table "Lines" of §Balance in Actual.

On `err`, each line starts with `finance push: `:

| When | Rest of the line |
|---|---|
| the stored records of an account cannot be read (step 7, T084) | `<id>: stored records not read: <kind>` |
| after each client call (`log`) | `call <step>, account <id or ->, count <n or ->, error <kind or ->` |
| the run stopped | `run stopped at <step>, account <id or ->: <kind>` |
| `closeError` | `close failed: <kind>; an unencrypted budget copy may be left in the work directory` |
| a failed save | `<id>: pushed list not saved: <kind>` |
| a signal during the run | `stopped by a signal` |
| refusals | the messages of §Messages |

#### Messages

Refusals, after `finance push: `. `<i>` is the position in `records`, from 0.

| Cause | Message |
|---|---|
| Arguments | `usage: [--preview] [--records <absolute path>] [--show-amounts]` |
| Records path not absolute, or with `..` | `the records file path must be absolute, without ..` |
| `--show-amounts` when stdout is not a terminal (T114) | `--show-amounts needs a terminal as standard output` |
| Records file | `records file: <kind>` (`missing`, `unreadable`, `invalid-json`) |
| Rule 2 | `records file: expected an object with _synthetic and records` |
| Rule 3 | `records file: not marked as synthetic` |
| Rule 4 | `records file: record <i> has the wrong form` |
| Rule 5 | `records file: record <i> belongs to no configured account` |
| Config | one line per line of `formatConfigIssues` |
| Secrets | the text of `formatSecretError` |
| Store | `store: <kind>` |
| Pushed lists | `store: pushed lists: <kind>` |
| Stored records of every mapped account | only the line `<id>: stored records not read: <kind>` of each one, in config order |
| Stop before the run | `stopped by a signal before the run` |
| Exception | `unexpected error` |

#### Exit codes

- **0**: the run ended without a stop and without `closeError`, no signal came, every outcome is `done` (push) or
  `planned` (preview), every issue is `unmapped`, no account was left out, every save succeeded, and no balance is `mismatch` or
  `error` (T114). Also 0 when no account is mapped. A balance that is `unconfirmed` or `unknown` does not change the code.
- **1**: refused before any client was made (steps 1 to 9). Also when the stored records of no mapped account can be read.
- **2**: a client was made, and something needs attention: a stopped run, a `closeError`, an outcome `invalid`,
  `too-many-deletes` or `not-done`, an issue `not-found` or `closed`, an account left out because its stored records could not
  be read, a failed save, a signal, an exception, or a balance that is `mismatch` or `error` (T114).

#### Imports and disk

`src/push-command` imports only the index files of `src/core`, `src/config`, `src/secret-refs`, `src/store`,
`src/actual-sync`, `src/ingest` (T084: only the function `storedRecords`, and types) and `src/reconcile` (T114: only the functions
`readStoredBalances` and `checkActualBalance`, and types). It imports no `node:` built-in and no package, and adds no dependency. It
reaches the disk only through those modules: the config file, the secrets, the store and the records file (read with `createBaselineSource`).
The one exception is the entry file `main.ts` (T062), which may also import `node:module` and `node:path` and is the
only file of the module that uses the global `process` and `import.meta`.

<a id="entry-file"></a>

### Entry file

`main.ts` is the program behind the command (T062). It exports nothing, and no other file imports it. It holds no logic
of the push itself: everything else is `runPushCommand`.

| Command | Runs |
|---|---|
| `pnpm finance:push [--preview] [--records <path>] [--show-amounts]` | `node --disable-sigusr1 src/push-command/main.ts`, with the same arguments |

```ts
// ---- main.ts: the program. It exports nothing. ----
```

It does these steps in order:

1. **Check the start.** When `process.execArgv` does not hold `--disable-sigusr1`, it writes the line `finance push:
   start Node.js with --disable-sigusr1` to stderr and ends with exit code 1. It has then read no argument, variable or
   file, and has loaded no other file of the app. The flag in `NODE_OPTIONS` alone is refused too, because it is not in
   `process.execArgv` [L, tried on Node.js 26.13.1 on 2026-12-21].
2. **Output.** An error of the standard output or standard error, for example because the terminal or the reading program
   is gone, is ignored. Without a listener it would end the process before `close`, and the unencrypted budget copy would
   stay on disk [L, tried].
3. **Signals.** The first SIGINT, SIGTERM or SIGHUP resolves `stopped`. The handlers stay until nothing is left to do, so
   every later one of these signals is ignored until then: the clean-up always finishes. This differs from the planner
   page, where a second signal ends the process. Only SIGKILL ends the command at once.
   Exception: Node.js takes the handlers away about 2 ms before the process is gone [L, tried on 26.13.1]. One of these
   signals in those last moments ends the process by the signal, so exit code 2 is lost. The clean-up and the output are
   done by then. This is accepted, because the process is not ended by force (step 6).
4. **Load** `src/push-command/index.ts` and `src/actual-sync/index.ts`. They are loaded only now, so a signal while they
   load counts as a stop before the run. As in `src/planner-web/main.ts`, a relative `.js` specifier is retried as `.ts`.
   When loading fails, it writes `finance push: unexpected error` and ends with exit code 1, without the error's text.
5. **Run** `runPushCommand` with: `args` = the arguments after the program file; `env` = the process's environment;
   `repoDir` = the repository's directory, from the location of `main.ts` and never from the working directory; `out` and
   `err` = one line plus a line feed to stdout and stderr; `stdoutIsTerminal` = `process.stdout.isTTY === true`, read in this step
   (T114); `stopped`; and `createClient` = `createActualClient`.
6. **End** with its result as the exit code. The process is not ended by force: it ends when nothing is left to do, so
   all output is written.

<a id="starting-the-command"></a>

#### Starting the command

Requirements for whoever starts the command. The app checks only the first one:

- Node.js gets `--disable-sigusr1` on its command line. Other options that open the inspector, such as `--inspect`, are
  not used, not even through `NODE_OPTIONS`.
- The command gets no open file descriptor but the standard input, output and error. The library's process would inherit
  any other one and could use it (`src/actual-sync/SPEC.md` §Open questions). A service manager that passes only these
  three meets this; a shell or script that has opened other files may not. The app does not check or close them.
- A service manager or script runs `node --disable-sigusr1 <repository>/src/push-command/main.ts` itself and does not go
  through `pnpm`. After SIGTERM or SIGHUP, `pnpm` waits for the command but then ends by the signal, so exit code 2 is
  lost [L, tried with pnpm 12.24.0 on 2026-12-21]. The `package.json` script is for use by hand in a terminal.
- A service manager waits longer than `actual.step_timeout_ms` after its stop signal before it sends SIGKILL. After a
  SIGKILL the unencrypted budget copy stays until the next run.
- A service manager or script gives no `--records`: that is a test input (§Records file).
- The command pushes what is stored at that moment, so it is best started after the import command has ended. Starting it
  during an import is safe: the records of one account are read in one call and an import saves them in one commit
  (`src/ingest/SPEC.md` §Import of a stored response). What the import saves later goes with the next push.

Ctrl+C in a terminal, and some service managers, send the signal to the library's process too. That process then ends at
once, and the call in progress can give `failed` before `stopped` resolves. The clean-up and exit code 2 are the same,
but stderr can also have a `run stopped at` line.

`--disable-sigusr1` protects only this process. Another Node.js process of the same user without it can still be taken
over by a compromised library in the same way. The planner page, which holds the store key, therefore also refuses to
start without it (T063, `src/planner-web/SPEC.md` §Startup).

<a id="check-by-hand"></a>

#### Check by hand

The user of the app does this check once: H1 to H10 on the finished branch of T062 and **before merge**, and H11 to H14 (T084)
**before first use**, which do not hold back the merge. No AI session and no automated test does it. It uses a local test
server with the same release as the library, an invented budget, an API key for that budget only, a test store, and synthetic
records files. No real budget, bank data or production server is used.

H11 to H14 come after H1 of the check by hand of the import command (`src/import-command/SPEC.md` §Check by hand), with the
same test store: it then holds synthetic records from the aggregator's test bank. The test config maps at least one of those
accounts to an open account in the invented budget, with a `start_date` on or before the dates of the records.

The result of each step (`ok`, or a generic description of the problem) and the date go in a table in the task file (of T062
for H1 to H10, of T084 for H11 to H14): never a host, address, id, key, path or real value. If a step fails, the task goes back to the phase that can fix it.
H15 and H16 (T114) follow after H14; they are in §Balance in Actual, "Check by hand of the comparison".

| # | Step | Expected |
|---|---|---|
| H1 | `--preview` with three records: pending, booked, and one with an id of 2000 characters | exit 0; `planned, create 3`; nothing changed in Actual's own app |
| H2 | The same without `--preview` | exit 0; `done, created 3`, `differences 0`; the three entries are in Actual's own app with the right date, amount and cleared status |
| H3 | H2 again | exit 0; `created 0, updated 0, deleted 0`; so the long id came back unchanged from the server |
| H4 | The file with another amount for the pending record, and the booked record unchanged | exit 0; `updated 1`; seen in Actual's own app |
| H5 | The file with the pending record as `vanished` | exit 0; `deleted 1`; seen in Actual's own app |
| H6 | An encrypted budget with the right password, a wrong one and none; and a budget without encryption with a password configured | exit 0; then `wrong-password` and `password-required` at `open`, with exit 2; then exit 0 |
| H7 | A server certificate from a private authority that only the operating system trusts, then the same without that trust | exit 0; then a stop at `open` with exit 2 |
| H8 | During a run, list the open file descriptors of the library's process, for example in `/proc/<pid>/fd` | the standard input, output and error, descriptor 3, and otherwise only files and handles that the process opened itself |
| H9 | Ctrl+C during a run, once and many times quickly, both with `pnpm finance:push` and with `node` directly | the command ends by itself; with `node` the exit code is 2, unless a Ctrl+C in the last moments, after the clean-up and the output are done, ends the process by the signal (§Entry file, step 3) |
| H10 | After each step, look in the work directory | only `actual-lock` |
| H11 | (T084) After the import: `pnpm finance:push --preview`, without `--records` | exit 0; `planned` with the number of entries to create; nothing changed in Actual's own app |
| H12 | (T084) `pnpm finance:push` | exit 0; `done`, `created` as planned in H11, `differences 0`; the entries are in Actual's own app with the right date, amount and cleared status |
| H13 | (T084) H12 again, without a new import | exit 0; `created 0, updated 0, deleted 0` |
| H14 | (T084) Read the output of H11 to H13 | no amount, date, balance, description, record id, address or path |

H1 is also the first successful `open` with the real library and a server, and so the first run of the fact
`actual.api.budget_list`. A good result does not change the label of a fact by itself. H8 answers the question about
inherited descriptors only for the machine where it is done, so it is repeated where the app is installed.

<a id="balance-in-actual"></a>

### Balance in Actual

Specified by T111. T113 built the functions in `src/reconcile`, and T114 builds the command's part. The other sections of this SPEC include
that part; "What this changes" below lists what changed there, and which approved tests may change with it.

After a push of stored records, the command compares the balance that it read back from Actual with the bank's stored balance, for
each mapped account, and prints one line about it. The balance check of `src/reconcile` reads only stored records. This comparison also
sees what is wrong in Actual itself: an entry that counts twice, one that is missing, or a wrong starting balance. It reads and reports.
It never writes a balance or an entry in Actual, proposes no correction (ADR 0014) and stores no result.

#### Who does what

- **`src/actual-sync`** stays as it is. `runPush` returns `balance` for each `done` account (`src/actual-sync/SPEC.md` §Connection).
- **`src/reconcile`** gets the comparison and the reading of the stored balances, because it has the rules for a usable balance, the
  sign and the tolerance. It gets Actual's balance as an amount, and still imports nothing of `src/actual-sync`.
- **`src/push-command`** calls the two, and holds only the order, the lines and the exit code.

All of this is exported through `src/reconcile/index.ts`, next to what is there:

```ts
import type { IsoDate, Money } from "../core/index.js";
import type { AccountConfig, InstanceConfig } from "../config/index.js";
import type { IngestRecord } from "../ingest/index.js";
import type { ImportRepository } from "../store/index.js";

// ---- Compare (pure) ----

/** What the store and the config say about the balances of one account. The types of the fields are those of the balance check. */
export type StoredBalances = {
  readonly balances: readonly SavedBalance[];
  /** The latest day up to which transactions were imported; null when none were. */
  readonly importedTo: IsoDate | null;
  readonly rules: BalanceCheckRules;
};

/** Everything the comparison of one account needs. */
export type ActualComparisonInput = StoredBalances & {
  /** The booked records that were pushed, those from before `startDate` included. */
  readonly records: readonly BookedAmount[];
  /** `actual.start_date` of the account. */
  readonly startDate: IsoDate;
  /** `cleared` of the balance read back from Actual. */
  readonly cleared: Money;
};

/** The result when a stored balance could be used. */
export type ActualComparison = {
  /** "unconfirmed": there is a difference, but the balance before the newest one does not show it, or there is none. */
  readonly kind: "equal" | "mismatch" | "unconfirmed";
  /** The day of the stored balance that was used. */
  readonly day: IsoDate;
  /** Positive when the bank's balance is higher than Actual's. Also given when it is within the tolerance. */
  readonly difference: Money;
};

/** Nothing could be compared. It never means that the balance is right. */
export type ActualUnknown = {
  readonly kind: "unknown";
  readonly reason: "not-configured" | "balance-includes-pending" | "no-usable-balance";
};

/** Compares Actual's cleared balance of one account with the newest usable balance of the bank. Pure. `RangeError` as in "Wrong input". */
export function compareWithActual(input: ActualComparisonInput): ActualComparison | ActualUnknown;

// ---- Read and check ----

export type ActualCheckError = {
  readonly kind: "error";
  readonly code: "storage" | "stored-invalid" | "amount-out-of-range";
};

/** What reading the stored balances of one account gives. */
export type StoredBalancesResult =
  | { readonly kind: "read"; readonly value: StoredBalances }
  | ActualUnknown
  | ActualCheckError;

/** Reads the balances and the imported day of one account. Called before its records are read when the two are compared. Only reads. Never rejects. */
export function readStoredBalances(
  imports: ImportRepository,
  account: AccountConfig,
  config: InstanceConfig,
): Promise<StoredBalancesResult>;

/** What was pushed for one account, and what Actual then held. */
export type PushedAccount = {
  readonly accountId: string;
  readonly startDate: IsoDate;
  /** The records given to the push, as `storedRecords` gave them. */
  readonly records: readonly IngestRecord[];
  readonly cleared: Money;
};

/** The result for one account that was pushed. Pure; never throws. */
export function checkActualBalance(
  stored: StoredBalancesResult,
  pushed: PushedAccount,
): ActualComparison | ActualUnknown | ActualCheckError;
```

#### What is compared

**Actual's side** is `cleared` of `ActualBalance`: every cleared or reconciled entry of the account, whoever made it. That is the starting
balance, the pushed booked records, and cleared entries that the user of the app typed in. `uncleared` is not compared. It holds the
pending items, which the bank's booked balance does not have either, and entries typed in that are not cleared.

**The bank's side** is a stored balance plus the booked records that the store got after it. Which stored balances are **usable** follows
the four rules of `src/reconcile/SPEC.md` §Which balances are used, unchanged, and one more:

5. The balance's `day` is not before `startDate`. Before that day Actual's starting balance can hold transactions that the store does
   not have yet.

Unlike the balance check, one usable balance is enough. For a usable balance `k`:

- `amount(k)` is its amount, with the sign turned round for `owed_positive`, as in `src/reconcile/SPEC.md` §Gaps.
- `bank(k)` is `amount(k)` plus the amounts of all booked records whose number is **above** the number of `k`. A record at or below it is
  already part of the balance (`src/reconcile/SPEC.md` §Which records count for a balance). Booking dates do not decide this. A record
  from before `startDate` counts too: it is not pushed, but it belongs in the starting balance.
- `difference(k)` is `bank(k) − cleared`.

So the bank's side always covers the same booked records as Actual does, also when the newest usable balance is some days old. The exception
is a balance from an answer that was not complete (T182, `src/reconcile/SPEC.md` §Which balances are used): it can include items whose
records come only with a later response, and these are then added once more. As `p` below, such a balance can make a difference `mismatch`
one import too early. The remedy is the same as there: `accounts[].balance_check_from`.

#### Result

With no usable balance the result is `unknown` with `no-usable-balance`. Else `n` is the usable balance with the highest number, and
`p` the usable balance with the highest number below it, if there is one. `day` is that of `n`, and `difference` is `difference(n)`:

1. `|difference(n)| ≤ toleranceOre`: `equal`.
2. Else, if there is a `p` and `|difference(p)| > toleranceOre`: `mismatch`.
3. Else `unconfirmed`. Either only the newest balance shows a difference, as when the bank's list of transactions is behind its balance
   by one fetch, or there is no other balance yet to confirm it. The next import with a usable balance decides.

The tolerance is that of the balance check. Here it applies to the whole difference, not to a change of it.

#### Wrong input

`compareWithActual` throws `RangeError`, with a message that names only the argument, in the cases that `src/reconcile/SPEC.md` §Wrong
input checks first (a `number`, two balances with one number, `toleranceOre`), and when `cleared` is not a safe integer. This is checked
before anything else, so also when the result would be `unknown`.

It also throws `RangeError` when `bank(n)` or `difference(n)` is outside the safe range (below `-Number.MAX_SAFE_INTEGER` or above
`Number.MAX_SAFE_INTEGER`), and when `bank(p)` or `difference(p)` is and rule 2 above needs it. These values are exact: a partial sum
outside the range is no fault. The order of `balances` and `records` has no effect, neither on the result nor on whether the function
throws.

#### Reading and checking

`readStoredBalances` first calls `balanceCheckRules`. Without rules the result is `unknown` with its reason, and nothing is read. Else it
reads `imports.balances` and then `storedImportedTo`, once each, and checks what each read gives before the next starts, as
`checkBalances` does (`src/reconcile/SPEC.md` §Reading the stored data, for the checks of a stored balance too). It does not read the
records. Its codes are `storage` and `stored-invalid`, as there; a missing, malformed or damaged value is one of the two and is never
repaired or skipped.

A caller that compares the balances with the records, as this command does, calls it before it reads the records of the account ("In the
push command", step 7). For a caller that compares nothing the order does not matter: `src/planner-baseline` (T173) reads the balance of a
card only to show it, after all records (`src/planner-baseline/SPEC.md` § Reading).

`checkActualBalance` returns a `stored` that is not `read` as it is. Else it takes the booked ones of `records`, with the number from
their `rawRef`, and calls `compareWithActual`. A booked record without a booking date, or with a `rawRef` that does not have the form of
`src/reconcile/SPEC.md` §Reading the stored data for `accountId`, gives `stored-invalid`. A `RangeError` gives `amount-out-of-range`. Pending and vanished records are not looked at.

#### In the push command

Only a push of stored records compares. With `--preview` nothing has been written, so Actual can still miss what the plan would create, and
`runPush` gives no balance. With `--records` the records are a test input that has nothing to do with the stored balances. In both
cases the command does not call `readStoredBalances` and prints no line about a balance; everything is as without this section.

Added to §Order of a command:

- **Step 1**, after the other arguments: with `--show-amounts`, `stdoutIsTerminal` must be true. Else the command gives 1 with the message
  below, before the config is read.
- **Step 7**: for each mapped account, `readStoredBalances` comes right before its `storedRecords`. An import at the same time can then only
  add records with higher numbers than these balances, and the records compared are exactly the ones pushed. A result other
  than `read` holds nothing back: the account is pushed as always.
- **Step 12**: after the account lines, `checkActualBalance` for each `done` account, with the records given to `runPush` and
  `balance.cleared`. No client or store call is made for it. Kept entries, `differences` above 0, a failed save, a `closeError` and a
  signal do not change whether or how a `done` account is compared.

The comparison changes no client call, no saved list, no line on `err` and no other line on `out`.

**Lines.** After all account lines comes one line on `out` for each mapped account, in config order:

| When | Line |
|---|---|
| `equal`, `mismatch` or `unconfirmed` | `balance of <id>: <kind>` |
| the same, with `--show-amounts` | `balance of <id>: <kind>, bank's balance of <day>, difference <amount> kr` |
| `unknown` | `balance of <id>: unknown, <reason>` |
| the account is not `done`: `invalid`, `too-many-deletes`, `not-done`, `not-found`, `closed`, or left out | `balance of <id>: unknown, not-pushed` |
| `error` | `balance of <id>: error, <code>` |

- An account without `actual` has no such line: it has no balance in Actual. When the command prints no account lines (exit code 1, no
  mapped account, or an exception), it prints no balance lines either.
- An account that is not `done` is always `not-pushed`, whatever its stored balances gave. What Actual holds for it was not read back.
- `<day>` is the result's `day`. `<amount>` is `toDecimalString` of `src/core`, as in the check command: kroner with two decimals, a
  point, and `-` when it is negative.
- So without `--show-amounts` no line has an amount or a day, and with it no line has a balance itself, only the difference.

**`--show-amounts`** is an argument: optional, at most once, in any order with the others. The usage message is
`usage: [--preview] [--records <absolute path>] [--show-amounts]`. The refusal is `--show-amounts needs a terminal as standard output`.
With `--preview` or `--records` it is accepted and changes nothing, but it still needs the terminal. `PushCommandIo` has this field, which
`main.ts` sets to `process.stdout.isTTY === true` in its step 5:

```ts
  /** True only when stdout is a terminal; `--show-amounts` is refused without it. */
  readonly stdoutIsTerminal: boolean;
```

**Exit code.** 2 and never 0 when a balance is `mismatch` or `error`, also when everything was pushed and saved: something needs attention.
`equal`, `unconfirmed` and `unknown` do not change the code, as in the check command. So 0 does not mean that every balance is right; the
line of an account that could not be compared says `unknown`. `--show-amounts` does not change the code.

#### What a difference can mean

The command names the difference and never the cause. These are for the user of the app; none of them is detected:

| Seen | Possible cause |
|---|---|
| The same difference at every push since the first one | The starting balance is wrong. When it is missing or not cleared, the difference is the whole starting balance. It must be the bank's booked balance at the end of the day before `start_date`, of the type that `balance_type` names, and a debt is negative in Actual whatever `sign` says |
| The same, and the first import of the account was not complete (T182) | `start_date` is before the first complete window, and items of those days are missing in the store and in Actual (`src/ingest/SPEC.md` § Incomplete answer, What it means for the readers). `start_date` must not be before that window |
| The same, for an account on the SB1 route (T187) | An item was performed before `start_date` and booked on that day or later. Its record has the day of performance, so it is not pushed, and the bank's booked balance of the evening before does not have it yet. The starting balance must include it (`src/reconcile/SPEC.md` § Balance check on the SB1 route, The comparison after a push) |
| Positive, the size of one expense | The expense counts twice in Actual: a cleared entry typed in by hand, the extra entry that Actual made for a transfer into an account that is pushed too, or an entry moved to before `start_date` that is also in the starting balance |
| The size of one entry, with `kept` above 0 in the account's line | `split` or `transfer`: the entry was not updated, so it can have an old amount or be uncleared. `locked`: it differs from the record. `deleted`: it is not in Actual. `duplicate`: it is there more than once |
| `differences` above 0 in the account's line | A rule in Actual changed the amount or the cleared status of a new entry |
| The check command shows a `mismatch` for the account too | The bank's balance has a transaction that its list never had, so it is missing in the store and in Actual |

An entry in `kept` is not a difference by itself. A deleted entry that the user of the app replaced by a cleared one with the same amount
gives `equal`.

#### Check by hand of the comparison

Done by the user of the app before first use, after H14 of §Check by hand and with the same test store and invented budget. It holds back no
merge. The results go in the task file of T114.

| # | Step | Expected |
|---|---|---|
| H15 | With `balance_check` set for the test bank's profile and a starting balance that fits: `pnpm finance:push --show-amounts` in a terminal, then the same with the output to a file | a `balance of` line for each mapped account; then exit 1 and the message about the terminal, and an empty file |
| H16 | Type a cleared expense into the test account in Actual's own app, and push again with `--show-amounts` | the difference is higher by that amount; nothing else in Actual has changed |

#### What this changes

T113, which built the functions of `src/reconcile`, could change exactly one check in an approved test, its title included: the list of
exports in `src/reconcile/balance-check.exports.test.ts` (BC1, TM1), which now also has the new names. All of BC2 to BC12 and TM2 to TM12
hold unchanged.

T114, which builds the command's part, changed this in the other sections of this SPEC, in its spec phase:

- §Push command: the new field of `PushCommandIo`; §Arguments, §Messages and §Config options: `--show-amounts`; §Order of a command: steps 1, 7 and
  12; §Output: the lines, and that with `--show-amounts` a day and a difference are printed; §Exit codes: `mismatch` and `error`; §Imports and
  disk and PC1, PS1: a seventh index file, `src/reconcile`, from which only `readStoredBalances`, `checkActualBalance` and types are used;
  §Entry file: `--show-amounts` in the table of the command, and `stdoutIsTerminal` in step 5.
- PC2, PS2 and E3: the usage message. PS10: E9 no longer gives the output of E5 alone, but also the two lines named below. PC8 and PS9: the new forms of lines. PC9: a balance that is `mismatch` or `error` gives 2.
- The examples D1, D2, D4, D5, D6, D9, D10 and E9 get two more lines after the account lines. For `acc-001` and `acc-002` these are
  `unknown, not-configured`, because the setup has no `balance_check`; in D6 it is `unknown, not-pushed` for `acc-001`, and in E9 for both. Calls,
  saved lists and exit codes stay as they are. D3, D7, D8 and all examples with `--records` do not change.
- §Invariants, "The two sources agree": `out` is the same apart from the balance lines, and the exit code is the same unless a balance
  is `mismatch` or `error`.
- CH4 of T101 (`push-command.chain.test.ts`): in the third round the push gives 2, because the entry that the bank left out is confirmed
  as missing by then. In the second round it is `unconfirmed`, and the push still gives 0.
- `src/push-command/CLAUDE.md`: the invariants about the exit codes and the output, and the import list.

The tests phase of T114 may change exactly these approved tests and helpers, each only as far as the list above asks:

| File | What |
|---|---|
| `push-command.exports.test.ts` | the allowed index files and the titles that say "six"; the fields of `PushCommandIo` |
| `push-command.arguments.test.ts` | PS2, the test "the usage message of every refused case shows --records as optional": the usage message, which stands there as literal text and not as the constant `USAGE` |
| `push-command.stored.test.ts` | the whole-output lists of a push in PS3, PS4, PS6 and PS8 |
| `push-command.stored-examples.test.ts` | the output of D1, D2, D4, D5, D6, D9 and D10 |
| `push-command.stored-properties.test.ts` | the test that the two sources agree |
| `push-command.entry-server.test.ts` | the output of E9, and the title that says "the output of E5" |
| `push-command.chain.test.ts` | CH4: the exit code of the push in the third round, and the title |
| `tests/helpers/push-command.ts` | `USAGE`, `OUT_FORMS`, and `stdoutIsTerminal` in `runCommand`, false unless given |
| `tests/helpers/chain.ts` | `stdoutIsTerminal` in `push`; and a cleared starting balance in each Actual account that fits the fixture's first balance minus the records of the first day (1084535 øre for `acc-003`, 584535 for `acc-004`), left out by `entriesOf` as now |

## Acceptance criteria

### Push command (T061)

Tests use temporary directories for the config, the secrets, the store and the records file, synthetic values only,
and the in-memory fake `ActualClient` of `src/actual-sync`'s Connection tests, made through `createClient`. No test
uses a real server, the real library, the instance config or a real key.

- [ ] PC1 `src/push-command/index.ts` exports exactly `runPushCommand` and the type `PushCommandIo`. The module imports
      only the five index files in §Imports and disk, no `node:` built-in and no package. `package.json` has no new
      dependency. Amended by T062: the entry file `main.ts` and its script are the exception (PE1). Amended by T084: six
      index files (PS1). Amended by T114: seven, with `src/reconcile`, from which only the two functions of BA12 are taken.
- [ ] PC2 Each case of §Arguments that is refused gives 1 with the usage message, and a relative records path or one
      with a `..` segment gives 1 with its message. `--preview --records F` and `--records F --preview` are accepted.
      In each refused case `createClient` is not called, and no message holds a distinctive marker from the arguments.
      Amended by T084: another usage message, and two cases that are no longer refused (PS2). Amended by T114: the usage
      message of §Messages, and the refusals of `--show-amounts` (BA10).
- [ ] PC3 Each rule of §Records file gives 1 with its message: a missing file, a symbolic link, a file of
      `MAX_RECORDS_FILE_BYTES` + 1 bytes, `{`, a top-level list, an extra top-level key, `_synthetic` false or `"true"`,
      a record without `description` or with an extra key, an `amount` of 0.5, a `status` of `"settled"`, an empty
      `id`, and a record whose `accountId` is not configured. A file of exactly `MAX_RECORDS_FILE_BYTES` with a valid
      form is accepted. A record with the date `2026-02-30`, and two records with the same id, are accepted here and
      give `invalid` for their account.
- [ ] PC4 With no mapped account the command prints `no account is mapped to Actual` and gives 0, also when
      `FINANCE_SECRETS_DIR` is unset; `createClient` is not called and no store file is created. A config error, each
      missing secret, a wrong store key and a failing `pushedLists.get` each give 1 with the message of §Messages, and
      `createClient` is not called.
- [ ] PC5 `createClient` gets exactly the options of §Order of a command, with and without
      `encryption_password_ref`. `runPush` gets every configured account in config order, each with its records in
      file order and its saved list (`[]` without `actual`), mode `"push"` or `"preview"` as in the arguments, and
      `maxDeletes` from the config.
- [ ] PC6 In mode push, each `done` account's `pushed` is saved under its configured Actual account id, and the lists
      of every other account are unchanged. In mode preview nothing is saved and the fake gets no write or `sync`
      call. A list saved for another Actual account id reads as `[]` and is replaced after a `done` run (C9). A second
      command with the same file after C1 makes no `create`, `update`, `remove` or `sync` call and gives 0.
- [ ] PC7 When `stopped` resolves during a client call, `close` is called before that call answers. Accounts that
      were `done` before are saved, `stopped by a signal` is printed, and the result is 2 (C5). When `stopped` has
      resolved before step 8, the result is 1, and `createClient` is not called.
- [ ] PC8 Every line of `out` and `err` matches one of the forms of §Output and §Messages: the summary in config order
      with kept counts per reason and file positions for `invalid`, and one `call` line per client call, `close`
      included. With distinctive markers in record ids, descriptions, amounts, the Actual account ids, the budget id,
      the API key, the password, the server address and every path, no line holds a marker. Amended by T114: the forms of
      §Output include those of the lines about the balances.
- [ ] PC9 The exit code follows §Exit codes for each of: all `done`; all `planned`; a stop at `sync`; a `closeError`;
      `invalid`; `too-many-deletes`; an issue `not-found` and one `closed`, each alone; an issue `unmapped` beside a
      `done` account (0); a failed save; a signal. Amended by T114: a balance that is `mismatch` or `error` gives 2 (BA11).
- [ ] PC10 `runPushCommand` never rejects: when `createClient` throws, the result is 1; when a fake client call throws
      or `out` and `err` throw on every line, the command still resolves with 0, 1 or 2. Whenever `open` was called,
      `close` was called before the promise resolved.
- [ ] PC11 Every Push command example below passes as a test, and every fixture carries `"_synthetic": true`.

### Stored records (T084)

The other criteria of PC1 to PC11 and PE1 to PE9 still hold as written, with `--records` where they use a records file. Only
PC1, PC2 and PE3 are amended (PS1, PS2 and PS10), and with them the example E3. For PC10 only the input of one test changes, not
the criterion. The tests phase may change exactly these checks in approved tests and their helpers:

- PC1 (`push-command.exports.test.ts`): the list of allowed index files, and the titles that say "five".
- The usage text of PC2, PE3 and E3: the constant `USAGE` in `tests/helpers/push-command.ts`.
- PC2 (`push-command.arguments.test.ts`): the cases "no arguments" and "--preview without --records" are no longer refused. The
  test that arguments come before the config uses no arguments with an empty environment; it gets a refused argument instead.
- PC10 (`push-command.exit-codes.test.ts`): the test "when out and err throw on every line, a refusal still resolves with 1"
  uses no arguments as its refusal. That command now pushes an empty store and gives 0. The test gets a refused argument
  instead, for example `--records` without a path, and still expects 1.
- PE3 and E3 (`push-command.entry-start.test.ts`): the case without arguments gets `--records` as its only argument.
- The allowed forms of output lines (`OUT_FORMS` and `ERR_FORMS` in `tests/helpers/push-command.ts`) may get the two new lines.

The tests use the setup of PC1 to PC11. The store is a real one in a temporary directory, filled through `store.imports.commit`
with synthetic documents of the form `IngestRecord`. Without `--records` unless stated.

- [ ] PS1 (amends PC1) The module imports only the six index files of §Imports and disk, and from `src/ingest` no value but
      `storedRecords`. `index.ts` exports the same names as before, and the type `PushCommandIo` is unchanged. `package.json`
      has no new dependency and the same script `finance:push`. Amended by T114: seven index files, and `PushCommandIo` has the
      field `stdoutIsTerminal`; `index.ts` still exports the same names.
- [ ] PS2 (amends PC2) No arguments, and `--preview` alone, are accepted and use the stored records. Every other refused case of
      PC2 still gives 1, now with `usage: [--preview] [--records <absolute path>]`. A wrong argument is refused before the
      config is read. Amended by T114: the usage message is `usage: [--preview] [--records <absolute path>] [--show-amounts]`.
- [ ] PS3 With pending, booked and vanished records stored for two mapped accounts, a push creates exactly one entry for each
      pending or booked record from the start date on, in the Actual account of its own account, with the record's id and its
      amount in øre unchanged. It gives 0 and saves the lists. The same command again makes no `create`, `update`, `remove` or
      `sync` call and gives 0. With `--preview` no write or `sync` call is made and nothing is saved.
- [ ] PS4 A mapped account without stored records gives `done` (or `planned`) with only zeros, and its saved list keeps its ids.
      With no stored records at all the command gives 0. Stored data that is not valid for an account that is not mapped
      changes nothing: the account is `unmapped`, and the command gives 0.
- [ ] PS5 With `--records F`, the stored records are not used: with other records stored for `acc-001` and a record that is not
      valid for `acc-002`, the calls, the output, the saved lists and the exit code are those of C1. Without `--records`, a
      records file that exists changes nothing.
- [ ] PS6 When one stored record among valid ones of `acc-001` is not valid, `err` has `finance push: acc-001: stored records not
      read: stored-invalid` once and before the first `call` line, and `out` has `acc-001: not pushed, records not read` in
      its place in config order. No client call names the Actual account of `acc-001`, and its saved list is unchanged.
      `acc-002` is pushed and saved, and the result is 2. The same holds with `--preview`, where nothing is saved, and for a
      record that the store cannot open (kind `storage`).
- [ ] PS7 When the records of every mapped account cannot be read, the result is 1, `createClient` is not called, `out` is empty,
      `err` has exactly one line per mapped account in config order, and no saved list changes.
- [ ] PS8 With `acc-001` left out: a run that stops at `open` gives `not done` for `acc-002`, still `not pushed, records not read`
      for `acc-001`, and 2; and when `stopped` has resolved before step 8 the result is 1 with `stopped by a signal before
      the run`. A failing `pushedLists.get` gives 1 with only its own message, also when stored records are not valid.
- [ ] PS9 With distinctive markers in the id, keys, description, `fields` and `rawRef` and a distinctive amount of stored records,
      valid and not valid, no line of `out` or `err` holds a marker, and every line has a form of §Output or §Messages. The
      import data of every account (state, revision, records, events, balances) is the same before and after each command.
      Amended by T114: the forms of §Output include those of the lines about the balances.
- [ ] PS10 (amends PE3) `main.ts` started from another working directory: `--records` without a path gives 1 and the usage
      message (E3 as amended); no arguments with a config without a mapped account gives 0 and `no account is mapped to
      Actual` (E8); no arguments with a stored record and the refusing server gives 2 and the output of E5 (E9). Amended by
      T114: in E9 the two lines `balance of <id>: unknown, not-pushed` follow the output of E5.
- [ ] PS11 The examples D1 to D10, E3 as amended, E8 and E9 pass as tests; every fixture carries `"_synthetic": true`.

Not a test: H11 to H14 of §Check by hand are done by the user of the app before first use.

### Entry file (T062)

Tests start `main.ts` as a child process with `--disable-sigusr1` unless stated, with temporary directories, synthetic
values and small servers on localhost. No test uses Actual's server, a real key or the internet. "The refusing server"
answers every request with status 401 and the body `{"status": "error", "reason": "unauthorized"}`. "The silent server"
accepts requests and never answers. Tests with a server run the real library within its limits, as B10 of
`src/actual-sync` does. PC2 to PC11 still hold.

- [ ] PE1 (amends PC1) `src/push-command/main.ts` exists, exports nothing and is imported by no file. Besides the module's
      own index file and the index file of `src/actual-sync`, it imports only `node:module` and `node:path`. Every other
      file of the module still meets PC1: no built-in, no global `process`, no `import.meta`. `index.ts` exports no new
      name. `package.json` has the script `finance:push` with exactly `node --disable-sigusr1 src/push-command/main.ts`
      and no new dependency.
- [ ] PE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS`, the command gives 1, an empty
      stdout and on stderr only `finance push: start Node.js with --disable-sigusr1`. This also holds with a wrong
      argument and without `FINANCE_CONFIG`, so the check comes first.
- [ ] PE3 Started from another working directory: a config without a mapped account gives 0 and `no account is mapped to
      Actual` on stdout; an unset `FINANCE_CONFIG` and an unknown argument each give 1 with the message of §Messages; and
      a secrets directory inside the repository is refused with 1. Amended by T084 (PS10).
- [ ] PE4 With the refusing server the command gives 2. Stderr has `finance push: run stopped at open, account -:
      unauthorized`, stdout has `<id>: not done` for the mapped account, and only `actual-lock` is left in the work
      directory. So the real client is used.
- [ ] PE5 While the command waits for the silent server, each of SIGINT, SIGTERM and SIGHUP, sent once, gives exit code 2
      and `finance push: stopped by a signal`, well before the step timeout. Only `actual-lock` is then left in the work
      directory, and the library's process is gone. The same holds when the three signals are sent again and again until
      the budget copy is gone. When SIGINT goes to the whole process group, as Ctrl+C does, the exit code, the work
      directory and the processes are the same.
- [ ] PE6 While the command waits for the silent server, SIGUSR1 opens no inspector: stderr has no `Debugger listening`,
      the process listens on no port, and it goes on running until SIGTERM ends it as in PE5. The same check on a small
      test program that runs without the flag does see an inspector, so the test can fail. Both use a free inspector
      port, so that tests at the same time do not disturb each other.
- [ ] PE7 When the reading ends of stdout and stderr are closed before the first line, the command with the refusing
      server still gives 2, and only `actual-lock` is left in the work directory.
- [ ] PE8 In a copy of the program files where a needed package cannot be found, the command gives 1 and on stderr only
      `finance push: unexpected error`, with no path.
- [ ] PE9 The Entry file examples below pass as tests; every fixture carries `"_synthetic": true` where it has a place
      for it.

T062 also adds M6 and M7 of `src/actual-sync/SPEC.md` (§The client: message channel).

Not a test, but needed before the merge of T062: H1 to H10 of §Check by hand are done by the user of the app, and their results
are in the task file of T062. H11 to H14 (T084) are done before first use and hold back no merge.

### Balance in Actual (T111)

BA1 to BA7 belong to T113, for `src/reconcile`, with its tests in that module; BA8 to BA12 to T114, for the command. BA2 to BA5 and
BA7 need no store. The command's tests use the setup of PS3 to PS9.

- [ ] BA1 `src/reconcile/index.ts` also exports exactly the seven types and three functions of §Balance in Actual, with these signatures.
      The module imports only what `src/reconcile/SPEC.md` §Privacy and imports allows, so nothing of `src/actual-sync`.
- [ ] BA2 Every row J1 to J20 below passes as a test of `compareWithActual`; the fixture carries `"_synthetic": true`.
- [ ] BA3 A balance that fails one of the five rules has no effect on the result: it is the same as without that balance. Each rule is tested
      on both sides of its limit, for rule 5 with `day` equal to `startDate` and one day before it. Without a usable balance the result is
      `unknown` with `no-usable-balance`, also when `cleared` is 0.
- [ ] BA4 A difference equal to the tolerance is `equal`, in either direction, and one øre more is not. It is then `mismatch` exactly when a
      second newest usable balance exists and its difference is above the tolerance too, whatever its size and sign, and else
      `unconfirmed`. `day` and `difference` are always those of the newest usable balance.
- [ ] BA5 `compareWithActual` throws `RangeError` in each case of "Wrong input", for the first group also when the result would be `unknown`.
      With `M` = `Number.MAX_SAFE_INTEGER`, one balance of 0 with number 1 and `cleared` 0, records with number 2, booking dates after the
      day of the balance and the amounts `M`, 1 and −1 give the difference `M` in any order; the amounts `M` and 1 throw in both orders.
      No message holds a value of the input, and the input is not changed.
- [ ] BA6 `readStoredBalances` gives the reason of `balanceCheckRules` without a store call when there are no rules. Else it reads the balances
      and the state once each, in that order, never the records, and gives them as `read`. Each fault in a stored balance that BC11 names
      and a state that is not valid give `stored-invalid`. An error and a rejection of each read give `storage`, and no further read
      follows a failure. It never rejects and never calls `commit`.
- [ ] BA7 `checkActualBalance` returns each `unknown` and `error` of `stored` unchanged. With `read`, it gives the result of `compareWithActual`
      for the booked records; pending and vanished ones, also with a wrong `rawRef`, have no effect. A wrong `rawRef` of a booked
      record gives `stored-invalid`, and an amount out of range `amount-out-of-range`. It never throws, and with distinctive markers in
      the records no `unknown` or `error` result holds one.
- [ ] BA8 A push of stored records prints, after all account lines, exactly one `balance of` line for each mapped account in config order, with the
      form of "Lines" for each of: the three kinds of a comparison, the three reasons, the three codes, and `not-pushed` for each of the
      six cases there. An account without `actual` has none. For each mapped account with rules the balances and the state are read once, before
      its records, and no import data is read after the client is made.
- [ ] BA9 With `--preview`, with `--records F` and with both, no line starts with `balance of`, `imports.balances` and `imports.state` are not
      called, and the output, calls, saved lists and exit code are the same with and without stored balances that would give a `mismatch`.
- [ ] BA10 `--show-amounts` is accepted once, in any place. Twice gives 1 and the new usage message. With `stdoutIsTerminal` false it
      gives 1 and only the terminal message, also with `--preview`, with `--records F` and with `FINANCE_CONFIG` unset. With it, the lines of
      `equal`, `mismatch` and `unconfirmed` have the day and the difference, for a positive, a negative and a zero difference; every other
      line and the exit code are the same as without it. `main.ts` with its stdout to a pipe refuses it with 1.
- [ ] BA11 When all else is in order, a `mismatch` and each code of `error` in one account give 2, and `equal`, `unconfirmed` and each `unknown`
      give 0. For the same stored records and the same fake, the client calls, the saved lists, `err` and the other lines are the same
      whatever the stored balances are, valid or not. The import data is the same before and after.
- [ ] BA12 The examples D11 to D21 pass as tests, with `"_synthetic": true` in every fixture. With distinctive markers in the stored balances and records,
      no line holds a marker without `--show-amounts`, and with it only the day and the difference are added. From `src/reconcile`
      the module imports no value but `readStoredBalances` and `checkActualBalance`.

Not a test: H15 and H16 are done by the user of the app before first use.

## Invariants

Property tests with the fake client and generated records files, configs and fake answers:

- `runPushCommand` resolves with 0, 1 or 2 and never rejects.
- Exit code 1 means `createClient` was not called and no pushed list changed.
- After any command, the saved list of each `done` account in mode push equals its `pushed`, under its configured
  Actual account id. Every other account's saved list is unchanged.
- A preview changes no saved list and makes no write or `sync` call.
- If the fake's `open` was called, its `close` was called before the command resolved, and no client call follows it.
- Interrupted: let any one client call fail, or let `stopped` resolve before any one call. Then run the command again
  without failures. The fake's entries are the same as after one undisturbed command (apart from `actualId`), and no
  record id is on more than one entry unless it already was.
- No output line holds a marker from the records, the Actual account ids, the secrets or the paths.

Also with generated stored records (T084). In some accounts one record is made not valid:

- All of the above holds without `--records` too.
- The two sources agree: for the same valid records of mapped accounts, once stored and once in a records file, and the same
  fake, the client calls, the saved lists and `out` are the same, `out` apart from the lines about the balances, which only the stored
  source has (T114). The exit code is the same too, unless a balance is `mismatch` or `error`.
- An account whose stored records cannot be read never has a `done` or `planned` line, no client call names its Actual account,
  its saved list is unchanged, and the exit code is not 0.
- No command changes the import data in the store.

For `compareWithActual` (T111, built by T113), with generated balances and records whose amounts are small enough that no value leaves the
safe range:

- Same input gives the same result, in any order of `balances` and `records`.
- Whether the result is `unknown` does not depend on `cleared`, on any amount or on the tolerance. A result that is not `unknown` with
  `cleared` equal to `bank(n)` is `equal` with difference 0.
- Adding an amount `d` to `cleared` lowers `difference` by exactly `d`.
- Adding the same amount to `cleared` and to `amount(k)` of every balance changes nothing.
- Turning the sign of the `amount` of all balances round and choosing the other `sign` gives the same result.
- It agrees with the balance check. With `startDate` on or before the day of every balance and at least two usable ones, `day` equals `to` of
  `compareBalances` for the same data. When `cleared` is `bank` of the first usable balance, `difference` equals its `difference` too.

For the command with generated stored balances, valid and not valid (T111, built by T114):

- The invariants above hold.
- A push that prints account lines has exactly one `balance of` line for each mapped account. It never says `equal`, `mismatch` or
  `unconfirmed` for an account that is not `done`.
- Exit code 0 means that no `balance of` line says `mismatch` or `error`.

For the entry file (checked by PE2 to PE8, not by property tests, because every case starts a process):

- The exit code is always 0, 1 or 2, unless the process is ended by SIGKILL or another signal that it does not handle, or
  by a stop signal in the last moments, after the clean-up and the output are done (§Entry file, step 3).
- However the command ends by itself, no unencrypted budget copy is left in the work directory, unless stderr says that
  `close` failed.

## Synthetic examples

Every file and fixture carries `"_synthetic": true` where it has a place for it. Setup unless stated: the config has
`acc-001` → `act-001` and `acc-002` → `act-002`, both with `start_date` 2026-03-01, and `acc-003` without `actual`;
`max_deletes_per_account` 10. The secrets directory holds `synthetic-budget`, `synthetic-key`, a store path in the test's
temporary directory and a store key of 64 times `7`. The fake client is that of `src/actual-sync`'s Connection
examples: `act-001` holds a starting balance of +1000000, `act-002` is empty, and `serverVersion` is `"26.12.0"`. `F` is
a records file with one record, `r1` of `src/actual-sync`'s shared setup, booked, for `acc-001`.

| # | Situation | Fake calls | stdout | Exit |
|---|---|---|---|---|
| C1 first push | `--records F`, empty store | `open`, `accounts`, then for `acc-001` `entries`, `create`, `sync`, `entries`, for `acc-002` `entries`, then `close` | `server version 26.12.0`; `acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0`; `acc-002: done, created 0, updated 0, deleted 0, kept 0, differences 0`; `acc-003: not pushed, unmapped` | 0; saved: `acc-001` `[r1]` for `act-001`, `acc-002` `[]` for `act-002` |
| C2 again | C1 again, the fake keeps its entries | `open`, `accounts`, `entries` twice, `close` | as C1, with `created 0` for `acc-001` | 0; lists unchanged |
| C3 preview | `--preview --records F`, empty store | `open`, `accounts`, `entries` twice, `close` | `server version 26.12.0`; `acc-001: planned, create 1, update 0, delete 0, kept 0`; `acc-002: planned, create 0, update 0, delete 0, kept 0`; `acc-003: not pushed, unmapped` | 0; no list saved |
| C4 sync fails | as C1; `sync` gives `unreachable` | as C1 up to `sync`, then `close` | `server version 26.12.0`; `acc-001: not done`; `acc-002: not done`; `acc-003: not pushed, unmapped` | 2; stderr has `finance push: run stopped at sync, account acc-001: unreachable`; no list saved |
| C5 signal | as C1; `stopped` resolves while `entries` for `acc-002` waits | as C1 up to that `entries`; `close` before it answers | `acc-001: done, …`; `acc-002: not done`; `acc-003: not pushed, unmapped` | 2; stderr has `finance push: stopped by a signal`; `acc-001` saved |
| C6 not synthetic | `F` with `"_synthetic": false` | none | none | 1; stderr `finance push: records file: not marked as synthetic` |
| C7 unknown account | `F` with a second record for `acc-009` | none | none | 1; stderr `finance push: records file: record 1 belongs to no configured account` |
| C8 nothing mapped | no account has `actual`; `FINANCE_SECRETS_DIR` unset | none | `no account is mapped to Actual` | 0; no store file |
| C9 new mapping | the store holds `[r1]` for `acc-001` and `act-001`; the config maps `acc-001` to `act-009`, open and empty in the fake | as C1, with `act-009` | as C1 | 0; saved: `acc-001` `[r1]` for `act-009`; `r1` created in `act-009` |
| C10 invalid | `F` holds a record for `acc-002` at position 0 and `r2` for `acc-001`, booked without a booking date, at position 1 | `open`, `accounts`, `entries` twice, `close` | `acc-001: invalid, missing-booking-date, record 1`; `acc-002: done, …` | 2 |
| C11 clean-up fails | as C1; `close` gives `cleanup-failed` | as C1 | as C1 | 2; stderr has `finance push: close failed: cleanup-failed; an unencrypted budget copy may be left in the work directory`; lists saved as in C1 |

Stored records (T084). The same setup, without `--records` unless stated. `A` and `B` are the records of
`src/ingest/SPEC.md` §Synthetic examples, `storedRecords`, both of `acc-001`: `A` is pending, 2026-03-10, −12000, "GROCERY 1";
`B` is booked, 2026-03-06, −9900, "BOOKS 1". `A′` is `A` with an extra key `note`, so it is not valid. Nothing is stored for the
other accounts unless stated. "`acc-002` as C1" and "`acc-003` as C1" are the lines of example C1.

Since T114, D1, D2, D4, D5, D6, D9 and D10 have two more lines after the account lines, which the table leaves out:
`balance of acc-001: unknown, not-configured` and `balance of acc-002: unknown, not-configured`, because the setup has no `balance_check`.
In D6 the first one is `balance of acc-001: unknown, not-pushed`. D3, D7 and D8 have no such lines.

| # | Situation | Fake calls | stdout after the server version | Exit |
|---|---|---|---|---|
| D1 first push | no arguments; `A` and `B` stored | as C1 | `acc-001: done, created 2, updated 0, deleted 0, kept 0, differences 0`; `acc-002` and `acc-003` as C1 | 0; saved: `acc-001` the ids of `A` and `B`, `acc-002` `[]` |
| D2 again | D1 again, the fake keeps its entries | `open`, `accounts`, `entries` twice, `close` | as D1, with `created 0` | 0; lists unchanged |
| D3 preview | `--preview`; `A` and `B` stored, no saved list | `open`, `accounts`, `entries` twice, `close` | `acc-001: planned, create 2, update 0, delete 0, kept 0`; `acc-002: planned, create 0, update 0, delete 0, kept 0`; `acc-003` as C1 | 0; no list saved |
| D4 booked | after D1, `A` is stored as booked on 2026-03-12, with the same id | for `acc-001` one `update` in place of `create` | `acc-001: done, created 0, updated 1, deleted 0, kept 0, differences 0`; the others as C1 | 0; lists unchanged |
| D5 vanished | after D1, `A` is stored as `vanished` | for `acc-001` one `remove` in place of `create` | `acc-001: done, created 0, updated 0, deleted 1, kept 0, differences 0`; the others as C1 | 0; saved: `acc-001` the id of `B` |
| D6 not valid | `A′` and `B` stored | `open`, `accounts`, `entries` for `acc-002`, `close` | `acc-001: not pushed, records not read`; `acc-002` and `acc-003` as C1 | 2; stderr has `finance push: acc-001: stored records not read: stored-invalid`; saved: only `acc-002` |
| D7 none valid | `A′` stored, and a record that is not valid for `acc-002` | none | nothing at all, also no server version | 1; stderr only `finance push: acc-001: stored records not read: stored-invalid` and the same for `acc-002` |
| D8 file wins | `--records F`, with the store of D6 | as C1 | as C1 | 0; saved as C1 |
| D9 unmapped | a record that is not valid stored for `acc-003` only | `open`, `accounts`, `entries` twice, `close` | `acc-001` and `acc-002` `done` with only zeros; `acc-003` as C1 | 0 |
| D10 nothing stored | empty import data; `[r1]` saved for `acc-001` and `act-001` | `open`, `accounts`, `entries` twice, `close` | as D9 | 0; the list is still `[r1]` |

Entry file (T062). The same setup, but with the real client and `actual.server_url` at a server on localhost, a temporary
work directory, `step_timeout_ms` 60000, and `main.ts` started with `--disable-sigusr1` unless stated. `F` as above.

| # | Situation | stdout | stderr has | Exit |
|---|---|---|---|---|
| E1 no flag | `node src/push-command/main.ts --records F` | nothing | only `finance push: start Node.js with --disable-sigusr1` | 1 |
| E2 flag in the environment | as E1, with `NODE_OPTIONS=--disable-sigusr1` | nothing | as E1 | 1 |
| E3 no path (amended by T084 and T114) | `--records` as the only argument | nothing | `finance push: usage: [--preview] [--records <absolute path>] [--show-amounts]` | 1 |
| E4 nothing mapped | `--records F`, no account has `actual` | `no account is mapped to Actual` | nothing from the command | 0 |
| E5 key refused | `--preview --records F`, the refusing server | `acc-001: not done`; `acc-002: not done`; `acc-003: not pushed, unmapped` | `finance push: run stopped at open, account -: unauthorized` | 2 |
| E6 stopped | `--records F`, the silent server, SIGTERM during `open` | as E5 | `finance push: stopped by a signal` | 2 |
| E7 stopped many times | as E6, with SIGINT every few milliseconds until the budget copy is gone | as E5 | as E6 | 2 |
| E8 stored, nothing mapped (T084) | no arguments, no account has `actual` | as E4 | nothing from the command | 0 |
| E9 stored, key refused (T084, amended by T114) | no arguments, `A` stored for `acc-001`, the refusing server | as E5, then `balance of acc-001: unknown, not-pushed`; `balance of acc-002: unknown, not-pushed` | as E5 | 2 |

Balance in Actual, `compareWithActual` (T111, built by T113). Amounts are in øre. As in `src/reconcile/SPEC.md` §Synthetic examples, balance `n` has
number `n`, day 2026-03-0n, the type `"ITBD"` and no reference date, and a record is `(number, booking date, amount)`. `r0` is
(1, 02-20, −5000) and `r2` is (2, 03-02, −12000). Unless stated, `importedTo` is the day of the last balance, `startDate` is 03-01, the
tolerance is 0, `sign` is `owed_negative`, `rules.from` is null and `rules.balanceType` is `"ITBD"`.

| # | Balances | Records | `cleared` | Other input | Expected |
|---|---|---|---|---|---|
| J1 all the same | `[100000, 88000]` | `r0`, `r2` | 88000 | | `equal`, 03-02, 0 |
| J2 record after the balance | `[100000]` | `r0`, `r2` | 88000 | `importedTo` 03-02 | `equal`, 03-01, 0 |
| J3 an expense counts twice | `[100000, 88000]` | `r0`, `r2` | 76000 | | `mismatch`, 03-02, 12000 |
| J4 the bank's list is behind | `[100000, 88000]` | `r0` | 100000 | | `unconfirmed`, 03-02, −12000 |
| J5 still behind | `[100000, 88000, 88000]` | `r0` | 100000 | | `mismatch`, 03-03, −12000 |
| J6 the record arrives late | `[100000, 88000, 88000]` | `r0`, (3, 03-02, −12000) | 88000 | | `equal`, 03-03, 0 |
| J7 no starting balance | `[100000, 88000]` | `r0`, `r2` | −12000 | | `mismatch`, 03-02, 100000 |
| J8 the same with one balance | `[100000]` | `r0` | 0 | | `unconfirmed`, 03-01, 100000 |
| J9 an old difference and a new one | `[100000, 88000]` | `r0` | 95000 | | `mismatch`, 03-02, −7000 (balance 1 gives 5000) |
| J10 equal to the tolerance | `[100000]` | `r0` | 99900 | tolerance 100 | `equal`, 03-01, 100 |
| J11 one øre more | `[100000]` | `r0` | 99899 | tolerance 100 | `unconfirmed`, 03-01, 101 |
| J12 debt as a positive balance | `[20000, 25000]` | `r0`, (2, 03-02, −5000) | −25000 | `sign` `owed_positive` | `equal`, 03-02, 0 |
| J13 transactions not imported | `[100000, 88000]` | `r0` | 100000 | `importedTo` 03-01 | `equal`, 03-01, 0 |
| J14 earlier reference date | `[100000, 88000]` | `r0`, `r2` | 88000 | both reference dates 03-01 | balance 2 is not used: `equal`, 03-01, 0 |
| J15 first import failed | `[100000, 88000]` | (2, 02-10, −40000), `r2` | 88000 | | balance 1 is not used: `equal`, 03-02, 0 |
| J16 starts later | `[100000, 88000]` | `r0`, `r2` | 88000 | `startDate` 03-03 | `unknown`, `no-usable-balance` |
| J17 starts on the day of a balance | `[100000, 88000]` | `r0`, `r2` | 88000 | `startDate` 03-02 | balance 1 is not used: `equal`, 03-02, 0 |
| J18 also in the starting balance | `[100000, 97000]` | `r0`, (2, 02-28, −3000) | 94000 | the starting balance is 97000, and an entry of −3000 was moved to 02-28 | `mismatch`, 03-02, 3000 |
| J19 no balance | none | `r0` | 0 | `importedTo` 03-02 | `unknown`, `no-usable-balance` |
| J20 another type | `[100000, 90000]`, the second of type `"CLBD"` | `r0`, `r2` | 88000 | | balance 2 is not used: `equal`, 03-01, 0 |

Balance in Actual, the command (T111, built by T114). The setup of D1 to D10, but `acc-001` and `acc-002` are at a bank whose profile has
`balance_type` `"ITBD"` and `balance_check` `{"includes_pending": false, "sign": "owed_negative"}`, and the tolerance is 0. For `acc-001` the store
has `A`, `B` with the `rawRef` `raw:acc-001:1`, an `importedTo` equal to the day of the last balance, and one balance of 990100 with
number 1 and day 2026-03-10. "Second balance" adds one of 990100 with number 2 and day 2026-03-11. Nothing is stored for `acc-002`, so its line
is `balance of acc-002: unknown, no-usable-balance` unless stated ("U2"). No saved lists, no arguments and `stdoutIsTerminal` true
unless stated. After the push, `act-001` holds 1000000 − 9900 = 990100 cleared and −12000 uncleared.

| # | Situation | Lines after the account lines | Exit |
|---|---|---|---|
| D11 equal | as above | `balance of acc-001: equal`; U2 | 0 |
| D12 with amounts | D11 with `--show-amounts` | `balance of acc-001: equal, bank's balance of 2026-03-10, difference 0.00 kr`; U2 | 0 |
| D13 no terminal | D12 with `stdoutIsTerminal` false | nothing at all on `out`; `err` only `finance push: --show-amounts needs a terminal as standard output`; no client | 1 |
| D14 typed in twice | `--show-amounts`, second balance; `act-001` also holds a cleared entry of −5000 typed in by hand | `balance of acc-001: mismatch, bank's balance of 2026-03-11, difference 50.00 kr`; U2 | 2 |
| D15 no starting balance | `--show-amounts`; `act-001` is empty | `balance of acc-001: unconfirmed, bank's balance of 2026-03-10, difference 10000.00 kr`; U2 | 0 |
| D16 still none | D15 with the second balance | `balance of acc-001: mismatch, bank's balance of 2026-03-11, difference 10000.00 kr`; U2 | 2 |
| D17 preview | D14 with `--preview` in place of `--show-amounts` | none; the account lines are those of D3 | 0 |
| D18 records file | D14 with `--records F` in place of `--show-amounts` | none; the account lines are those of C1 | 0 |
| D19 records not read | `A′` in place of `A` | `balance of acc-001: unknown, not-pushed`; U2 | 2 |
| D20 balance not valid | the stored balance has an extra key `note` | `balance of acc-001: error, stored-invalid`; U2. The calls, the account lines and the saved lists are those of D1 | 2 |
| D21 stopped | `open` gives `unreachable` | `balance of acc-001: unknown, not-pushed`; `balance of acc-002: unknown, not-pushed` | 2 |

## Config options

No new config option, also not in T062 and T084. The command reads the existing fields `accounts[].actual`, `actual.server_url`,
`actual.budget_ref`, `actual.api_key_ref`, `actual.encryption_password_ref`, `actual.work_dir`,
`actual.step_timeout_ms`, `actual.max_deletes_per_account` (`src/config/SPEC.md` § Actual sync options), and
`store.path_ref` and `store.key_ref`.

Command-line arguments (§Arguments):

| Argument | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `--records` | absolute path | absent (the stored records) | Test input: a synthetic records file to push in place of the stored records | `/tmp/example-records.json` |
| `--preview` | flag | absent (push) | Connect, read and plan, but change nothing and save nothing | `--preview` |
| `--show-amounts` (T114) | flag | absent (no amount and no day) | Show the day and the difference in the lines of §Balance in Actual; refused when stdout is not a terminal | `--show-amounts` |

§Balance in Actual (T111) needs no new config option either. It reads the settings of the balance check (`src/reconcile/SPEC.md` §Config
options): `alerts.balance_mismatch_tolerance_ore`, `profiles.<id>.balance_type`, `profiles.<id>.balance_check` and `accounts[].balance_check_from`,
and `accounts[].actual.start_date`. Without `balance_check` an account is `unknown, not-configured`. Moving `balance_check_from` does not
remove a difference here, because the newest balance is used: the entry or the starting balance in Actual has to be put right.

Technical constants of the module, not config: `MAX_RECORDS_FILE_BYTES` (16_777_216). The store's busy timeout and
`maxScenarioBytes` are constants that the plan chooses; the command never reads or writes scenarios.

## Out of scope

§Balance in Actual (T111) is built in two parts, in this order, each with its own task:

- T113: Reconcile: compare Actual's cleared balance with the bank's stored balance. The types and the three functions of §Balance in
  Actual in `src/reconcile` (BA1 to BA7, J1 to J20).
- T114: Push command: show how Actual's balance compares with the bank's. The lines, the exit code and `--show-amounts` (BA8 to BA12,
  D11 to D21, H15 and H16), with the changes that "What this changes" lists.

Not part of that comparison:

- Writing or correcting a balance or an entry in Actual, proposing a correction, and naming the cause or the entry.
- Storing Actual's balance or the result, and an alert for it.
- Comparing in a preview or with `--records`, and comparing without a push.
- A bank's balance that includes pending items, also not with `cleared` and `uncleared` together, and an account without a usable balance.
- Showing the two balances themselves, and any change to the balance check of `src/reconcile`.

Not part of the command:

- The planner page's start with `--disable-sigusr1`: T063 (`src/planner-web/SPEC.md` §Startup). A compromised library that
  runs as the same user during a push could otherwise open the inspector of the planner page, which holds the store key
  [L]. T063 is merged before first use of the push command, and a planner page that already runs is restarted.
- Checking for `--inspect` and similar options, or for a later option that turns `--disable-sigusr1` off again
  (§Starting the command states the requirement).
- A service file or other installation files, and a schedule.
- Fetching and importing, and starting a push after an import: the import command (`src/import-command/SPEC.md`) and whoever
  starts the two.
- Repairing, skipping or describing a stored record that is not valid, and pushing the valid records beside it.
- Checking that `--records` is used only with a test store and an invented budget.
- Refusing to start with `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` set, as the import command does. The library's process,
  which makes the connection, gets an empty environment (ADR 0017).
- Closing inherited file descriptors in the app or through a launcher (decided against in the T061 spec phase).
- Sending `kept`, deletes, issues, a stopped run, a failed save or a `closeError` anywhere (alerts).
- Printing balances, and matching transfers. The balance check of the stored records and the matching are in
  `src/reconcile/SPEC.md` §Balance check (T085) and §Transfer matching (T086). Comparing Actual's balance with the bank's is
  §Balance in Actual (T111).
- Removing the saved lists of accounts that are no longer in the config.
- Retrying a run or a save.

## Open questions

Balance in Actual (T111):

- What a bank's balance type includes and which sign a debt has [?] (fact `enable_banking.balance_semantics`). While it is unknown,
  nothing is guessed: without `balance_check` in the config the account is `unknown, not-configured`, and with `includes_pending`
  true it is `unknown, balance-includes-pending`.
- A balance that includes a credit limit gives the limit as a constant difference, unless the starting balance in Actual includes it too [L].
  The balance check does not see it, because it compares changes only.
- How far a real bank's list of transactions is behind its balance [?]. By one fetch gives `unconfirmed`; by more, or by one for different items at
  two fetches in a row (T187), gives a `mismatch` that disappears later, as in the balance check [L].
- A lasting `mismatch`, for example from an entry that stays in `kept`, gives exit code 2 at every push until the user of the app corrects it in
  Actual [U].
- An account that is always `unknown` changes no exit code. Only its line shows it [U].
- An entry that the user of the app adds or changes in Actual during a run can be missed until the next push [L].

The command:

- With a wrong store path in the secrets, the store is new and empty, and a push gives 0 with only zeros (T084). The import
  command shows the same mistake: every account then has no consent. A line for "nothing stored" could be added [U].
- When the store is locked for longer than its busy timeout while an account's records are read, that account is left out with
  kind `storage`, and the next push includes it (T084) [L].
- A stored record that is not valid holds back its whole account at every push until it is repaired. Nothing in the app
  repairs it yet (`src/ingest/SPEC.md` §Out of scope) [U].
- A `pushed` list only grows, apart from the ids of deleted entries [L]. With about 100 characters per id, ten years of
  a busy account stay far below SQLite's limits [L]. No limit is set; one can be added if it is ever needed.
- When a save fails after a `done` run, the next run reads Actual again and plans nothing new for entries that exist.
  An entry that the user deletes before that run comes back once (`src/actual-sync/SPEC.md` §Push) [L].
- The planner page and the push command can have the store open at the same time. SQLite's busy timeout covers short
  writes by the other [L]. Neither holds a write transaction for long.
- After the store migrates to version 2, an older build of the app refuses it with `schema-too-new`. Going back to an
  older build therefore needs a backup of the store from before [L].
- Whether the program that starts the app passes open file descriptors to it where the app is installed [?]. H8 of
  §Check by hand answers it for one machine and is repeated for the installation (`src/actual-sync/SPEC.md` §Open
  questions).
- Fact `actual.api.budget_list` is [L] (checked 2026-12-21 by reading the source, not by running it). H1 runs it for the
  first time with a server. If the real form differs, `open` gives `invalid-response`, and the SPEC of `src/actual-sync`
  is changed first.
- How `pnpm` treats signals [L, tried on 2026-12-21 with pnpm 12.24.0 and the planner demo, without a terminal]: it passes
  SIGINT, SIGTERM and SIGHUP on once and waits for a command that takes 2 s to stop. After SIGINT it ends with the
  command's exit code 0; a code other than 0 was not tried. After SIGTERM and SIGHUP it ends by the signal. SIGUSR1 ended
  this `pnpm`, a native program, and the command with it, and opened no inspector there. Another `pnpm` that runs on
  Node.js could open one [L]; that is one more reason to start `node` directly from a service.
- Ctrl+C in a real terminal was not tried [U]. H9 does it.
- Whether Node.js prints a warning of its own on stderr for a module that the app uses, in a later release [?]. None was
  seen for `node:sqlite` on 26.13.1. Such a warning would not come from the command.
