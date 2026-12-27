# Consent command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

A terminal command with which the user of the app gives, renews, checks and revokes a bank consent at the aggregator, and
links the accounts of the consent to configured accounts. It is a composition root, like `src/push-command`. The sessions,
consent ids and links are stored encrypted (`src/store/SPEC.md` §Consents), and the module gives the import command each
bank's consent and links in the form that `src/ingest/SPEC.md` §Schedule takes.

T070 specifies everything; the code follows in seven tasks, each tested and merged on its own (§Out of scope). It covers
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
- No command but `give` needs a terminal, and none but `give` asks a question (T077). `revoke` and `revoke --forget` start at
  once: the bank id must be typed out, and nothing of the import history is lost.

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
- **Empty** (T077) means that `current` is null and that `toEnd` and `mayBeOpen` have no entry. A document with an entry that
  has expired is not empty: the entry is there until the next change drops it.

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

Details (T077), the steps that each command has:

| Command | Steps | What differs |
|---|---|---|
| `give` | 1 to 8 | as above |
| `status` | 1, 2, 5, 6, 8 | step 5 reads only `store.path_ref` and `store.key_ref` |
| `status --check` | 1, 2, 4, 5, 6, 8 | as `status`; step 4 is `loadFacts` and `aggregatorOptions`, and is left out when no bank uses this route, because `adapters.enable_banking` can then be missing |
| `revoke` | 1 to 8 | step 3 is only its first sentence; step 4 is `loadFacts` and `aggregatorOptions` |
| `revoke --forget` | 1, 2, 3, 5, 6, 7, 8 | step 3 refuses an id that is not a bank on this route only when it does not have the form of an id; step 5 as for `status`; step 7 as below |

- **Step 7 of `revoke --forget`.** For an id that is not a bank on this route, `bankIds()` is read first. When it fails, the
  refusal is `store: <kind>`; when it does not hold the id, the refusal is the one of step 3. The document is then loaded. A
  `stored-invalid` one is not refused. One that gives `storage` is, because the store gives no revision for it, so it cannot be
  replaced (a known limit, §Out of scope).
- `status` and `status --check` load the documents after the start, one bank at a time (§Status). So a document that cannot be
  read never refuses them.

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

Details (T077): when `revoke` has run between the start and the last answer of a renewal, `current` is null in step 8, which is
another `current.id` than the one read at the start. So the result is `conflict`, also when the new session is still in `toEnd`.
Step 9 then ends the new session, and step 10 is not done. The last line on stderr keeps its text: this run changed nothing.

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
  linked now, or is linked to another account as far as the match keys tell ("Details of a changed link"), the prompt names it
  and only the full word `yes` saves. An import history continued with another account's data cannot be repaired by the app.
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
- When one of the two match keys is null, the app cannot tell from these two whether the account is another one. Unless the
  other keys tell (rules 2 and 3 below), it asks for no `yes`; the overview still shows the link.
- An earlier link of an account that is no longer configured for the bank gives no `changed` line.

**Details of a changed link** (T077). They replace "both match keys are not null and differ" of T075. A configured account that
had a link in the earlier consent and has one now is linked to another account than before when one of these holds:

1. Both match keys are not null, and they differ.
2. It has no match key now, and its earlier match key is that of another account in the answer. It does not matter whether that
   account is linked, was skipped, was not asked about or is in another currency. Accounts with a repeated uid do not count.
3. It had no match key, and the one it has now was that of another configured account in the earlier consent. An account that is
   no longer configured for the bank does not count.

- Each such account has the line `changed: <account id> is linked to another account than before`. So a key that moves from one
  configured account to another can give two lines, by rules 2 and 3 (G16).
- An account without an earlier link has no `changed:` line, also when a known key moves to it. The account that had the key has
  one then, by rule 1 or 2 or because it is not linked any more.
- When two accounts have the same match key, in the answer or in the earlier consent, the rules hold as written. The app can
  then ask for a `yes` that was not needed.
- In every other case with a null key the app cannot tell, and `y` saves.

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

With `--check`, §Ending sessions is done for each bank, and then each bank whose consent is usable gets a `sessionStatus` call.
The bank's `credentials_ref` is read just before its first request, so a wrong secret affects only that bank. Checking
never changes `current`. After `stopped()` is true, no further bank is checked.

A document that cannot be read gives its own line, and the other banks are still shown.

Details (T077):

- **Without a bank on this route**, `no bank uses the aggregator` comes first and the stored ids after it. `status --check` then
  does the same as `status`.
- **A document that cannot be read** gives its line on `err` and exit code 2. A bank on this route then has no line on `out`.
  Another id also has `<bank>: stored, but not in the config` on `out`, because `--forget` is what the user can do about it.
- A bank in the config on another route counts as an id that is not configured. When `bankIds()` fails, `store: <kind>` follows
  the lines of the configured banks, and the exit code is 2.

**`status --check`**, for each bank on this route, in config order. The ids that are not configured follow after the last bank.

1. Load the document. When it cannot be read, its line is written and the next bank follows.
2. The bank **needs a request** when its consent is usable, or when `toEnd` has an entry whose end is after `now`.
3. `stopped()` is read once per bank, before its first request or change. When it is true, steps 4 to 6 are left out for this
   bank and all later ones. For the first of them that needs a request, `stopped by a signal` is written, and the exit code is 2.
4. When the bank needs a request, its `credentials_ref` is read as text and given to `createSigner`; else it is not read. When
   that fails, `check failed: <kind>` is written once, with the kind of the secret's error or `invalid-credentials`, and steps 5
   and 6 are left out.
5. §Ending sessions, also when `current` is null or has expired, and when only expired entries are left.
6. The document is loaded again. When its consent is usable and step 4 gave a signer, `sessionStatus` is called for its session.
   The ending comes first for the same reason as in step 10 of `give`: the check then finds a consent that the ending has
   ended too [?] (fact `enable_banking.api.session_end_effect`).
7. The lines of §Status, from the document that was loaded last. After them comes the `checked` line, when step 6 gave one.

- `active: true` gives `checked, active until <time>`, with the end from the aggregator's answer. The stored end does not change,
  also when the two differ. `active: false` and `consent-expired` give `checked, not active`; that alone gives exit code 0. Any
  other error gives `check failed: <kind>` and exit code 2.
- A document that cannot be read in step 6 gives its line, once per bank, and no lines on `out`.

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

Details of `revoke` (T077):

- "Empty" in step 1 is judged on the document of step 7 of §Start. `nothing is stored` is then the only line on `out`, and no row
  changes.
- Step 2 is done for every other document, also when `current` is already null, and always on the newest one. So a consent that
  another command saves in between does not stay in use. The session of `current` goes to the end of `toEnd`, also when it has
  expired; §Ending sessions then drops that one without a request.
- When the change of step 2 fails, only §Ending sessions is left out. The lines of §Status follow, so the user sees that the
  consent is still in use.
- With only entries of `mayBeOpen` left, the exit code is 0: the app cannot end those sessions, and their line is shown.
- `stopped()` is not read after §Start: what has begun is finished.
- A document that cannot be read after step 2 is reported once per run, as in `give`, and gives exit code 2.

Details of `revoke --forget` (T077):

- An empty document gives `nothing is stored`, no change and exit code 0, also for an id that is not configured.
- Else the newest document is replaced by the empty one, valid or not. Each try does, in this order: load, read `now()`, save.
  The number of tries and the errors are those of "Change", except that `stored-invalid` is no error. A failure gives
  `not saved: <kind>` and exit code 2, with no line on `out`. The row stays, and its revision rises by 1.
- The count is taken from the document that was replaced: the sessions of `current` and `toEnd` and the entries of `mayBeOpen`
  whose end is after `now`. `<time>` is the latest of those ends.
- When the document that was replaced was `stored-invalid`, the count is not known. After the save,
  `the stored consent cannot be read: stored-invalid` is written on `err`, then `removed from the store` on `out`, and the exit
  code is 0.
- No lines of §Status follow.
- A `give` that runs at the same time gets `conflict` in step 8 when there was a consent at its start, or when its new session was
  in the document that was replaced. In the second case the app no longer knows that session, so nothing ends it; it is in the
  count.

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
| steps 1, 5, 6, 9 and 10, `--check` and `revoke` | `<bank>: start failed: <kind>`, `exchange failed: …`, `ending a session failed: …`, `check failed: …` |
| a stop signal in `--check`; `bankIds()` failed in `status` (T077) | `stopped by a signal`; `store: <kind>` |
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

Details (T077):

- `status --check` and `revoke` give 0 only when no `ending a session failed`, `check failed`, `not saved`, `cannot be read`,
  `store:` or `stopped by a signal` line was written, and no `sessions still to be ended` line. Plain `status` gives 0 also with
  that last line.
- In the new commands "a later one gives 2" counts from the first request given to `http` or the first change that was saved. After
  an exception in `status --check` no further bank is checked or shown. In `revoke` the ending is not tried again: the session is
  in the store, and the next command for the bank tries. No lines of §Status follow an exception.

#### Imports and disk

The module imports only the index files of `src/core`, `src/config`, `src/facts`, `src/secret-refs`, `src/store` and
`src/adapters/enable-banking`, no package, and no `node:` built-in except in the entry file `main.ts`. The import
command (`src/import-command`) may import this module's `index.ts` for `readBankConsent` and `aggregatorOptions`. The
alert command (`src/alert-command`, not built yet; `src/alerts/SPEC.md` §What runs the alerts) may import it for
`readBankConsent` only. Nothing else imports it.

The entry file `main.ts` (T078) imports only this module's `index.ts` and `terminal.ts`, the index file of
`src/adapters/enable-banking`, `node:module`, `node:path` and `node:crypto`. It is the only file of the module that uses the
global `process`, `import.meta`, the global `fetch` and the real clock. `terminal.ts` gets its streams as arguments and imports
only the module's own files. It is the only other file with a timer.

<a id="entry-file"></a>

### Entry file

`main.ts` is the program: `pnpm finance:consent …` runs `node --disable-sigusr1 src/consent-command/main.ts` with the same
arguments. It exports nothing, no other file imports it, and it holds no logic of consents. It takes the six steps of
`src/import-command/SPEC.md` §Entry file (T081), with the prefix `finance consent: `:

1. **Check the start**: without `--disable-sigusr1` in `process.execArgv` it writes `start Node.js with --disable-sigusr1` and
   gives 1, before it reads or loads anything else (ADR 0017). Then, when `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` is set,
   whatever its value, it writes `unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG` and gives 1, before it reads anything but
   these two variables or loads another file of the app (T082).
2. **Output**: an error of stdout or stderr is ignored.
3. **Signals**: see below.
4. **Load** the files of the app, relative `.js` retried as `.ts`. A failure gives `unexpected error` and 1, without a path.
5. **Run** `runConsentCommand` with the fields below.
6. **End** with its result as the exit code: first wait until both outputs have taken everything, then `process.exit`. The
   input and a request that ran into its time limit then cannot keep the process alive.

What differs:

- **Signals.** The first SIGINT, SIGTERM or SIGHUP makes `stopped()` true for good and ends an open `ask` with null. Later ones
  are ignored until the command is done, so the ending of sessions always finishes. The time limits of the requests bound it.
  `main.ts` has one `AbortController` for this: the handlers and `interrupt` of the terminal call its `abort`, and `stopped()`
  reads its signal. So a signal that comes while the files are loaded counts too.
- **Files loaded** in step 4: this module's `index.ts` and `terminal.ts`, and the index file of the adapter.
- **Fields.** `args`, `env`, `repoDir`, `factsPath`, `out`, `err`, `now`, `sleep` and `http` are those of the import command.

  | Field | Value |
  |---|---|
  | `interactive` | `isTTY` is true for both `process.stdin` and `process.stdout`, read in step 5 |
  | `ask` | `createAsk` with `process.stdin`, `process.stdout` and the `AbortController` |
  | `stopped` | true once the `AbortController` has been aborted |
  | `randomBytes` | that of `node:crypto` |

Whoever starts the command follows `src/import-command/SPEC.md` §Starting the command, as far as it is not about a scheduler. For
this command, what `NODE_DEBUG` can print is worse: the path of a request can hold a session id [L]. So step 1 refuses it (T082).

<a id="terminal"></a>

#### Terminal

`terminal.ts` (T078) has the function behind `ask`. `index.ts` does not export it; only `main.ts` and its tests import it.

```ts
/** What the questions need of the process. */
export type TerminalParts = {
  /** `process.stdin`. Without `setRawMode` it is not a terminal, and every answer is null. */
  readonly input: NodeJS.ReadableStream & { readonly setRawMode?: (on: boolean) => unknown };
  /** `process.stdout`; gets the prompts and line breaks, never what is typed. */
  readonly output: Pick<NodeJS.WritableStream, "write">;
  /** Aborted at the first stop signal; ends an open question with null. */
  readonly signal: AbortSignal;
  /** Called when Ctrl+C is read as a character; `main.ts` aborts `signal` with it. */
  readonly interrupt: () => void;
};

/** Makes the function behind `ask`. That function never rejects and is called for one question at a time. */
export function createAsk(parts: TerminalParts): ConsentCommandIo["ask"];
```

In raw mode the terminal shows nothing that is typed and gives every key as a character, Ctrl+C too. In normal mode it shows
what is typed, edits the line itself, and turns Ctrl+C into SIGINT.

**A question** goes through these steps. The input is paused before and after it, so it never keeps the process alive.

1. When `signal` is aborted already, or the input has ended or failed at any time before, the answer is null at once. Nothing is
   written, and the mode is not touched.
2. Raw mode goes on. Everything that was typed or pasted before the question is dropped, until the input has been quiet for
   100 ms.
3. For a visible question raw mode goes off again. The prompt is written as it is, without a line break after it.
4. One line is read, by the rules below.
5. When the question has ended, a line break is written, unless the terminal has shown the Enter of a visible line itself.
6. Raw mode is on. Everything that is left is dropped, again until the input has been quiet for 100 ms. Then raw mode goes off,
   and `ask` resolves.

So only the first line of a paste is an answer. The rest never answers a later question, is not shown and does not reach the
shell. A key that is held down makes steps 2 and 6 longer.

**A hidden line** is read in raw mode, and nothing typed is written:

| Read | Effect |
|---|---|
| Enter: a carriage return or a line feed | ends the line; the text can be empty |
| Backspace: U+0008 or U+007F | removes the last code point, if there is one |
| Ctrl+C: U+0003 | calls `interrupt`; the answer is null |
| Ctrl+D: U+0004 | with nothing in the line the answer is null; else it is ignored |
| any other control character (category Cc) | is dropped, the character alone |
| anything else | is added to the line |

- The bytes are read as UTF-8. A character that is cut between two pieces is read whole, and bytes that are not valid become
  U+FFFD.
- Once the line has more than 16384 characters (as `length` counts), its answer is an empty text, whatever follows before Enter.
  It is not kept in memory, but read to its end. Exactly 16384 characters are given unchanged.
- The command does not turn on the marks that some terminals put around a paste. When they come anyway, or an arrow key is
  pressed, the rest of the mark stays in the line. The text is then refused, and the command asks again.

**A visible line** is read in normal mode. The answer is the text before the first line break, with nothing else removed. The
terminal handles Backspace, Ctrl+D and the longest line (about 4095 bytes on Linux [L]).

**The end of a question without an answer**: `signal` is aborted, or the input ends, fails or is closed. The answer is null, also
when a part of a line was typed, and every later question gives null too. Raw mode is put off in each case.

- After a stop, step 6 is still done. In step 2 a stop skips steps 3 to 5.
- Ctrl+C in step 2 or 6, or after Enter in the same piece, calls `interrupt` too. In step 2 the answer is then null. In step 6
  the answer stays, and the command reads `stopped()` itself.
- After an end or an error of the input there is nothing left to drop: raw mode goes off at once. When it comes in step 6, a line
  that was read before stays the answer.
- When raw mode cannot be turned on, or `setRawMode` or `write` throws, that counts as an error of the input. So a hidden line is
  never read while the terminal shows it.

Tried on a pseudo-terminal with Node.js 26.13.1 on Linux on 2026-12-26 [L]: a hidden line of 9000 bytes arrives whole, in pieces
of at most 4095; steps 2 and 6 drop earlier typing and the other lines of a paste, also a line without Enter; without step 6 such a
line is left for the shell after a stop signal; Ctrl+D on an empty visible line ends the input for good; and Node.js itself puts the
terminal back when the process ends in raw mode. Only SIGKILL can leave the terminal in raw mode [L, not tried].

A prompt holds no control character but its line breaks: the adapter removes them from an account's name (T070,
`src/adapters/enable-banking/SPEC.md` §Consent, "Account details"), a number end has only letters and digits, and the rest is ids
of the config and fixed text [V, read from the code]. So `terminal.ts` does not check the prompt again.

#### Check by hand

Done by the user of the app before first use, never by an AI session or a test. It uses the aggregator's test bank with
synthetic data [V] (fact `enable_banking.mock_aspsp`), a test store and a test config. The results go in the task file of
the entry file, as in `src/push-command/SPEC.md` §Check by hand: `ok` or a generic description, never an id, address or key.

| # | Step | Expected |
|---|---|---|
| H1 | `give` for the test bank, with a wrong text of two lines pasted first | the wrong text is refused once, nothing pasted is visible, then exit 0 |
| H2 | `status --check` | exit 0; `checked, active until …` |
| H3 | `give` again | suggestions if the API has a stable id; exit 0; the new consent is active after the old session was ended |
| H4 | `give`, then Ctrl+C at the first linking question | exit 2; `status` still shows the consent of H3 and nothing to be ended |
| H5 | `revoke`, then `status` | exit 0; `no consent` |
| H6 | After each step: type in the terminal, and look at the shell history | typing is visible again; nothing pasted is waiting at the prompt of the shell; the history holds no pasted address |
| H7 | `give`, then Ctrl+C at the hidden question | exit 2; `stopped before the exchange`; H6 holds |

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
      `BankConsent`; T074 adds the other two, and its test-writer updates the test. Amended by T078: the entry file `main.ts`
      and its script are the exception (CC31); every other file, `terminal.ts` too, still meets this.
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
- [ ] CC24 (amended by T075 and T077) No valid form of the arguments is refused as not built, and no file of the module and no
      list of forms in the tests has such a refusal. `give` for a bank whose `current` is not null, usable or expired, is not
      refused. With `current` null and entries in `toEnd` and `mayBeOpen`, `give` goes on.
- [ ] CC25 A change drops the expired entries, and after a `revision-conflict` it is made again on the newest document. After
      the third one it gives `not saved: conflict`. When, during the linking, another process has saved a `current` or has
      removed the new session from `toEnd`, step 8 gives `not saved: conflict`, the document keeps the other `current` or
      null, the new session is ended when it is still in `toEnd`, and the exit code is 2. A new session with an id that the
      document already holds gives `not saved: stored-invalid`, a `DELETE` for it at once, and exit code 2. (Test added by
      T077.) When, at the last answer of a renewal, another process sets `current` to null and puts its session in `toEnd`, next
      to the new one, step 8 gives `not saved: conflict`. `current` stays null, a `DELETE` is sent for both sessions and no
      `GET`, and the exit code is 2.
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
- [ ] CC8 (amended by T077) A renewal that drops a link, or links an account to another one by one of the three rules of
      "Details of a changed link", is saved only after `yes`; `y` asks again. The overview then has the `changed:` lines of
      §Linking in config order, one for each such account. When no link changes, `y` saves and `yes` asks again. An earlier
      link of an account that is no longer configured for the bank needs no extra confirmation, and neither does a link where
      one of the two match keys is null and neither rule 2 nor rule 3 holds. Rule 2 is tested with the earlier key on an account
      that is linked, one that is skipped, one that is not asked about and one in another currency; rule 3 also with a key that
      only an account outside the config had, which gives no line.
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

### Status and revoke (T077)

Also CC8, CC24 and CC25 as amended, and CC21 for G16, G17, S1 to S6 and R1 to R5. The approved tests that change:

- `give.refusals.test.ts`: the block about what is not built yet goes.
- `give.properties.test.ts`: `linkChanged` follows the rules of "Details of a changed link", and the sequences get the new commands.
- `tests/helpers/consent-give.ts`: a run can have any command, the config can have a second bank on this route, and the lists
  of forms get the new lines and lose the refusal. No other check of the file gets weaker.

- [ ] CC15 `status` prints the lines of §Status for each case in S1 to S3, sends no request, reads no `credentials_ref` and
      changes no byte of a store file that has the current schema. Without a bank on this route it prints
      `no bank uses the aggregator` and gives 0. A document that cannot be read, of a bank on this route or another id, gives its
      line and exit code 2, and all other banks are still shown. A stored id that is not configured on this route is shown
      unless its document is empty; one with only an expired entry is shown.
- [ ] CC16 `status --check` asks once per usable consent, prints active or not active (S4, S5), and ends what is in `toEnd`. The
      ending comes before the check, and is done for every bank on this route, also without a usable consent. A bank with
      wrong credentials or a failing request gives `check failed` and exit code 2, and the next bank is still checked.
      `current` never changes, also when the end in the answer differs from the stored one. The `credentials_ref` of a bank that
      needs no request is not read. After a stop signal no further bank is checked, all banks are still shown, and the exit
      code is 2 with one `stopped by a signal` when a bank that needs a request was left out, else 0. Without a bank on this
      route it does the same as `status`, also when the facts file is missing.
- [ ] CC17 `revoke` behaves as in R1, R2 and R4. When the aggregator cannot be reached, `readBankConsent` gives null at once, the
      session stays in `toEnd`, and a second `revoke` ends it and gives 0. With nothing stored, no row changes. When the change
      of step 2 fails, no request is sent, the consent is still in use and shown, and the exit code is 2. A consent that
      another process saves between the start and step 2 is revoked too. An expired consent is revoked without a request. A
      stop signal after the start changes nothing.
- [ ] CC18 `revoke --forget` empties the document without a request (R3, R5), also for an invalid document, for a bank that is no
      longer in the config, and when the facts and `credentials_ref` are missing. An id that is neither configured nor stored
      gives 1. A `give` that was started before the forget cannot save its consent afterwards when there was one before. The
      count and the time cover the sessions of `current`, `toEnd` and `mayBeOpen` that have not expired. The row stays and its
      revision rises by 1. A save that fails gives `not saved` with its kind, exit code 2 and an unchanged row.
- [ ] CC29 Each refusal of §Start gives 1 with its message, sends no request and changes no row, for `status`,
      `status --check`, `revoke` and `revoke --forget`, each with the steps of its row in §Start ("Details (T077)"). With two
      causes, the first one in the order of §Start is reported. A cause of a step that a command does not have, does not refuse
      it. All four work with `interactive` false and never call `ask`.
- [ ] CC30 The rules of CC14 and CC26 hold for the new commands: no line holds a marker, every line has a form of §Output or
      §Messages, an exception from `out` or `err` changes nothing, and any other exception gives `unexpected error` with 1
      before the first request or saved change and 2 after it. No lines of §Status follow an exception. An exception from `http`
      in `revoke` leaves the session in `toEnd`.

### Entry file (T078)

Also CC21 for E1 to E7 and Q1 to Q12. CC2 to CC30 still hold.

Tests of `main.ts` start it as a child process with pipes, from an unrelated working directory and with `--disable-sigusr1`
unless stated. The repository's own facts name the aggregator, and no test may reach it. So a test starts the repository's own
`main.ts` only for a command that sends no request (CC19, CC32). Every other test starts a **copy** with a synthetic facts file and
a server on localhost, as `src/import-command/SPEC.md` § Acceptance criteria, "Entry file (T081)" describes; "the closing server" and
"the silent server" are those of that section. Tests of `terminal.ts` use fake streams. No test needs a real terminal: that is
§Check by hand.

- [ ] CC19 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the
      command gives 1, an empty stdout and on stderr only `finance consent: start Node.js with --disable-sigusr1`. This also
      holds with a wrong argument, without `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`.
      Amended by T082: with the flag, and with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, `1` or an empty text, with `NODE_DEBUG`
      set to `http`, `tls`, `undici` or an empty text, or with both set, `status` gives 1, an empty stdout and on stderr only
      `finance consent: unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG`. For each of the two variables this also holds
      with a wrong argument, without `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`. Without the
      flag, with either variable set, only the line about the flag is written. This covers E8 to E10.
- [ ] CC31 (amends CC1) `src/consent-command/main.ts` exists, exports nothing and is imported by no file. It imports only what
      §Imports and disk names for it. Every other file of the module still meets CC1, and `index.ts` exports no new name.
      `package.json` has the script `finance:consent` with exactly `node --disable-sigusr1 src/consent-command/main.ts`, no
      other changed script and no new dependency.
- [ ] CC32 The repository's own `main.ts`: `status` gives E3, also with `/dev/null` as standard input; when the reading end of
      stdout is closed before the first line, its exit code is still 0. `give bank-b` gives E4. A wrong argument and an unset
      `FINANCE_CONFIG` each give 1 with the message of §Messages. `revoke bank-b` with a secrets directory inside the repository
      gives 1 and only the message of `formatSecretError` for that directory, so the repository's own facts file was found and
      its six facts have the right form. No case has a `call` line.
- [ ] CC33 A copy with the closing server gives E5: exit code 2, and the server got one connection. A copy without
      `data/facts.json` gives 1 and `facts: cannot be read` for `revoke bank-b`, also when the working directory has a valid
      `data/facts.json`. A copy without the link to the packages, and one without `src/store`, give 1, an empty stdout and on
      stderr only `finance consent: unexpected error`, with no path.
- [ ] CC34 While the first request of `status --check` waits for the silent server, each of SIGINT, SIGTERM and SIGHUP, sent
      once, gives E6. The same holds when all three are sent every few milliseconds until the first `call` line is on stderr
      (E7). The process is gone within 5 s after its last line. SIGUSR1 at that moment opens no inspector, and the command goes
      on; the same check on a small test program that runs without the flag does see an inspector. A SIGTERM that comes while the
      files are loaded gives 1, `stopped by a signal` and no connection.
- [ ] CC35 In a copy whose module index file is a stand-in for `runConsentCommand`, the stand-in gets exactly the fields of
      `ConsentCommandIo`, with the values of §Entry file: `args`, `env`, `repoDir`, `factsPath`, `now`, `sleep` and `http` as
      IE11 of the import command checks them; two calls of `randomBytes(32)` give 32 bytes each, and they differ; `stopped()` is
      false before a SIGTERM and true after it. With pipes, `interactive` is false and `ask` gives null. The results 0, 1 and 2
      each become the exit code. 1 MiB of lines written just before the result arrives whole, and an open timer of 60 s and an
      open standard input do not keep the process alive for 5 s.
- [ ] CC36 In a copy whose stand-in also makes the pipes look like a terminal while it is loaded (`isTTY` true on both,
      `setRawMode` a function that takes notes), `interactive` is true, and it is false when only one of the two has `isTTY`. A
      hidden `ask` gives the line that the test writes, and its text is not in stdout or stderr. The character U+0003 in a hidden
      line gives null and makes `stopped()` true, without a signal to the process. A SIGTERM during a hidden and during a visible
      `ask` gives null, and the last call of `setRawMode` was with false.
- [ ] CC20 A hidden question with fake streams gives Q1 to Q6 and Q12: the line is returned, and only the prompt and one line
      break are written. Each row of the table in §Terminal behaves as described, also when a piece of the input ends anywhere,
      between the bytes of one character too. Lines of 16384 and 16385 characters behave as in §Terminal, also when Backspace
      follows the longer one.
- [ ] CC37 Every way in which a question can end gives the answer of §Terminal, for a hidden and a visible question: Enter; in
      each of steps 2, 4 and 6 an aborted `signal` and the end, an `error` event and a `close` event of the input; a `setRawMode`
      that throws or makes the input give an `error` event; and a `write` that throws. After each of them the last call of
      `setRawMode` was with false (unless `setRawMode` is what fails), the input is paused, the listeners of the question are
      gone, and `ask` has not rejected. A question after a stop, or after an end or error of the input that came during or
      between questions, gives null at once, writes nothing and does not call `setRawMode`.
- [ ] CC38 What is typed before the prompt is dropped (Q9), and so are the other lines of a paste, in the same piece or in
      later ones less than 100 ms apart (Q8, Q10). None of it answers the next question or is written. The prompt is not written
      before the input has been quiet for 100 ms, and `ask` does not resolve earlier than 100 ms after the last piece, unless the
      input ends or fails. Raw mode is on while anything is dropped.
- [ ] CC39 A visible question gives Q7 and Q11: the prompt is written after raw mode went off, a line in several pieces is
      joined, and control characters in it stay. A line break is written only when the question ends without Enter.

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
an expired consent, and sessions whose end has passed when the linking starts. T077 adds `status`, `status --check`, `revoke` and
`revoke --forget`.

Property tests over generated sequences of commands with generated `ask` answers and account lists, where any one request,
save or question fails or is stopped, or the process ends right after any one request or save:

- **No unknown session**: every session that is open at the fake aggregator and that this app opened is in the document as
  `current` or in `toEnd`, or its end is not after the latest entry of `mayBeOpen`. The only exception is a session that
  `--forget` removed from the document.
- After a `give`, `status --check` or `revoke` that got past §Start and ended by itself without a failed request or save, only the
  session of `current` is open. Sessions that only `mayBeOpen` covers, and those that `--forget` removed, are left out here. For
  `status --check` it holds only without a stop signal. Plain `status` ends nothing, so a session left over can still be open
  after it.
- Plain `status` and `revoke --forget` send no request, and plain `status` changes no row. The new commands never send a `POST`.
- After a `revoke` or `revoke --forget` with exit code 0, `current` is null; after such a `--forget` the document is empty.
- `readBankConsent` never gives a session that is in `toEnd`, and never two links with the same account id or uid.
- `current` changes only in step 8 of `give`, in step 2 of `revoke` and by `--forget`. Its id never occurs twice.
- `runConsentCommand` resolves with 0, 1 or 2. Exit code 1 means no request and no change.
- `POST /sessions` is sent only after `mayBeOpen` was saved, and at most once per command.
- No output line holds a session id, code, state, uid, match key, name, number end or secret.

### Entry file (T078)

Property tests of `terminal.ts` with fake streams, a fake clock, and generated texts with control characters and characters of
several bytes:

- The answer to a question does not depend on how the bytes are cut into pieces that follow each other directly.
- What is written is exactly the prompt, or nothing, and then at most one line break. Nothing of the input is written.
- `ask` never rejects. When it has resolved, raw mode is off and the input is paused.
- For any two questions in a row, no byte that came before the second prompt is in the second answer.
- A hidden answer holds no control character and has at most 16384 characters.

For `main.ts` (checked by CC19 and CC32 to CC36, because every case starts a process):

- The exit code is always 0, 1 or 2, unless the process is ended by SIGKILL or another signal that it does not handle.
- Without `--disable-sigusr1` in `process.execArgv`, or with `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` set (T082), nothing of
  the config, the secrets, the store, the facts or the standard input is read, and no request is sent.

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
| G16 a match key that moves | as G2, but u2 (in session 1) and u3 have no match key, so the earlier links are acc-003 with `m1` and acc-004 with null | `good`, `1`, `1`, `y`, `yes` | as G2 | no question has a suggestion; the overview has a `changed: … is linked to another account than before` line for acc-003 (rule 2) and acc-004 (rule 3), and is asked again after `y`; exit 0; acc-003 → u3 and acc-004 → u4 |
| G17 a known match key that is skipped | `give` on 2026-05-20 after a first `give` with `good`, `1`, `s`, `y`, so the only earlier link is acc-003 with `m1`; session 2, where u3 has no match key | `good`, `1`, `s`, `y`, `yes` | as G2 | no question has a suggestion; the overview has `not linked: acc-004` and the `changed: …` line for acc-003 (rule 2), and is asked again after `y`; exit 0; the only link is acc-003 → u3 |
| S1 no consent | `status`, empty store | none | none | exit 0; `bank-b: no consent`, both accounts `not linked` |
| S2 usable, expired | `status` after G1, on 2026-03-02 and on 2026-06-01 | none | none | exit 0; `usable until …`; `expired on …` |
| S3 not in the config | `status`; the store holds a consent for `bank-x` | none | none | exit 0; `bank-x: stored, but not in the config` |
| S4 check | `status --check` after G1; `GET` S-1 gives `REVOKED` | none | `GET` S-1 | exit 0; `bank-b: checked, not active` |
| S5 check with a session left over | `status --check` on 2026-05-21, after the second `give` of G4 | none | `DELETE` S-1, `GET` S-2 | exit 0; `usable until 2026-08-18 12:00`, both accounts `linked`, then `bank-b: checked, active until 2026-08-18 12:00`; no line about sessions; `toEnd` is empty |
| S6 one bank without its secret | `status --check` after G1, on 2026-03-02. The config has `bank-c` on this route before `bank-b`, with the account `acc-005`; the file of its `credentials_ref` is missing, and the store has a consent for it until `2026-04-01T00:00:00.000Z` with a link for acc-005 | none | `GET` S-1 | exit 2; `bank-c: check failed: missing`, `bank-c: usable until 2026-04-01 02:00`, `bank-c: acc-005 linked`; then the lines of `bank-b` as after G1 and `bank-b: checked, active until 2026-05-30 12:00` |
| R1 revoke | `revoke bank-b` after G1 | none | `DELETE` S-1 | exit 0; `bank-b: no consent` |
| R2 not reached | as R1, network failure | none | `DELETE` S-1 | exit 2; `no consent`, `sessions still to be ended: 1` |
| R3 forget | after R2, `revoke --forget bank-b` | none | none | exit 0; `removed from the store`, `sessions that may be open until 2026-05-30 12:00: 1` |
| R4 nothing stored | `revoke bank-b`, empty store | none | none | exit 0; only `bank-b: nothing is stored`; no row for `bank-b` |
| R5 forget what is not valid | `revoke --forget bank-b`; the store holds the document of I8 (`S-1` twice) with revision 1 | none | none | exit 0; `the stored consent cannot be read: stored-invalid` on stderr; `removed from the store` and no count; the document is empty with revision 2 |

### Entry file (T078)

`main.ts`, started as a child process with pipes and `--disable-sigusr1` unless stated. The config is that of §The command, with
`max_retries` 0 and `request_timeout_ms` 2000. The clock is the real one, so each stored consent ends 30 days after the start of
the test, shown as `<end>`. Lines on stderr are shown without `finance consent: `.

| # | Situation | stdout | stderr | Exit |
|---|---|---|---|---|
| E1 no flag | `node src/consent-command/main.ts status` | nothing | `start Node.js with --disable-sigusr1` | 1 |
| E2 flag in the environment | as E1, with `NODE_OPTIONS=--disable-sigusr1` | nothing | as E1 | 1 |
| E3 status | `status`, empty store | `bank-b: no consent`; `bank-b: acc-003 not linked`; `bank-b: acc-004 not linked` | nothing | 0 |
| E4 not a terminal | `give bank-b` | nothing | `give needs a terminal` | 1 |
| E5 no connection | `revoke bank-b`, a stored consent, the closing server | `bank-b: no consent`; both accounts `not linked`; `bank-b: sessions still to be ended: 1` | one `call` line with `status -, attempt 1`; `bank-b: ending a session failed: network` | 2 |
| E6 stopped | `status --check`, the silent server; `bank-c`, also on this route, has the account `acc-005`; both banks have a consent; SIGTERM once the first request has reached the server | the lines of both banks as in `status`, with `usable until <end>`; no `checked` line | one `call` line with `status -, attempt 1`; `bank-b: check failed: network`; `stopped by a signal` | 2 |
| E7 stopped many times | as E6, with the three signals every few milliseconds until the first `call` line | as E6 | as E6 | 2 |
| E8 certificates not checked (T082) | `status`, with `NODE_TLS_REJECT_UNAUTHORIZED=0` | nothing | `unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG` | 1 |
| E9 requests printed (T082) | `status`, with `NODE_DEBUG=http` | nothing | as E8 | 1 |
| E10 no flag either (T082) | as E8, without `--disable-sigusr1` | nothing | as E1 | 1 |

`terminal.ts` with fake streams. `⏎` is a carriage return, `|` is the border between two pieces of the input that follow each
other directly, and the prompt is `P: `. All input comes after the prompt unless stated.

| # | Question | Input | Answer | Written |
|---|---|---|---|---|
| Q1 | hidden | `https://app.exa`\|`mple/x⏎` | `https://app.example/x` | `P: `, a line break |
| Q2 | hidden | `abé`, Backspace, Backspace, `c⏎` | `ac` | as Q1 |
| Q3 | hidden | the first byte of `é`\|its second byte, `⏎` | `é` | as Q1 |
| Q4 | hidden | `ab`, Ctrl+C | null; `interrupt` was called once | as Q1 |
| Q5 | hidden | `a`, Ctrl+D, Backspace, Ctrl+D | null; `interrupt` was not called | as Q1 |
| Q6 | hidden | 16385 times `x`, `⏎` | the empty text | as Q1 |
| Q7 | visible | `1` and a line feed | `1` | `P: ` |
| Q8 | hidden, then visible | `one⏎two`\|`⏎three`; 200 ms after the second prompt `2` and a line feed | `one`; then `2` | `P: `, a line break, `P: ` |
| Q9 | visible | `y` and a line feed before the question; `n` and a line feed after the prompt | `n` | `P: ` |
| Q10 | visible, then visible | `1`, a line feed\|`2`, a line feed; after the second prompt `s` and a line feed | `1`; then `s` | `P: `, `P: ` |
| Q11 | visible | `ab`, then the signal is aborted | null | `P: `, a line break |
| Q12 | hidden | `⏎` | the empty text | as Q1 |

## Config options

No new option. The command reads `banks[]` (`id`, `adapter`, `profile`, `credentials_ref`, `aspsp`), `profiles.<id>`,
`accounts[]` (`id`, `bank`), `adapters.enable_banking`, `sync.timezone`, `store.path_ref` and `store.key_ref`.

| Existing option | Use here | Synthetic example |
|---|---|---|
| `banks[].credentials_ref` | one text file: the application id on the first line, then the private key as PEM (`src/adapters/enable-banking/SPEC.md` §Signer and HTTP client) | `"secret:enable-banking-app"` |
| `profiles.<id>.consent_days` | the length asked for; a bank can allow fewer days than the PSD2 maximum | `90` |
| `adapters.enable_banking.redirect_url` | the page the bank sends the user back to. It need not exist: only its address is used. A page of a server that logs requests would log the one-time code, so an address without such a server is better | `"https://app.example/consent/callback"` |

Technical constants of the module, not config: `JWT_LIFETIME_SECONDS` (3600), 3 pastes, 3 tries for a change, 4096 characters
for the bank's address, 8192 for a pasted one, 16384 for a hidden line, and 100 ms of quiet input before and after a question. For `openStore`, as in the push command (T074): a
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
- T077: Consent command: status and revoke (CC15 to CC18, CC29, CC30, CC21 for G16, G17, S1 to S6 and R1 to R5). It removes the
  refusal of what is not built, with that part of CC24, and amends CC8 and CC25.
- T078: Consent command: entry file (CC19, CC20, CC31 to CC39, CC1 as amended, CC21 for E1 to E7 and Q1 to Q12), with the hidden
  prompt in a terminal and the check by hand. Until then nothing starts the command.
- T082: both entry files refuse `NODE_TLS_REJECT_UNAUTHORIZED` and `NODE_DEBUG` at the start (CC19 as amended, CC21 for E8 to
  E10). Needed before first use. Not part of T078.

Not planned here:
- The import command (`src/import-command/SPEC.md`, T079), and reading stored records in the push command
  (`src/push-command/SPEC.md`, T084).
- Alerts for an expiring consent (`src/alerts/SPEC.md` §Alert conditions, T096), and the balance check.
- A local listener or web page that receives the redirect; opening a browser; consents for the SB1 adapter.
- Reading a bank's maximum consent length from the aggregator, and listing banks.
- Changing links without a new consent. The user gives the consent again.
- Showing in `status` that an import run found an expired consent (ingest's stored state); `--check` covers it.
- Ending a session whose id is not known, and moving a consent from one bank id to another.
- Ending the sessions of a bank that is no longer configured on this route: there are no credentials for it (T077). It is shown,
  and can be forgotten.
- Forgetting a document that the store cannot open (`storage`): that needs a change to the store, which gives no revision for it
  (T077).
- One shared file for the start check, the resolve hook and the signals of the entry files.
- Reading the marks that some terminals put around a paste, and editing a hidden line with other keys than Backspace (T078).
- An automated test with a real terminal: it needs a package or a program outside Node.js (T078).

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
- Settled in T078: a paste or a half-typed line could leave characters for the shell, so §Terminal drops what is left [L, tried on
  a pseudo-terminal]. A paste whose pieces come more than 100 ms apart, for example over a slow connection, can still leave some,
  and a piece that comes after the next prompt can then be read as its answer [U]. H6 looks at the shell.
- Whether 100 ms is enough on the terminal that the user of the app has [U]. H1 and H6 look at it.
- Two commands for one bank at the same time: one can end the other's session at the same moment as the other makes it
  `current` [L]. Imports then get `consent-expired`, `status --check` shows it, and the user gives the consent again. This is
  accepted, because one person uses the command by hand.
- At a renewal, an account without an earlier match key can get a key that only an account outside the config had. The app could
  tell that this is another account, but asks for no `yes` (rule 3 of "Details of a changed link") [U: decision]. It needs an
  account that was taken out of the config between two consents.
- Whether the aggregator's end of a session can differ from the stored one, or change later [?]. `status --check` shows the
  aggregator's; imports use the stored one (T077).
- While an import run is active, a revoke or renewal can end the session it uses. The run then gets `consent-expired`, which
  it handles [L].
