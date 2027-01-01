# Alerts: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Alerts for consent expiry, balance mismatch, tax-card interest gap and an import that fails or stops. The delivery channel is a config
option.

The module comes in parts, each tested and merged on its own:

1. Which alerts are due, their texts, and which of them are new (§Alert conditions). T096 specifies it and T098 builds it.
2. The alert for the tax-card gap (§Tax-card gap). T097 specifies it and T104 builds it.
3. The alert for an account whose import fails or stops (§Import that fails or stops). T103 specifies it and T108 builds it.
4. Sending a message by e-mail (§Sending by e-mail). T161 specifies it, T162 adds its settings to the config and T163 builds it.

A separate small command reads the config, the secrets and the store and calls these functions (§What runs the alerts).

## Public API (TypeScript signatures)

All exports go through `src/alerts/index.ts`.

<a id="alert-conditions"></a>

### Alert conditions

Pure functions that turn stored facts into alerts. They read no store, no config, no clock and no network.

```ts
import type { AccountBalanceCheck } from "../reconcile/index.js";

/** One alert. `key` names its condition for the app and is never sent. `text` is one fixed line for the message. */
export type Alert = { readonly key: string; readonly text: string };

/** What one rule found. */
export type AlertConditions = {
  /** The alerts whose condition holds now, whether they were sent before or not. */
  readonly due: readonly Alert[];
  /** Keys of conditions that are over: if one of them holds again later, it is a new alert. */
  readonly over: readonly string[];
};

/** The consent of one bank: its random id, which changes at every renewal, and when it ends. */
export type ConsentEnd = { readonly id: string; readonly validUntil: Date };

/** The alerts for consents that end soon or have ended; null is a bank without a consent. Pure. `RangeError` as in §Wrong input. */
export function consentAlerts(
  consents: readonly (ConsentEnd | null)[],
  rules: { readonly warnDays: readonly number[]; readonly timezone: string },
  now: Date,
): AlertConditions;

/** The alerts for the result of the balance check. Pure. */
export function balanceAlerts(checks: readonly AccountBalanceCheck[]): AlertConditions;

/** One message to send. It holds fixed texts only: no key, id, day, amount or name. */
export type AlertMessage = { readonly subject: string; readonly lines: readonly string[] };

/** What one run has to do. */
export type AlertPlan = {
  /** One message for all alerts that were not sent before; null when there is none. */
  readonly message: AlertMessage | null;
  /** The keys to remember when the message was sent. */
  readonly keysIfSent: readonly string[];
  /** The keys to remember when there was no message, or when it was not sent. */
  readonly keysIfNotSent: readonly string[];
};

/** Compares what the rules found with the keys of the alerts that were sent before. Pure. */
export function planAlerts(found: readonly AlertConditions[], sentKeys: readonly string[]): AlertPlan;
```

#### Consent that ends soon

For each consent, in the order of the input, at most one alert is due. The first rule that applies:

1. The entry is null: no alert. A bank without a consent was never linked, or the user of the app revoked it.
2. `now` is at or after `validUntil`: the alert **consent ended**. That is the same limit as for an import, which uses a consent only
   while `now` is before `validUntil` (`src/ingest/schedule.ts`) [V].
3. The day of `validUntil` in `rules.timezone` is after the year 9999: no alert. The end comes from the aggregator and is stored
   without a limit on its year, so this can happen; it must not stop the alerts of the other banks.
4. Else the **days left** are the calendar day of `validUntil` minus the calendar day of `now`, both in `rules.timezone`, as a number
   of whole days. Hours do not count, so a change of the clock has no effect. It is 0 on the last day.
5. The **nearest warning day** is the lowest number in `warnDays` that is not below the days left. When there is one, the alert **consent
   ends soon** for that number is due. Else there is no alert.

So every valid `Date` is accepted as `validUntil`. An end before 1970 has always passed, so rule 2 applies to it.

The order of `warnDays` and repeated numbers have no effect. When the app did not run for some days and several warning days have
passed, only the nearest one is due, and after the end only "consent ended". A renewal gives a new id, so the new consent starts
again. A consent that is shorter than a warning day gives that alert at once.

`over` is always empty.

#### Balance that does not match

For each account, in the order of the input, by the `kind` of its result (`src/reconcile/SPEC.md` §Balance check):

| `kind` | `due` | `over` |
|---|---|---|
| `mismatch` | one alert **balance gap** for each gap with `confirmed: true`, in the order of `gaps`; none for the other gaps | the key "check failed" of the account |
| `equal`, `unconfirmed` | none | the key "check failed" of the account |
| `unknown` | none | the key "check failed" of the account |
| `error`, with any code | one alert **check failed** for the account | none |

- An `error` is an alert because the account is not checked until someone looks at it. It is one condition for as long as it lasts,
  also when the code changes. Once a run gives any other result, it is over, and a later `error` is a new alert.
- `unknown` is never an alert, however long it lasts, and neither is a high `newerNotCompared`. Often it is a setting, or the account
  is new. `pnpm finance:check` names it in every run.
- A gap that was reported and then solved by a late record is not reported again if it comes back with the same `to`.

#### Keys

A key names one condition. It is stored and compared, never sent, printed or logged.

| Condition | Key |
|---|---|
| consent ends soon | `consent-ending:<warning day>:<consent id>` |
| consent ended | `consent-ended:<consent id>` |
| balance gap | `balance-gap:<to>:<account id>` |
| check failed | `balance-check-failed:<account id>` |

`<warning day>` is in decimal digits, and `<to>` is the gap's `YYYY-MM-DD`. The id is always the last part, so two conditions never
share a key, whatever the id holds. Stored keys keep their meaning, so a later change to the form of a key needs a plan for them.

#### Texts

The text of an alert is fixed, except for the warning day `<n>`. `<unit>` is `day` when `<n>` is 1 and `days` otherwise.

| Condition | `text` |
|---|---|
| consent ends soon | `The consent of at least one bank ends in <n> <unit> or less. To see which: pnpm finance:consent status` |
| consent ended | `The consent of at least one bank has ended, so its accounts are not imported. To see which: pnpm finance:consent status` |
| balance gap | `The stored transactions of at least one account do not explain a change of its balance. To see it: pnpm finance:check --show-amounts` |
| check failed | `The balance of at least one account could not be checked. To see which: pnpm finance:check` |

`subject` is always `Finance: something needs attention`.

A message leaves the machine and stays with a mail provider, so it does not say which bank or account is meant. The user of the app
chooses those ids, so an id could be the name of a bank. The commands show the ids on the machine itself. A text says "at least one"
because one line can stand for several alerts.

#### New alerts and the message

`planAlerts` does these steps:

1. **Forget** what is over: it takes `sentKeys` without every key that is in an `over` list, unless the same key is also `due`. The
   result is `keysIfNotSent`. A key of a form that it does not know stays.
2. **New** alerts are those in `due` whose key is not in that result. Of several alerts with one key, the first one counts.
3. Without new alerts, `message` is null and `keysIfSent` equals `keysIfNotSent`.
4. Else `message` has the fixed subject, and as `lines` the texts of the new alerts in the order of `found` and `due`. Each different
   text comes once, at its first place. `keysIfSent` is `keysIfNotSent` plus the keys of all new alerts, also those that share a line.

Both lists of keys are ascending in code-unit order (`<`) and without repeats, whatever the order of `sentKeys`.

#### Wrong input

`consentAlerts` throws `RangeError`, with a message that names only the argument and never holds a value, when:

- `warnDays` is empty or holds something other than a safe integer ≥ 1;
- `timezone` is not a time zone that the runtime accepts;
- `now` is not a valid `Date`, or its day in the time zone is not in the years 1970 to 9999, as in `src/ingest`;
- a `validUntil` is not a valid `Date` (its year is no reason: rules 2 and 3 of §Consent that ends soon);
- the `id` of a consent is empty.

All of this is checked before any rule, so also when the consent list is empty or no alert would be due. In use, only `now` can be
wrong, when the clock of the machine is; §What runs the alerts says what happens then. `src/config` refuses such `warnDays` and time
zones, and `readBankConsent` gives `stored-invalid` for a stored consent without a valid end or id. `balanceAlerts` and `planAlerts`
have no wrong input: what they get comes from `checkBalances`, from these rules and from the store, which checks its own document.

#### What the app remembers

The app keeps one list: the keys of the alerts that were sent. Only `src/store` writes to disk (ADR 0003), so that
module offers this, as `sentAlerts` of an open store (`src/store/SPEC.md` §Sent alerts, T109). The requirements:

- **Read** the whole list with its revision. Nothing saved gives an empty list and revision 0.
- **Replace** the whole list in one transaction, only if the revision is still the one that was read.
- The list as one sealed document. The keys hold ids and days, and that of the tax-card gap holds amounts, so none of them is plain text
  in the file, a log or an error.
- A check on read and on write: strings, ascending, without repeats. A document that cannot be opened or is not valid is an error. It is
  never read as an empty list and never repaired.

Keys are not cleaned up, except those that are over. The list grows by a few keys per consent and one per gap [L], and an old key does
no harm.

**When an alert counts as sent**: only after the sending part has said `sent` and the list has been saved. So:

| What happens | Effect |
|---|---|
| The sending fails, or its result is not known | `keysIfNotSent` is remembered; the next run sends the alerts again |
| The process stops before the sending | nothing is remembered; the next run does everything again |
| The process stops after the sending, or the list cannot be saved | the next run sends the same alerts a second time |
| The list cannot be read | nothing is sent, because every old alert would then go out at every run; the command ends with exit code 2 |
| Two commands run at the same time | both can send the same alerts; the second save fails on the revision and writes nothing |

An alert can come twice, but a failure never makes a new alert count as sent. One case is lost: when "check failed" is
over but the list without it was not saved, and the check fails again before the next run, that second failure is not reported. The same
holds for "import stopped".

#### What runs the alerts

A separate small command in its own module `src/alert-command`, as for the balance check. Its own spec, `src/alert-command/SPEC.md` (T191), has the
one order of all steps, the exact lines and the messages. These are the requirements for it:

1. It reads the config and the secrets and opens the store, as `src/check-command` does. A failure there is exit code 1.
2. It reads the list of sent keys. If that fails, it sends nothing and gives exit code 2.
3. For every configured bank it calls `readBankConsent(store.consents, bank.id, [])` of `src/consent-command`. With an empty list of
   accounts the result holds no links. A bank whose consent cannot be read (`storage`, `stored-invalid`, or a call that rejects) gets a
   line on stderr and gives exit code 2; it is no alert, and the other banks and the balances still count.
4. It calls `checkBalances(store.imports, config)` of `src/reconcile` once.
5. It calls `consentAlerts` with `alerts.consent_warn_days`, `sync.timezone` and a `now` that it reads after step 3, then
   `balanceAlerts`, and then `planAlerts` once with both results. When reading `now` throws, or `consentAlerts` refuses it, the clock
   is wrong: the command sends and saves nothing, writes a fixed line on stderr and gives exit code 1. The next run does everything
   again.
6. When there is a message, it gives it to the sending part once, and never tries again in the same run. Any answer other than `sent`,
   and a call that rejects, count as not sent.
7. It saves `keysIfSent` when the message was sent, else `keysIfNotSent`, and only when the list differs from the one that was read.
8. Exit codes: 0 when nothing was new, or when everything was sent and saved; 1 when the command was refused or the clock is wrong; 2
   when a consent or the list could not be read, the message was not sent, or the list was not saved. An alert that was sent and saved
   is no reason for 2.

What it does for the tax card and for the imports comes on top of these steps (§Tax-card gap and §Import that fails or stops, "What the
alert command does with it").

It writes nothing else to the store, contacts no bank and no Actual server, and never prints a key, an address, an amount or a day. An
outside scheduler starts it after the import command, so that it sees what is stored then.

#### What the sending part must do

It belongs to `src/alerts`, the only module besides the adapters and `src/actual-sync` that may use the network (ADR 0003). §Sending by
e-mail says how it meets these requirements:

- It gets one `AlertMessage`, the address `alerts.to`, and its secret as an argument. It reads no config, secret or store itself.
- It answers `sent` only when the other side has said that it takes the message. Everything else, also a time limit or a connection
  that ends without an answer, is `failed`, with a fixed kind and no text from the other side.
- It never rejects, has a time limit, makes one attempt per call, and contacts only the configured host.
- It sends the subject and the lines as they are and adds nothing about the user's data. It logs no address and no secret.

#### Privacy and imports

- The functions of this section log nothing. A message can only hold the fixed texts of §Texts with a warning day from the config.
- They import only types, and only from `src/reconcile/index.ts`. No package and no `node:` built-in. They never read the clock; `Intl`
  is used only for the time zone.
- `src/reconcile` never imports this module, so there is no import cycle.

<a id="tax-card-gap"></a>

### Tax-card gap

A pure function that turns the gap of `src/tax` (`src/tax/SPEC.md` §Tax-card gap) into an alert. Its result goes to `planAlerts` like
the other two.

```ts
import type { Money } from "../core/index.js";
import type { TaxCardGap } from "../tax/index.js";

/** The alert for a gap in yearly tax that is larger than `threshold`, in either direction. Pure. `RangeError` for a wrong threshold. */
export function taxCardAlerts(gap: TaxCardGap, threshold: Money): AlertConditions;
```

At most one alert is due:

| Result of `src/tax` | `due` |
|---|---|
| `gap` above `threshold` | **too much withheld** |
| `gap` below −`threshold` | **too little withheld** |
| `gap` from −`threshold` to `threshold`, both included | none |
| `unknown`, with any reason | none |

- A gap that equals the threshold is no alert, as with the tolerance of the balance check. With a threshold of 0, every gap other than 0
  is an alert.
- `unknown` is no alert, because often the user of the app has not entered an amount. It does not mean that there is no gap. The check
  command names it (`src/tax/SPEC.md` §What uses the gap).
- `over` is always empty.

**Key.** Both alerts have the key `tax-card-gap:<year>:<interest of the card>:<expected interest>`, with the three numbers of the result
in decimal digits. The two amounts decide the direction, so it is not in the key. A new tax card, a new estimate or a new year gives a
new key, so a gap that is still there is reported again. A change of only the threshold, the rate or the zone gives no second
alert for the same amounts, and neither does going back to amounts that were reported before.

The key holds amounts. That is allowed only because keys are never sent, printed or logged, and are stored sealed (§What the app
remembers).

**Texts.** They are fixed. The subject is that of §Texts.

| Condition | `text` |
|---|---|
| too much withheld | `The tax card counts on less interest than expected, so it may withhold too much tax. To see it: pnpm finance:check --show-amounts` |
| too little withheld | `The tax card counts on more interest than expected, so it may withhold too little tax. To see it: pnpm finance:check --show-amounts` |

**Wrong input.** `taxCardAlerts` throws `RangeError` when `threshold` is not a core `Money` ≥ 0, also when the gap is `unknown`. The
message names the argument and never holds the value. In use it cannot happen, because `src/config` refuses such a threshold. The gap has
no wrong input: it comes from `taxCardGap`.

**What the alert command does with it.** This adds to §What runs the alerts:

1. It loads `data/` with `loadData` of `src/facts`, and calls `taxCardGap` once with the section `tax` of the config.
2. It calls `taxCardAlerts` with the result and `alerts.tax_card_gap_ore`, and gives `planAlerts` its result after those of the consents
   and the balances.
3. When `data/` cannot be loaded, it writes a line on stderr and gives exit code 2. There is then no alert for the tax card, and the
   consents and the balances still count.
4. `unknown` gives no line and does not change the exit code.

**Imports.** The code of this section imports from `src/core/index.ts`, and only types from `src/tax/index.ts`. It logs nothing.
`src/tax` never imports this module, so there is no import cycle.

<a id="import-alerts"></a>

### Import that fails or stops

A pure function that turns what is stored about the import of each account into an alert. Its result goes to `planAlerts` like the others.

```ts
import type { IsoDate } from "../core/index.js";

/** How far the import of one account has come, from what is stored. */
export type ImportProgress =
  /** Transactions are imported up to this day. */
  | { readonly kind: "imported"; readonly to: IsoDate }
  /** Tried, but no transactions were ever imported. `triedOnOtherDay`: there was also an attempt on another day than `lastTried`. */
  | { readonly kind: "never-imported"; readonly lastTried: IsoDate; readonly triedOnOtherDay: boolean }
  /** No attempt was ever made. */
  | { readonly kind: "never-tried" }
  /** The stored state is not valid, so the import refuses the account until it is repaired. */
  | { readonly kind: "stored-invalid" };

/** One account at a bank with a route. */
export type AccountImport = {
  readonly accountId: string;
  /** When the consent of its bank ends; null without a consent; "unreadable" when the stored consent cannot be read. */
  readonly consentEnd: Date | null | "unreadable";
  readonly progress: ImportProgress;
};

/** The alerts for accounts whose import fails or has stopped. Pure. `RangeError` as in "Wrong input" of this section. */
export function importAlerts(
  accounts: readonly AccountImport[],
  rules: { readonly maxAgeDays: number; readonly timezone: string },
  now: Date,
): AlertConditions;
```

There is one condition per account, **import stopped**, whatever the cause is. The rules do not look for a cause: a bank that does not
answer, a response that cannot be imported, a long pause after a rate limit and an import command that is no longer started all have
the same effect, that the imported day stays where it is.

**Age** of a day is the calendar day of `now` in `rules.timezone` minus that day, as a number of whole days. Hours do not count. It is
negative for a day after today. A day is **too far away** when its age is more than `maxAgeDays` or less than −`maxAgeDays`.

For each account, in the order of the input, the first rule that applies:

| # | Stored | `due` | `over` |
|---|---|---|---|
| 1 | `consentEnd` is null | none | none |
| 2 | `now` is at or after `consentEnd` | none | none |
| 3 | `stored-invalid` | import stopped | none |
| 4 | `never-tried` | import stopped | none |
| 5 | `never-imported`, with `triedOnOtherDay` true or `lastTried` too far away | import stopped | none |
| 6 | `never-imported`, else | none | none |
| 7 | `imported`, with `to` too far away | import stopped | none |
| 8 | `imported`, else | none | the key of the account |

- **Rules 1 and 2.** Without a consent nothing can be imported: the bank was never linked, or the user of the app revoked it. An ended
  consent has its own alert (§Consent that ends soon), with the same limit. The key is not over, because the import does not work either.
- **An `"unreadable"` consent** is handled like one that has not ended, so rules 3 to 8 apply. The import does not work then either.
- **Rule 3.** Waiting would not help, because the import never repairs such a state (`src/ingest/SPEC.md` §Import of a stored response). The
  balance check can report the same state as "check failed". Both lines are then in the message.
- **Rule 4.** The import command makes the first attempt at any time of day, and the alert command is started after it. So an account that
  was never tried usually has a lasting cause, such as a consent that does not cover it (§Open questions has the exception).
- **Rules 5 and 6.** The store does not keep the day of the first attempt, so the days without an import cannot be counted. Two different
  days with an attempt take their place, whatever `maxAgeDays` is. Attempts on one day alone are no alert until that day is too far away.
- **Rule 7.** One failed fetch is no alert, because the next sync time often repairs it. An account without purchases is no alert either:
  the imported day also moves on when the bank answers without any new transaction. A day far after today means that the clock was wrong;
  the import can then be stopped until that day (`src/ingest/SPEC.md` §When a fetch is due).
- **Answers that are not complete** (T182, `src/ingest/SPEC.md` § Incomplete answer) do not move the imported day, although what they hold is imported. When no
  complete answer comes, rule 5 or 7 gives the alert; `never-imported` then means that no complete answer was ever imported.
- **Rule 8** is the only way in which the condition ends: the import works again. If it stops later, that is a new alert.
- A pause after a rate limit, the daily limit and an account that the current consent does not cover have no rule of their own.
- Only transactions count. When only the balance of an account cannot be fetched or saved, there is no alert.

**Key.** `import-stopped:<account id>`. The rules of §Keys hold for it.

**Text.** It is fixed, and it is the same for every cause. The subject is that of §Texts.

| Condition | `text` |
|---|---|
| import stopped | `The import of at least one account fails or has stopped, so new transactions are missing. To see which: pnpm finance:check --show-imports` |

It names no account, bank, day, number of days or code, for the reason in §Texts. The import command cannot be the place to look: when
an account is not due, its line does not show that the last fetch failed.

**Wrong input.** `importAlerts` throws `RangeError`, with a message that names only the argument and never holds a value, when:

- `maxAgeDays` is not a safe integer ≥ 1;
- `timezone` or `now` is wrong as in §Wrong input;
- a `consentEnd` is an invalid `Date`;
- a `to` or `lastTried` is not a real calendar day in the form `YYYY-MM-DD`. Every real day from 0000-01-01 to 9999-12-31 is accepted.

All of this is checked for all accounts before any rule, so also when there is no account and for an account to which rule 1 or 2 applies.
In use, only `now` can be wrong: `src/config`, `readBankConsent` and `src/ingest` check the rest.

**What `src/ingest` must offer.** The imported day alone is not enough, because its null does not say why (`src/ingest/SPEC.md` §Imported
day). So T105 adds one more function that only reads, `storedImportProgress` (§Import progress there). For one account:

- It reads the state with one call of `imports.state` and checks the whole state, as `storedImportedTo` does. A state that breaks a rule gives
  the error `stored-invalid`, and an error of the store is returned as it is. Nothing is repaired or written.
- A valid state gives the first that applies: `importedTo` is not null: `imported`, with that day; `lastAttempt` is null, or nothing is
  saved: `never-tried`; else `never-imported`, with the day of `lastAttempt`, and with `triedOnOtherDay` true when `attempts` is above
  `countThatDay`.
- It gives no other part of the state: no number of attempts, time, pause, consent id or number of a raw response.
- It stores nothing new, so the state and the rules of an import do not change. `storedImportedTo` stays as it is.

Its result has the form of the first three kinds of `ImportProgress`. This module declares that type itself and never imports `src/ingest`.

**What the check command must offer.** The text sends the user of the app to `pnpm finance:check --show-imports`, so that option must exist
before the text is used. T107 specifies and builds it (`src/check-command/SPEC.md` §Output, Imports). For each configured account it
prints the imported day; or that it was never imported, with the day of the last attempt; or that it was never tried; or the error code.
Like the other options it is refused when stdout is not a terminal, because it prints days. It shows and does not judge: it reads no
consent, no clock and not `alerts.import_max_age_days`.

**What the alert command does with it.** This adds to §What runs the alerts:

1. After step 3 there and before it reads `now`, it reads the import progress of every configured account, in config order. Since
   T186 the import command has a route for every configured bank, so no account is left out because of its route. A bank on the SB1 route
   without a login has no consent, so rule 1 applies to its accounts; the import command names them in every run.
2. `consentEnd` is `validUntil` of the consent from step 3, null for a bank without a consent, or `"unreadable"` when that consent could not
   be read.
3. The error `stored-invalid` becomes the kind of that name. For any other error, and for a call that rejects, the account is left out, with
   a line on stderr and exit code 2. The other accounts still count.
4. It calls `importAlerts` with `alerts.import_max_age_days`, `sync.timezone` and the same `now` as `consentAlerts`, and gives `planAlerts` its
   result after all others. A `now` that is refused is handled as in step 5 there.

An account that is left out, or that is no longer in the config, keeps its key until its import works again. Everything is read from the
store, so the alert also comes when the import command is no longer started.

**Imports.** The code of this section imports only types from `src/core/index.ts`. It logs nothing and never reads the clock.

<a id="send-email"></a>

### Sending by e-mail

One function gives one `AlertMessage` to one mail submission server (ADR 0025). It is the only code of this module that uses the network.
What this section says about how mail servers behave comes from general knowledge and was not looked up [L]. What it says about `node:tls`
was tried with Node.js 26 on 2026-12-29 [V], where no other label stands. That the types below fit those of `node:tls` was not tried [L].

```ts
import type { Duplex } from "node:stream";
import type { ConnectionOptions } from "node:tls";

/** The mail submission server. The object `alerts.mail_server` of the config fits as it is (§Config options). */
export type MailServer = {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  /** The address of the sender. */
  readonly from: string;
};

/** One message with everything that is needed to send it. `password` is the secret itself, not a reference. */
export type AlertMail = {
  readonly message: AlertMessage;
  readonly server: MailServer;
  readonly to: string;
  readonly password: string;
  /** For the header `Date` only. */
  readonly now: Date;
};

/** The part of a `TLSSocket` that is used. It gives the events `connect` and `secureConnect` too. */
export type MailConnection = Duplex & { readonly authorized: boolean };

/** What comes from outside. The entry file passes `connect` of `node:tls` and `randomBytes` of `node:crypto`. */
export type MailIo = {
  readonly connect: (options: ConnectionOptions) => MailConnection;
  readonly randomBytes: (size: number) => Uint8Array;
};

/** Why a message counts as not sent. */
export type MailFailure =
  | "invalid-input" | "network" | "tls" | "timeout" | "protocol" | "server-refused" | "no-login-method"
  | "login-refused" | "sender-refused" | "recipient-refused" | "message-refused";

export type MailResult =
  | { readonly kind: "sent" }
  | { readonly kind: "failed"; readonly reason: MailFailure };

/** Gives one message to the server, in one attempt. Never rejects. `sent` only after the server has accepted the whole message. */
export function sendAlertMail(mail: AlertMail, io: MailIo): Promise<MailResult>;
```

A result has no other field. The first thing that decides the result counts; what happens later never changes it.

#### Input

Everything is checked before `connect` is called. One broken rule gives `invalid-input`, and the server is not contacted. The same holds when
reading the input or `randomBytes` throws. All values are read before `connect` is called and never again, so what is sent is what was checked:
a change of the arguments after the call has no effect.

| Value | Rule |
|---|---|
| `server.host` | a DNS name in lower case: at least two labels of 1–63 characters from `[a-z0-9-]`, joined by dots, none starting or ending with `-`; at most 253 characters; the last label not only digits. So no IP address, `localhost`, port or trailing dot |
| `server.port` | an integer from 1 to 65535 |
| `server.user` | 1 to 254 characters from U+0021 to U+007E |
| `password` | not empty, no control character (U+0000–U+001F, U+007F), and no half of a surrogate pair, which UTF-8 cannot hold. Other characters are sent as UTF-8, unchanged |
| `server.user` and `password` | together at most 370 bytes in UTF-8, so that the line with the login stays within 512 bytes |
| `server.from`, `to` | an **address**: 1 to 64 characters from `A–Z a–z 0–9` and ``. ! # $ % & ' * + / = ? ^ _ ` { \| } ~ -``, one `@`, and a DNS name by the rule for `host`, but in upper or lower case; at most 254 characters in all |
| `message.subject` | 1 to 900 characters from U+0020 to U+007E |
| `message.lines` | at least one line, each of 0 to 900 characters from U+0020 to U+007E |
| `now` | a valid `Date` in the years 1970 to 9999 in UTC |
| the result of `randomBytes(16)` | exactly 16 bytes |

No accepted value holds a line break, and no address holds a space, `<` or `>`, so no value can add a header or a command. The fixed texts of
this module pass. `src/config` checks `alerts.to` less strictly (it has no largest length); an address that passes only there gives
`invalid-input`.

#### Connection

`connect` is called once, with exactly these options:

| Option | Value | Why it is set and not left to the default |
|---|---|---|
| `host`, `port` | those of `server` | – |
| `servername` | `server.host` | the name that the certificate must have |
| `rejectUnauthorized` | `true` | the environment variable `NODE_TLS_REJECT_UNAUTHORIZED` changes the default |
| `checkServerIdentity` | the function of that name of `node:tls` | it compares the name; no replacement is ever passed |
| `ca` | an array with the entries of `rootCertificates` of `node:tls`, all of them, in their order, and no other | the default can be widened by the environment, options of Node.js and other code in the process [L] |
| `minVersion` | `"TLSv1.2"` | the default can be lowered |

- **Nothing is written before the event `secureConnect`.** Then `authorized` must be `true`, else the result is `tls` and still nothing is
  written. Node.js already refuses such a connection; this is a second check.
- **Early bytes.** Bytes of the server that arrive before that event are kept and looked at only after the check, as the start of the greeting.
  However many pieces they came in, they are then read as one piece. So a complete greeting with more early bytes after it gives `protocol`
  by §Conversation, also when those came in a later piece. They count for `MAX_ANSWER_BYTES` as all others do.
- **Early bytes never decide the result before the check**, also not when they are more than `MAX_ANSWER_BYTES`. Until the check, the result is
  what it would be without them: `tls` when the check fails, the reason of the last point of this list when the connection breaks, or `timeout`.
  When the check passes and they are more than `MAX_ANSWER_BYTES`, the result is `protocol`, whatever they say, and nothing is written.
- There is no other mode. A server that starts without encryption, also one that offers STARTTLS, cannot answer the TLS greeting, so the
  result is `tls` or, when it stays silent, `timeout`. The app never sends `STARTTLS` and never tries another port or host.
- Because of `ca`, the certificate must come from a public authority that Node.js knows. A server with its own authority is refused.
- An error, an end or a close gives `network` before the event `connect`, `tls` between `connect` and `secureConnect`, and `network` after
  that. An error object is never read. When `connect` throws, the result is `network`.

#### Conversation

Each command ends with CRLF and is written only after the whole answer to the one before. Commands are never sent together.

| # | The app writes | Accepted code | Any other code |
|---|---|---|---|
| 1 | nothing; it waits for the greeting | 220 | `server-refused` |
| 2 | `EHLO [127.0.0.1]` | 250 | `server-refused` |
| 3 | the login, see below | see below | `login-refused` |
| 4 | `MAIL FROM:<` the address `from` `>` | 250 | `sender-refused` |
| 5 | `RCPT TO:<` the address `to` `>` | 250, 251 | `recipient-refused` |
| 6 | `DATA` | 354 | `message-refused` |
| 7 | the message and a line with only `.`, in one write | 250 | `message-refused` |
| 8 | `QUIT` | see §When the answer is `sent` | – |

- The name in `EHLO` is a constant, the same for everyone, so it never says anything about the machine. There is no fallback to `HELO`.
- **Login methods.** In the answer to `EHLO`, a line after the first one whose text is `AUTH` and then method names, separated by spaces, lists
  them. Upper and lower case do not matter, and the methods of several such lines count together. The app uses `PLAIN` when it is listed, else
  `LOGIN`, else the result is `no-login-method`. It never sends a message without a login, and tries one method only.
- **`PLAIN`:** `AUTH PLAIN ` and the base64 of a NUL, the user, a NUL and the password. Accepted: 235.
- **`LOGIN`:** `AUTH LOGIN`, accepted: 334; the base64 of the user, accepted: 334; the base64 of the password, accepted: 235. The texts of
  the 334 answers are not looked at.
- After any failure the app closes the connection at once and sends no `QUIT`. A message whose last line was not sent is not delivered [L].

**Form of an answer.** One or more lines, each ending with CRLF: three digits, of which the first is 2 to 5, then `-` when more lines follow,
or a space or nothing on the last line; after `-` or the space any text. All lines have the same code. It does not matter in which pieces the
bytes arrive: a line is looked at once its LF is there, and not before. These give `protocol`:

- a line of another form, a line that ends with LF alone, or lines with different codes;
- more bytes in the same piece after a complete answer, except after the answer to step 7;
- more than `MAX_ANSWER_BYTES` (65_536) bytes from the server in all, counted when a piece arrives and before it is read. For bytes that arrive
  before the certificate check, §Connection says when this gives the result.

These rules come before the code of the answer. So in steps 1 to 6 an answer with a code that is not accepted gives `protocol` when more bytes
follow it in the same piece, and the reason of its step only when none do. After the answer to step 7 more bytes are ignored, and its code
decides.

#### When the answer is `sent`

Only when the complete answer to step 7 has the code 250. A connection that ends, a time limit or a wrong answer after the message was written
is `failed`, although the server may have taken the message. The alert then comes twice, as §What the app remembers allows.

After that answer the result is fixed. The app writes `QUIT` and waits for the first of: any bytes, an end, an error, a close, or
`GOODBYE_LIMIT_MS` (5_000). None of them is looked at. Then it closes the connection and gives `sent`. Bytes that came in the same piece as the
answer to step 7 are ignored: the app still writes `QUIT`, and they do not end the wait.

#### Limits

- `SEND_LIMIT_MS` (60_000) is the time from the call of `connect` to the answer to step 7, for all steps together. Bytes that arrive do not
  make it longer. After it, the result is `timeout`. The goodbye comes on top, so a call takes at most 65 seconds.
- These limits and `MAX_ANSWER_BYTES` are constants of the module, not settings: they protect the app, and no user needs another value [U].
  They are technical bounds, not rates or limits of the law, so they are not facts. They are not exported.
- Before the promise resolves, the connection is closed with `destroy()` and every timer is stopped, so the process can end. An `error` event of
  the connection after that is caught and has no effect.

#### The message

The bytes of step 7 are ASCII, with CRLF after every line. First exactly these headers, in this order:

```text
From: <{from}>
To: <{to}>
Subject: {subject}
Date: {date}
Message-ID: <{id}@{domain}>
MIME-Version: 1.0
Content-Type: text/plain; charset=us-ascii
Content-Transfer-Encoding: 7bit
Auto-Submitted: auto-generated
```

Then an empty line, the lines of the message, each as it is, and the line `.`.

- `{date}` is `now` in UTC as `Thu, 12 Mar 2026 12:00:00 +0000`: English names, two digits for the day, always `+0000`. So it does not give
  the time zone.
- `{id}` is the 16 random bytes as 32 lower-case hex digits. `{domain}` is the part of `from` after the `@`, as written. The name or address of
  the machine is never used.
- `Auto-Submitted` asks other mail systems not to answer automatically [L].
- A line of the message that starts with `.` gets one more `.` in front. The receiving server takes it away again [L].
- There is no other header: no name of a person, no name or version of the app or of Node.js.

#### Secrecy

- The code logs nothing, writes nothing to stdout or stderr and stores nothing. The result is one of the fixed words above. It never holds
  the password, the user, an address, the host, the port, a code or text from the server, or an error.
- The password goes only into the login of step 3, after the check of the certificate.
- The mail provider sees the network address of the machine and can write it into the headers that it adds [L]. The app cannot prevent that.

#### How the certificate check is tested

No private key and no certificate is committed. A test helper under `tests/helpers/` makes them in memory at each run: `node:crypto` makes the
keys and signs, and the helper writes the few DER structures of a certificate itself. The scanner of this repository refuses the first line of
a PEM block, so the helper puts that line together from parts. This was tried: Node.js accepts such certificates [V].

A test server listens on the loopback address with `node:tls`. The test passes a `connect` that calls the real one with the options that it got,
but with the loopback address and the port of the test server, and with the test authority as `ca` where the authority must be known.
`servername` and the other options stay those of the module, so what is tested is the real check.

What no test shows: that a real server with a public certificate accepts the message. That stays a check by hand.

#### Check by hand

By the user of the app, with a mail server and a mailbox of their own, outside this repository, never by an AI session. The steps are in
`src/alert-command/SPEC.md` §Check by hand since T193. H1 to H5 kept their numbers: the mail arrives, its headers do not name the machine, and a
wrong password, a port without encryption and a name that the certificate does not have each fail.

#### What the alert command does with it

This adds to §What runs the alerts:

1. A config without `alerts.mail_server` is valid, but the command cannot do its work. It refuses at the start with exit code 1 and a fixed line
   on stderr, also when no alert is due: a missing setting then shows at the first run and not at the first alert. It contacts nobody and saves
   nothing.
2. The secret of `password_ref` is read at the start, with the other secrets. When it cannot be used, that is exit code 1 too.
3. It calls `sendAlertMail` once, with `alerts.mail_server`, `alerts.to`, the password and the `now` of step 5 there. It passes the real
   `connect` and `randomBytes`, unchanged.
4. For `failed` it can print the word of `reason` in its line on stderr, and nothing else about the sending.

**Imports.** The files of this section are named `src/alerts/mail-*.ts`. Next to the module's own files they import from `node:tls` only
`rootCertificates`, `checkServerIdentity` and types, and from `node:stream` only types. They use `setTimeout` and `clearTimeout`, and no other
timer, clock or random source. No other file of the module does any of this.

## Acceptance criteria

### Alert conditions (T096)

Specified in T096, built in T098.

- [ ] AL1 `src/alerts/index.ts` exports exactly the functions `consentAlerts`, `balanceAlerts` and `planAlerts` and the types `Alert`,
      `AlertConditions`, `ConsentEnd`, `AlertMessage` and `AlertPlan`. The module's files import, apart from each other, only types
      from `src/reconcile/index.ts`; they use no package, `node:` built-in, network, timer or clock, and there is no new dependency.
- [ ] AL2 A consent that has not ended gives no alert when it has more days left than every warning day, or when the day of its end in
      `timezone` is after the year 9999. Else exactly one is due, for the lowest warning day that is not below the days left, whatever
      the order of `warnDays` and with repeated numbers.
- [ ] AL3 At `validUntil` and after it, only "consent ended" is due, also for an end before 1970. One millisecond before an end up to the
      year 9999, only "consent ends soon" is due. Null gives no alert, and the other entries keep their order. `over` is empty.
- [ ] AL4 Days left are calendar days in `timezone`: the result changes at midnight there, also in a week in which the clock changes in
      either direction, and it differs between two time zones where their calendar days differ.
- [ ] AL5 A consent with a new id gives alerts with new keys, so `planAlerts` plans them although those of the old id were sent.
- [ ] AL6 `mismatch` gives one alert per confirmed gap, in order, with the key from the account and `to`, and none for a gap that is not
      confirmed. `equal`, `unconfirmed` and `unknown` with each reason give none, whatever `newerNotCompared` is.
- [ ] AL7 `error` with each code gives the one alert "check failed" of the account and no `over`. Every other kind gives exactly that key
      in `over`.
- [ ] AL8 Every text and the subject are exactly those of §Texts, with `1 day` and `2 days`. No id, day, code or amount of the input is
      in a message.
- [ ] AL9 `planAlerts` plans no alert whose key is in `sentKeys` and is not over. Without new alerts the message is null and the two
      lists are equal. Several new alerts give one message with each different text once, and all their keys are in `keysIfSent` and
      none in `keysIfNotSent`.
- [ ] AL10 A key that is over is missing from `keysIfNotSent`, and from `keysIfSent` too, and is planned when it is due in a later run.
      A key that is both over and due counts as not over. A key of an unknown form stays. Both lists are ascending and without repeats.
- [ ] AL11 Each wrong input of §Wrong input throws `RangeError`, also with an empty consent list where it is not about a consent, and
      the message holds no value. No valid `Date` as `validUntil` throws, up to the first and the last one that JavaScript has.
- [ ] AL12 The examples A1 to A17, B1 to B6 and P1 to P8 give the results shown.

### Tax-card gap (T097)

Specified in T097, built in T104. One approved test file changes: `src/alerts/alert-conditions.exports.test.ts` lists every export and
import of the module, so its lists and their wording get `taxCardAlerts`, `src/core/index.ts` and the types of `src/tax/index.ts`. No
other approved test changes.

- [ ] TA1 `src/alerts/index.ts` exports the function `taxCardAlerts` next to the names of AL1. Next to what AL1 allows, the module's files
      import only from `src/core/index.ts` and types from `src/tax/index.ts`. The rest of AL1 still holds.
- [ ] TA2 One alert is due when the gap is above the threshold or below its negative, with the text for that direction. None is due for a
      gap that equals either limit or lies between them, or for `unknown` with each reason. `over` is always empty.
- [ ] TA3 The key and the two texts are exactly those of §Tax-card gap. No year or amount of the input is in a text. Another year, card
      interest or expected interest gives another key; another gap or threshold with the same three does not.
- [ ] TA4 A threshold that is negative, a fraction or not a safe integer throws `RangeError`, also with `unknown`, and the message does not
      hold the value. The examples T1 to T10 give the results shown.

### Import that fails or stops (T103)

Specified in T103, built in T108. One approved test file changes: `src/alerts/alert-conditions.exports.test.ts` lists every export of the
module, so its lists and their wording get `importAlerts`, `ImportProgress` and `AccountImport`. No other approved test changes.

- [ ] IA1 `src/alerts/index.ts` exports the function `importAlerts` and the types `ImportProgress` and `AccountImport` next to the other names
      of this module. The code of the section imports, apart from the module's own files, only types from `src/core/index.ts`. The rest
      of AL1 still holds.
- [ ] IA2 With `consentEnd` null, and with `now` at or after `consentEnd`, an account gives nothing in `due` or `over`, for each kind of
      progress. One millisecond before the end, rules 3 to 8 apply.
- [ ] IA3 `imported` gives the alert and no `over` when the age of `to` is `maxAgeDays` + 1 or more, or −(`maxAgeDays` + 1) or less. For
      every age from −`maxAgeDays` to `maxAgeDays`, it gives no alert and exactly the key of the account in `over`.
- [ ] IA4 The age counts calendar days in `timezone`: the result changes at midnight there, also in a week in which the clock changes in
      either direction and across 29 February, and it differs between two time zones where their calendar days differ.
- [ ] IA5 `never-tried` gives the alert. `never-imported` gives it when `triedOnOtherDay` is true, whatever `lastTried` is, or when
      `lastTried` is too far away in either direction; else it gives neither an alert nor `over`.
- [ ] IA6 `stored-invalid` gives the alert and no `over`. An `"unreadable"` consent gives, for each kind of progress, the same result as a
      consent that has not ended.
- [ ] IA7 The key and the text are exactly those of §Import that fails or stops, the same for every cause. No account id, day or number of
      the input is in the text. `due` and `over` follow the order of the accounts.
- [ ] IA8 With `planAlerts`: an import that stays stopped is planned once, also when its cause changes. After a run in which it is over it
      is planned again. Several stopped accounts give one line, and all their keys are in `keysIfSent`.
- [ ] IA9 Each wrong input of "Wrong input" throws `RangeError`, also for an account without a consent, and for `maxAgeDays`, `timezone` and
      `now` also without any account. The message does not hold the value. The days 0000-01-01 and 9999-12-31 do not throw.
- [ ] IA10 The examples I1 to I24 and Q1 to Q6 give the results shown.

### Sending by e-mail (T161)

Specified in T161, built in T163, whose spec phase closed some small gaps. One approved test file changes:
`src/alerts/alert-conditions.exports.test.ts` lists every export and import of the module and refuses `node:` built-ins and timers. Its lists and
their wording get the names of EM1, and its checks of imports and timers allow the files `mail-*.ts` what EM1 allows. For all other files they
stay as they are. No other approved test changes.

- [ ] EM1 `src/alerts/index.ts` exports the function `sendAlertMail` and the types `MailServer`, `AlertMail`, `MailConnection`, `MailIo`,
      `MailFailure` and `MailResult` next to the other names of this module. Only files named `src/alerts/mail-*.ts` import from `node:tls`
      (the values `rootCertificates` and `checkServerIdentity`, and types) and `node:stream` (types), and only they use `setTimeout` and
      `clearTimeout`. The rest of AL1 still holds, for them too, and there is no new dependency.
- [ ] EM2 Each wrong input of V1 to V10 resolves to `invalid-input` without a call of `connect`, and each accepted one there reaches `sent` with
      a server that accepts everything. Changing the server, the lines or `now` after the call changes nothing that is written.
- [ ] EM3 `connect` is called exactly once, with exactly the seven options of §Connection, `servername` equal to `host` and `ca` deep-equal to
      `rootCertificates`. They are the same with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`.
- [ ] EM4 Before `secureConnect` nothing is written, also when the greeting is there already; after it, that greeting counts and the result is
      `sent`. With `authorized` false the result is `tls`, nothing is ever written, and the connection is closed.
- [ ] EM5 With a real TLS server and certificates made at run time (§How the certificate check is tested): a known authority and the right name
      give `sent`. An unknown authority, another name, an expired certificate and a server that greets in plain text and offers STARTTLS each
      give `tls`, and the server gets no command. All of this also holds with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`.
- [ ] EM6 The conversations C1 to C3 are exactly as shown, byte for byte, and no command is written before the last byte of the answer to the
      one before it.
- [ ] EM7 The message of C1 has exactly the bytes of the example M1, and M2 to M4 give what is shown. `randomBytes` is called once, with 16.
- [ ] EM8 Each case of F1 to F13 gives the reason shown, writes nothing more after the answer that decided it, and closes the connection. For
      each step, every code from 200 to 599 that is not accepted there gives the reason of that step.
- [ ] EM9 Each case of N1 to N10 gives the result shown.
- [ ] EM10 An `error`, an `end` and a `close` each give `network` before `connect` and at every step from 1 to 7, and `tls` between `connect` and
      `secureConnect`. `connect` that throws gives `network`. A server that is silent at any of these points gives `timeout` after 60_000 ms and
      not before, also when it sends one byte of an answer every second.
- [ ] EM11 After the 250 of step 7 the result is `sent` for each of these after `QUIT`: an answer with any code, bytes without a form, an `error`,
      an `end`, a `close`, and silence, which takes 5_000 ms. After every result `destroy` has been called, no timer is left, and an `error`
      event of the connection does not become an uncaught error.
- [ ] EM12 With markers as host, user, password, both addresses, in every answer of the server and in the error of the connection, no result
      holds a marker for any reason, and nothing is written to `console`, stdout or stderr. Outside the login of step 3 the password and its
      base64 are in nothing that is written to the server.

Early, extra and too many bytes, specified in T195. The code of T163 follows these rules already, and T196 adds the tests, in a file of their
own. "The check" is the event `secureConnect` with `authorized` true, and "early" is before that event.

- [ ] EM13 Each case of N11 to N13 gives no result before the check and `protocol` after it, and nothing is written.
- [ ] EM14 In N14 and N15 nothing is written before the check, the early pieces together count as the greeting, and the result is `sent`.
- [ ] EM15 Each case of N16 to N18 gives no result before the check and the result shown after it, and nothing is written.
- [ ] EM16 After the early bytes of N16, each of these gives `tls`: `secureConnect` with `authorized` false, and an `error`, an `end` and a `close`
      between `connect` and `secureConnect`. When none of them comes, the result is `timeout` after 60_000 ms and not before. Nothing is written.
- [ ] EM17 In each of the steps 1 to 6, and after each of the three commands of the login with `LOGIN`, an answer with a code that is not accepted
      gives `protocol` when more bytes follow it in the same piece, and the reason of its step when none do. Both hold for an answer of one line
      and for one of several lines, and nothing is written after it. Each case of N19 to N22 gives the result shown.
- [ ] EM18 After every result of EM13 to EM17 `destroy` has been called and no timer is left, and the result has no field but `kind` and, for
      `failed`, `reason`.

## Invariants

- Alert text carries no balances, amounts or account details; it names the condition and where to look.
- Thresholds (warning days, tax-card gap, days without an import) come from config.
- Each alert is sent once per condition and period, not on every run. The exceptions are in §What the app remembers.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

Alert conditions (property tests):

- The functions are pure: the same input gives the same result, and no argument is changed.
- For every consent, time and set of warning days, at most one alert is due.
- Whatever valid `Date` one consent has as `validUntil`, `consentAlerts` gives a result, and the alerts of the other consents stay the same.
- As `now` moves forward for one consent, the alerts that become due have ever lower warning days and then "consent ended"; none comes
  back.
- Two different conditions never have the same key, and the same condition always has the same key and text.
- Every line of every message is one of the fixed texts, whatever the ids, days, codes and amounts of the input are.
- Planning again with the same `found` and with `keysIfSent` as `sentKeys` gives no message and the same keys.
- Planning again with the same `found` and with `keysIfNotSent` as `sentKeys` gives the same message.
- `keysIfNotSent` holds only keys from `sentKeys`, and `keysIfSent` holds all of `keysIfNotSent`.
- No message is lost: every due alert is in `keysIfNotSent`, or its text is in the message.

Tax-card gap (property tests):

- For every result and threshold, at most one alert is due, and its text is one of the two fixed texts.
- A higher threshold never makes an alert due that was not due with a lower one.
- The same size of gap with the other sign gives the other text, or none in both cases.
- Planning again with `keysIfSent` as `sentKeys` gives no message for the same result, whatever the threshold is.

Import that fails or stops (property tests):

- The function is pure: the same input gives the same result, and no argument is changed.
- Each account gives at most one entry, in `due` or in `over` and never in both. Its result does not depend on the other accounts.
- A higher `maxAgeDays` never makes an alert due that was not due with a lower one.
- While the stored values stay the same and neither `to` nor `lastTried` is after today, an alert that is due stays due as `now` moves
  forward, until the consent ends.
- A key is in `over` only for an account with the kind `imported`.
- Every alert has the one fixed text, whatever the ids and days of the input are.

Sending by e-mail (property tests, with a server that follows a script):

- For any input and any bytes from the server, the promise resolves to one of the results and never rejects, and `connect` is called at most
  once.
- The result is `sent` only when the server has got the whole message and then answered with 250.
- For any input that is accepted, each command holds exactly one CRLF, at its end, and the message holds CRLF `.` CRLF only at its end.
- Undoing the added dots in what was written gives back the lines of the message, in their order.
- When the server answers each command only after it has arrived whole, the way in which its answers are cut into pieces changes neither the
  result nor what is written.
- Whatever bytes arrive before `secureConnect`, and in whatever pieces, there is no result because of them and nothing is written before that
  event. The way in which they are cut into pieces changes neither the result nor what is written.

## Synthetic examples

Every example and fixture carries `"_synthetic": true`.

### Consent alerts

`warnDays` is `[14, 3]` and `timezone` is `Europe/Oslo` unless stated. `c1` and `c2` are consent ids. The clock goes forward on
2026-03-29 and back on 2026-10-25. Times are in UTC. "None" means that `due` is empty.

| # | `validUntil` | `now` | Days left | Keys of `due` |
|---|---|---|---|---|
| A1 15 days | `c1` 2026-03-15T22:30:00.000Z | 2026-02-28T22:59:59.999Z | 15 | none |
| A2 midnight | as A1 | 2026-02-28T23:00:00.000Z | 14 | `consent-ending:14:c1` |
| A3 between two warning days | as A1 | 2026-03-11T22:59:59.999Z | 4 | `consent-ending:14:c1` |
| A4 both have passed | as A1 | 2026-03-11T23:00:00.000Z | 3 | `consent-ending:3:c1` |
| A5 last millisecond | as A1 | 2026-03-15T22:29:59.999Z | 0 | `consent-ending:3:c1` |
| A6 the end | as A1 | 2026-03-15T22:30:00.000Z | – | `consent-ended:c1` |
| A7 clock forward, before midnight | `c1` 2026-03-30T22:30:00.000Z | 2026-03-27T22:59:59.999Z | 4 | `consent-ending:14:c1` |
| A8 clock forward, 71.5 hours left | as A7 | 2026-03-27T23:00:00.000Z | 3 | `consent-ending:3:c1` |
| A9 clock back, before midnight | `c1` 2026-10-27T22:30:00.000Z | 2026-10-23T21:59:59.999Z | 4 | `consent-ending:14:c1` |
| A10 clock back, 96.5 hours left | as A9 | 2026-10-23T22:00:00.000Z | 3 | `consent-ending:3:c1` |
| A11 other time zone | as A1, `timezone` `UTC` | 2026-02-28T23:00:00.000Z | 15 | none |
| A12 other order | as A1, `warnDays` `[3, 14, 3]` | 2026-02-28T23:00:00.000Z | 14 | `consent-ending:14:c1` |
| A13 no consent | null | 2026-03-01T12:00:00.000Z | – | none |
| A14 several banks | `c2` 2026-03-01T12:00:00.000Z; null; `c1` as A1 | 2026-03-12T12:00:00.000Z | –; –; 3 | `consent-ended:c2`, `consent-ending:3:c1` |
| A15 end after the year 9999 | `c2` 9999-12-31T23:59:59.000Z; `c1` as A1 | 2026-03-12T12:00:00.000Z | –; 3 | `consent-ending:3:c1` |
| A16 the same end, `now` near it | `c2` as A15 | 9999-12-31T12:00:00.000Z | – (with `UTC`: 0) | none (with `UTC`: `consent-ending:3:c2`) |
| A17 end before 1970 | `c1` 1969-06-01T12:00:00.000Z | 2026-03-01T12:00:00.000Z | – | `consent-ended:c1` |

### Balance alerts

Every `difference` that is not named is 5000 øre. `over` is `balance-check-failed:<account>` for each account that is not `error`.

| # | Checks | Keys of `due` | Accounts in `over` |
|---|---|---|---|
| B1 | `acc-001` `equal` | none | `acc-001` |
| B2 | `acc-001` `mismatch`: gaps 03-02 to 03-03 confirmed, 03-05 to 03-06 confirmed, 03-08 to 03-09 not confirmed (all 2026) | `balance-gap:2026-03-03:acc-001`, `balance-gap:2026-03-06:acc-001` | `acc-001` |
| B3 | `acc-001` `unconfirmed`, with one gap that is not confirmed | none | `acc-001` |
| B4 | `acc-001` `unknown`, `not-configured`; `acc-003` `unknown`, `too-few-balances` | none | `acc-001`, `acc-003` |
| B5 | `acc-001` `error`, `stored-invalid`; `acc-003` `equal` with `newerNotCompared` 40 | `balance-check-failed:acc-001` | `acc-003` |
| B6 | no account | none | none |

### Plan

`E14` and `E3` are the keys `consent-ending:14:c1` and `consent-ending:3:c1`, `G1` and `G2` those of the two gaps of B2, and `F` is
`balance-check-failed:acc-001`. A line is named by its condition.

| # | `due` | `over` | `sentKeys` | Lines of the message | `keysIfSent` | `keysIfNotSent` |
|---|---|---|---|---|---|---|
| P1 first time | `E14` | none | none | ends in 14 days | `E14` | none |
| P2 next run | `E14` | none | `E14` | no message | `E14` | `E14` |
| P3 next warning day | `E3` | none | `E14` | ends in 3 days | `E14`, `E3` | `E14` |
| P4 two gaps, one line | `G1`, `G2` | `F` | none | balance gap | `G1`, `G2` | none |
| P5 a second gap | `G1`, `G2` | `F` | `G1` | balance gap | `G1`, `G2` | `G1` |
| P6 check failed | `E3`, `F` | none | `G1` | ends in 3 days; check failed | `F`, `G1`, `E3` | `G1` |
| P7 can be checked again | none | `F` | `F`, `G1` | no message | `G1` | `G1` |
| P8 unknown key, wrong order | none | none | `other:x`, `G1` | no message | `G1`, `other:x` | `G1`, `other:x` |

The message of P6 in full: subject `Finance: something needs attention`, and the lines

```text
The consent of at least one bank ends in 3 days or less. To see which: pnpm finance:consent status
The balance of at least one account could not be checked. To see which: pnpm finance:check
```

### Tax-card gap

The year is 2030 and the threshold is 200_000 øre unless stated. "Card" and "expected" are the interest amounts of the result. `gap` is
given as `src/tax` would return it with an invented rate of 20 %, except in T9.

| # | Card | Expected | `gap` | Change | Key of `due` | Text |
|---|---|---|---|---|---|---|
| T1 too much | 10_000_000 | 15_000_000 | 1_000_000 | – | `tax-card-gap:2030:10000000:15000000` | too much withheld |
| T2 too little | 15_000_000 | 10_000_000 | −1_000_000 | – | `tax-card-gap:2030:15000000:10000000` | too little withheld |
| T3 equal to the threshold | 10_000_000 | 11_000_000 | 200_000 | – | none | – |
| T4 just above | 10_000_000 | 11_000_005 | 200_001 | – | `tax-card-gap:2030:10000000:11000005` | too much withheld |
| T5 equal, other direction | 11_000_000 | 10_000_000 | −200_000 | – | none | – |
| T6 just below | 11_000_005 | 10_000_000 | −200_001 | – | `tax-card-gap:2030:11000005:10000000` | too little withheld |
| T7 threshold 0, no gap | 10_000_000 | 10_000_000 | 0 | threshold 0 | none | – |
| T8 threshold 0, 1 øre | 0 | 5 | 1 | threshold 0 | `tax-card-gap:2030:0:5` | too much withheld |
| T9 other rate, same key as T1 | 10_000_000 | 15_000_000 | 750_000 | – | `tax-card-gap:2030:10000000:15000000` | too much withheld |
| T10 unknown | – | – | – | `unknown`, `no-card-interest` | none | – |

### Import that fails or stops

The account is `acc-001`, `maxAgeDays` is 3, `timezone` is `Europe/Oslo`, `consentEnd` is 2028-12-01T12:00:00.000Z and `now` is
2026-03-10T11:00:00.000Z, unless stated. Times are in UTC. `due` and `over` hold `import-stopped:acc-001` where the table says "yes", and
are empty otherwise.

| # | Progress | Change | Age | `due` | `over` |
|---|---|---|---|---|---|
| I1 imported today | `imported` to 2026-03-10 | – | 0 | – | yes |
| I2 at the limit | `imported` to 2026-03-07 | – | 3 | – | yes |
| I3 one day more | `imported` to 2026-03-06 | – | 4 | yes | – |
| I4 before midnight | `imported` to 2026-03-06 | `now` 2026-03-09T22:59:59.999Z | 3 | – | yes |
| I5 midnight | `imported` to 2026-03-06 | `now` 2026-03-09T23:00:00.000Z | 4 | yes | – |
| I6 other time zone | `imported` to 2026-03-06 | as I5, `timezone` `UTC` | 3 | – | yes |
| I7 clock forward, before midnight | `imported` to 2026-03-27 | `now` 2026-03-30T21:59:59.999Z | 3 | – | yes |
| I8 clock forward, midnight | `imported` to 2026-03-27 | `now` 2026-03-30T22:00:00.000Z | 4 | yes | – |
| I9 clock back, before midnight | `imported` to 2026-10-23 | `now` 2026-10-26T22:59:59.999Z | 3 | – | yes |
| I10 clock back, midnight | `imported` to 2026-10-23 | `now` 2026-10-26T23:00:00.000Z | 4 | yes | – |
| I11 leap year | `imported` to 2028-02-27 | `now` 2028-03-02T11:00:00.000Z | 4 | yes | – |
| I12 a little after today | `imported` to 2026-03-13 | – | −3 | – | yes |
| I13 far after today | `imported` to 2026-03-14 | – | −4 | yes | – |
| I14 higher limit | `imported` to 2026-03-06 | `maxAgeDays` 4 | 4 | – | yes |
| I15 never tried | `never-tried` | – | – | yes | – |
| I16 first day | `never-imported`, last tried 2026-03-10, no other day | – | 0 | – | – |
| I17 second day | `never-imported`, last tried 2026-03-10, also on another day | – | 0 | yes | – |
| I18 one day, at the limit | `never-imported`, last tried 2026-03-07, no other day | – | 3 | – | – |
| I19 one day, then nothing | `never-imported`, last tried 2026-03-06, no other day | – | 4 | yes | – |
| I20 state not valid | `stored-invalid` | – | – | yes | – |
| I21 no consent | `imported` to 2026-01-01 | `consentEnd` null | – | – | – |
| I22 last millisecond of the consent | `imported` to 2026-01-01 | `consentEnd` 2026-06-01T12:00:00.000Z, `now` 2026-06-01T11:59:59.999Z | 151 | yes | – |
| I23 consent ended | `imported` to 2026-01-01 | `consentEnd` and `now` 2026-06-01T12:00:00.000Z | – | – | – |
| I24 consent cannot be read | `imported` to 2026-03-06 | `consentEnd` `"unreadable"` | 4 | yes | – |

Runs one after the other, where each run gets the `keysIfSent` of the one before as `sentKeys`. The first run gets none. `S1` and `S3`
are the keys of `acc-001` and `acc-003`.

| # | Accounts | `sentKeys` | Lines of the message | `keysIfSent` | `keysIfNotSent` |
|---|---|---|---|---|---|
| Q1 both stop | `acc-001` as I3, `acc-003` as I15 | none | import stopped | `S1`, `S3` | none |
| Q2 next run, other cause | `acc-001` as I20, `acc-003` as I17 | `S1`, `S3` | no message | `S1`, `S3` | `S1`, `S3` |
| Q3 one works again | `acc-001` as I1, `acc-003` as I17 | `S1`, `S3` | no message | `S3` | `S3` |
| Q4 the consent of `acc-003` has ended | `acc-001` as I1, `acc-003` as I3 with its `consentEnd` equal to `now` | `S3` | no message | `S3` | `S3` |
| Q5 it stops again | `acc-001` as I3, `acc-003` as I17 | `S3` | import stopped | `S1`, `S3` | `S3` |
| Q6 both work | `acc-001` as I1, `acc-003` as I1 | `S1`, `S3` | no message | none | none |

### Sending by e-mail

Unless stated, the host is `mail.example.com`, the port 465, the user `app-user`, the password `synthetic-password`, `from`
`finance@example.com`, `to` `alerts@example.com`, `now` 2026-03-12T12:00:00.000Z, the 16 random bytes are 00 01 02 … 0f, and the message is that of P6.

**Whole conversations.** `S` is the server and `C` the app. Every line ends with CRLF. `b64(x)` is the base64 of the UTF-8 bytes of `x`, and
`␀` is a NUL.

C1, login with `PLAIN`: `sent`.

```text
S: 220 mail.example.com ready
C: EHLO [127.0.0.1]
S: 250-mail.example.com
S: 250-SIZE 1000000
S: 250-AUTH LOGIN PLAIN
S: 250 8BITMIME
C: AUTH PLAIN b64(␀app-user␀synthetic-password)
S: 235 accepted
C: MAIL FROM:<finance@example.com>
S: 250 ok
C: RCPT TO:<alerts@example.com>
S: 250 ok
C: DATA
S: 354 go on
C: (the message M1)
S: 250 taken
C: QUIT
S: 221 bye
```

C2, the server lists only `LOGIN`, in lower case, and forwards the mail: `sent`.

```text
S: 220 mail.example.com ready
C: EHLO [127.0.0.1]
S: 250-mail.example.com
S: 250 auth login
C: AUTH LOGIN
S: 334 VXNlcm5hbWU6
C: b64(app-user)
S: 334 UGFzc3dvcmQ6
C: b64(synthetic-password)
S: 235 accepted
C: MAIL FROM:<finance@example.com>
S: 250 ok
C: RCPT TO:<alerts@example.com>
S: 251 will forward
C: DATA
S: 354
C: (the message M1)
S: 250
C: QUIT
```

The server then closes the connection without an answer.

C3, the password is refused: `login-refused`. After the last line the app closes the connection.

```text
S: 220-mail.example.com
S: 220 ready
C: EHLO [127.0.0.1]
S: 250-mail.example.com
S: 250 AUTH PLAIN
C: AUTH PLAIN b64(␀app-user␀synthetic-password)
S: 535 not accepted
```

**Messages.** M1, the message of C1 in full:

```text
From: <finance@example.com>
To: <alerts@example.com>
Subject: Finance: something needs attention
Date: Thu, 12 Mar 2026 12:00:00 +0000
Message-ID: <000102030405060708090a0b0c0d0e0f@example.com>
MIME-Version: 1.0
Content-Type: text/plain; charset=us-ascii
Content-Transfer-Encoding: 7bit
Auto-Submitted: auto-generated

The consent of at least one bank ends in 3 days or less. To see which: pnpm finance:consent status
The balance of at least one account could not be checked. To see which: pnpm finance:check
.
```

| # | Change | Written |
|---|---|---|
| M2 lines with dots | lines `.`, `..x`, `a.b`, an empty line, `QUIT` | `..`, `...x`, `a.b`, an empty line, `QUIT`, then `.` |
| M3 other day | `now` 2030-01-01T00:00:00.999Z | `Date: Tue, 01 Jan 2030 00:00:00 +0000` |
| M4 capitals in the sender | `from` `Finance@Mail.Example.com` | `Message-ID: <000102030405060708090a0b0c0d0e0f@Mail.Example.com>`, and the address unchanged in `MAIL FROM` and `From` |

**Input.** "Wrong" gives `invalid-input`; "accepted" passes.

| # | Value | Wrong | Accepted |
|---|---|---|---|
| V1 | host | empty, `mail`, `localhost`, `Mail.example.com`, `mail.example.com.`, `mail..example.com`, `-a.example.com`, `192.0.2.10`, `mail.example.com:465`, a label of 64 characters, 254 characters | `mail.example.com`, `a-b.example`, a label of 63 characters |
| V2 | port | 0, −1, 65536, 465.5, NaN | 1, 465, 65535 |
| V3 | user | empty, `a b`, `a` + CRLF + `b`, `æ`, 255 characters | `app-user`, `finance@example.com`, 254 characters |
| V4 | password | empty, `a` + LF, `a` + NUL + `b`, `a` + U+D800 | `a b`, `æøå` |
| V5 | user and password | user of 8 characters with a password of 363 | the same user with a password of 362 |
| V6 | `from`, and in the same way `to` | empty, `finance`, `@example.com`, `a@b@example.com`, `a b@example.com`, `<a@example.com>`, `a@example.com` + CRLF + `X: y`, `a@localhost`, 65 characters before the `@`, 255 characters | `a.b+c@example.com`, 64 characters before the `@` |
| V7 | subject | empty, `a` + CRLF + `X: y`, `a` + LF, `æ`, 901 characters | 900 characters |
| V8 | lines | no line, a line `a` + CR, a line `æ`, a line with a tab, a line of 901 characters | an empty line, a line of 900 characters |
| V9 | `now` | an invalid `Date`, 1969-12-31T23:59:59.999Z, the first moment of the year 10000 | 1970-01-01T00:00:00.000Z, 9999-12-31T23:59:59.999Z |
| V10 | `randomBytes` | gives 15 or 17 bytes, throws | gives 16 bytes |

**Refused.** The conversation is C1 up to the answer that is shown.

| # | Answer | Reason |
|---|---|---|
| F1 | greeting `554 no` | `server-refused` |
| F2 | `EHLO`: `502 unknown` | `server-refused` |
| F3 | `EHLO`: `250 mail.example.com`, no `AUTH` | `no-login-method` |
| F4 | `EHLO`: `250-mail.example.com`, `250 AUTH XOAUTH2` | `no-login-method` |
| F5 | `EHLO`: `250 AUTH PLAIN` as its first and only line | `no-login-method` |
| F6 | login: `454 later` | `login-refused` |
| F7 | login: `334` | `login-refused` |
| F8 | as C2, and `AUTH LOGIN`: `235 accepted` at once | `login-refused` |
| F9 | `MAIL FROM`: `553 not yours` | `sender-refused` |
| F10 | `RCPT TO`: `550 unknown` | `recipient-refused` |
| F11 | `DATA`: `250 ok` | `message-refused` |
| F12 | the message: `451 later` | `message-refused` |
| F13 | the message: `354 go on` | `message-refused` |

**Form of answers.** The conversation is C1 with one change.

| # | Change | Result |
|---|---|---|
| N1 | every answer arrives in pieces of one byte | `sent` |
| N2 | the greeting is `hello` | `protocol` |
| N3 | the greeting is `620 ready`, or `22 ready`, or `220ready` | `protocol` |
| N4 | the greeting ends with LF alone | `protocol` |
| N5 | the answer to `EHLO` is `250-mail.example.com`, `251 AUTH PLAIN` | `protocol` |
| N6 | the greeting and `250 AUTH PLAIN` arrive in one piece | `protocol` |
| N7 | `354 go on` and `250 taken` arrive in one piece | `protocol`, and the message is not written |
| N8 | `250 taken` and `221 bye` arrive in one piece after the message, and then nothing | `sent` after 5_000 ms; `QUIT` is written |
| N9 | the answers before the one to the message hold 65_536 bytes less the 11 of `250 taken`; then one byte more | `sent`; `protocol` |
| N10 | the answer to `EHLO` is `250-mail.example.com`, `250-AUTH XOAUTH2`, `250 AUTH PLAIN` | `sent` |

**Early, extra and too many bytes.** In N11 to N18 all the bytes shown arrive between `connect` and `secureConnect`, and the check then passes.
In N14 and N15 the rest is as in C1. In N19 to N22 the conversation is C1 up to the piece that is shown, which arrives whole. Each line ends
with CRLF unless stated.

| # | The server sends | Result |
|---|---|---|
| N11 | `220 mail.example.com ready`, then in a second piece `250 AUTH PLAIN` | `protocol` |
| N12 | `220 mail.example.com ready`, then in a second piece `2` without a line end | `protocol` |
| N13 | `554 no`, then in a second piece `221 bye` | `protocol` |
| N14 | the greeting `220 mail.example.com ready` in three pieces: `22`, `0 mail.example.com ready` + CR, LF | `sent` |
| N15 | the greeting `220-mail.example.com`, `220 ready` in three pieces: `220-mail.exam`, `ple.com` + CRLF + `220 `, `ready` + CRLF | `sent` |
| N16 | 65_537 bytes that start with `220 mail.example.com ready` + CRLF; in one piece, and in several | `protocol` |
| N17 | a refusing greeting of one line, `554 ` and then only `x`, 65_537 bytes with its CRLF; in one piece, and in several | `protocol` |
| N18 | the same with 65_536 bytes | `server-refused` |
| N19 | greeting `554 no` and `221 bye` in one piece; `554 no` alone | `protocol`; `server-refused` |
| N20 | `EHLO`: `502-unknown`, `502 no` and `221 bye` in one piece; the first two lines alone | `protocol`; `server-refused` |
| N21 | login: `535 not accepted` and `2` without a line end in one piece; `535 not accepted` alone | `protocol`; `login-refused` |
| N22 | the message: `451 later` and `221 bye` in one piece | `message-refused` |

## Config options

Options are documented generically; owner values live in the private instance config. All of these are in `src/config`: T162 adds
`alerts.mail_server` (`src/config/SPEC.md` §Alert mail server), and T106 added `alerts.import_max_age_days` for §Import that fails or stops
(`src/config/SPEC.md` §Import age). The command reads:

| Name | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `alerts.consent_warn_days` | list of different integers ≥ 1, in any order | required | Calendar days before the end of a consent on which an alert becomes due | `[14, 3]` |
| `alerts.import_max_age_days` | integer 1–3650 | `3` | The largest number of calendar days between the last imported day of an account and today that is not an alert | `5` |
| `sync.timezone` | IANA zone | required | The time zone in which those days are counted | `"Europe/Oslo"` |
| `alerts.balance_mismatch_tolerance_ore` | Money, ≥ 0 | required | Read by the balance check only: the largest difference that is not a gap | `0` |
| `alerts.tax_card_gap_ore` | Money, ≥ 0 | required | The largest gap in yearly tax, in either direction, that is not an alert | `200000` |
| `alerts.channel` | `"email"` | required | How alerts are sent | `"email"` |
| `alerts.to` | e-mail address | required | Where alerts are sent | `"alerts@example.com"` |
| `alerts.mail_server` | object with exactly the five fields below | optional; absent when not given | The one mail submission server | see the fields |
| `alerts.mail_server.host` | DNS name in lower case | required in the object | The server's name, which its certificate must have | `"mail.example.com"` |
| `alerts.mail_server.port` | integer 1–65535 | required in the object | The port on which the server speaks TLS from the first byte | `465` |
| `alerts.mail_server.user` | text | required in the object | The user name for the login | `"app-user"` |
| `alerts.mail_server.from` | e-mail address | required in the object | The address of the sender | `"finance@example.com"` |
| `alerts.mail_server.password_ref` | `SecretRef` | required in the object | The secret with the password for the login (ADR 0012) | `"secret:mail-password"` |

**The mail server** (for T162; §Sending by e-mail uses it):

- `host`, `port`, `user` and `from` follow the rules of §Input exactly, so a config that loads gives no `invalid-input` for them. The one
  exception is the length of the user and the password together, because the config does not see the password. Each issue is at the path of its
  field, and no message holds a value.
- The object is there whole or not at all: a missing field is an issue at that field. `null` and `{}` are rejected. A config without
  `mail_server` stays valid, and its returned value has no such key. What the alert command then does is in §What the alert command does with
  it.
- No field has a default. The port has to be written, because servers differ. For TLS from the first byte it is usually 465, and 587 usually
  starts without encryption [L]. The config refuses neither: whatever the port is, the app only speaks TLS from the first byte, so a wrong
  port cannot send anything unencrypted.
- There is no field that allows STARTTLS, plain text, an unchecked certificate, another certificate authority or a sending without a login. A
  key that looks like one, such as `secure`, `starttls` or `reject_unauthorized`, is rejected as unknown.
- A password in the config itself is rejected: `password` is an unknown key, and `password_ref` accepts only `secret:<name>`.
- There is no rule between `from`, `user` and `alerts.to`; they may be equal.
- `password_ref` names a secret of its own: no other reference in the config has the same name, so that no key of the app is sent to the server
  by mistake (added in T162, `src/config/SPEC.md` §Alert mail server).

`src/config` fills in the default of `alerts.import_max_age_days`, so an instance config without it still loads and the alert is on. No value
turns it off, so nothing has to say that it is off. With 3 days, a bank that does not answer from Saturday to Monday gives no alert.

The fixed texts, the subject and the forms of the keys are constants of the module, not config. The two interest amounts, the income year
and the zone are options of `tax` (`src/tax/SPEC.md` §Config options).

## Out of scope

Later work, in the order in which it must be built:

- T098: decide which alerts are due (AL1 to AL12).
- T104: Alerts: the alert for the tax-card gap (TA1 to TA4). It needs the type of T100, and its texts name what the check command shows
  since T102.
- T105: Ingest: read how far the import of an account has come, by §Import that fails or stops, "What `src/ingest` must offer". The function is
  `storedImportProgress` (`src/ingest/SPEC.md` §Import progress).
- T106: Config: the number of days without an import, `alerts.import_max_age_days`, by §Config options (`src/config/SPEC.md` §Import age).
- T107: Check command: show how far each account is imported, `--show-imports`, by §Import that fails or stops, "What the check command must
  offer" (`src/check-command/SPEC.md` §Output, Imports).
- T108: Alerts: the alert for an import that fails or stops (IA1 to IA10). It comes after T107, because its text names the option
  `--show-imports`.
- T109: Store: remember the keys of sent alerts, by §What the app remembers (spec and code; a new migration).
- T161: Alerts: send a message by e-mail (spec), §Sending by e-mail.
- T162: Config: the settings of the mail server and the reference to its secret, `alerts.mail_server`, by §Config options.
- T163: Alerts: send a message by e-mail (EM1 to EM12).
- T196: Alerts, tests only: early, extra and too many bytes from the mail server (EM13 to EM18, specified in T195). It needs only T163.
- T191: Alert command (spec), by §What runs the alerts, with the additions of the later sections, each under "What the alert command
  does with it" (`src/alert-command/SPEC.md`).
- T192: Alert command: the function that runs the alerts. It is the second user of `readBankConsent` and gets a line in the list
  of files that may import `src/secret-refs` (`src/secret-refs/SPEC.md` SR1).
- T193: Alert command: entry file and script.
- T112: Docs: the runbook `docs/runbooks/consent-renewal.md`. It starts with `pnpm finance:consent status`.

The tasks from the store onwards do not need the tax-card gap or the import alert, so each of these can also be built later. If the alert
command is there first, the task for the gap or the import also adds it to that command. Both rules give `AlertConditions` too, so
`planAlerts` needs no change.

Not planned here:

- Alerts for stored events, for problems of a push, and for a stored consent that cannot be read. The last one also stops the import, so
  §Import that fails or stops reports its effect.
- An alert for one failed fetch or import, for an account of which only the balance fails, or for an account at a bank without a consent.
- Storing the outcome of an import run, or the day of the first attempt.
- A page that shows alerts (ADR 0013), and a list of past alerts.
- Reminders: an alert that nobody acts on is not sent again, except for the next warning day and the end of a consent.
- Saying in the message which bank or account is meant, how many there are, or the exact end of a consent.
- Alerts for an account that stays `unknown`, or whose newer balances are not compared.
- Other languages, and texts from the config.
- A schedule inside the app, and removing old keys.
- Other channels than e-mail, and several servers or receivers.
- For a mail: STARTTLS or plain text, a server with its own certificate authority, login with OAuth, a user name with other characters than
  ASCII, HTML, attachments, a second attempt in the same run, and proof that the mail reached the mailbox.

## Open questions

- Whether every mail server accepts the constant name in `EHLO`, and lists `PLAIN` or `LOGIN` [L]. The check by hand H1 shows it for one server.
  A server that refuses gives `server-refused` or `no-login-method`, so nothing is lost without a word.
- Whether 60 seconds are enough for a server that checks a message for long before it accepts it [U]. If not, the alert comes again at every run
  while the result is `timeout`; the constant is then too low.
- `sent` means that the server has taken the message. When it is refused later, or filtered as spam, the app does not know it [L].
- Whether a message without the bank and the account is clear enough in use [U: decision]. If not, a config option could add the
  configured ids; the default would stay without them.
- An `error` with the code `storage` can also come from a store that another command holds for a moment (`src/check-command/SPEC.md`
  §Effect on the store) [L]. It then gives an alert, and a second one if it happens again later. Starting the command after the import
  makes it rare [U].
- When a later import makes older balances usable, a gap can get another `to` (`src/reconcile/SPEC.md` §Which balances are used). It is
  then reported a second time [L]. The same holds after a change of the balance settings.
- A consent that a bank ends early keeps its stored `validUntil`, so the consent alerts do not see it. The import command reports it, and
  so does `status --check` of the consent command [L]. The import then stops, so "import stopped" follows after
  `alerts.import_max_age_days`.
- Whether 3 days is a good default for `alerts.import_max_age_days` shows in use [U].
- When the user of the app gives or renews a consent after the import command and just before the alert command, the accounts can still be
  never tried or have an old imported day. That gives one early alert, which is over after the next import that works [L]. Starting the two
  commands right after each other makes it rare.
- An account in the config that the user of the app leaves out of a consent on purpose gives one alert [U: decision]. The rules cannot tell
  it from an account that was forgotten at a renewal.
- An account of which only the balance fails gives no alert [U: decision]. The balance check then has no newer balance to compare, and its
  line does not say so.
- While the list of sent keys cannot be read, no alert is sent, and only exit code 2 says so. Whether the user of the app needs a way to
  start again with an empty list is an open question of `src/store/SPEC.md`; there is none now [U] (T109).
- The text for the tax-card gap says in which direction the tax card is wrong, but no amount [U: decision]. If that is too much for a mail,
  one text for both directions would do.
- An alert depends on the alert command being started. When the scheduler stops altogether, nothing is sent and nothing says so [U]. When only
  the import command is no longer started, "import stopped" says so.
