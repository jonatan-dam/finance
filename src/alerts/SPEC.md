# Alerts: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Alerts for consent expiry, balance mismatch, tax-card interest gap and an import that fails or stops. The delivery channel is a config
option.

The module comes in parts, each tested and merged on its own:

1. Which alerts are due, their texts, and which of them are new (§Alert conditions). T096 specifies it and T098 builds it.
2. The alert for the tax-card gap (§Tax-card gap). T097 specifies it and T104 builds it.
3. The alert for an account whose import fails or stops (§Import that fails or stops). T103 specifies it and T108 builds it.
4. Sending a message (§What the sending part must do has the requirements). Not specified yet.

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

A separate small command in its own module `src/alert-command`, as for the balance check. It gets its own spec, with the exact lines,
messages and entry file. These are the requirements for it:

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

It belongs to `src/alerts`, the only module besides the adapters and `src/actual-sync` that may use the network (ADR 0003). How it speaks
to the outside is open (§Open questions). Whatever the choice:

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

## Config options

Options are documented generically; owner values live in the private instance config. All of these are in `src/config`;
T106 added `alerts.import_max_age_days` for §Import that fails or stops (`src/config/SPEC.md` §Import age). The command reads:

| Name | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `alerts.consent_warn_days` | list of different integers ≥ 1, in any order | required | Calendar days before the end of a consent on which an alert becomes due | `[14, 3]` |
| `alerts.import_max_age_days` | integer 1–3650 | `3` | The largest number of calendar days between the last imported day of an account and today that is not an alert | `5` |
| `sync.timezone` | IANA zone | required | The time zone in which those days are counted | `"Europe/Oslo"` |
| `alerts.balance_mismatch_tolerance_ore` | Money, ≥ 0 | required | Read by the balance check only: the largest difference that is not a gap | `0` |
| `alerts.tax_card_gap_ore` | Money, ≥ 0 | required | The largest gap in yearly tax, in either direction, that is not an alert | `200000` |
| `alerts.channel` | `"email"` | required | How alerts are sent | `"email"` |
| `alerts.to` | e-mail address | required | Where alerts are sent | `"alerts@example.com"` |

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
- Follow-up task: Alerts: send a message by e-mail (spec), by §What the sending part must do. It needs the choices of §Open questions
  first, which are the owner's.
- Follow-up task: Config: the settings of the mail server and the reference to its secret, as that spec describes them.
- Follow-up task: Alerts: send a message by e-mail (code).
- Follow-up task: Alert command (spec), by §What runs the alerts.
- Follow-up task: Alert command: the function that runs the alerts. It is the second user of `readBankConsent` and gets a line in the list
  of files that may import `src/secret-refs` (`src/secret-refs/SPEC.md` SR1).
- Follow-up task: Alert command: entry file and script.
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

## Open questions

- Which channels besides email [?].
- How a mail is sent [?]: through which kind of server, whether the app speaks to it with a package or with Node.js alone, and where its
  secret is stored. A new outside host, a new dependency and a new secret are the owner's decision. It has to be put to the owner before
  the follow-up task that specifies the e-mail. The functions of §Alert conditions do not depend on it.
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
