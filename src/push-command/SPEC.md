# Push command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The composition root of a push to Actual Budget. It reads the instance config, the records to push, the secrets and
the saved `pushed` lists. It makes the client, runs `runPush` (`src/actual-sync/SPEC.md` §Connection), and saves the
`pushed` list of every account that is `done`. It then prints a summary without financial data and gives an exit code.

The command is built in two tasks, each tested and merged on its own:

1. T061: `runPushCommand`, with everything from the process injected, and the `pushed` lists in the store
   (`src/store/SPEC.md` §Pushed lists).
2. T062: the entry file `main.ts` and the `package.json` script (§Entry file). They start Node.js with
   `--disable-sigusr1` (ADR 0017), turn stop signals into `stopped`, and pass `createActualClient`. T062 also covers how
   to start the command (§Starting the command) and the check by hand before first use (§Check by hand).

Until ingest stores records, the only source of records is a file marked `"_synthetic": true` (§Records file). The
command reads no bank and does no fetch.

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
  /** Resolves at the first stop signal (SIGINT, SIGTERM or SIGHUP); the entry file wires it. */
  readonly stopped: Promise<void>;
  /** Makes the client for one run; the entry file passes `createActualClient`, tests a fake. */
  readonly createClient: (options: ActualClientOptions) => ActualClient;
};

/** Pushes or previews the records of the file; resolves with the exit code. Never rejects. */
export function runPushCommand(io: PushCommandIo): Promise<0 | 1 | 2>;
```

#### Arguments

- `--records <path>`: required, exactly once. The path is the next argument. It must be absolute and have no `..`
  segment, as for `createBaselineSource` (`src/store/SPEC.md` §Scenarios, Rules).
- `--preview`: optional, at most once. The run then has mode `"preview"`; otherwise `"push"`.
- The order is free. Anything else gives exit code 1: an unknown argument, a repeated one, `--records` as the last
  argument, the form `--records=<path>`, and no arguments. A refusal never repeats an argument, because it could be a
  pasted secret.

#### Records file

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

1. **Arguments** (§Arguments).
2. **Config**: the path from `configPathFromEnv(env)`, then `loadConfig`. An error gives 1, with the lines of
   `formatConfigIssues`.
3. **Records file** (§Records file).
4. **Nothing to do.** When no account has `actual`, the command prints `no account is mapped to Actual` and gives 0.
   It reads no secret, opens no store and makes no client.
5. **Secrets**: `openSecrets(env, repoDir)`, then, in this order, `actual.budget_ref` and `actual.api_key_ref` as text,
   `actual.encryption_password_ref` as text when it is configured, `store.path_ref` as a path and `store.key_ref` as a
   key of 32 bytes. The first error gives 1, with the message of `formatSecretError`.
6. **Store**: `openStore` with that path and key. An error gives 1, with its kind. From here on the store is closed
   before the command resolves, whatever happens.
7. **Pushed lists**: `pushedLists.get(account.id, account.actual.account_id)` for each mapped account, in config order.
   An error gives 1.
8. **Stop before the run.** When `stopped` has resolved by now, the command prints `stopped by a signal before the
   run` and gives 1. No client is made.
9. **Client**: `createClient` with the options below. If it throws, the command gives 1 (`unexpected error`).
10. **Run**: `runPush(client, accounts, { mode, maxDeletes }, log)`, with the accounts below and
    `maxDeletes` = `actual.max_deletes_per_account`. `log` writes one line per client call (§Output).
11. **Save**: in mode `"push"`, for each `done` outcome in order, `pushedLists.save(accountId, actual.account_id,
    pushed)`, where `actual.account_id` comes from the config. A failed save is reported, and the other saves still
    happen. In mode `"preview"` nothing is saved.
12. **Summary** (§Output), then the exit code (§Exit codes).

The client options are: `serverUrl` = `actual.server_url`, `budgetId` = the budget secret, `apiKey` = the API key
secret, `encryptionPassword` = the password secret or null when the field is absent, `workDir` = `actual.work_dir`,
`repoDir` = `io.repoDir` and `stepTimeoutMs` = `actual.step_timeout_ms`.

The accounts are every configured account, in config order. Each has `config` = the `AccountConfig`, `records` = the
file's records with its `accountId`, in file order, and `pushed` = the list from step 7, or `[]` for an account
without `actual`.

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
integer, and `<kind>`, `<step>` and `<reason>` are the values of the types in `src/actual-sync`, `src/store` and
`src/secret-refs`. Nothing else is printed: no record id, description, amount, date, balance, Actual account id, budget
id, server address, path or secret.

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
| no mapped account | `no account is mapped to Actual` |

There is one account line per configured account, in config order. `<kept>` is empty when `kept` is 0. Otherwise it is
` (` plus the reasons with a count above 0, as `<reason> <n>`, joined by `, `, in the order `duplicate`, `locked`,
`split`, `transfer`, `deleted`, and then `)`. The `record <n>` of an `invalid` line is the position of that record in
the file's `records`, counted from 0, not in the account's own list.

On `err`, each line starts with `finance push: `:

| When | Rest of the line |
|---|---|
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
| Arguments | `usage: [--preview] --records <absolute path>` |
| Records path not absolute, or with `..` | `the records file path must be absolute, without ..` |
| Records file | `records file: <kind>` (`missing`, `unreadable`, `invalid-json`) |
| Rule 2 | `records file: expected an object with _synthetic and records` |
| Rule 3 | `records file: not marked as synthetic` |
| Rule 4 | `records file: record <i> has the wrong form` |
| Rule 5 | `records file: record <i> belongs to no configured account` |
| Config | one line per line of `formatConfigIssues` |
| Secrets | the text of `formatSecretError` |
| Store | `store: <kind>` |
| Pushed lists | `store: pushed lists: <kind>` |
| Stop before the run | `stopped by a signal before the run` |
| Exception | `unexpected error` |

#### Exit codes

- **0**: the run ended without a stop and without `closeError`, no signal came, every outcome is `done` (push) or
  `planned` (preview), every issue is `unmapped`, and every save succeeded. Also 0 when no account is mapped.
- **1**: refused before any client was made (steps 1 to 9).
- **2**: a client was made, and something needs attention: a stopped run, a `closeError`, an outcome `invalid`,
  `too-many-deletes` or `not-done`, an issue `not-found` or `closed`, a failed save, a signal, or an exception.

#### Imports and disk

`src/push-command` imports only the index files of `src/core`, `src/config`, `src/secret-refs`, `src/store` and
`src/actual-sync`. It imports no `node:` built-in and no package, and adds no dependency. It reaches the disk only
through those modules: the config file, the secrets, the store and the records file (read with `createBaselineSource`).
The one exception is the entry file `main.ts` (T062), which may also import `node:module` and `node:path` and is the
only file of the module that uses the global `process` and `import.meta`.

<a id="entry-file"></a>

### Entry file

`main.ts` is the program behind the command (T062). It exports nothing, and no other file imports it. It holds no logic
of the push itself: everything else is `runPushCommand`.

| Command | Runs |
|---|---|
| `pnpm finance:push [--preview] --records <path>` | `node --disable-sigusr1 src/push-command/main.ts`, with the same arguments |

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
   `err` = one line plus a line feed to stdout and stderr; `stopped`; and `createClient` = `createActualClient`.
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

Ctrl+C in a terminal, and some service managers, send the signal to the library's process too. That process then ends at
once, and the call in progress can give `failed` before `stopped` resolves. The clean-up and exit code 2 are the same,
but stderr can also have a `run stopped at` line.

`--disable-sigusr1` protects only this process. Another Node.js process of the same user without it can still be taken
over by a compromised library in the same way. The planner page, which holds the store key, therefore also refuses to
start without it (T063, `src/planner-web/SPEC.md` §Startup).

<a id="check-by-hand"></a>

#### Check by hand

The user of the app does this check once, on the finished branch and **before merge**. No AI session and no automated test
does it. It uses a local test server with the same release as the library, an invented budget, an API key for that
budget only, and synthetic records files. No real budget, bank data or production server is used.

The result of each step (`ok`, or a generic description of the problem) and the date go in a table in the task file:
never a host, address, id, key, path or real value. If a step fails, the task goes back to the phase that can fix it.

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

H1 is also the first successful `open` with the real library and a server, and so the first run of the fact
`actual.api.budget_list`. A good result does not change the label of a fact by itself. H8 answers the question about
inherited descriptors only for the machine where it is done, so it is repeated where the app is installed.

## Acceptance criteria

### Push command (T061)

Tests use temporary directories for the config, the secrets, the store and the records file, synthetic values only,
and the in-memory fake `ActualClient` of `src/actual-sync`'s Connection tests, made through `createClient`. No test
uses a real server, the real library, the instance config or a real key.

- [ ] PC1 `src/push-command/index.ts` exports exactly `runPushCommand` and the type `PushCommandIo`. The module imports
      only the five index files in §Imports and disk, no `node:` built-in and no package. `package.json` has no new
      dependency. Amended by T062: the entry file `main.ts` and its script are the exception (PE1).
- [ ] PC2 Each case of §Arguments that is refused gives 1 with the usage message, and a relative records path or one
      with a `..` segment gives 1 with its message. `--preview --records F` and `--records F --preview` are accepted.
      In each refused case `createClient` is not called, and no message holds a distinctive marker from the arguments.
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
      the API key, the password, the server address and every path, no line holds a marker.
- [ ] PC9 The exit code follows §Exit codes for each of: all `done`; all `planned`; a stop at `sync`; a `closeError`;
      `invalid`; `too-many-deletes`; an issue `not-found` and one `closed`, each alone; an issue `unmapped` beside a
      `done` account (0); a failed save; a signal.
- [ ] PC10 `runPushCommand` never rejects: when `createClient` throws, the result is 1; when a fake client call throws
      or `out` and `err` throw on every line, the command still resolves with 0, 1 or 2. Whenever `open` was called,
      `close` was called before the promise resolved.
- [ ] PC11 Every Push command example below passes as a test, and every fixture carries `"_synthetic": true`.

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
      a secrets directory inside the repository is refused with 1.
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

Not a test, but needed before merge: every step of §Check by hand is done by the user of the app, and its result is in
the task file.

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

Entry file (T062). The same setup, but with the real client and `actual.server_url` at a server on localhost, a temporary
work directory, `step_timeout_ms` 60000, and `main.ts` started with `--disable-sigusr1` unless stated. `F` as above.

| # | Situation | stdout | stderr has | Exit |
|---|---|---|---|---|
| E1 no flag | `node src/push-command/main.ts --records F` | nothing | only `finance push: start Node.js with --disable-sigusr1` | 1 |
| E2 flag in the environment | as E1, with `NODE_OPTIONS=--disable-sigusr1` | nothing | as E1 | 1 |
| E3 no argument | no arguments | nothing | `finance push: usage: [--preview] --records <absolute path>` | 1 |
| E4 nothing mapped | `--records F`, no account has `actual` | `no account is mapped to Actual` | nothing from the command | 0 |
| E5 key refused | `--preview --records F`, the refusing server | `acc-001: not done`; `acc-002: not done`; `acc-003: not pushed, unmapped` | `finance push: run stopped at open, account -: unauthorized` | 2 |
| E6 stopped | `--records F`, the silent server, SIGTERM during `open` | as E5 | `finance push: stopped by a signal` | 2 |
| E7 stopped many times | as E6, with SIGINT every few milliseconds until the budget copy is gone | as E5 | as E6 | 2 |

## Config options

No new config option, also not in T062. The command reads the existing fields `accounts[].actual`, `actual.server_url`,
`actual.budget_ref`, `actual.api_key_ref`, `actual.encryption_password_ref`, `actual.work_dir`,
`actual.step_timeout_ms`, `actual.max_deletes_per_account` (`src/config/SPEC.md` § Actual sync options), and
`store.path_ref` and `store.key_ref`.

Command-line arguments (§Arguments):

| Argument | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `--records` | absolute path | required | The synthetic records file to push | `/tmp/example-records.json` |
| `--preview` | flag | absent (push) | Connect, read and plan, but change nothing and save nothing | `--preview` |

Technical constants of the module, not config: `MAX_RECORDS_FILE_BYTES` (16_777_216). The store's busy timeout and
`maxScenarioBytes` are constants that the plan chooses; the command never reads or writes scenarios.

## Out of scope

- The planner page's start with `--disable-sigusr1`: T063 (`src/planner-web/SPEC.md` §Startup). A compromised library that
  runs as the same user during a push could otherwise open the inspector of the planner page, which holds the store key
  [L]. T063 is merged before first use of the push command, and a planner page that already runs is restarted.
- Checking for `--inspect` and similar options, or for a later option that turns `--disable-sigusr1` off again
  (§Starting the command states the requirement).
- A service file or other installation files, and a schedule.
- Reading records from the store, the fetch and the schedule of runs: the ingest task that stores records. Whether the
  records file then stays as a test input is decided there [U].
- Closing inherited file descriptors in the app or through a launcher (decided against in the T061 spec phase).
- Sending `kept`, deletes, issues, a stopped run, a failed save or a `closeError` anywhere (alerts).
- Printing balances; comparing them and matching transfers (reconcile).
- Removing the saved lists of accounts that are no longer in the config.
- Retrying a run or a save.

## Open questions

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
