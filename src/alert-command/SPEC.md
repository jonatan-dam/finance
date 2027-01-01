# Alert command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The composition root that warns the user of the app. An outside scheduler or the user starts it, after the import command. It reads the instance
config, the secrets and the store, asks the rules of `src/alerts` which alerts are due, sends the new ones in one e-mail, and remembers their
keys so that each alert is sent once. It gives an exit code.

Which alerts are due, their keys and texts, and how a mail is sent belong to `src/alerts` (`src/alerts/SPEC.md`). How balances are compared, how
the tax-card gap is computed, and how a stored import state or consent is read belong to `src/reconcile`, `src/tax`, `src/ingest` and
`src/consent-command`. This module repeats none of it.

The command comes in parts, each tested and merged on its own:

1. `runAlertCommand`, with everything from the process injected (§Alert command). T191 specifies it, T192 builds it.
2. The entry file `main.ts`, the `package.json` script, how to start the command and the check by hand (§Entry file). T193 specifies and builds them.

## Public API (TypeScript signatures)

<a id="alert-command"></a>

### Alert command

All exports go through `src/alert-command/index.ts`.

```ts
import type { MailIo } from "../alerts/index.js";

/** Everything the alert command takes from the process; injected so tests need no real one. */
export type AlertCommandIo = {
  /** The command-line arguments after the program; the command takes none. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Absolute path of the repository's `data` directory, with the facts and the tax files. Only read. */
  readonly dataDir: string;
  /** Writes one line to stdout: the outcome. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals, and what could not be read, sent or saved. */
  readonly err: (line: string) => void;
  /** The current time. Read once per command. */
  readonly now: () => Date;
  /** Opens the connection to the mail server; the entry file passes `connect` of `node:tls`, unchanged. */
  readonly connect: MailIo["connect"];
  /** Cryptographically secure random bytes; the entry file passes `randomBytes` of `node:crypto`, unchanged. */
  readonly randomBytes: MailIo["randomBytes"];
};

/** Finds the alerts that are due, sends the new ones and remembers them; resolves with the exit code. Never rejects. */
export function runAlertCommand(io: AlertCommandIo): Promise<0 | 1 | 2>;
```

Internal, in `src/alert-command/run.ts`. It is not exported from `index.ts`; only this module and its tests import it, because `io` cannot make
the store or `sendAlertMail` reject a call:

```ts
/** What is left to do once the start has succeeded. */
export type AlertRun = {
  readonly config: InstanceConfig;
  /** `alerts.mail_server` of the config, which is there by now. */
  readonly server: MailServerConfig;
  /** The secret itself, not a reference. */
  readonly password: string;
  readonly store: Pick<Store, "consents" | "imports" | "sentAlerts">;
  /** `sendAlertMail` of `src/alerts`; a test can pass another one. */
  readonly send: typeof sendAlertMail;
  readonly io: Pick<AlertCommandIo, "dataDir" | "out" | "err" | "now" | "connect" | "randomBytes">;
};

/** Steps 6 to 14 of §Order of a command. Rejects only where the command says `unexpected error`. Does not close the store. */
export function runAlerts(run: AlertRun): Promise<0 | 1 | 2>;
```

<a id="order"></a>

#### Order of a command

This is the one order of the steps in `src/alerts/SPEC.md` §What runs the alerts and its three additions ("What the alert command does with it").

**Start.** A failure in steps 1 to 5 is a refusal: its message (§Messages) and exit code 1. The first one is reported and ends the command.

1. **Arguments.** The command takes none. Any argument is refused without being repeated, because it could be a pasted secret.
2. **Config**: `configPathFromEnv(env)`, then `loadConfig`.
3. **Mail server.** A config without `alerts.mail_server` is refused, also when no alert is due, so that a missing setting shows at the first run.
4. **Secrets**: `openSecrets(env, repoDir)`, then `store.path_ref` as a path, `store.key_ref` as a key of 32 bytes, and
   `alerts.mail_server.password_ref` as text.
5. **Store**: `openStore`. The key is overwritten with zeros once `openStore` has returned, and also when the password is refused. From here on the
   store is closed before the command resolves, whatever happens.

**Read.** One call after the other. A part that cannot be read gets its line on `err` at once; §What still counts says what follows from it.

6. **Sent keys**: `sentAlerts.get()`, once. When it fails, the command ends here with exit code 2.
7. **Consents**: `readBankConsent(store.consents, <bank>, [])`, once for every configured bank, in config order, also for a bank without an account.
8. **Imports**: `storedImportProgress(store.imports, <account>)`, once for every configured account, in config order.
9. **Balances**: `checkBalances(store.imports, config)`, once.
10. **Tax card**: `loadData(dataDir)`, once, and when it succeeds `taxCardGap` with its result and the config's `tax`.

**Decide.**

11. **Clock**: `now()`, once. The same `Date` is used in steps 12 and 13.
12. **Rules**, in this order, and then `planAlerts` once with their results in the same order and the keys of step 6:
    1. `consentAlerts` with the consents that could be read (null for a bank without one), `alerts.consent_warn_days` and `sync.timezone`;
    2. `balanceAlerts`;
    3. `taxCardAlerts` with `alerts.tax_card_gap_ore`, left out when `data/` could not be loaded;
    4. `importAlerts` with `alerts.import_max_age_days` and `sync.timezone`. `consentEnd` of an account is the end of its bank's consent, null
       without a consent, or `"unreadable"`.

    When `now()` throws, or `consentAlerts` or `importAlerts` refuses the time, the clock is wrong: its message and exit code 1. Nothing is sent or
    saved, and the next command does everything again.

**Act.**

13. **Send.** When there is a message, `sendAlertMail` is called once, with the message, `alerts.mail_server`, `alerts.to`, the password, and
    `connect` and `randomBytes` of `io`. There is never a second attempt.
14. **Save** (§Sending and saving). Then the one line on `out` (§Output) and the exit code.

`data/` and the clock are not looked at before every refusal of the start is ruled out.

<a id="no-bank"></a>

**No bank or no account.** There is no shortcut: every step is done. Without a bank there is no consent to read, and without an account no import
and no balance. The tax card does not depend on them, so its alert still comes. A store without any consent, import or sent key is no error
either. A bank without a consent gives no alert, for itself or its accounts (`src/alerts/SPEC.md` §Import that fails or stops, rule 1).

<a id="what-still-counts"></a>

#### What still counts

| What cannot be read | Line on `err` | What the rules get | Exit |
|---|---|---|---|
| the list of sent keys: an error, or a call that rejects | yes | nothing: no further part is read, and nothing is sent or saved, because every old alert would go out again | 2 |
| the consent of one bank: `storage`, `stored-invalid`, or a call that rejects (`storage`) | yes, with the bank's id and the code | `consentAlerts` gets no entry for it; its accounts have the `consentEnd` `"unreadable"`, so their imports are still judged | 2 |
| the import progress of one account: `storage`, or a call that rejects | yes, with the account's id | the account is left out of `importAlerts` and keeps its key | 2 |
| the import progress of one account: `stored-invalid` | no: it is the alert "import stopped" | the kind `stored-invalid` | as the rest gives it |
| the balance of one account | no: it is the alert "check failed" | the `error` of `checkBalances` | as the rest gives it |
| `data/` | yes | `taxCardAlerts` is not called | 2 |
| the gap is `unknown` | no: often an amount was not entered | the gap as it is: no alert | as the rest gives it |

All other parts count as usual: their alerts are sent and saved in the same command. What could not be read never makes a condition over, so no key
is forgotten because of it.

A line names the configured id of the bank or account, as the other commands do: the user of the app must know which one it is, and the line
stays on the machine. The mail never names one.

<a id="sending-and-saving"></a>

#### Sending and saving

`list` is what step 6 read, and `plan` the result of `planAlerts`.

| The message | Keys to remember | Line on `out` |
|---|---|---|
| there is none | `plan.keysIfNotSent` | `alerts: none new` |
| `sent` | `plan.keysIfSent` | `alerts: sent` |
| `failed`, with any reason | `plan.keysIfNotSent` | `alerts: not sent` |
| the call rejects or throws | `plan.keysIfNotSent` | `alerts: not sent` |

- `sentAlerts.save(list.revision, <keys>)` is called once when the keys differ from `list.keys`, and not at all when they are the same. So a run
  in which nothing changed does not touch the revision. The keys can differ without a message, when a condition is over.
- `save` comes after the sending and never before it: an alert counts as sent only when the mail server has taken it.
- A save that gives an error, or that rejects, gets its line and exit code 2. There is no second try, and nothing is read again. With
  `revision-conflict` another alert command has saved in the meantime; its list stays. What was sent is then sent once more by the next command,
  unless the other command sent it too. The line on `out` stays `alerts: sent`, because the message has left.
- The transaction of `save` is the only thing the command writes. It holds no lock on the store while it sends, so other commands can run.

Two commands at the same time can both send the same alerts. That is accepted (`src/alerts/SPEC.md` §What the app remembers): twice is better than
never.

#### Effect on the store

Besides the list of sent keys, no row changes. Opening the store can create or migrate its file, as with every command of the app
(`src/store/SPEC.md` §Scenarios, Open). In a new, empty store there is nothing to warn about but the tax card (§Open questions).

<a id="output"></a>

#### Output

On `out`, exactly one line when the command reaches step 14, and none otherwise: `alerts: none new`, `alerts: sent` or `alerts: not sent`. It does
not say how many alerts there are or which: that is in the mail, and the check and consent commands show it.

On `err`, each line starts with `finance alert: `. `<bank>` and `<account>` are ids from the config. The lines come in the order of the steps:

| When | Rest of the line |
|---|---|
| refusals and exceptions | the messages of §Messages |
| step 6 | `the list of sent alerts cannot be read` |
| step 7 | `<bank>: the stored consent cannot be read: <storage or stored-invalid>` |
| step 8 | `<account>: the import progress cannot be read: storage` |
| step 10 | `the data for the tax card cannot be loaded` |
| step 13, `failed` | `the message was not sent: <reason>`, with the `MailFailure` of the result |
| step 13, a call that rejects or throws | `the message was not sent: unexpected` |
| step 14 | `the list of sent alerts was not saved: <storage or revision-conflict>`; `storage` for any other error and for a call that rejects |

Nothing else is printed. In particular never: a key or a number of keys, the id or end of a consent, an address, a host, a port, a user name, a
password, an amount, a day, a time, a warning day, a nickname, an institution, the text of an alert, or any text from the mail server, the store
or an exception. The one path is that of the config file, in the lines of `formatConfigIssues`.

<a id="messages"></a>

#### Messages

After `finance alert: `. A message of several lines is one call of `err` per line.

| Cause | Message |
|---|---|
| Arguments | `the command takes no arguments` |
| Config | the lines of `formatConfigIssues` |
| No mail server | `alerts.mail_server is not in the config` |
| Secrets | the text of `formatSecretError` |
| Store | `store: <kind>`, with the kind of `StoreOpenError` |
| Clock | `the clock of this machine is wrong` |
| Exception | `unexpected error` |

<a id="exit-codes"></a>

#### Exit codes

- **0**: everything was read, and either nothing was new or the message was sent; and the list was saved if it had to be.
- **1**: refused at the start, the clock is wrong, or ended by an exception. Nothing was sent and nothing was saved. Lines about parts that could
  not be read can come before the message about the clock or the exception.
- **2**: something needs attention: the list of sent keys, a consent, an import progress or `data/` could not be read, the message was not sent, or
  the list was not saved. Alerts can have been sent all the same; the line on `out` tells.

An alert, whether new or sent before, is no reason for 2. So 0 does not mean that all is well, only that the user of the app has been told.

#### Failures

- `runAlertCommand` never rejects and never throws. An exception from `out` or `err` is ignored, and the command goes on with the next step.
- The sending, with the making of its arguments, and the saving are each guarded on their own (§Sending and saving). So no exception after step 12
  gives `unexpected error`, and exit code 1 always means that nothing was sent.
- Any other exception gives `unexpected error` and exit code 1. The text of an exception is never used.
- An exception from closing the store is ignored.

<a id="stop-signal"></a>

#### Stop signal and longest time

The function takes no stop signal, and the entry file needs no handler: a signal may end the process at any moment. What that costs:

| The process ends | Effect |
|---|---|
| in steps 1 to 12 | nothing was sent or saved; the next command does everything again. A store file that was being created or migrated can be opened by the next command (`src/check-command/SPEC.md` §Entry file, Stop signal) |
| in step 13, before the server has the whole message | nothing is delivered [L] (`src/alerts/SPEC.md` §Conversation); the next command sends it |
| in step 13, after that, or before `save` is done | the message can arrive, and the next command sends the same alerts once more |
| after `save` | nothing; at most the line on `out` is missing |

A flag that lets a command finish its sending would avoid only the third case, at the price of a stop that can take more than a minute. The reads
of the store block the process, so such a flag would also often be seen too late [L]. A second mail is accepted anyway.

**Longest time.** The sending takes at most 65 seconds (`src/alerts/SPEC.md` §Limits). On top comes the work on the store, normally far below a
second [L]. Each call of the store can wait for another program, each time for at most `STORE_BUSY_TIMEOUT_MS`, 1 second. With `b` banks and `a`
accounts there are at most `b + 4 × a` reads, and 6 more waits for opening the store, reading the list and saving it [L]. With the synthetic
values 2 and 3 that is 65 + 20 = 85 seconds at the very most. A service file needs no waiting time after a stop signal, and no time limit shorter
than this.

#### Input from outside

| Input | Missing, malformed or too large |
|---|---|
| Arguments, config, secrets, store file | refused (§Messages); the limits are those of `src/config`, `src/secret-refs` and `src/store`. A missing store file is created |
| A password that the sending refuses, for example with a line break inside | `the message was not sent: invalid-input`, once there is a message (§Open questions) |
| Stored list, consents, import states, balances and records | §What still counts. Nothing is skipped without a line or an alert, and nothing is repaired |
| Files of `data/` | §What still counts; the checks are those of `src/facts` |
| The clock | §Order of a command, step 12 |
| Answers of the mail server | a `MailFailure`; the limits are those of `src/alerts/SPEC.md` §Limits |

<a id="imports-and-disk"></a>

#### Imports and disk

`src/alert-command` imports only these index files, and from some of them only what is named here, besides types:

| Module | Values used |
|---|---|
| `src/core` | none, only types |
| `src/config` | `configPathFromEnv`, `loadConfig`, `formatConfigIssues` |
| `src/store` | `openStore` |
| `src/secret-refs` | `openSecrets`, `formatSecretError`, only in the file `src/alert-command/start.ts` (`src/secret-refs/SPEC.md` SR1) |
| `src/consent-command` | `readBankConsent` |
| `src/ingest` | `storedImportProgress` |
| `src/reconcile` | `checkBalances` |
| `src/facts` | `loadData` |
| `src/tax` | `taxCardGap` |
| `src/alerts` | `consentAlerts`, `balanceAlerts`, `taxCardAlerts`, `importAlerts`, `planAlerts`, `sendAlertMail` |

It imports no package and no `node:` built-in, adds no dependency, and does not use the global `process`, a timer, `fetch`, a random source or the
clock of the machine. Disk is reached only through those modules, and the network only through `sendAlertMail`. The only host contacted is the
mail server in the config (ADR 0025); no bank and no Actual server. Nothing imports this module but its entry file and its tests.

The entry file `main.ts` is the one exception (§Entry file, T193). It imports `connect` of `node:tls`, `randomBytes` of `node:crypto`,
`registerHooks` of `node:module` and `join` of `node:path`; of the app only this module's index file, and that not statically. It is the only file
of the module that uses the global `process`, `import.meta` and the clock of the machine. It uses no timer and no `fetch`.

<a id="entry-file"></a>

### Entry file

`main.ts` is the program behind the command (T193). It exports nothing, and no other file imports it. It holds no logic of the alerts: it gives
`AlertCommandIo` the parts of the real process, and everything else is `runAlertCommand`.

| Command | Runs |
|---|---|
| `pnpm finance:alert` | `node --disable-sigusr1 src/alert-command/main.ts` |

```ts
// ---- main.ts: the program. It exports nothing. ----
```

It does these steps in order:

1. **Check the start.** Two checks, in this order. Each one that fails writes one line to stderr and ends with exit code 1, so there is never more
   than one line. No other file of the app has been loaded then.
   - **The flag.** When `process.execArgv` does not hold `--disable-sigusr1`, the line is `finance alert: start Node.js with --disable-sigusr1`
     (ADR 0017: the process holds the store key and the mail password). It has then read no argument, variable or file. The flag in
     `NODE_OPTIONS` alone is refused too, because it is not in `process.execArgv` [L, `src/push-command/SPEC.md` §Entry file].
   - **The environment.** When `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` is set, the line is `finance alert: unset
     NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG`. "Set" means that the variable exists, whatever its value: `1` and an empty text are refused
     too. The line is always the same: it does not tell which of the two is set, and never repeats a value. It has then read only these two
     variables, and no argument or file.

   Why these two: `sendAlertMail` sets every option of the certificate check itself, so the first variable cannot turn the check off [V, ADR 0025].
   It is refused all the same, as a second lock and because the import command, which is started in the same way, refuses it [U: decision]. With
   the second one, Node.js writes lines of its own to stderr, which can name paths and details of the connection [L]. With `module`, `esm` or `*`
   it does so before `main.ts` runs [L, `src/import-command/SPEC.md` §Entry file]. The app cannot prevent that; it still refuses.
2. **Output.** An error of the standard output or standard error, for example because the reading program is gone, is ignored. Without a listener it
   would end the process with exit code 1 [L, `src/import-command/SPEC.md` §Entry file]. That would say "nothing was sent", and after a sending
   the keys could stay unsaved.
3. **Load** `src/alert-command/index.ts`. As in `src/import-command/main.ts`, a relative `.js` specifier is retried as `.ts`. When loading fails, it
   writes `finance alert: unexpected error` and ends with exit code 1, without the error's text.
4. **Run** `runAlertCommand` with:

   | Field | Value |
   |---|---|
   | `args` | the arguments after the program file |
   | `env` | the process's environment |
   | `repoDir` | the repository's directory, from the location of `main.ts` and never from the working directory |
   | `dataDir` | the directory `data` in `repoDir` |
   | `out`, `err` | one line plus a line feed to stdout and stderr |
   | `now` | the current time |
   | `connect` | `connect` of `node:tls`, the function itself and no wrapper |
   | `randomBytes` | `randomBytes` of `node:crypto`, the function itself and no wrapper |

5. **End** with its result as the exit code. Steps 1 and 3 end in the same way. As in the import command, it first waits until both outputs have taken
   everything that was written, or have failed, and then ends the process at once with `process.exit`. By now the store and the connection are
   closed. Without `process.exit`, a name lookup that still runs when the time limit of the sending is over would keep the process alive, because
   Node.js cannot cancel one [L]. A connection that was still being made does not [L, tried on Node.js 26.13.1 on 2027-01-01].

**Stop signal.** `main.ts` has no handler for any signal, so SIGINT, SIGTERM and SIGHUP end the process at once, by that signal and without an exit
code of its own. What that costs at each step is in §Stop signal and longest time: at most the same alerts a second time.

The host and the port come from `alerts.mail_server` only. No argument or variable of the app names another one, and the command opens no
listening port.

<a id="starting-the-command"></a>

#### Starting the command

Requirements for whoever starts the command, by hand or with a scheduler. The app checks only `--disable-sigusr1` and the two variables of §Entry
file, step 1:

- Node.js gets `--disable-sigusr1` on its command line. Other options that open the inspector, such as `--inspect`, are not used, not even through
  `NODE_OPTIONS`. Nor are options that write the memory or a report of the process to a file, because the memory holds the store key, the mail
  password and financial data.
- Nothing shows the connection: not `--tls-keylog` or `--trace-tls`, and not `NODE_DEBUG_NATIVE` [L]. The app does not check them.
  `NODE_EXTRA_CA_CERTS` has no effect on this command, because the authorities are set in the code (`src/alerts/SPEC.md` §Connection) [L].
- A scheduler or service manager runs `node --disable-sigusr1 <repository>/src/alert-command/main.ts` itself and does not go through `pnpm`. It then
  sees the exit code, or the signal, of the command itself. The `package.json` script is for use by hand.
- The command gets no arguments. The environment has `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. No secret is put in the environment or in an
  argument.
- It is best started after the import command has ended, and after the push and the check when these are started too, because it judges what is stored
  at that moment. How often it is started is how late an alert can be.
- The network is there when it starts. Without it the result is `network`, and the next start tries again.
- After exit code 1 or 2 it is not started again at once, but at the next planned time.
- It can be ended at any time. A service manager needs no waiting time after its stop signal, and has no time limit for a run that is shorter than
  the longest time of §Stop signal and longest time.

The service file is a task of its own (`src/deployment/SPEC.md` §Out of scope).

<a id="check-by-hand"></a>

#### Check by hand

The user of the app does this check once, **before first use**. It does not hold back the merge. No AI session and no automated test does it.
It uses a mail server and a mailbox of the user's own, outside this repository. H1 to H5 are those that `src/alerts/SPEC.md` §Check by hand asked for,
with the same numbers.

Everything but the mail settings is synthetic: a test config with `banks`, `accounts` and `loans` `[]`, a new test store, `tax.income_year` with an
adopted tax file, and invented amounts in `tax.card_interest_ore` and `tax.expected_interest_ore` so far apart that the gap is above
`alerts.tax_card_gap_ore`. That gives one alert, for the tax card. To get a new one later, the user of the app changes the invented expected amount a
little.

The result of each step (`ok`, or the failure word) and the date go in the table of the task file of T193: never an address, host, name, path or
other real value.

| # | Step | Expected |
|---|---|---|
| H1 | `pnpm finance:alert` | `alerts: sent`, exit 0. One mail arrives with the subject and the line of `src/alerts/SPEC.md` §Texts, and its time is right |
| H2 | Look at the headers of that mail | those that the app wrote (`src/alerts/SPEC.md` §The message) hold no name or address of the machine. What the provider added is the provider's |
| H3 | Change the expected amount. Start the command with a wrong password in a test secret, once only, since a provider can lock an account | `alerts: not sent`, `login-refused`, exit 2 |
| H4 | The port of the same server that starts without encryption, where there is one | `alerts: not sent`, `tls` or `timeout`, exit 2 |
| H5 | Another DNS name of the same server that its certificate does not have, where there is one | `alerts: not sent`, `tls`, exit 2 |
| H6 | The right settings again, and then the command once more | first `alerts: sent` and one mail, then `alerts: none new` and no mail; exit 0 both times |
| H7 | The scheduler starts the command as §Starting the command says, once the service exists | the scheduler reports the exit code, and its log has the lines of the command |
| H8 | Read the output of every step | no address, host, user name, password, amount or text of an alert |

If a step fails, a new task repairs it before first use.

## Acceptance criteria

### Alert command (T191)

Specified in T191, built by T192. Tests use temporary directories for the config, the secrets, the store and `dataDir`, and a real store that is
filled through its repositories with synthetic data in the forms of `src/ingest` and `src/consent-command`. The mail server is a `connect` of the
test that plays one without a network, as in the tests of `src/alerts`. No test contacts a real host or uses a real key, password or instance
config. Rows are changed from outside while a command runs by the test's `now` or `connect`.

- [ ] AC1 `src/alert-command/index.ts` exports exactly `runAlertCommand` and the type `AlertCommandIo`, with the fields of §Alert command. A test
      that reads the module's source files (not its tests) finds only the imports, and from each module only the values, that §Imports and disk
      allows, and no use of `process`, a timer, `fetch` or `new Date()` without an argument. `start.ts` is the only file that imports
      `src/secret-refs`. `package.json` has no new dependency. The test-writer adds `src/alert-command/start.ts` to the list of importers in the
      approved test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included; no other approved test changes.
- [ ] AC2 Each of these `args` gives 1, only `the command takes no arguments` on `err` and nothing on `out`: `["--show-amounts"]`, `[""]`,
      `["--help"]` and an argument with a marker, which is in no line. The result is the same with `FINANCE_CONFIG` unset.
- [ ] AC3 Each of these gives 1 with its message of §Messages and nothing on `out`: an unset `FINANCE_CONFIG`; a config that is not valid; a config
      without `alerts.mail_server`, also when no alert is due; an unset `FINANCE_SECRETS_DIR`; a secrets directory inside `repoDir`; a missing store
      path, store key and mail password; a store key of 31 bytes; an empty mail password; and the store errors `wrong-key`, `open-failed`,
      `schema-too-new` and `corrupt`. With two causes, the first one in §Order of a command is reported, tested for each pair of neighbours. `now`,
      `connect` and `randomBytes` are not called, and no cause of steps 1 to 4 makes a store file. A `dataDir` that does not exist changes nothing.
- [ ] AC4 For stored data with a consent that ends soon, a confirmed gap, an account whose check fails, a tax-card gap above the threshold and an
      account whose import has stopped, one message is sent, with the fixed subject and the texts of `src/alerts/SPEC.md` in the order consents,
      balances, tax card, imports. Each setting of §Config options that a rule gets is the one that counts: changing it alone adds or removes that
      alert. Consents are read for every configured bank, also for one without an account, and each account gets the end of its own bank's consent.
- [ ] AC5 A consent that gives `storage` or `stored-invalid`, and one whose call rejects, gives the line of its bank and code 2, and no consent alert
      for that bank. An account of it with an old imported day still gives "import stopped". An import progress that gives `storage`, or whose call
      rejects, gives the line of its account and code 2, its key stays in the list, and the account gives no "import stopped"; with
      `stored-invalid` it gives that alert, no line, and no code 2. The alerts of all other banks and accounts are sent and saved as without the
      fault.
- [ ] AC6 When `dataDir` does not exist, has no `facts.json` or has a tax file that is not valid, the command writes the line of step 10, sends and
      saves the other alerts, sends none for the tax card and gives 2. A key of a tax-card gap that was in the list stays. An `unknown` gap, tested
      with each interest amount null and with an unknown rate, gives no line, no alert and leaves the code as the rest gives it.
- [ ] AC7 When the list of sent keys cannot be read (a damaged row, a call that rejects), the command writes only `the list of sent alerts cannot be
      read`, writes nothing on `out` and gives 2, also when alerts are due. `connect` and `now` are not called, no consent, import or balance is read,
      and the row stays as it is.
- [ ] AC8 When `now` throws, or gives an invalid `Date` or a day after the year 9999, the command gives 1 with the message of the clock as its last
      line and nothing on `out`. Nothing is sent, and no row of the store changes, also when a condition is over. This also holds without a bank and
      without an account. `now` is called once in every command that reaches step 11, and never in another one.
- [ ] AC9 When there is a message, `send` is called once, with exactly the message of `planAlerts`, the host, port, user and sender of
      `alerts.mail_server`, `alerts.to`, the password of the secret, the `Date` that `now` gave, and functions that call `connect` and `randomBytes` of
      `io`. Without a message neither `send` nor `connect` is called. Each `MailFailure`, a call that rejects and one that throws give the line of
      step 13, `alerts: not sent` and 2, and `send` is not called again.
- [ ] AC10 After `sent` the list holds exactly `keysIfSent`; after `failed`, after a call that rejects and without a message exactly `keysIfNotSent`,
      also when a condition is over. The revision goes up by one when the list changed and stays when it did not; then `save` is not called. A `save`
      that meets another revision (another list was saved during the sending, and one in `now` without a message), that gives `storage` or that
      rejects gives its line of step 14 and 2, with the line on `out` that the message gave, and the stored row stays as it is.
- [ ] AC11 The command resolves with 0, 1 or 2 and never rejects, and every line has a form of §Output or §Messages. With markers in the arguments,
      the secrets, every path but that of the config file, the addresses, the host, the user, the nicknames, the institutions, the consent ids, the
      amounts, the records, the keys in the list, the answers of the mail server and the text of every exception, no line holds a marker, for each
      result of AC2 to AC10. When `out` and `err` throw on every line, the code and the stored list are the same as when they do not. When
      reading `io.args`, `io.env` or `io.dataDir` throws, the result is 1 with `unexpected error`. After every command that opened the store, the
      process has no open file at the store's path.
- [ ] AC12 A command changes no row of a store with data in every table, except that of the sent keys. Without a store file one is made, and the
      result is that of a store without data. With `banks` and `accounts` both `[]`, an alert for the tax card is still sent and saved. The examples
      X1 to X16 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

Not a test: that a real mail server takes the message. That is in §Check by hand. That the store key is overwritten is checked in the review.

### Entry file (T193)

Tests start `main.ts` as a child process from an unrelated working directory, with `--disable-sigusr1` unless stated, and with temporary
directories, keys made by the test and synthetic values. They compare the whole of stdout and stderr. AC1 to AC12 still hold.

**No test contacts a mail server outside the machine.** Three things see to that, and each test that gets as far as the store has the first two:

- The host in every config is a name under `invalid`, such as `mail.example.invalid`. That ending is reserved and never exists [L].
- **The test's start file**, a module that Node.js loads before `main.ts` (`--import`), replaces `lookup` of `node:dns`: the configured host becomes
  `127.0.0.1`, and every other name is an error. So the program itself is not changed, and the connection goes to the port in the config, where a
  server of the test listens. It prints nothing.
- **The test authority.** The program accepts public authorities only. Where a test server must be accepted, the start file also replaces `connect` of
  `node:tls` by a function that calls the real one with the same options but the test authority as `ca`. Keys and certificates are made at run time
  (`src/alerts/SPEC.md` §How the certificate check is tested).

Both replacements, with `syncBuiltinESMExports` of `node:module`, were tried on Node.js 26.13.1 on 2027-01-01, in small programs and not with this
command [L].

"The accepting server" speaks TLS with a certificate of the test authority for the configured host, and takes every mail. "The silent server"
accepts the connection and never writes. "A copy" is the program files in a temporary directory with a link to the installed packages and synthetic
files in `data`; "a stand-in" is a copy whose module index file is replaced by one of the test. Times in the stored data are relative to the real
clock, with a margin of days.

- [ ] AE1 `src/alert-command/main.ts` exists, exports nothing and is imported by no file. It imports and uses only what §Imports and disk names for
      it. Every other file of the module still meets AC1, and `index.ts` exports no new name. `package.json` has the script `finance:alert` with
      exactly `node --disable-sigusr1 src/alert-command/main.ts`, no other changed script and no new dependency. No approved test changes.
- [ ] AE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the command gives 1, an
      empty stdout and on stderr only `finance alert: start Node.js with --disable-sigusr1`. This also holds with an argument, without
      `FINANCE_CONFIG`, with each of the two variables of AE3, and in a directory that holds no file of the app but `main.ts`.
- [ ] AE3 With the flag, and with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, `1` or an empty text, with `NODE_DEBUG` set to `http`, `tls`, `undici` or
      an empty text, or with both set, the command gives 1, an empty stdout and on stderr only `finance alert: unset NODE_TLS_REJECT_UNAUTHORIZED and
      NODE_DEBUG`. For each of the two variables this also holds with an argument, without `FINANCE_CONFIG`, and in a directory that holds no file
      of the app but `main.ts`.
- [ ] AE4 The repository's own `main.ts` gives X19 without a connection to the server of the test, so it has loaded the repository's own `data`. An
      argument, an unset `FINANCE_CONFIG`, a config without `alerts.mail_server` and a secrets directory inside the repository each give 1 with the
      message of §Messages and nothing on stdout, and no store file is made. A copy without `data` gives the line of step 10 and 2, also when the
      working directory has a valid `data`.
- [ ] AE5 With the accepting server, the repository's own `main.ts` gives X20 and then X21. The server gets one connection and one mail in all, with the
      user, password, sender and receiver of the setup. The time in its header `Date` lies between the start and the end of the command, to the
      second, and nothing that the server received holds the host name of the machine. The mails of two commands with different alerts have
      different `Message-ID`s, each with 32 hex digits before the `@`.
- [ ] AE6 Without the test authority, the repository's own `main.ts` gives X22: the server has received no byte of the mail conversation. The result is
      the same with `NODE_EXTRA_CA_CERTS` naming a file with the certificate of the test authority. It is also `tls` with the test authority and a
      certificate for another name. X23 gives `network`.
- [ ] AE7 While the command waits for the silent server, each of SIGINT, SIGTERM and SIGHUP, sent once, ends the process by that signal within 5 s (X24).
      Stdout and stderr are empty, and the saved list has not changed. The next command, with the accepting server, gives X20.
- [ ] AE8 The repository's own `main.ts`, with the accepting server and `E` due, is ended with SIGTERM at 10 or more moments, spread over the time that a
      whole command takes. Each time the next command gives 0, `E` is then in the list, no other row of the store has changed, and the server has got
      one or two mails from the two commands together. With no store file at the start, the next command gives 0 and `alerts: none new` each time.
- [ ] AE9 While the command waits for the silent server, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the process listens on no port,
      and it goes on running. The same check on a small test program that runs without the flag does see an inspector, so the test can fail. Both use
      a free inspector port.
- [ ] AE10 When the reading ends of stdout and stderr are closed before the first line, X20 still gives 0, with the mail sent and the list saved, X22
      gives 2, and an argument gives 1.
- [ ] AE11 In a copy without the link to the packages, and in one without `src/tax`, the command gives 1, an empty stdout and on stderr only `finance
      alert: unexpected error`, with no path.
- [ ] AE12 A stand-in gets exactly the fields of `AlertCommandIo`: `args` are the arguments given; `env` has a variable set by the test; `repoDir` is the
      directory of the copy and `dataDir` its `data`; `now()` lies between the start and the end of the child process; `connect` and `randomBytes`
      are the same functions as those that the stand-in itself imports from `node:tls` and `node:crypto`. Its results 0, 1 and 2 each become the
      exit code. When it writes 1 MiB of lines to `out` and to `err` just before its result and leaves a timer of 60 s open, every line arrives, also
      with a slow reader, and the process is gone within 5 s after the last one. The examples X17 to X24 pass as tests, and every fixture carries
      `"_synthetic": true` where it has a place for it.

Not a test: the `package.json` part of AE1, which the review checks by reading; and that the process ends at the time limit of the sending, which
would take more than a minute (`src/alerts` tests the limit itself with a clock of the test).

## Invariants

Property tests with generated stored data, lists of sent keys, settings and results of `send`, through `runAlerts` or `runAlertCommand`:

- The command resolves with 0, 1 or 2 and never rejects.
- With code 1 nothing was sent or saved, and nothing is on `out`. With code 0 nothing is on `err`, and `out` has one line, `alerts: none new` or
  `alerts: sent`. With code 2 there is at least one line on `err`.
- `send` is called at most once, and `save` at most once and never before `send` has settled.
- A new key is in the saved list only when `send` gave `sent`.
- Two commands right after each other on the same data: when the first one gives 0, the second one gives 0 with `alerts: none new` and saves nothing.
- When the first one could not send, the second one gets the same message.
- What cannot be read never removes a key from the list.
- No line holds an alert's text, a key, or a part of the mail settings.
- Money is integer øre; no floating point for money. No rate, limit or tax literal in code.

Of the entry file, checked by AE1 to AE12 and not by property tests, because each run starts a process:

- It opens no connection before both checks of the start have passed, and no connection but that of `sendAlertMail`.
- Nothing that it writes itself holds a path, a value of a variable, an argument or the text of an error.
- A stop signal never leaves an alert saved that was not sent.

## Synthetic examples

All values are invented. Setup, unless stated:

- **Config**: `bank-a` without a profile, with the account `acc-001`; `bank-b` with the accounts `acc-003` and `acc-004` and the profile of
  `src/check-command/SPEC.md` §Synthetic examples. The section `alerts` has `consent_warn_days` `[14, 3]`, `balance_mismatch_tolerance_ore` 0,
  `tax_card_gap_ore` 200000, `import_max_age_days` 3 and the mail server and address of `src/alerts/SPEC.md` §Synthetic examples, Sending by e-mail.
  `sync.timezone` is `Europe/Oslo`. `tax` has `income_year` 2030, `finnmark_zone` false and no interest amounts.
- **`data/`**: the synthetic files of `src/tax/SPEC.md` §Synthetic examples, Tax-card gap, with the invented rate 20 %.
- **Store**: the consents of both banks end on 2026-06-01T12:00:00.000Z. `acc-003` is as B1 and `acc-004` as B4 of `src/reconcile/SPEC.md` §Synthetic
  examples, with their imported days 2026-03-02 and 2026-03-03. `acc-001` is imported up to 2026-03-03 and has nothing else. No list is saved.
- **`now`** is 2026-03-03T11:00:00.000Z. The mail server accepts everything.
- `E` is the key `consent-ending:14:<id>` of the consent of `bank-a`; "`E` is due" means that this consent ends on 2026-03-10T12:00:00.000Z. `S` is
  `import-stopped:acc-001`. Lines on `err` are shown without `finance alert: `.

| # | Situation | Lines of the mail | `out` | `err` | List after it | Exit |
|---|---|---|---|---|---|---|
| X1 nothing due | – | no mail | `alerts: none new` | nothing | not saved | 0 |
| X2 a consent ends soon | `E` is due | ends in 14 days | `alerts: sent` | nothing | revision 1: `E` | 0 |
| X3 next run | X2, then the command again | no mail | `alerts: none new` | nothing | as after X2 | 0 |
| X4 login refused | `E` is due; the server answers the login with 535 | – | `alerts: not sent` | `the message was not sent: login-refused` | not saved | 2 |
| X5 after X4 | X4, then the command again with a server that accepts | ends in 14 days | `alerts: sent` | nothing | revision 1: `E` | 0 |
| X6 all rules | `E` is due; `acc-003` as B3; nothing is stored for `acc-001`; interest on the card 10_000_000 øre and expected 15_000_000 øre | ends in 14 days; balance gap; too much withheld; import stopped | `alerts: sent` | nothing | revision 1: `balance-gap:2026-03-02:acc-003`, `E`, `S`, `tax-card-gap:2030:10000000:15000000` | 0 |
| X7 over | the list `S` is saved | no mail | `alerts: none new` | nothing | revision 2: empty | 0 |
| X8 over, and not sent | as X7 and X4 | – | `alerts: not sent` | as X4 | revision 2: empty | 2 |
| X9 consent not valid | the stored document of `bank-a` is not valid | no mail | `alerts: none new` | `bank-a: the stored consent cannot be read: stored-invalid` | not saved | 2 |
| X10 no data | `E` is due; `dataDir` does not exist | ends in 14 days | `alerts: sent` | `the data for the tax card cannot be loaded` | revision 1: `E` | 2 |
| X11 list not readable | `E` is due; the row of the list is damaged | no mail | nothing | `the list of sent alerts cannot be read` | unchanged | 2 |
| X12 clock | `E` is due; `now` is an invalid `Date` | no mail | nothing | `the clock of this machine is wrong` | not saved | 1 |
| X13 no mail server | the config has no `alerts.mail_server`; there is no store file | no mail | nothing | `alerts.mail_server is not in the config` | no store file is made | 1 |
| X14 no bank | `banks` and `accounts` are `[]`, and nothing else in the config names one; nothing is stored; the interest amounts of X6 | too much withheld | `alerts: sent` | nothing | revision 1: `tax-card-gap:2030:10000000:15000000` | 0 |
| X15 two commands | `E` is due; during the sending another command saves the list `other:x` | ends in 14 days | `alerts: sent` | `the list of sent alerts was not saved: revision-conflict` | revision 1: `other:x` | 2 |
| X16 argument | `--show-amounts` | no mail | nothing | `the command takes no arguments` | not saved | 1 |

**Entry file.** The setup has only `bank-a` with `acc-001`, which is imported up to today and has nothing else. The consent ends 90 days after the
start of the test, and "`E` is due" means 10 days after it. The interest amounts are not set, and no list is saved. The mail settings are those
above, but with a host under `invalid` and the port of a server of the test (§Acceptance criteria, Entry file).

| # | Situation | `out` | `err` | List after it | Ends with |
|---|---|---|---|---|---|
| X17 no flag | `node src/alert-command/main.ts` | nothing | `start Node.js with --disable-sigusr1` | not saved | 1 |
| X18 unsafe environment | `NODE_TLS_REJECT_UNAUTHORIZED=0` | nothing | `unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG` | not saved | 1 |
| X19 nothing due | – | `alerts: none new` | nothing | not saved | 0 |
| X20 sent | `E` is due; the accepting server | `alerts: sent` | nothing | revision 1: `E` | 0 |
| X21 next start | X20, then the command again | `alerts: none new` | nothing | as after X20 | 0 |
| X22 unknown authority | `E` is due; the accepting server, whose authority the program does not know | `alerts: not sent` | `the message was not sent: tls` | not saved | 2 |
| X23 no server | `E` is due; nothing listens on the port | `alerts: not sent` | `the message was not sent: network` | not saved | 2 |
| X24 stopped | `E` is due; the silent server; SIGTERM while the command waits | nothing | nothing | not saved | the signal SIGTERM |

## Config options

No new config option and no new fact. The command reads these existing fields (`src/config/SPEC.md`); all values are synthetic:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `banks[]`, `accounts[]` | lists | required, can be empty | whose consents and imports are read, in this order | see `config/example.json` |
| `store.path_ref`, `store.key_ref` | secret references | required | the store | `"secret:store-path"` |
| `sync.timezone` | IANA zone | required | calendar days of the rules for consents and imports | `"Europe/Oslo"` |
| `alerts.consent_warn_days` | list of integers ≥ 1 | required | `consentAlerts` | `[14, 3]` |
| `alerts.tax_card_gap_ore` | Money, ≥ 0 | required | `taxCardAlerts` | `200000` |
| `alerts.import_max_age_days` | integer 1–3650 | `3` | `importAlerts` | `5` |
| `alerts.to` | e-mail address | required | the receiver | `"alerts@example.com"` |
| `alerts.mail_server` | object | optional in the config; this command refuses to run without it | the server, the sender and the reference to the password | see `src/alerts/SPEC.md` §Config options |

`checkBalances` reads `alerts.balance_mismatch_tolerance_ore` and the settings of the balance check itself, and `taxCardGap` those of `tax`.
`alerts.channel` has one value only and is not read. The two environment variables are `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. There are no
arguments: the command prints no amounts or days, so there is nothing to ask for.

`STORE_BUSY_TIMEOUT_MS` (1_000) and `maxScenarioBytes` are technical constants with the same values as in the other commands.

## Out of scope

Later work, in the order in which it must be built:

- Follow-up task: Alert command: find, send and remember the alerts (T192, AC1 to AC12).
- Follow-up task: Alert command: entry file and the script finance:alert (T193, AE1 to AE12).
- Follow-up task: Docs: runbook for the mail settings of the alerts. It says how to fill in `alerts.mail_server`, make the secret, and read the lines
  and exit codes, and it corrects what `docs/runbooks/enable-banking-app.md` says about alerts.

The service that starts the command has its line in `src/deployment/SPEC.md` §Out of scope.

Not part of the command:

- Any change to the rules, keys or texts of the alerts, to `sendAlertMail`, or to the stored list.
- A way to start again with an empty list when it cannot be read (`src/store/SPEC.md` §Open questions).
- A preview or a test message, and an option that names the alerts or their number.
- A second channel, reminders, several messages in one run, and a second attempt to send.
- A schedule inside the app, and an alert when the command itself fails or is not started.
- One shared file for the start check and the resolve hook of the entry files.
- An alert for a consent that cannot be read: its effect is reported as "import stopped".
- Checking the form of the mail password at the start.

## Open questions

- A password that the sending refuses, for example with a line break inside, shows only when the first alert is sent, not at the first run [U].
  `src/alerts` offers no check without sending, and repeating its rules here would be a second version of them. The line then says
  `invalid-input`, and the alert comes again at every run until the secret is right.
- With a wrong store path in the secret, the command makes an empty store there and says `alerts: none new` with exit code 0 [U]. The import
  command uses the same secret, and in an empty store it finds no consent and gives 2. The other commands create a store in the same way.
- When the process ends between the answer of the mail server and the save, the alerts come twice [U: decision] (§Stop signal and longest time).
- What cannot be read gives exit code 2 at every run and no mail. Nobody sees it unless they look at the service or its log [U]. The effect of
  the most likely causes, an import that stops or a check that fails, does give an alert.
- That a service manager or a person who reads only `alerts: sent` wants to know which alert it was is possible [U]. The mail says it; the log
  deliberately does not.
- The number of waits in §Stop signal and longest time was counted in the code of `src/store` and `src/reconcile`, not measured [L].
- Whether `process.exit` ends the process at once while a name lookup still runs was not tried [?]. If it does not, a command without a working
  lookup can take longer than the longest time above, until the lookup gives up. Nothing is lost: the result is printed and the store is closed.
- What Node.js prints with `NODE_DEBUG` about a connection was not tried here [L]. The refusal makes the answer unnecessary.
- That `connect` of `node:tls` and `randomBytes` of `node:crypto` fit the types of `AlertCommandIo` without a wrapper was not tried [L]. If the type
  check refuses them, a type assertion is right and a wrapper is not.
