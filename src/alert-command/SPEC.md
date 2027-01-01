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
2. The entry file `main.ts`, the `package.json` script, how to start the command and the check by hand. T193 specifies and builds them.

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

The entry file `main.ts` will be the one exception; T193 says what it may use.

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

Not a test: that a real mail server takes the message. That is in the check by hand of `src/alerts/SPEC.md`, which T193 takes over. That the store
key is overwritten is checked in the review.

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
- Follow-up task: Alert command: entry file and the script finance:alert (T193). It writes its section here first, with the anchor `entry-file`, and
  takes over the check by hand of `src/alerts/SPEC.md`.
- Follow-up task: Docs: runbook for the mail settings of the alerts. It says how to fill in `alerts.mail_server`, make the secret, and read the lines
  and exit codes, and it corrects what `docs/runbooks/enable-banking-app.md` says about alerts.

The service that starts the command has its line in `src/deployment/SPEC.md` §Out of scope.

Not part of the command:

- Any change to the rules, keys or texts of the alerts, to `sendAlertMail`, or to the stored list.
- A way to start again with an empty list when it cannot be read (`src/store/SPEC.md` §Open questions).
- A preview or a test message, and an option that names the alerts or their number.
- A second channel, reminders, several messages in one run, and a second attempt to send.
- A schedule inside the app, and an alert when the command itself fails or is not started.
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
