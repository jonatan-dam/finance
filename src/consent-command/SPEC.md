# Consent command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

A terminal command with which the user of the app gives, renews, checks and revokes a bank consent at the aggregator, and
links the accounts of the consent to configured accounts. It is a composition root, like `src/push-command`. The sessions,
consent ids and links are stored encrypted (`src/store/SPEC.md` §Consents), and the module gives the import command each
bank's consent and links in the form that `src/ingest/SPEC.md` §Schedule takes.

T070 specifies everything; the code follows in six tasks, each tested and merged on its own (§Out of scope). It covers
only banks with `adapter: "enable-banking"`, called "banks" below.

## Public API (TypeScript signatures)

<a id="consent-command"></a>

### Consent command

All exports go through `src/consent-command/index.ts`. T073 builds `readBankConsent`, `aggregatorOptions` and `BankConsent`;
T074 adds `runConsentCommand` and `ConsentCommandIo`. A name is exported only once it is built.

```ts
import type { MoneyResult } from "../core/index.js";
import type { EnableBankingConfig } from "../config/index.js";
import type { FactIndex } from "../facts/index.js";
import type { ConsentRepository } from "../store/index.js";
import type { AccountLink, EbOptions, HttpClient } from "../adapters/enable-banking/index.js";

/** Everything the command takes from the process; injected so tests need no real one. */
export type ConsentCommandIo = {
  /** The command-line arguments after the program, for example ["give", "bank-b"]. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Absolute path of the facts file. */
  readonly factsPath: string;
  /** Writes one line to stdout. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr. */
  readonly err: (line: string) => void;
  /** True when standard input and standard output are both a terminal. */
  readonly interactive: boolean;
  /** Shows `prompt` in the terminal and reads one line; `hidden` shows nothing of what is typed. Null: stop signal or end of input. */
  readonly ask: (prompt: string, options: { readonly hidden: boolean }) => Promise<string | null>;
  /** True once a stop signal has come. */
  readonly stopped: () => boolean;
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
  /** Cryptographically secure random bytes. */
  readonly randomBytes: (count: number) => Uint8Array;
  readonly http: HttpClient;
};

/** Gives, renews, shows or revokes a consent; resolves with the exit code. Never rejects. */
export function runConsentCommand(io: ConsentCommandIo): Promise<0 | 1 | 2>;

/** One bank's consent and links, as an import run takes them. Holds no session id. */
export type BankConsent = {
  /** `id` changes at every renewal, is not the session id and is not secret. */
  readonly consent: { readonly id: string; readonly validUntil: Date } | null;
  /** Links of the accounts asked for, in the order of `accountIds`. */
  readonly links: readonly AccountLink[];
};

/** Reads one bank's consent from the store; for the import command. Never writes. */
export function readBankConsent(
  consents: ConsentRepository,
  bankId: string,
  accountIds: readonly string[],
): Promise<MoneyResult<BankConsent, { readonly kind: "storage" | "stored-invalid" }>>;

/** The adapter's options from facts and config; for every command that uses the aggregator. Pure. */
export function aggregatorOptions(
  facts: FactIndex,
  config: EnableBankingConfig,
): MoneyResult<EbOptions, { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string }>;
```

#### Arguments

| Arguments | Does |
|---|---|
| `give <bank>` | Gives a consent, or renews the current one (§Give and renew) |
| `status` | Shows what is stored for every bank; no request, no change (§Status) |
| `status --check` | Also asks the aggregator, and ends sessions that still have to be ended |
| `revoke <bank>` | Stops using the consent and ends its session (§Revoke) |
| `revoke --forget <bank>` | Removes everything stored for the bank, without a request |

`<bank>` is the `id` of a bank in the config. Anything else gives exit code 1 with the usage message: no arguments, an
unknown or repeated one, another order, `--forget=<bank>`. A refusal never repeats an argument, because it could be a
pasted secret.

Details (T074):

- A `<bank>` that is empty or starts with `-` gives the usage message. Any other text that is not a configured bank is
  refused in step 3 of §Start.
- **Until they are built**, the valid forms of `status` and `revoke` give exit code 1 with `this command is not built yet`,
  before anything is read. The task that builds them removes this.

#### Stored document

One document per bank, saved with `consents.save`. `<instant>` is a text that equals `toISOString()` of the instant it
names.

```ts
// Internal; not exported from index.ts.
type StoredConsent = {
  /** The consent that imports use. */
  readonly current: {
    readonly id: string;                 // 32 lower-case hex digits, new for every consent
    readonly sessionId: string;          // secret
    readonly validUntil: string;         // <instant>, from the aggregator's answer
    readonly links: readonly { readonly accountId: string; readonly uid: string; readonly matchKey: string | null }[];
  } | null;
  /** Sessions that the app does not use and still has to end. */
  readonly toEnd: readonly { readonly sessionId: string; readonly validUntil: string }[];
  /** For each code exchange without a known result: until when a session from it could be open (<instant>). */
  readonly mayBeOpen: readonly string[];
};
```

- **Rule for sessions**: from the moment before a code is exchanged, every session that may be open at the aggregator is in
  the store: as `mayBeOpen`, then in `toEnd`, and only when its accounts are linked as `current`. So a crash, a stop or a
  failure at any point never leaves an open session that the app does not know about or does not mention (ADR 0020).
- **Never stored**: `state`, the code, the pasted URL, the bank URL, an account's name or number.
- **Check on read.** The document has exactly these keys and types; ids, session ids and uids are not empty; account ids and
  uids each occur once in `links`; `links` is not empty; and no session id occurs twice in the document. Anything else is
  `stored-invalid`. Revision 0 is the empty document (null, `[]`, `[]`). An invalid document is never repaired; only
  `revoke --forget` replaces it.
- **Details of the check** (T073). It covers the whole document, also the parts that the caller does not use. "Exactly these
  keys" holds for the document, `current` and each entry of `links` and `toEnd`. `current.id` has the form
  `^[0-9a-f]{32}$`. A `matchKey` is null or any text. Every `<instant>` equals the `toISOString()` of the date it names, so
  one without milliseconds is not valid; whether it has passed does not matter. An instant may occur twice in `mayBeOpen`.
  The stored value `null` with a revision of at least 1 is not valid. There is no size limit: only the app writes the
  document, and the store seals it.
- **Change.** A change is applied to the newest document: load, check, change, save. After a `revision-conflict` it is
  loaded again, at most 3 tries in all, then the error `conflict`. Any other store error is `storage`. Every change also
  drops the entries of `toEnd` and `mayBeOpen` whose instant is not after `now`, because those sessions have expired.
- **Details of a change** (T074). Each try does, in this order: load, check, read `now()`, drop the expired entries, make
  the change, check the result with the rules of "Check on read", save. A result that is not valid is not saved and gives
  `stored-invalid`. A change that removes an entry removes one entry, and succeeds when it is already gone. An exception from
  the store counts as `storage`. A `storage` error is not tried again.

#### Start of a command

In this order; the first failure gives exit code 1 and its message (§Messages). Nothing has then been requested or changed.

1. **Arguments.** For `give`, `interactive` must also be true: a pasted URL never comes from an argument, a file or a pipe.
2. **Config**: `configPathFromEnv(env)`, then `loadConfig`.
3. **Bank** (not `status`): `<bank>` is a configured bank on this route. For `give`, `checkBank` accepts it, and at least
   one configured account has it as its `bank`. For `give`, the query of `redirect_url` then has no parameter `state`, `code`
   or `error`, because the pasted address could never be read (T074). For `revoke --forget`, see §Revoke.
4. **Facts** (`give`, `revoke`, `status --check`): `loadFacts(factsPath)`, then `aggregatorOptions`. For `give` also
   `consentValidUntil(now, consent_days, max)`, with the profile's `consent_days` and the fact `psd2.consent.max_days`.
5. **Secrets**: `openSecrets(env, repoDir)`, then `store.path_ref` as a path and `store.key_ref` as a key of 32 bytes. For
   `give` and `revoke` then the bank's `credentials_ref` as text, and `createSigner`.
6. **Store**: `openStore`. From here on it is closed before the command resolves, whatever happens.
7. **Stored document** of the bank (not `status`): loaded and checked. For `give`, the `current` read here is "the earlier
   consent" of the whole run, also when it has expired (T075). Nothing in a valid document refuses `give`.
8. `stopped()` is true: `stopped by a signal`.

Details (T074):

- In step 4 the six facts of `aggregatorOptions` are read before `psd2.consent.max_days`. That fact is `unknown` when its
  value is "unknown" or the file does not have it, and `invalid` when its unit is not `days`. `now()` is read once here. The
  end that follows from it is the one that is requested, and the one that step 4 of `give` notes.
- In step 5 the secrets are read in the order given. The key is overwritten with zeros once `openStore` has returned.
- Opening the store can create or migrate its file. "Nothing changed" means that no row of `bank_consents` is added or
  changed.

**`aggregatorOptions`** takes the retry, page and time settings from the config and the rest from these facts. A fact with the
value "unknown" gives `fact-unknown`; one that does not have the form gives `fact-invalid`. Only the id is reported.

| Option | Fact | Form |
|---|---|---|
| `baseUrl` | `enable_banking.api.base_url` | the text before the first white space: an `https:` origin without a path or trailing slash |
| `jwtIssuer`, `jwtAudience` | `enable_banking.api.jwt_issuer`, `.jwt_audience` | not empty, no white space |
| `jwtLifetimeSeconds` | `enable_banking.api.jwt_max_lifetime_seconds` | a decimal integer ≥ 1; the option is the smaller of it and `JWT_LIFETIME_SECONDS` (3600, a technical constant) |
| `rateLimitedCodes`, `consentExpiredCodes` | `enable_banking.api.rate_limited_codes`, `.consent_expired_codes` | one or more codes `^[A-Z][A-Z0-9_]*$`, separated by one space, no repeats |

Details (T073):

- The facts are read in the order of the table, from left to right in a row, and only the first one that fails is reported.
- An id that the facts file does not have gives `fact-unknown` too, because the file is input and the user needs the id. The
  function does not throw for an index from `loadFacts` or `parseFacts`.
- Values are read with `asText`. Its `unit-mismatch` gives `fact-invalid`, for example a lifetime with the unit `days`.
- White space is what `\s` matches. The base URL is valid when it parses as a URL with the protocol `https:` and equals that
  URL's `origin`. So a user name, a query, a fragment, the port 443, a capital in the host and a text that begins with white
  space are refused; another port is accepted.
- The lifetime has the form `^[1-9][0-9]*$`, with any number of digits.
- The codes keep their order. The two lists are not compared with each other.
- `maxRetries`, `retryBackoffMs`, `maxPages` and `requestTimeoutMs` are `max_retries`, `retry_backoff_ms`, `max_pages` and
  `request_timeout_ms` of the config. `loadConfig` has checked them; they are not checked again.

<a id="give"></a>

#### Give and renew

`give` is the same command for a first consent and a renewal. Until step 8 has succeeded, imports go on with the earlier
consent.

1. **Start.** `state` is 32 random bytes as base64url without padding. It is kept in memory only. The command calls
   `startAuthorization` with the bank's `aspsp`, the end from §Start, the configured `redirect_url` and `state`. On an error
   it reports the kind and goes to step 9.
2. **Address.** The answer's URL must be an `https:` URL without a user name or password, and both its text and its
   `URL.href` have at most 4096 characters; else it is reported as `start failed: invalid-response`, and step 9 follows. It
   is printed as `URL.href`, which holds no control character. The user opens it by hand; the command starts no browser and
   opens no port.
3. **Paste.** The user approves at the bank, is sent to `redirect_url`, and pastes the address of that page. It is read with
   `hidden: true` and is never shown, logged or stored. Rules, in this order; surrounding white space is ignored:
   1. at most 8192 characters, a URL without a user name or password whose origin and path equal those of `redirect_url`,
      else `wrong-address`;
   2. exactly one parameter `state`, equal to `state`, else `other-attempt`;
   3. no parameter `error`, else `not-approved`: this ends the attempt (step 9);
   4. exactly one non-empty parameter `code`, else `no-code`.

   After `wrong-address`, `other-attempt` or `no-code` the command says which rule failed and asks again, at most 3 times in
   all. Null from `ask` ends the attempt (step 9). The names of the parameters are [V] (fact `enable_banking.api.redirect_parameters`).
4. **Note the exchange.** A change adds the requested end of the consent to `mayBeOpen`. If it fails, or `stopped()` is true
   before or after it, the code is not exchanged, and step 9 follows. When the entry was already saved, a change first
   removes it, because no session can exist.
5. **Exchange**: `completeAuthorization` with the code and `state`.
   - `rate-limited`, `consent-expired`, `state-mismatch`, or `client-error` with a status from 400 to 499: the aggregator
     made no session. A change removes the entry of step 4.
   - Any other error, for example a time-out: a session may exist. The entry stays, and the command says so.
   - Both are reported with their kind, and step 9 follows.
6. **Save the session.** One change adds the session to `toEnd` and removes the entry of step 4. If it fails, the command
   calls `revokeSession` at once with the session id from memory. When that succeeds, it tries once to remove the entry; when
   not, the entry stays and the command says that a session may be open. Step 9 follows. Exit code 2.
7. **Link** (§Linking). When it gives no links, step 9 follows.
8. **Use it.** One change makes the new session `current`, with a new id of 16 random bytes in hex, and takes it out of
   `toEnd`. The session that was `current` goes to `toEnd`. When the newest document has another `current.id` than the one
   read at the start, or the new session is no longer in its `toEnd`, another command has acted in the meantime: the change
   is not made (`conflict`). When this step fails, a new session that is still in `toEnd` is ended by step 9.
9. **End sessions** (§Ending sessions).
10. **Check after a renewal.** When step 8 succeeded and step 9 ended any session with a request, the command calls
    `sessionStatus` for the new one, because it is unknown whether ending an old one can end the new one too [?] (fact
    `enable_banking.api.session_end_effect`). A session that is not active, or an error, is reported. `consent-expired`
    counts as not active, here and in `status --check`.
11. **Summary**: the lines of §Status for this bank. When step 8 did not succeed, the last line on stderr says that nothing
    was changed for imports.

A `stop` after step 5 has begun never ends the command at once: the exchange is finished, and steps 6 and 9 are always done.

Details (T074):

- **Random bytes** of another length than was asked for count as an exception (§Exit codes).
- **Stop signal.** `stopped()` is read in step 8 of §Start, before and after every `ask`, and before and after the change of
  step 4. When it is true before or after an `ask`, that counts as null from `ask`. A signal after the last answer of step 7
  changes nothing: the consent is saved, and the result decides the exit code.
- **Paste.** The parameters are read with `URLSearchParams`. The fragment, other parameters and the order do not matter. After
  the third unusable text the attempt ends (step 9), with no other line than the one for that text.
- **Exchange.** An error that the first point of step 5 does not name keeps the entry: a network failure, a time-out, a 5xx, a
  3xx, or an answer without a session that can be read. When the change that removes the entry fails, the command reports
  `not saved`, and the entry stays.
- **Step 6.** `ok` and `consent-expired` of `revokeSession` count as success, as in §Ending sessions. The time that is shown
  is the instant of the entry.
- **Step 8.** For a first consent the `current.id` read at the start is null, so any `current` in the newest document gives
  `conflict`. A session whose end has passed during the linking was dropped from `toEnd`, which gives `conflict` too.
- **Steps 9 and 11** load the document again. When it cannot be read, the command says so, and the exit code is 2. It says so
  once per run, not in both steps (T075).

Details (T075):

- **Telling the user.** When the `validUntil` of the earlier consent is after the `now` of step 4 of §Start, step 2 first
  writes the line `<bank>: approving can end the consent in use at once; finish the renewal to keep imports going` on `out`,
  directly before `open this address …`. At a bank that allows only one session, the approval itself ends the earlier one
  [V] (fact `enable_banking.api.session_end_effect`); which banks do so is not stated. The line is written once per run, and
  not when no address is printed. Without an earlier consent, or with one that has expired, it is not written. The line
  `the consent that imports use was not changed` keeps its text: it is about what is stored.
- **Step 6.** When the `DELETE` of this step fails, `ending a session failed: <kind>` is written too, before the line about a
  session that may be open.
- **Step 8.** The session of the earlier consent is added at the end of `toEnd`, also when that consent has expired. Step 9
  then drops the expired one without a request.
- **Step 10.** "Ended with a request" means that `revokeSession` gave `ok` or `consent-expired` for at least one entry in
  step 9 of this run: the session of the earlier consent, or one left over from another try. Another request that failed, or
  a failed change after it, does not matter. So a first `give` that ends a session left over does step 10 too.
  - It is one call of `sessionStatus`, with the session id from memory, before the summary, also after a stop signal. The
    adapter can repeat its `GET` after a network failure or a 5xx.
  - `active: false` and `consent-expired` give `the new consent is not active; give it again`. Any other error gives
    `check failed: <kind>`, for example `invalid-response` for an answer that cannot be read. Each gives exit code 2.
  - It never changes the stored document: the new consent stays `current`, and the summary shows what is stored.

#### Linking

The accounts of the session are handled in the order delivered and numbered from 1. Names and number ends appear only in
the text of a prompt, never on `out` or `err`.

- An account with the uid of an earlier one in the answer is left out, and counts with the accounts without a uid (T074).
  Otherwise the document could not be saved.
- When the session's end is not after `now`, or no account is in NOK, there are no links (`nothing-to-link`). The numbers of
  accounts left out are reported before this, and before the first question.
- **One question per account in NOK**, as long as a configured account of the bank is left. The prompt shows the account's
  number, name, `…` and number end (`no name` and `no number` when null), and a numbered list of the configured accounts of
  the bank, in config order, that are not linked yet. The answer is trimmed: a number from the list links, `s` skips, and an
  empty answer takes the suggestion when there is one. Any other answer asks again.
- **Suggestion**: the configured account whose link in the earlier `current` has the same `matchKey`. There is none when
  `matchKey` is null, when two delivered accounts have the same one, when two earlier links have it, when that configured
  account is linked already, or when it is no longer configured for the bank. A suggestion is never used without an answer.
- An account in another currency is skipped without a question; only the number of such accounts is reported, and the number
  of accounts without a uid (`accountsWithoutUid`).
- **Overview and confirmation.** The last prompt lists each link and the configured accounts that are not linked. `y` saves,
  `n` starts the questions again, and any other answer asks again.
- **A link that changes** needs more: when an account that was linked before, and is still configured for the bank, is not
  linked now, or is linked to an account with another `matchKey` (both not null), the prompt names it and only the full word
  `yes` saves. An import history continued with another account's data cannot be repaired by the app.
- Zero links, or null from `ask` at any point, gives no links (`not-linked` or `stopped`).

Prompts (T074). The parts of a prompt are lines separated by `\n`; the last one ends with one space and no line break. An
account is shown as `account <number>: <name> …<number end>`, with `no name` for a name that is null and `no number` in place
of `…<number end>`. The number is the account's place in the adapter's `accounts`, so an account that is left out leaves a gap.

| Prompt | Lines | `hidden` |
|---|---|---|
| step 3 of `give` | `paste the address of the page you were sent to (it is not shown): ` | true |
| question | the account; `  <n> <account id>` for each configured account in the list; `a number links, s skips: ` | false |
| overview | for each link the account, then ` -> <account id>`; `not linked: <account ids, separated by ", ">` when there are any; `y saves, n starts again: ` | false |

- After trimming, an answer matches exactly: a number `^[1-9][0-9]*$` within the list, `s`, `y` or `n`, in lower case. An
  empty answer without a suggestion asks again. There is no limit on asking again; null always ends it.
- With zero links the overview is not shown. The number of questions is limited by the size of the answer, which the HTTP
  client limits.

Details of a renewal (T075). They hold for an earlier consent that has expired too; without one there is no suggestion and no
link that changes.

- "Two delivered accounts have the same `matchKey`" is judged after the accounts with a repeated uid are left out, and before
  those in another currency are. So one account that is delivered twice keeps its suggestion, and an account in another
  currency with the same `matchKey` takes it away.
- An account in another currency that has the uid of an earlier one is counted once, as an account without an id.
- With a suggestion, the last line of the question is `a number links, s skips, empty links <account id>: `. The list still
  has every configured account that is left, the suggested one too. Without a suggestion the prompt is as in the table.
- After `n` at the overview the questions start again with the same suggestions.
- **A link that changes** is confirmed in the overview itself, with no extra prompt. After the line `not linked: …` (when
  there is one) comes one line for each such account, in config order: `changed: <account id> is not linked any more`, or
  `changed: <account id> is linked to another account than before`. The last line is then `yes saves, n starts again: `.
- `yes` matches exactly after trimming, in lower case. When a link changes, `y` asks again; when none does, only `y` saves,
  and `yes` asks again.
- When one of the two match keys is null, the app cannot tell whether the account is another one. It asks for no `yes`; the
  overview still shows the link.
- An earlier link of an account that is no longer configured for the bank gives no `changed` line.

The first question of G2 and the overview of G7 (the space at the end of the last line is not shown here):

```text
account 1: SAVINGS …2222
  1 acc-003
  2 acc-004
a number links, s skips, empty links acc-004:
```

```text
account 1: CARD …1111 -> acc-003
not linked: acc-004
changed: acc-004 is not linked any more
yes saves, n starts again:
```

#### Ending sessions

For one bank: each entry of `toEnd`, in order. An entry whose end is not after `now` is dropped without a request. For the
others `revokeSession` is called once. `ok` and `consent-expired` mean that the session has ended, and a change removes the
entry at once. After any other error the entry stays, and the command reports the kind and goes on with the next one. When
the change fails, the entry stays, and the next command tries again, which is harmless.

It runs at the end of every `give` and `revoke`, and for every bank in `status --check`. An entry of `mayBeOpen` cannot be
ended by the app, because its session id is not known; it is only shown.

#### Status

For each bank in config order, on `out`: whether the stored consent is usable and until when; each configured account of
the bank as `linked` or `not linked`; how many sessions still have to be ended; and until when a session may be open that the
app cannot end (the latest instant of `mayBeOpen`). Expired entries are not shown. Usable means that `now` is before
`validUntil`: without `--check` the command cannot know that a bank ended a consent early.

Then each bank id of `consents.bankIds()` that is not a configured bank on this route and whose document is not empty or
cannot be read: the user can only `--forget` it.

With `--check`, each bank whose consent is usable then gets a `sessionStatus` call, and §Ending sessions is done for the
bank. The bank's `credentials_ref` is read just before its first request, so a wrong secret affects only that bank. Checking
never changes `current`. After `stopped()` is true, no further bank is checked.

A document that cannot be read gives its own line, and the other banks are still shown.

#### Revoke

`revoke <bank>`:

1. When the document is empty, the command says that nothing is stored and gives 0.
2. One change sets `current` to null and puts its session in `toEnd`. From then on imports find no consent, also when the
   aggregator cannot be reached. If the change fails, nothing is requested, and the exit code is 2.
3. §Ending sessions, then the lines of §Status for the bank. A session that could not be ended is still in the store, and
   `revoke` can be run again.

`revoke --forget <bank>` accepts the id of a configured bank, and any other id of the form `^[a-z0-9][a-z0-9-]*$` that
`bankIds()` holds. It replaces the document with the empty one, also when it is `stored-invalid`, and says how many sessions
may still be open at the aggregator and until when at the latest. It needs no facts and no `credentials_ref`.

Links are part of the consent. After a revoke the next `give` has no suggestions.

#### Reading for an import

`readBankConsent` reads and checks the document. `consent` is null when `current` is null; otherwise it has the id and
`validUntil`, also when that has passed: ingest decides what an expired consent means. `links` has one entry per account id
that has a link, without the match key; when `consent` is null it is empty. A wrong `bankId` rejects as in the store.

Details (T073):

- `links` follows the order of `accountIds`. An id that is asked for twice gives one link, at its first place. An id without a
  link is left out without an error, and so is a stored link whose account was not asked for. The ids are only compared,
  never checked for their form.
- Every error of `consents.get` gives `storage`. An error has only its `kind`.
- The function calls `get` once and nothing else, so it changes no row. It reads no clock.
- The result is built from `id`, `validUntil`, `accountId` and `uid` only.

#### Output

Every line of `out` and `err` is one of the forms below; `err` lines start with `finance consent: `. `<bank>` and
`<account>` are ids from the config or the store, `<n>` is a decimal integer, and `<time>` is `YYYY-MM-DD HH:MM` in
`sync.timezone`, cut to the minute. `<kind>` is the kind of a typed error, with ` <status>` added for `client-error` and
`server-error`. A message of several lines, as `formatConfigIssues` can give, is one call of `err` per line. Those lines name
the config file, as in the push command; no other line holds a path (T074).

| On `out`, when | Line |
|---|---|
| step 2 of `give`, with an earlier consent that is still usable (T075) | `<bank>: approving can end the consent in use at once; finish the renewal to keep imports going` |
| step 2 of `give` | `open this address in a browser and approve at the bank:`, then the address on its own line |
| usable | `<bank>: usable until <time>` |
| not usable | `<bank>: expired on <time>` |
| no consent | `<bank>: no consent` |
| each configured account | `<bank>: <account> linked` or `<bank>: <account> not linked` |
| `toEnd` is not empty | `<bank>: sessions still to be ended: <n>` |
| `mayBeOpen` is not empty | `<bank>: a session that the app cannot end may be open until <time>` |
| `--check` | `<bank>: checked, active until <time>` or `<bank>: checked, not active` |
| id not configured | `<bank>: stored, but not in the config` |
| no bank on this route | `no bank uses the aggregator` |
| nothing to revoke | `<bank>: nothing is stored` |
| `--forget` | `<bank>: removed from the store`, then, when `<n>` is above 0, `<bank>: sessions that may be open until <time>: <n>` |

| On `err`, when | Rest of the line |
|---|---|
| each request (the adapter's log) | `call <op>, status <n or ->, attempt <n>` |
| steps 1, 5, 6, 9 and 10, and `--check` | `<bank>: start failed: <kind>`, `exchange failed: …`, `ending a session failed: …`, `check failed: …` |
| step 3 | `the pasted text is not usable: <rule>` |
| null from `ask` in step 3, or a stop signal in step 4 | `<bank>: stopped before the exchange` |
| step 5 or 6, a session may exist | `<bank>: a session that the app cannot end may be open until <time>` |
| a change failed | `<bank>: not saved: <conflict, storage or stored-invalid>` |
| accounts left out | `<bank>: <n> accounts in another currency`, `<bank>: <n> accounts without an id` |
| no links | `<bank>: not linked: <nothing-to-link, not-linked or stopped>` |
| the new session is not active (step 10) | `<bank>: the new consent is not active; give it again` |
| step 11 without step 8 | `<bank>: the consent that imports use was not changed` |
| a document that cannot be read | `<bank>: the stored consent cannot be read: <storage or stored-invalid>` |

#### Messages

Refusals of §Start, after `finance consent: `:

| Cause | Message |
|---|---|
| Arguments | `usage: give <bank> \| status [--check] \| revoke [--forget] <bank>` |
| `status` or `revoke`, until they are built (T074) | `this command is not built yet` |
| Not a terminal | `give needs a terminal` |
| Config, secrets | the lines of `formatConfigIssues`; the text of `formatSecretError` |
| Bank | `the bank is not in the config, or does not use the aggregator` |
| Setup | `<bank>: <kind>` for an error of `checkBank` or `consentValidUntil`; `<bank>: no account is configured`; `redirect_url must not have a parameter state, code or error` |
| Facts | `facts: cannot be read`; `fact <id>: <unknown or invalid>` |
| Credentials | `<bank>: the credentials do not have the right form` |
| Store | `store: <kind>`; `<bank>: the stored consent cannot be read: <kind>` |
| Stop, exception | `stopped by a signal`; `unexpected error` |

#### Exit codes

- **0**: what was asked is done. `give`: the consent is saved, every entry of `toEnd` is ended, and step 10 found nothing.
  `revoke`: `toEnd` is empty. `status`: every document could be read and, with `--check`, every check and every ending
  succeeded. What the status says does not change its code: an expired consent also gives 0.
- **1**: refused at §Start. No request was sent and nothing was changed.
- **2**: everything else, for example a consent that was not approved, a stop, or a session that is still to be ended.

`runConsentCommand` never rejects. An exception from `out` or `err` is ignored. An exception before the first request or
change gives 1; a later one gives 2, both with `unexpected error`. When it comes after step 6 of `give`, §Ending sessions
is still tried once.

Details (T074): this holds for an exception from every function of `io` except `out` and `err`. When it comes while the entry
of step 4 is in the store, the entry stays, and the line about a session that may be open is written too. No summary follows
an exception.

Details (T075): a request counts as sent from the moment it is given to `http`. So an exception from `http` during
`POST /auth` gives 2. An exception in step 10 gives 2 too, and the new consent stays in use. An exception from closing the
store is ignored: the exit code tells what was done.

#### Imports and disk

The module imports only the index files of `src/core`, `src/config`, `src/facts`, `src/secret-refs`, `src/store` and
`src/adapters/enable-banking`, no package, and no `node:` built-in except in the entry file `main.ts`. The import
command may import this module's `index.ts` for `readBankConsent` and `aggregatorOptions`; nothing else imports it.

<a id="entry-file"></a>

### Entry file

`main.ts` is the program: `pnpm finance:consent …` runs `node --disable-sigusr1 src/consent-command/main.ts` with the same
arguments. It exports nothing and holds no logic of consents. It follows `src/push-command/SPEC.md` §Entry file for the
check of `--disable-sigusr1`, closed outputs, loading, `repoDir`, the exit code and `unexpected error`, with the prefix
`finance consent: `. What differs:

- **Signals.** The first SIGINT, SIGTERM or SIGHUP makes `stopped()` true and ends an open `ask` with null. Later ones are
  ignored until the command is done, so the ending of sessions always finishes. The time limits of the requests bound it.
- **Terminal** (`terminal.ts`, which exports the function behind `ask` with its streams as arguments). The prompt is written
  to standard output. For a hidden line the terminal is in raw mode: nothing typed is shown, Enter ends the line, Backspace
  removes a character, Ctrl+C counts as a stop signal, and Ctrl+D on an empty line is the end of input. Raw mode also avoids
  the terminal's own limit on the length of a line [L]. A hidden line above 16384 characters is read to its end and given as
  an empty text. The mode is always put back, also after a stop or an error, and what is left in the input is not passed on
  to the shell [U].
- `http` is `createHttpClient(globalThis.fetch)`, `randomBytes` is that of `node:crypto`, and `factsPath` is
  `<repoDir>/data/facts.json`.

`main.ts` may import `node:module`, `node:path` and `node:crypto`; `terminal.ts` no built-in.

#### Check by hand

Done by the user of the app before first use, never by an AI session or a test. It uses the aggregator's test bank with
synthetic data [V] (fact `enable_banking.mock_aspsp`), a test store and a test config. The results go in the task file of
the entry file, as in `src/push-command/SPEC.md` §Check by hand: `ok` or a generic description, never an id, address or key.

| # | Step | Expected |
|---|---|---|
| H1 | `give` for the test bank, with a wrong text pasted first | the wrong text is refused, nothing pasted is visible, then exit 0 |
| H2 | `status --check` | exit 0; `checked, active until …` |
| H3 | `give` again | suggestions if the API has a stable id; exit 0; the new consent is active after the old session was ended |
| H4 | `give`, then Ctrl+C at the first linking question | exit 2; `status` still shows the consent of H3 and nothing to be ended |
| H5 | `revoke`, then `status` | exit 0; `no consent` |
| H6 | After each step: type in the terminal, and look at the shell history | typing is visible again; the history holds no pasted address |

## Acceptance criteria

Tests use temporary directories for the config, the secrets and the store, synthetic facts files, an RSA key made by the
test, a fixed clock, a fake `ask` with prepared answers, and a fake `HttpClient` that plays the aggregator and keeps the set
of its open sessions. The real adapter runs on top of it. No test uses the internet, a real key or the instance config.

T073 needs only a store with a synthetic key in a temporary directory, synthetic facts and a synthetic config: no RSA key,
`ask` or `HttpClient`.

T074's tests can make a save fail without a change to the public API: with `storage` while a second connection of the test
holds the write lock of the store file, and with `revision-conflict` when the injected `now`, which each try reads between its
load and its save, saves through a second open store.

### Every task of this module

- [ ] CC1 `src/consent-command/index.ts` exports exactly `runConsentCommand`, `readBankConsent`, `aggregatorOptions` and the
      types `ConsentCommandIo` and `BankConsent`. The module imports only what §Imports and disk allows, and `package.json`
      has no new dependency. In T073 the exports are exactly `readBankConsent`, `aggregatorOptions` and the type
      `BankConsent`; T074 adds the other two, and its test-writer updates the test.
- [ ] CC21 Every synthetic example below passes as a test in the task that builds it, and every fixture carries
      `"_synthetic": true` where it has a place for it.

### Stored consent, options and reading for an import (T073)

Also CC1 for T073's exports, and CC21 for O1 to O8 and I1 to I10.

- [ ] CC3 `aggregatorOptions` gives the options of the table for a valid facts file. The lifetime is the fact when that is
      below 3600, else 3600. Each case of a wrong form gives `fact-invalid` with the fact's id.
- [ ] CC13 `readBankConsent` gives the consent and links as in §Reading for an import, also for an expired consent; `null` and
      `[]` for revision 0 and after a revoke; `stored-invalid` for each broken rule of "Check on read"; and `storage` for a
      damaged blob. Its result holds no session id and no match key.
- [ ] CC22 For each of its six facts, `aggregatorOptions` gives `fact-unknown` with the fact's id when the value is "unknown"
      and when the facts file does not have the id, and `fact-invalid` when the unit is `days`. With two failing facts, the
      first one in the order of the table is reported. An error has exactly the keys `kind` and `id`, and no part of a value.
- [ ] CC23 `readBankConsent` gives links in the order asked for, one for an id asked for twice, and none for an id without a
      link. It gives `stored-invalid` for each case of "Details of the check" that is not valid, and accepts a `matchKey` of
      null and an instant that occurs twice in `mayBeOpen`. After `close()` it gives `storage`. An error has exactly the key
      `kind`. A wrong `bankId` rejects with `RangeError`. No call changes a row.

### Give a first consent (T074)

Also the rest of CC1, and CC21 for G1, G5, G6 and G8 to G12. The test-writer changes two approved tests: the export test of
CC1 (`src/consent-command/consent-command.exports.test.ts`), and the test of SR1
(`src/secret-refs/secret-refs.boundaries.test.ts`), which lists the files that import `src/secret-refs`. The files that T073
built still do not import it.

- [ ] CC2 Each refusal of §Start gives 1 with its message, sends no request and changes no row: every wrong form of the
      arguments, `give` with `interactive` false, a config that is missing or not valid, a bank that is unknown or on another
      route, an error of `checkBank`, a bank without accounts, a `redirect_url` with a parameter `state`, `code` or `error`, a
      facts file that cannot be read, each fact of `aggregatorOptions` and `psd2.consent.max_days` unknown or with a wrong
      form, `consent_days` above the fact, each missing secret, wrong credentials, a wrong store key, a stored document that
      is not valid, and a stop signal that has come by step 8. With two causes, the first one in the order of §Start is
      reported. No message holds a marker from the arguments, the facts or the secrets.
- [ ] CC4 A first `give` behaves as in G1: the bodies of `POST /auth` and `POST /sessions` are those of the adapter SPEC, with
      the end from `consent_days`, and the stored document is as shown. Each `state` is the base64url text of its 32 random
      bytes, 43 characters long, and each id is the hex text of its 16. Two runs on two empty stores with different random
      bytes use different `state` values and ids.
- [ ] CC5 Each rule of step 3 is checked with a wrong text, and the next paste is asked for with `hidden: true`. After the
      third unusable text no `POST /sessions` is sent. `not-approved` ends the attempt at once. A redirect URL that itself
      has a query string works. An address from the aggregator that breaks step 2 is not printed, and the exit code is 2. An
      error of `POST /auth` gives `start failed` with its kind and exit code 2.
- [ ] CC6 Linking follows §Linking: skipping, several accounts, another currency, an account without a name or number, no
      question when every configured account is linked, an answer that is not in the list, `n` at the overview, zero links, an
      account with the uid of an earlier one, a session without an account in NOK, and a session whose end has passed. The
      prompts have the lines of the table in §Linking. Names and number ends occur only in prompts.
- [ ] CC9 For each error of the exchange, `mayBeOpen` is as in step 5: empty after a 400, 429 and a session error code, and
      kept after a 500, a time-out, a body that is not JSON and an answer without a session id. A kept entry is no longer
      shown and is dropped by the next change once its time has passed.
- [ ] CC10 A failed save in step 6 leads to `DELETE /sessions/{id}` at once (G5), and so does a failed save in step 8, null
      from `ask` at each question, and a stop signal at any point from the start of the exchange to the last answer of the
      linking. In each case the earlier consent is unchanged and the exit code is 2. A stop signal after the paste and before
      the exchange sends no `POST /sessions`, gives 2 and leaves `mayBeOpen` empty.
- [ ] CC14 With distinctive markers in the session ids, code, state, uids, match keys, names, number ends, credentials, secrets
      and paths, no line of `out` or `err` holds a marker (the bank's address aside), every line matches a form of §Output
      or §Messages, and no file in the store directory holds a marker as UTF-8. The only path in a line is that of the config
      file, in the lines of `formatConfigIssues`.
- [ ] CC24 (amended by T075) What is not built yet is refused. Each valid form of `status` and `revoke` gives 1 with
      `this command is not built yet`, also without a config. `give` for a bank whose `current` is not null, usable or
      expired, is not refused. With `current` null and entries in `toEnd` and `mayBeOpen`, `give` goes on.
- [ ] CC25 A change drops the expired entries, and after a `revision-conflict` it is made again on the newest document. After
      the third one it gives `not saved: conflict`. When, during the linking, another process has saved a `current` or has
      removed the new session from `toEnd`, step 8 gives `not saved: conflict`, the document keeps the other `current` or
      null, the new session is ended when it is still in `toEnd`, and the exit code is 2. A new session with an id that the
      document already holds gives `not saved: stored-invalid`, a `DELETE` for it at once, and exit code 2.
- [ ] CC26 `runConsentCommand` never rejects. An exception from `out` or `err` changes neither the exit code nor the stored
      document. An exception from `randomBytes` for `state`, or bytes of another length, gives 1. An exception from `http`
      during the exchange gives 2, keeps the entry in `mayBeOpen` and says that a session may be open. An exception from `ask`
      during the linking gives 2 and ends the new session. The last three write `unexpected error`.

### Renew a consent (T075)

Also CC24 as amended, and CC21 for G2, G3, G4, G7 and G13 to G15. The approved tests that change, because T074 refused a
renewal and left out step 10:

- `give.refusals.test.ts`: the refusal of a stored consent goes, also in the list of causes; the test that `give` goes on ends
  with a `GET` for the new session.
- `give.sessions.test.ts`: the test that ends three sessions left over ends with that `GET` too.
- `give.output.test.ts`: it covers the new lines, and its runs reach them.
- `give.properties.test.ts`: a stored `current` no longer means "nothing changes", and the generator covers renewals.
- `tests/helpers/consent-give.ts`: the fake aggregator answers `GET /sessions/{id}`; the lists of forms get the new lines and
  the log line of `session-status`, and lose the refusal; the prompts can have the new last lines.

- [ ] CC7 A renewal behaves as in G2: the suggestion follows `matchKey`, also when the accounts come in another order. There
      is no suggestion in each case that §Linking names, and an empty answer then asks again. The last line of a question
      names the suggestion, also after `n` at the overview. Until step 8 `readBankConsent` gives the earlier consent, and
      after it the new id, the new uids and the same account ids.
- [ ] CC8 A renewal that drops a link, or links an account to one with another `matchKey`, is saved only after `yes`; `y`
      asks again. The overview then has the `changed:` lines of §Linking in config order. When no link changes, `y` saves and
      `yes` asks again. An earlier link of an account that is no longer configured for the bank needs no extra confirmation,
      and neither does a link where one of the two match keys is null.
- [ ] CC11 When ending the old session fails, the new consent is in use, the old session is in `toEnd`, and the exit code is 2.
      The next `give` tries again (G4). A session error code counts as ended, and an entry whose end has passed is dropped
      without a request. Step 10 is done only after an old session was ended with a request, also one left over before a
      first consent. An inactive new session is reported with exit code 2, and so is an error of the check, with its kind;
      the stored document stays as step 9 left it.
- [ ] CC12 With two `give` runs for one bank at the same time through two open stores, exactly one becomes `current`, the
      other gives `conflict`, and no session but the current one is open at the aggregator afterwards. A `give` whose new
      session another command has ended and removed from `toEnd` during the linking gives `conflict` too. The tests let the
      runs take turns at questions, for a first consent and for a renewal.
- [ ] CC27 A renewal of a consent that is still usable writes the line of "Telling the user" exactly once, directly before
      `open this address …`. A first `give`, one for a consent whose `validUntil` is equal to or before `now`, and one whose
      `POST /auth` fails or gives an address that is not printed, do not write it.
- [ ] CC28 When the save and the `DELETE` of step 6 both fail, `ending a session failed: <kind>` is written, the entry of
      step 4 stays, and the exit code is 2. An exception from `http` during `POST /auth` gives 2 with `unexpected error` and
      changes no row. An account in another currency with the uid of an earlier one gives `1 accounts without an id` and no
      line about another currency.

### Status, revoke and entry file (follow-up task)

Also CC21 for S1 to S4 and R1 to R3.

- [ ] CC15 `status` prints the lines of §Status for each case in S1 to S4, sends no request, reads no `credentials_ref` and
      changes no byte of the store file. Without a bank on this route it prints `no bank uses the aggregator` and gives 0.
- [ ] CC16 `status --check` asks once per usable consent, prints active or not active, and ends what is in `toEnd`. A bank with
      wrong credentials or a failing request gives `check failed` and exit code 2, and the next bank is still checked.
      `current` never changes.
- [ ] CC17 `revoke` behaves as in R1 to R3. When the aggregator cannot be reached, `readBankConsent` gives null at once, the
      session stays in `toEnd`, and a second `revoke` ends it and gives 0.
- [ ] CC18 `revoke --forget` empties the document without a request, also for an invalid document, for a bank that is no
      longer in the config, and when the facts and `credentials_ref` are missing. An id that is neither configured nor stored
      gives 1. A `give` that was started before the forget cannot save its consent afterwards when there was one before.
- [ ] CC19 `main.ts` refuses to start without `--disable-sigusr1`; `package.json` has the script `finance:consent` with exactly
      `node --disable-sigusr1 src/consent-command/main.ts`. Started as a child process with pipes, `status` works from
      another working directory, `give` gives 1 with `give needs a terminal`, and a closed stdout does not change the exit
      code.
- [ ] CC20 `terminal.ts` with fake streams: a hidden line is returned and none of its characters is written; Enter, Backspace,
      Ctrl+C, Ctrl+D, the end of the stream, a stop during the question and a line above the limit behave as in §Entry file.
      After each of them, and after a stream error, raw mode is off.

## Invariants

### Stored consent, options and reading (T073)

Property tests over generated documents saved through the store, generated lists of account ids and generated fact texts:

- For every valid document, `consent` is null exactly when `current` is null. Otherwise it has the `id` and the instant of
  `current`, and `links` are exactly the stored links of the ids asked for, each once, in the order of their first place.
- For every JSON value saved as a document, `readBankConsent` resolves with a value or `stored-invalid`; it never rejects.
- The stored revision and document are the same before and after every call.
- For every text in the six facts, `aggregatorOptions` gives options that have the forms of the table, or an error with the
  id of one of the six. It never throws, and `jwtLifetimeSeconds` is an integer from 1 to 3600.

### The command (the tasks that build it)

T074 tests these with sequences of `give` for a bank that starts without a consent. T075 adds renewals to the sequences, also of
an expired consent, and sessions whose end has passed when the linking starts. The tasks after it add their commands.

Property tests over generated sequences of commands with generated `ask` answers and account lists, where any one request,
save or question fails or is stopped, or the process ends right after any one request or save:

- **No unknown session**: every session that is open at the fake aggregator and that this app opened is in the document as
  `current` or in `toEnd`, or its end is not after the latest entry of `mayBeOpen`. The only exception is a bank after
  `--forget`.
- After a command that ended by itself without a failed request or save, only the session of `current` is open.
- `readBankConsent` never gives a session that is in `toEnd`, and never two links with the same account id or uid.
- `current` changes only in step 8 of `give`, in step 2 of `revoke` and by `--forget`. Its id never occurs twice.
- `runConsentCommand` resolves with 0, 1 or 2. Exit code 1 means no request and no change.
- `POST /sessions` is sent only after `mayBeOpen` was saved, and at most once per command.
- No output line holds a session id, code, state, uid, match key, name, number end or secret.

## Synthetic examples

### `aggregatorOptions` (T073)

Setup: a synthetic facts file, every fact with the unit `text`:
`base_url` `https://aggregator.example (https://old.example is deprecated)`, `jwt_issuer` `issuer.example`,
`jwt_audience` `audience.example`, `jwt_max_lifetime_seconds` `7200`, `rate_limited_codes` `LIMIT_A`,
`consent_expired_codes` `GONE_A GONE_B`. The config has `max_retries` 2, `retry_backoff_ms` 1000, `max_pages` 50 and `request_timeout_ms` 10000. Ids are shown without `enable_banking.api.`; errors have the full id.

| # | Change to the setup | Result |
|---|---|---|
| O1 | none | `baseUrl` `"https://aggregator.example"`, `jwtIssuer` `"issuer.example"`, `jwtAudience` `"audience.example"`, `jwtLifetimeSeconds` 3600, `rateLimitedCodes` `["LIMIT_A"]`, `consentExpiredCodes` `["GONE_A", "GONE_B"]`, `maxRetries` 2, `retryBackoffMs` 1000, `maxPages` 50, `requestTimeoutMs` 10000 |
| O2 | `jwt_max_lifetime_seconds` is `600` | as O1 with `jwtLifetimeSeconds` 600 |
| O3 | `rate_limited_codes` is `unknown` | `fact-unknown`, `rate_limited_codes` |
| O4 | the file has no `jwt_audience` | `fact-unknown`, `jwt_audience` |
| O5 | `base_url` is `https://aggregator.example/` | `fact-invalid`, `base_url` |
| O6 | `consent_expired_codes` is `GONE_A GONE_A` | `fact-invalid`, `consent_expired_codes` |
| O7 | `jwt_max_lifetime_seconds` is `0`, or `7200` with the unit `days` | `fact-invalid`, `jwt_max_lifetime_seconds` |
| O8 | `base_url` is `http://aggregator.example` and `jwt_issuer` is `unknown` | `fact-invalid`, `base_url` |

### `readBankConsent` (T073)

Setup: `D` is a document with `toEnd` `[]`, `mayBeOpen` `[]` and this `current`: `id` `0123456789abcdef0123456789abcdef`,
`sessionId` `S-1`, `validUntil` `2026-05-30T10:00:00.000Z`, and the links acc-003 → u1 (match key `m1`) and acc-004 → u2
(match key null), in that order. Each row starts with an empty store and calls the function for `bank-b`; `C` is the
consent with the `id` of `D` and the `Date` of its `validUntil`.

| # | Saved for `bank-b` | `accountIds` | Result |
|---|---|---|---|
| I1 | nothing | `["acc-003"]` | `consent` null, `links` `[]` |
| I2 | `D` | `["acc-004", "acc-003"]` | `C`; acc-004 → u2, acc-003 → u1 |
| I3 | `D` | `["acc-004", "acc-009", "acc-004"]` | `C`; acc-004 → u2 |
| I4 | `D` | `[]` | `C`; `links` `[]` |
| I5 | `D` with `current` null and `S-1` with its `validUntil` in `toEnd` | `["acc-003"]` | `consent` null, `links` `[]` |
| I6 | `D` with `validUntil` `2020-01-01T00:00:00.000Z` | `["acc-003"]` | the consent with that date; acc-003 → u1 |
| I7 | `D` with `validUntil` `2026-05-30T10:00:00Z` | `["acc-003"]` | `stored-invalid` |
| I8 | `D` with `S-1` also in `toEnd` | `["acc-003"]` | `stored-invalid` |
| I9 | `null` (revision 1) | `["acc-003"]` | `stored-invalid` |
| I10 | `D`; the call is for `Bank-B` | `["acc-003"]` | rejects with `RangeError` |

### The command

Setup: the config has `bank-b` (route `enable-banking`, `consent_days` 90, time zone `Europe/Oslo`) with the accounts
`acc-003` and `acc-004`, and `redirect_url` `https://app.example/consent/callback`. `now` is `2026-03-01T10:00:00Z`, so the end
is `2026-05-30T10:00:00Z`, shown as `2026-05-30 12:00`. Session 1 (`S-1`) has the accounts u1 (name `CARD`, number end
`1111`, match key `m1`) and u2 (`SAVINGS`, `2222`, `m2`); session 2 (`S-2`) has the same accounts with uids u3 (`m2`) and u4
(`m1`), in that order. `good` is a paste with the right `state` and a code. Lines of the adapter's log are left out. Session 3
(`S-3`) has the same accounts with uids u6 (`m1`) and u7 (`m2`), in that order. Another day means the same time on that day. A
session ends when it was asked to. "Empty" is an empty answer. `GET` gives the status `AUTHORIZED` unless a row says otherwise.

| # | Situation | Answers | Requests | Result |
|---|---|---|---|---|
| G1 first consent | `give bank-b`, empty store | `good`, `1`, `1`, `y` | `POST /auth`, `POST /sessions` | exit 0; `bank-b: usable until 2026-05-30 12:00`, both accounts `linked`; `current` is `S-1` with acc-003 → u1 and acc-004 → u2; `toEnd` and `mayBeOpen` are empty |
| G2 renewal | after G1, on 2026-05-20 | `good`, empty, empty, `y` | `POST /auth`, `POST /sessions`, `DELETE` S-1, `GET` S-2 | exit 0; first `bank-b: approving can end the consent in use at once; finish the renewal to keep imports going`; `usable until 2026-08-18 12:00`; acc-004 → u3 and acc-003 → u4; a new consent id; `toEnd` is empty |
| G3 stop while linking | after G1 | `good`, null | `POST /auth`, `POST /sessions`, `DELETE` S-2 | exit 2; `not linked: stopped`; `current` is still `S-1` |
| G4 old session not ended | as G2, `DELETE` S-1 gives 500; then a third `give` on 2026-05-21, which opens `S-3` | each time as G2 | as G2 without `GET`; then `POST /auth`, `POST /sessions`, `DELETE` S-1, `DELETE` S-2, `GET` S-3 | exit 2 with `sessions still to be ended: 1`, and `current` is `S-2`; after the third `give` exit 0, `current` is `S-3` and `toEnd` is empty |
| G5 save fails | as G1; the save of step 6 gives `storage` | `good` | `POST /auth`, `POST /sessions`, `DELETE` S-1 | exit 2; `not saved: storage`; when only that save fails, `toEnd` and `mayBeOpen` are empty afterwards |
| G6 time-out | as G1; `POST /sessions` gives a time-out | `good` | `POST /auth`, `POST /sessions` | exit 2; `a session that the app cannot end may be open until 2026-05-30 12:00` |
| G7 dropped link | after G1, session 2 has only u4 | `good`, empty, `y`, `yes` | as G2 | asked again after `y`; exit 0; `acc-004 not linked` |
| G8 not approved | the pasted address has the right `state` and `error=x` | that address | `POST /auth` | exit 2; nothing stored |
| G9 left over | as G8; the store has `current` null, `toEnd` with `S-0` until `2026-04-01T00:00:00.000Z`, and `mayBeOpen` with `2026-02-01T00:00:00.000Z` | as G8 | `POST /auth`, `DELETE` S-0 | exit 2; `toEnd` and `mayBeOpen` are empty |
| G10 unusable texts | `give bank-b`, empty store | `x`; the redirect address with `?state=other&code=c`; the redirect address with the right `state` and no `code` | `POST /auth` | exit 2; `the pasted text is not usable:` with `wrong-address`, `other-attempt` and `no-code`; nothing stored |
| G11 all skipped | as G1 | `good`, `s`, `s` | `POST /auth`, `POST /sessions`, `DELETE` S-1 | exit 2; `not linked: not-linked`; `current` is null, `toEnd` and `mayBeOpen` are empty |
| G12 accounts left out | as G1; the answer has u1, u5 (in EUR), u1 again and u2 | `good`, `1`, `1`, `y` | as G1 | exit 0; `1 accounts in another currency`, `1 accounts without an id`; the questions are for accounts 1 and 4; the links are those of G1 |
| G13 swapped links | as G2 | `good`, `1`, empty, `1`, `y`, `yes` | as G2 | the second question has no suggestion and is asked again after the empty answer; the overview has a `changed: … is linked to another account than before` line for acc-003 and acc-004, and is asked again after `y`; exit 0; acc-003 → u3 and acc-004 → u4 |
| G14 expired consent | `give` on 2026-06-01, after G1; session 2 | as G2 | `POST /auth`, `POST /sessions` | exit 0; no line about the consent in use; `usable until 2026-08-30 12:00`; the links are those of G2; `toEnd` is empty |
| G15 new session not active | as G2; `GET` S-2 gives `REVOKED` | as G2 | as G2 | exit 2; `the new consent is not active; give it again`; `current` is `S-2` and `toEnd` is empty |
| S1 no consent | `status`, empty store | none | none | exit 0; `bank-b: no consent`, both accounts `not linked` |
| S2 usable, expired | `status` after G1, on 2026-03-02 and on 2026-06-01 | none | none | exit 0; `usable until …`; `expired on …` |
| S3 not in the config | `status`; the store holds a consent for `bank-x` | none | none | exit 0; `bank-x: stored, but not in the config` |
| S4 check | `status --check` after G1; `GET` S-1 gives `REVOKED` | none | `GET` S-1 | exit 0; `bank-b: checked, not active` |
| R1 revoke | `revoke bank-b` after G1 | none | `DELETE` S-1 | exit 0; `bank-b: no consent` |
| R2 not reached | as R1, network failure | none | `DELETE` S-1 | exit 2; `no consent`, `sessions still to be ended: 1` |
| R3 forget | after R2, `revoke --forget bank-b` | none | none | exit 0; `removed from the store`, `sessions that may be open until 2026-05-30 12:00: 1` |

## Config options

No new option. The command reads `banks[]` (`id`, `adapter`, `profile`, `credentials_ref`, `aspsp`), `profiles.<id>`,
`accounts[]` (`id`, `bank`), `adapters.enable_banking`, `sync.timezone`, `store.path_ref` and `store.key_ref`.

| Existing option | Use here | Synthetic example |
|---|---|---|
| `banks[].credentials_ref` | one text file: the application id on the first line, then the private key as PEM (`src/adapters/enable-banking/SPEC.md` §Signer and HTTP client) | `"secret:enable-banking-app"` |
| `profiles.<id>.consent_days` | the length asked for; a bank can allow fewer days than the PSD2 maximum | `90` |
| `adapters.enable_banking.redirect_url` | the page the bank sends the user back to. It need not exist: only its address is used. A page of a server that logs requests would log the one-time code, so an address without such a server is better | `"https://app.example/consent/callback"` |

Technical constants of the module, not config: `JWT_LIFETIME_SECONDS` (3600), 3 pastes, 3 tries for a change, 4096 characters
for the bank's address, 8192 for a pasted one and 16384 for a hidden line. For `openStore`, as in the push command (T074): a
key of 32 bytes, a wait of 1000 ms for a locked file, and 262144 bytes for a scenario document, which this command never uses.

## Out of scope

Follow-up tasks, each tested and merged on its own, in this order:
- T071: Store: consents table (`src/store/SPEC.md` §Consents, CO1 to CO7).
- T072: Enable Banking adapter: account details, signer and HTTP client (A42 to A46). The fact it needs,
  `enable_banking.api.session_account_fields`, is [V] (checked 2026-12-24).
- T073: Consent command: stored consent, aggregator options and reading for an import (CC3, CC13, CC22, CC23, CC1 for its own
  exports, CC21 for O1 to O8 and I1 to I10). The rule "Change" of §Stored document is not part of it.
- T074: Consent command: give a first consent (CC2, CC4 to CC6, CC9, CC10, CC14, CC24 to CC26, the rest of CC1, CC21 for G1,
  G5, G6 and G8 to G12). Not part of it: suggestions, the extra confirmation of a link that changes, and step 10 of `give`.
- T075: Consent command: renew a consent (CC7, CC8, CC11, CC12, CC27, CC28, CC21 for G2, G3, G4, G7 and G13 to G15). It removes
  the refusal of a bank that has a consent, with that part of CC24, and builds step 10, also after a session left over from an
  earlier try. Not part of it: another order of a renewal, for a bank where ending the old session also ends the new one [?].
- Follow-up task: Consent command: status, revoke and entry file (CC15 to CC20, CC21 for S1 to S4 and R1 to R3), with the
  check by hand. It removes `this command is not built yet`, with that part of CC24.

Not planned here:
- The import command, and reading stored records in the push command.
- Alerts for an expiring consent (they can use `readBankConsent`), and the balance check.
- A local listener or web page that receives the redirect; opening a browser; consents for the SB1 adapter.
- Reading a bank's maximum consent length from the aggregator, and listing banks.
- Changing links without a new consent. The user gives the consent again.
- Showing in `status` that an import run found an expired consent (ingest's stored state); `--check` covers it.
- Ending a session whose id is not known, and moving a consent from one bank id to another.

## Open questions

- Settled in T072: there is an id that stays the same across sessions [V] (fact `enable_banking.api.session_account_fields`,
  checked 2026-12-24). Which fields give the name, the number end and the match key is in
  `src/adapters/enable-banking/SPEC.md` §Consent. An answer without the id gives no suggestion for that account.
- The names of the redirect parameters are [V] (fact `enable_banking.api.redirect_parameters`, checked 2026-12-24). Whether
  `state` is there after a refusal is unknown [?] (same fact). If it is not, a refusal shows as `other-attempt`.
- Whether ending an old session can end the new one is unknown [?] (fact `enable_banking.api.session_end_effect`). Step 10
  finds that case; if it happens, the order of a renewal has to change (ADR 0020). A new approval ends the earlier session by itself at banks that allow only one [V] (same fact, checked
  2026-12-24); which banks is not stated. There, imports get `consent-expired` until step 8 has succeeded [L]. The user is told
  before the approval (T075, "Telling the user").
- A new session with the id of the consent in use would be ended by step 6, as in CC25, and the consent with it. The
  aggregator gives each session its own id [L], so there is no separate rule.
- Which error a session gives that has already ended or does not exist [?] (same fact). An error that is not in
  `consentExpiredCodes` leaves the session in `toEnd` until its end date or `--forget`.
- Settled: the five facts that repeat a value in a form that code can read are [V] (checked 2026-12-24): `jwt_issuer`,
  `jwt_audience`, `jwt_max_lifetime_seconds`, `rate_limited_codes` and `consent_expired_codes` (all under
  `enable_banking.api`). All six facts of `aggregatorOptions` have the form of its table (T073).
- Whether the aggregator ever makes a session after a 4xx answer to the exchange [L: it does not], and whether a session can
  last longer than the end that was asked for [L: it cannot].
- Whether the code can hold a raw `+` [U]. `URLSearchParams` reads it as a space. The exchange would then fail, and the user
  gives the consent again.
- Whether an approval that is never exchanged leaves something open at the bank [?]. The app knows no id for it.
- The bank's address stays in the terminal's scrollback. It is of no use after the approval [L].
- Whether a paste can leave characters for the shell, for example a second line [U]. H6 looks at it.
- Two commands for one bank at the same time: one can end the other's session at the same moment as the other makes it
  `current` [L]. Imports then get `consent-expired`, `status --check` shows it, and the user gives the consent again. This is
  accepted, because one person uses the command by hand.
- While an import run is active, a revoke or renewal can end the session it uses. The run then gets `consent-expired`, which
  it handles [L].
