# Consent command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

A terminal command with which the user of the app gives, renews, checks and revokes a bank consent at the aggregator, and
links the accounts of the consent to configured accounts. It is a composition root, like `src/push-command`. The sessions,
consent ids and links are stored encrypted (`src/store/SPEC.md` §Consents), and the module gives the import command each
bank's consent and links in the form that `src/ingest/SPEC.md` §Schedule takes.

T070 specifies everything; the code follows in seven tasks, each tested and merged on its own (§Out of scope). It covers
only banks with `adapter: "enable-banking"`, called "banks" below. Banks with `adapter: "sb1"` are in § Login on the SB1 route at
the end of this file (T134). T155 builds its first part. From T156 on `status`, `revoke` and `revoke --forget` handle these banks
too, and from T178 on `give` does.

## Public API (TypeScript signatures)

<a id="consent-command"></a>

### Consent command

All exports go through `src/consent-command/index.ts`. T073 builds `readBankConsent`, `aggregatorOptions` and `BankConsent`;
T074 adds `runConsentCommand` and `ConsentCommandIo`. A name is exported only once it is built. T155 adds `readSb1Consent`,
`refreshSb1Access`, `sb1LoginOptions` and the types `Sb1Consent`, `Sb1Access`, `Sb1AccessError` and `Sb1AccessDeps`, whose signatures
are in § Functions for a run. T178 adds `sb1ReaderOptions`, also there.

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

Details (T156), for a config with an SB1 bank or a stored document of the other route:

- **Step 3** of `revoke` and `revoke --forget` accepts an SB1 bank too. So it refuses `revoke` only for an id that is not in the
  config, and `bankIds()` is read only for such an id. The message is the same for all. Until T178 `give` refused an SB1 bank here;
  from then on it goes on with the steps of § The commands for an SB1 bank, and refuses only an id that is not in the config.
- **Steps 4 and 5** of `revoke` for an SB1 bank: no facts, and only `store.path_ref` and `store.key_ref`. Step 4 of
  `status --check` is still about the banks on this route only.
- **Step 7** of `give` and `revoke` refuses a document of the other route that is valid and not empty, with the line in § Stored
  document of an SB1 bank. An empty document of either route counts as empty here.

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
  does the same as `status`. Amended by T156: this holds when the config has no bank on either route.
- **A document that cannot be read** gives its line on `err` and exit code 2. A bank on this route then has no line on `out`.
  Another id also has `<bank>: stored, but not in the config` on `out`, because `--forget` is what the user can do about it.
- Amended by T156: an SB1 bank in the config is shown between the others (§ The commands for an SB1 bank); until then it counted
  as an id that is not configured. When `bankIds()` fails, `store: <kind>` follows the lines of the configured banks, and the
  exit code is 2.
- **A document of the other route** (T156) that is valid and not empty gives its own line on `err`, none on `out` for that bank,
  no request and exit code 2. For an id that is not in the config the route does not matter.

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

This section is about a document of this route. For an SB1 bank, and for `revoke --forget` of a document of the SB1 route,
§ The commands for an SB1 bank says what differs (T156).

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

Details (T155): a document with its own key `route` is judged by the check of § Stored document of an SB1 bank, not by the one of
§ Stored document. When it is valid, `consent` follows the rules above and `links` is always `[]`, whatever ids are asked for.
Nothing changes for a document without that key.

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
| a `StoredAccess` with access that may last (T156) | `<bank>: access that the app no longer uses may last until <time>; end it at the bank by hand` |
| `--check` of an SB1 bank after the counted end (T156) | `<bank>: checked, active after the end that the app counts` |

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
| a document of the other route, in `status` or after the start (T156) | `<bank>: what is stored is for the other route; remove it with revoke --forget` |
| `--check` of an SB1 bank, before its request (T156) | `<bank>: check failed: ` and also `config-missing`, `facts-unreadable`, `fact-unknown <id>`, `fact-invalid <id>` or `bank-key-missing` |
| `give` for an SB1 bank, no list of accounts (T178) | `<bank>: listing the accounts failed: <kind>` |
| the same, accounts without an owner (T178) | `<bank>: <n> accounts that this route cannot import, such as credit cards` |
| the same, a list that is not complete (T178) | `<bank>: the bank reported errors with the list of accounts; an account can be missing` |
| the same, after an exception with a login that may last (T178) | the line about access that may last, as on `out` |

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
| Setup of an SB1 bank, `give` (T178) | `<bank>: adapters.sb1 is not set`; `<bank>: bank_key is not set` |
| Other route (T156) | `<bank>: what is stored is for the other route; remove it with revoke --forget` |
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
- T156: the line about a document of the other route gives 2 in the same way, also in plain `status`. The line about access that
  may last does not change the exit code.

#### Imports and disk

The module imports only the index files of `src/core`, `src/config`, `src/facts`, `src/secret-refs`, `src/store` and
`src/adapters/enable-banking`, no package, and no `node:` built-in except in the entry file `main.ts`. Only `main.ts` also
imports the index file of `src/terminal` (T149). The import command (`src/import-command`) may import this module's
`index.ts` for exactly six names: `readBankConsent`, `aggregatorOptions`, `readSb1Consent`, `refreshSb1Access`, `sb1LoginOptions`
and `sb1ReaderOptions` (`src/import-command/SPEC.md` § Imports for the SB1 route; the last four since T186). The alert command (`src/alert-command`, built by T192; `src/alert-command/SPEC.md` §Imports and disk) may import it for
`readBankConsent` only. Nothing else imports it. From T155 on, the module may also import `src/adapters/sb1/index.ts`, for
§ Login on the SB1 route; `main.ts` does not.

The entry file `main.ts` (T078) imports only this module's `index.ts`, the index files of `src/terminal` and
`src/adapters/enable-banking`, `node:module`, `node:path` and `node:crypto`. It is the only file of the module that uses the
global `process`, `import.meta`, the global `fetch` and the real clock, and the only one with a timer.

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
- **Files loaded** in step 4: this module's `index.ts`, and the index files of `src/terminal` and of the adapter.
- **Fields.** `args`, `env`, `repoDir`, `factsPath`, `out`, `err`, `now`, `sleep` and `http` are those of the import command.

  | Field | Value |
  |---|---|
  | `interactive` | `isTTY` is true for both `process.stdin` and `process.stdout`, read in step 5 |
  | `ask` | `createAsk` of `src/terminal` with `process.stdin`, `process.stdout` and the `AbortController` |
  | `stopped` | true once the `AbortController` has been aborted |
  | `randomBytes` | that of `node:crypto` |

Whoever starts the command follows `src/import-command/SPEC.md` §Starting the command, as far as it is not about a scheduler. For
this command, what `NODE_DEBUG` can print is worse: the path of a request can hold a session id [L]. So step 1 refuses it (T082).

<a id="terminal"></a>

#### Terminal

The function behind `ask` is `createAsk` of `src/terminal`. Its rules, limits and examples are in `src/terminal/SPEC.md`
§ Terminal. It was built in this module (T078) and moved there without a change in behaviour (T149). Two things are about this
command:

- A prompt holds no control character but its line breaks, as `src/terminal/SPEC.md` § What the caller must do asks: the adapter
  removes them from an account's name (T070, `src/adapters/enable-banking/SPEC.md` §Consent, "Account details"), a number end has
  only letters and digits, and the rest is ids of the config and fixed text [V, read from the code].
- When a terminal puts marks around a paste, or an arrow key is pressed, the rest of the mark stays in the hidden line. The text
  is then refused, and the command asks again.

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
      and its script are the exception (CC31); every other file still meets this. Amended by T155: the exports are exactly these
      five names and the three functions and four types of § Functions for a run, with the signatures there, and
      `src/adapters/sb1/index.ts` is a seventh index file that every file but `main.ts` may import. Amended by T178: with
      `sb1ReaderOptions` there are four functions of § Functions for a run, so seven functions and six types in all.
- [ ] CC21 Every synthetic example below passes as a test in the task that builds it, and every fixture carries
      `"_synthetic": true` where it has a place for it.

### Stored consent, options and reading for an import (T073)

Also CC1 for T073's exports, and CC21 for O1 to O8 and I1 to I10.

- [ ] CC3 `aggregatorOptions` gives the options of the table for a valid facts file. The lifetime is the fact when that is
      below 3600, else 3600. Each case of a wrong form gives `fact-invalid` with the fact's id.
- [ ] CC13 `readBankConsent` gives the consent and links as in §Reading for an import, also for an expired consent; `null` and
      `[]` for revision 0 and after a revoke; `stored-invalid` for each broken rule of "Check on read"; and `storage` for a
      damaged blob. Its result holds no session id and no match key. Amended by T155: this is about a document without its own key
      `route`. For one with that key, SL1 and SL2 say what is `stored-invalid` and what the result is.
- [ ] CC22 For each of its six facts, `aggregatorOptions` gives `fact-unknown` with the fact's id when the value is "unknown"
      and when the facts file does not have the id, and `fact-invalid` when the unit is `days`. With two failing facts, the
      first one in the order of the table is reported. An error has exactly the keys `kind` and `id`, and no part of a value.
- [ ] CC23 `readBankConsent` gives links in the order asked for, one for an id asked for twice, and none for an id without a
      link. It gives `stored-invalid` for each case of "Details of the check" that is not valid, and accepts a `matchKey` of
      null and an instant that occurs twice in `mayBeOpen`. After `close()` it gives `storage`. An error has exactly the key
      `kind`. A wrong `bankId` rejects with `RangeError`. No call changes a row. Amended by T155: the first two sentences are about a
      document without its own key `route`; the others hold for every document.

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
      reported. No message holds a marker from the arguments, the facts or the secrets. Amended by T178: this is about aggregator
      banks; an SB1 bank in the config is no longer refused in step 3 as a bank on another route, and SL11 holds for it.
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
      unless its document is empty; one with only an expired entry is shown. Amended by T156: `no bank uses the aggregator` is
      printed only without a bank on either route, and an SB1 bank in the config is not an id that is not configured (SL7).
- [ ] CC16 `status --check` asks once per usable consent, prints active or not active (S4, S5), and ends what is in `toEnd`. The
      ending comes before the check, and is done for every bank on this route, also without a usable consent. A bank with
      wrong credentials or a failing request gives `check failed` and exit code 2, and the next bank is still checked.
      `current` never changes, also when the end in the answer differs from the stored one. The `credentials_ref` of a bank that
      needs no request is not read. After a stop signal no further bank is checked, all banks are still shown, and the exit
      code is 2 with one `stopped by a signal` when a bank that needs a request was left out, else 0. Without a bank on this
      route it does the same as `status`, also when the facts file is missing. Amended by T156: this is about aggregator banks,
      and the last sentence about a config without a bank on either route. For SB1 banks SL8 holds.
- [ ] CC17 `revoke` behaves as in R1, R2 and R4. When the aggregator cannot be reached, `readBankConsent` gives null at once, the
      session stays in `toEnd`, and a second `revoke` ends it and gives 0. With nothing stored, no row changes. When the change
      of step 2 fails, no request is sent, the consent is still in use and shown, and the exit code is 2. A consent that
      another process saves between the start and step 2 is revoked too. An expired consent is revoked without a request. A
      stop signal after the start changes nothing. Amended by T156: this is about aggregator banks; for SB1 banks SL9 holds.
- [ ] CC18 `revoke --forget` empties the document without a request (R3, R5), also for an invalid document, for a bank that is no
      longer in the config, and when the facts and `credentials_ref` are missing. An id that is neither configured nor stored
      gives 1. A `give` that was started before the forget cannot save its consent afterwards when there was one before. The
      count and the time cover the sessions of `current`, `toEnd` and `mayBeOpen` that have not expired. The row stays and its
      revision rises by 1. A save that fails gives `not saved` with its kind, exit code 2 and an unchanged row. Amended by T156:
      the sentence about the count and the time is about a document of this route; for a `StoredAccess` SL9 holds.
- [ ] CC29 Each refusal of §Start gives 1 with its message, sends no request and changes no row, for `status`,
      `status --check`, `revoke` and `revoke --forget`, each with the steps of its row in §Start ("Details (T077)"). With two
      causes, the first one in the order of §Start is reported. A cause of a step that a command does not have, does not refuse
      it. All four work with `interactive` false and never call `ask`. Amended by T156: an SB1 bank does not refuse `revoke`, whose
      steps for it are those of "Details (T156)" in §Start, and step 7 also refuses a document of the other route.
- [ ] CC30 The rules of CC14 and CC26 hold for the new commands: no line holds a marker, every line has a form of §Output or
      §Messages, an exception from `out` or `err` changes nothing, and any other exception gives `unexpected error` with 1
      before the first request or saved change and 2 after it. No lines of §Status follow an exception. An exception from `http`
      in `revoke` leaves the session in `toEnd`. Amended by T156: the forms include the new lines of §Output and §Messages.

### Entry file (T078)

Also CC21 for E1 to E7. CC2 to CC19 and CC21 to CC30 still hold.

Tests of `main.ts` start it as a child process with pipes, from an unrelated working directory and with `--disable-sigusr1`
unless stated. The repository's own facts name the aggregator, and no test may reach it. So a test starts the repository's own
`main.ts` only for a command that sends no request (CC19, CC32). Every other test starts a **copy** with a synthetic facts file and
a server on localhost, as `src/import-command/SPEC.md` § Acceptance criteria, "Entry file (T081)" describes; "the closing server" and
"the silent server" are those of that section. No test needs a real terminal: that is §Check by hand.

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

These moved with the code to `src/terminal/SPEC.md` § Acceptance criteria (T149). Their ids are not used again:

- CC20 is TQ4 there.
- CC37 is TQ5 there.
- CC38 is TQ6 there.
- CC39 is TQ7 there.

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
- Plain `status` and `revoke --forget` send no request, and plain `status` changes no row. The new commands never send a `POST`
  for an aggregator bank (amended by T156).
- After a `revoke` or `revoke --forget` with exit code 0, `current` is null; after such a `--forget` the document is empty.
- `readBankConsent` never gives a session that is in `toEnd`, and never two links with the same account id or uid.
- `current` changes only in step 8 of `give`, in step 2 of `revoke` and by `--forget`. Its id never occurs twice. (Amended by T156:
  for aggregator banks. Those of SB1 banks are in § Invariants of this section, under § Login on the SB1 route.)
- `runConsentCommand` resolves with 0, 1 or 2. Exit code 1 means no request and no change.
- `POST /sessions` is sent only after `mayBeOpen` was saved, and at most once per command.
- No output line holds a session id, code, state, uid, match key, name, number end or secret.

### Entry file (T078)

The invariants of a question in the terminal, with their property tests, are in `src/terminal/SPEC.md` § Invariants (T149).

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
From T156 on, the lines of S1 to S6 and R1 to R5 leave out the SB1 banks of the config.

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
the test, shown as `<end>`. Lines on stderr are shown without `finance consent: `. The config has no SB1 bank (T156).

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

The examples Q1 to Q12 of a question in the terminal are in `src/terminal/SPEC.md` § Synthetic examples (T149).

## Config options

No new option. The command reads `banks[]` (`id`, `adapter`, `profile`, `credentials_ref`, `aspsp`), `profiles.<id>`,
`accounts[]` (`id`, `bank`), `adapters.enable_banking`, `sync.timezone`, `store.path_ref` and `store.key_ref`.

| Existing option | Use here | Synthetic example |
|---|---|---|
| `banks[].credentials_ref` | one text file: the application id on the first line, then the private key as PEM (`src/adapters/enable-banking/SPEC.md` §Signer and HTTP client) | `"secret:enable-banking-app"` |
| `profiles.<id>.consent_days` | the length asked for; a bank can allow fewer days than the PSD2 maximum | `90` |
| `adapters.enable_banking.redirect_url` | the page the bank sends the user back to. It need not exist: only its address is used. A page of a server that logs requests would log the one-time code, so an address without such a server is better | `"https://app.example/consent/callback"` |

Technical constants of the module, not config: `JWT_LIFETIME_SECONDS` (3600), 3 pastes, 3 tries for a change, 4096 characters
for the bank's address, and 8192 for a pasted one. Those of a question in the terminal are in `src/terminal/SPEC.md` § Config options. For `openStore`, as in the push command (T074): a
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
  prompt in a terminal and the check by hand. Until then nothing starts the command. CC20, CC37 to CC39 and Q1 to Q12 have since
  moved to `src/terminal/SPEC.md` with the code (T149).
- T082: both entry files refuse `NODE_TLS_REJECT_UNAUTHORIZED` and `NODE_DEBUG` at the start (CC19 as amended, CC21 for E8 to
  E10). Needed before first use. Not part of T078.

Not planned here:
- The import command (`src/import-command/SPEC.md`, T079), and reading stored records in the push command
  (`src/push-command/SPEC.md`, T084).
- Alerts for an expiring consent (`src/alerts/SPEC.md` §Alert conditions, T096), and the balance check.
- A local listener or web page that receives the redirect; opening a browser. (Banks with the SB1 adapter: § Login on the SB1 route, T134.)
- Reading a bank's maximum consent length from the aggregator, and listing banks.
- Changing links without a new consent. The user gives the consent again.
- Showing in `status` that an import run found an expired consent (ingest's stored state); `--check` covers it.
- Ending a session whose id is not known, and moving a consent from one bank id to another.
- Ending the sessions of a bank that is no longer configured on this route: there are no credentials for it (T077). It is shown,
  and can be forgotten.
- Forgetting a document that the store cannot open (`storage`): that needs a change to the store, which gives no revision for it
  (T077).
- One shared file for the start check, the resolve hook and the signals of the entry files.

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

## Login on the SB1 route

T134 specifies this section. T155 builds the stored access and the refresh, T156 the commands except `give`, and T178 `give`. The section covers banks with
`adapter: "sb1"`, called "SB1 banks" here; the others are "aggregator banks". The same command connects both. For an aggregator bank
nothing changes. For an SB1 bank the rules of § Consent command hold where this section says so, with what differs here. The calls to the bank are those of `src/adapters/sb1/SPEC.md` § Login and tokens. The
decisions are in ADR 0024.

In short: a login gives a refresh token, which is stored sealed. Each import run gets a new access token with it, which is never stored. After a
fixed period, or when the bank refuses the refresh token, the user logs in again with `give`.

### Functions for a run

`src/consent-command/index.ts` also exports these four types and four functions (T155; `sb1ReaderOptions` T178). `Sb1Config` is the type of
`adapters.sb1` (`src/config/SPEC.md` § SB1 route options, T154).

```ts
import type { BankConfig, Sb1Config } from "../config/index.js";
import type { Sb1Login, Sb1LoginOptions, Sb1ReaderOptions, Sb1TransportError } from "../adapters/sb1/index.js";

/** What is stored for an SB1 bank, as an import run takes it. Holds no token. */
export type Sb1Consent = {
  /** The same `id` and `validUntil` as `readBankConsent` gives. */
  readonly consent: BankConsent["consent"];
  /** Links of the accounts asked for, in the order of `accountIds`. */
  readonly links: readonly { readonly accountId: string; readonly accountKey: string }[];
};

/** Reads the consent and links of an SB1 bank. Never writes and sends nothing. */
export function readSb1Consent(
  consents: ConsentRepository,
  bankId: string,
  accountIds: readonly string[],
): Promise<MoneyResult<Sb1Consent, { readonly kind: "storage" | "stored-invalid" }>>;

/** A valid access token. It is behind a function, so that printing the object does not show it. */
export type Sb1Access = {
  readonly accessToken: () => string;
  readonly accessTokenUntil: Date;
  /** The consent after the refresh; its `id` or `validUntil` can differ from what was read before. */
  readonly consent: { readonly id: string; readonly validUntil: Date };
};

/** Why there is no access token. No variant holds a token, an id or a text from the bank. */
export type Sb1AccessError =
  | { readonly kind: "no-consent" | "consent-expired" | "busy" | "conflict" | "not-saved" | "storage" | "stored-invalid" }
  | { readonly kind: "refresh-failed"; readonly cause: Sb1TransportError };

export type Sb1AccessDeps = {
  readonly consents: ConsentRepository;
  readonly login: Pick<Sb1Login, "refreshTokens">;
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
  /** Cryptographically secure random bytes. */
  readonly randomBytes: (count: number) => Uint8Array;
};

/** Gets a new access token with one refresh, and saves a new refresh token before it returns. */
export function refreshSb1Access(
  deps: Sb1AccessDeps,
  bankId: string,
  /** The `id` of the consent whose links the caller uses. */
  consentId: string,
): Promise<MoneyResult<Sb1Access, Sb1AccessError>>;

/** The options of the login from facts and config; for every command that uses this route. Pure. */
export function sb1LoginOptions(
  facts: FactIndex,
  config: Sb1Config,
  bank: BankConfig,
): MoneyResult<
  Sb1LoginOptions,
  { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string } | { readonly kind: "bank-key-missing" }
>;

/** The options of the reader from facts and config; for every command that asks this route for data. Pure. */
export function sb1ReaderOptions(
  facts: FactIndex,
  config: Sb1Config,
): MoneyResult<Sb1ReaderOptions, { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string }>;
```

### Stored document of an SB1 bank

One document per bank, in the table of `src/store/SPEC.md` § Consents, sealed like the others. There is no migration, no new key and no change
to `src/store`.

```ts
// Internal; not exported from index.ts. <instant> as in § Stored document.
type StoredAccess = {
  readonly route: "sb1";
  /** The access that imports use. */
  readonly current: {
    readonly id: string;                    // 32 lower-case hex digits
    readonly refreshToken: string | null;   // secret; null once the bank has refused it
    readonly validUntil: string;            // <instant>: the end that the app counts
    readonly links: readonly { readonly accountId: string; readonly accountKey: string; readonly matchKey: string | null }[];
  } | null;
  /** The claim of the process that refreshes now; `until` is an <instant>. */
  readonly refreshing: { readonly claim: string; readonly until: string } | null;
  /** A new login whose accounts are not linked yet. */
  readonly unlinked: { readonly refreshToken: string; readonly validUntil: string } | null;
  /** The latest possible end of each access that the app does not use or does not know (<instant>). */
  readonly mayBeOpen: readonly string[];
};
```

- **Two kinds of document.** A document that is an object with its own key `route` is judged as a `StoredAccess`; every other one by § Stored
  document. So a document of an aggregator bank keeps its form, and no document is rewritten. The kind follows from the document alone, never
  from the config.
- **Check on read.** Exactly these keys and types, in the document and in each object in it. `route` is `"sb1"`. `id` and `claim` have the form
  `^[0-9a-f]{32}$`. A refresh token has 1 to 8192 characters from `!` to `~`. `links` is not empty; account ids and account keys are not empty,
  and each occurs once. A `matchKey` is null or any text. `refreshing` is null when `current` is null. An `<instant>` may have passed. Anything
  else is `stored-invalid`, for every command of either route. It is never repaired; only `revoke --forget` replaces it.
- **Change.** The rules of "Change" and "Details of a change" in § Stored document hold: newest document, at most 3 tries, check, save. Each
  change drops the entries of `mayBeOpen` that are not after `now`, and `unlinked` when its `validUntil` is not after `now`. A claim that has run
  out is not dropped.
- **Empty** means that `current`, `refreshing` and `unlinked` are null and `mayBeOpen` has no entry. An empty document of either kind counts as
  empty for both routes, and a change then starts from the empty document of its own route. `revoke --forget` always saves the empty document of
  § Stored document.
- **Never stored**: the access token, `state`, the code, the pasted address, the client id and secret, and an account's name or number.

**After the adapter of a bank was changed in the config** the store can hold a document of the other route that is valid and not empty. The app
cannot use it or end what it stands for, because the settings and the secret for it are gone. So:

- `give` and `revoke` refuse in step 7 of § Start of a command, with `<bank>: what is stored is for the other route; remove it with revoke --forget`.
  `status` and `status --check` write that line on `err` and no line on `out` for this bank, send no request for it, and end with exit code 2. This
  holds for both routes.
- To end an aggregator session properly, the user puts the earlier adapter back in the config and runs `revoke`.
- `readSb1Consent` gives `consent` null and no links for a document of an aggregator bank, and `refreshSb1Access` gives `no-consent`.
- `readBankConsent` gives the `id` and `validUntil` of a `StoredAccess` too, and always `links` `[]` for it. So a route never gets an id of the
  other one: an import over the aggregator finds no linked account. The alerts still warn, and `status` then says what to do.

### Reading for a run and for the alerts

`readBankConsent(consents, bankId, accountIds)` keeps its signature. For an SB1 bank the alerts get from it:

- **`validUntil`**: the end that the app counts. It is the `refreshTokenUntil` of the adapter: counted from the last login while it is unknown
  whether a refresh gives a new period [?] (fact `sb1.personal_client.refresh_rolls_forward`), and from the refresh once the fact is `yes`. An
  answer with an end of its own can make it earlier. When the bank refuses the refresh token, it becomes the time of that refusal, so
  `consentAlerts` then reports "consent ended".
- **`id`**: stays the same at a refresh that keeps the end or makes it earlier, and when the bank refuses the token. So each warning is sent once.
  It changes at every login, and at a refresh that makes the end later than the stored one: a warning of the earlier period must not silence one
  of the new period.

`readSb1Consent` gives the same `id` and `validUntil`, also when the end has passed, and the links with their account keys by the rules of
§ Reading for an import (order, an id asked for twice, an id without a link). Both read the document once, write nothing and read no clock. An
error of the store gives `storage`, and a wrong `bankId` rejects as in the store.

### Getting an access token

`refreshSb1Access` does this for one bank. `REFRESH_CLAIM_MS` is 660000, a technical constant: more than the longest `request_timeout_ms` that
the config allows.

1. **Prepare.** It asks for 16 random bytes twice: for the claim, and for an id that step 4 may need.
2. **Claim.** One change checks the newest document, in this order, and refuses without a save and without a request:
   1. an empty document, one of the other route, or `current` null: `no-consent`;
   2. `current.id` is not `consentId`: `conflict`;
   3. `refreshToken` is null, or `validUntil` is not after `now`: `consent-expired`;
   4. `refreshing` holds a claim that counts: `busy`. A claim counts while `now` < `until` ≤ `now` + `REFRESH_CLAIM_MS`. The second limit is for a
      clock that was set back.

   Else it saves `refreshing` with the claim and `until` = `now` + `REFRESH_CLAIM_MS`. An error of the change is returned with its kind, and no
   request is sent.
3. **Request.** `login.refreshTokens` is called once, with the refresh token and the end that the change of step 2 found.
4. **Save.** One change on the newest document. "Still the same" means: `current` has the id it had in step 2, and its refresh token is the one
   that was sent, or null.

   | Answer | Condition | Change | Result |
   |---|---|---|---|
   | a grant | still the same | `refreshToken` and `validUntil` are those of the grant; the new id when that end is later than the stored `validUntil`; the own claim goes | the access token |
   | a grant | not the same | the end of the grant is added to `mayBeOpen` when it is after `now`; the own claim goes | `conflict` |
   | `consent-expired` | the id is the same, the stored token is the one that was sent, and the claim is the own one | `refreshToken` null; `validUntil` is the earlier of itself and `now`; the claim goes | `consent-expired` |
   | `consent-expired` | anything else | the own claim goes | `conflict` |
   | any other error | none | the own claim goes | `refresh-failed` with that error |

   A claim of another process always stays. When the newest document is a valid one of the other route that is not empty, nothing is saved: after
   a grant and after `consent-expired` the result is `conflict` at once, and after any other error it is `refresh-failed` with that error. The end of
   a grant cannot be noted then.
5. **When the save fails.** After a grant, a change that fails with `storage` or `conflict` is made again after `sleep(1000)`, at most 5 times in
   all, because the only copy of a new refresh token is in memory. After that the result is `not-saved`; `stored-invalid` is returned at once. The
   access token is then not given out. After the other answers a failed change is not made again and does not change the result: the claim runs
   out by itself. So after `consent-expired` the result is that of the row that was judged last, although it was not saved, and `consent-expired`
   when no document could be judged because none could be read.

- An access token is returned only after step 4 has been saved, also when the refresh token stayed the same.
- An exception of `now`, `sleep`, `randomBytes` or `login` is passed on, and random bytes of another length count as one. The stored token has
  then not been replaced by anything but the one received for it.
- The kinds `state-mismatch` and `code-refused` cannot come from a refresh. If one does, it counts as `invalid-response` "shape".

**What can go wrong between two steps**

| What happens | What is stored | What follows |
|---|---|---|
| The process ends after the claim, before or after the request | the token that was sent, and the claim | `busy` until the claim has run out; then the next refresh sends that token. When the bank has replaced it and refuses the old one [?], the user logs in again |
| The answer is lost (time-out, 5xx, an answer that cannot be read) | the token that was sent, no claim | `refresh-failed`; the next refresh sends it again. The rest as above |
| The new token cannot be saved | the token that was sent, and the claim | `not-saved`; the rest as above |
| Two processes refresh at the same time | what the first one saves | the second gets `busy` and sends nothing |
| A process is held up until its claim has run out, and another one has refreshed | the token of the other one | the late process discards its own: `conflict` |
| `give`, `revoke` or `revoke --forget` in between | what that command saved | `conflict`; no token comes back into use |

Whether the token that was sent still works after a lost answer is unknown [?] (fact `sb1.personal_client.api.token_answer`). The rules hold in
both cases.

**Which failures need a new login**

| Error | New login | Meaning for a run |
|---|---|---|
| `no-consent`, `consent-expired` | yes: `give <bank>` | nothing is fetched until then |
| `busy`, `conflict` | no | try again at the next run |
| `refresh-failed`, `not-saved` | not known yet | try again at the next run; only `consent-expired` then means a new login |
| `storage` | no | a problem of the bank for this run |
| `stored-invalid` | yes, after `revoke --forget` | a problem of the bank for this run |

For an account that was tried, "the next run" is the run at its next sync time, because the attempt is saved before the token is asked for. After any of these errors no other account
of the bank is asked for in that run. The outcome that each error gives is in `src/ingest/SPEC.md` § SB1 route, Errors of `access` (T183).

**How an import run uses it** (for the follow-up tasks of ingest and the import command). It reads consent and links with `readSb1Consent`, and
decides which accounts are due. Only when a request is to be sent does it call `refreshSb1Access`, once, and it goes on with the `consent` of the
result. It calls it again only when `accessTokenUntil` has passed or the bank refuses the access token. The access token stays in memory. It never
comes into a line, an error, a stored raw answer or an argument of a process.

### Options of the login

`sb1LoginOptions` reads these facts in this order and reports the first one that fails, with its id only. "Unknown" and "invalid" are as for
`aggregatorOptions`: the value "unknown" or an id that is not in the file, and a wrong form or unit. The ids start with `sb1.personal_client.`.
While one of the first eight is unknown, no login and no refresh is possible, and nothing is sent.

| Option | Fact | Unit and form |
|---|---|---|
| `authorizeUrl`, `tokenUrl` | `api.authorize_url`, `api.token_url` [V] | text; the address of `src/adapters/sb1/SPEC.md` § Options and facts |
| `clientAuthentication` | `api.client_authentication` [L] | text; `body` or `basic` |
| `scope` | `api.login_scope` [?] | text; `none` gives null; else one or more words of characters from `!` to `~` without `"` and `\`, with one space between them |
| `bankParameter` | `api.bank_parameter` [L] | text; `none` gives null; else a name `^[A-Za-z0-9._-]{1,64}$`, and the value is `banks[].bank_key` |
| `grantRefusedCodes` | `api.grant_refused_codes` [L] | text; one or more codes `^[A-Za-z][A-Za-z0-9_.-]*$` with one space between them, no repeats |
| `accessTokenMinutes`, `refreshTokenDays` | `access_token_lifetime` [V], `refresh_token_lifetime` [V] | minutes, days; `^[1-9][0-9]{0,4}$` |
| `refreshRollsForward` | `refresh_rolls_forward` [?] | true only for the text `yes`; everything else gives false and is never an error |
| `refreshEndField` | `api.refresh_end_field` [?] | a name as for `bankParameter`; `none`, "unknown", a missing fact and any other form give null and are never an error |

- When the fact names a bank parameter and the bank has no `bank_key`, the result is `bank-key-missing`, after all facts have been read.
- `requestTimeoutMs` is `request_timeout_ms` of the config, which `loadConfig` has checked.

### Options of the reader

**T190:** from the code task of `src/adapters/sb1/SPEC.md` § Cut lists on, `rowLimit` and its fact are gone from this section and from Q1, Q5, Q6 and W14, and an unknown row limit
stops nothing. SL14 is then about the first four facts, because the fifth is `account_id_stable`. The table "Approved text that changes" there says what holds in each place. Since 2026-12-31 `api.login_scope` has the value `none` [L], so the row limit is the only unknown fact that stops `give` today.

`sb1ReaderOptions` (T178) reads these facts in this order and reports the first one that fails, with its id only. "Unknown" and "invalid" are as for
`sb1LoginOptions`. The ids start with `sb1.personal_client.`, and each has the unit `text`; another unit gives `fact-invalid`. The value "unknown" is
looked at before the unit.

| Option | Fact | Form |
|---|---|---|
| `baseUrl` | `api.base_url` [V] | the form of `baseUrl` in `src/adapters/sb1/SPEC.md` § Facts and options of the reader |
| `accept` | `api.accept_header` [V] | the form of `accept` there |
| `accountsRequest`, `transactionsRequest` | `api.accounts_request`, `api.transactions_request` [V] | the forms of the two requests there |
| `rowLimit` | `api.row_limit` [?] | `^[1-9][0-9]{0,8}$` |
| `accountKeyStable` | `api.account_id_stable` [?] | true only for the text `yes`; everything else, also a missing fact and another unit, gives false and is never an error |

- `maxRetries`, `retryBackoffMs` and `requestTimeoutMs` are `max_retries`, `retry_backoff_ms` and `request_timeout_ms` of the config, which `loadConfig`
  has checked. `max_pages` is not used.
- The function does not throw for an index from `loadFacts` or `parseFacts`. Options that it gives are accepted by `createSb1Reader`: a text that the
  reader would refuse gives `fact-invalid`, also one with a percent-encoded dot segment.
- Nothing can be fetched while the row limit is unknown, although the list of accounts does not use it: a reader is made with all its options, and
  a login that no import could use would only give a token that lies in the store.

### Details of the stored access (T155)

They settle what the four sections above leave open. No rule there changes.

**Document**

- The kind is decided by an own key named `route`, whatever its value: `{"route": null}` is judged as a `StoredAccess`, and is `stored-invalid`.
  Revision 0 is the empty document for both kinds. The stored value `null` with a revision of at least 1 is `stored-invalid`.
- The check covers the whole document, also the parts that the caller does not use. An instant may occur more than once in `mayBeOpen`.
- Until T156, the commands judged every document by § Stored document, so a `StoredAccess` was `stored-invalid` for them. From T156 on they
  judge it by its kind. No command can save one before `give` is built for this route.

**Refresh**

- Each try of a change reads `now()` once, after its load. `now` in the tables of § Getting an access token is that value. A refusal in step 2 saves
  nothing, so it drops no expired entry either.
- After a `revision-conflict` in step 2, the four checks are made again on the newest document. After the third one the result is `conflict`.
- Step 1 comes before the first load. When random bytes are missing or have another length, the promise rejects, nothing has been saved and nothing
  is sent.
- When `login.refreshTokens` throws, the promise rejects and step 4 is not done: the claim stays until it has run out.
- An exception from `consents` counts as `storage`, as in "Details of a change" of § Stored document. So a wrong `bankId` gives `storage` here, while
  the two functions that read reject.
- The word `conflict` has two meanings in steps 4 and 5. As the result in the table of step 4 it comes from a change that **was** saved, or after
  `consent-expired` from one that was only judged (step 5), and nothing is made again. The same holds for the document of the other route, for which
  nothing is saved. As the error of a change it means three times a `revision-conflict`, and after a grant the change is made again as step 5 says. Each
  time, the conditions of step 4 are judged on the document that is newest then, with the same grant, claim and new id.
- When the change of the second row of step 4 cannot be saved in 5 tries, the result is `not-saved` too.
- A grant whose end is not after `now` is saved and its access token is returned like any other. The next call then gives `consent-expired`.
- `cause` is the error of the adapter with only the keys of its type. The `consent` of a result is what step 4 saved.

**Options**

- The facts are read as in "Details (T073)" of § Start of a command. The value "unknown" is looked at before the unit, so it gives `fact-unknown` with any unit.
  The unit of `access_token_lifetime` must be `minutes` and that of `refresh_token_lifetime` `days`; any other unit gives `fact-invalid`.
- For the last two facts of the table a wrong unit counts as "any other form": false and null.
- `bank.adapter` is not checked, and neither is a `bank_key` that the login does not need: it is left out of the options.
- The function does not throw for an index from `loadFacts` or `parseFacts`. Options that it gives are accepted by `createSb1Login`.

### The commands for an SB1 bank

`io.http` serves both adapters: the client of the aggregator's adapter takes every request that this adapter sends (`GET` and `POST`) and follows
the same rules. So `ConsentCommandIo` and `main.ts` do not change. The log lines have the form `call <op>, status <n or ->, attempt <n>`. The
client id and secret come from `createClient` with the text of the bank's `credentials_ref`; `invalid-credentials` is handled as for the aggregator.

**Start** (§ Start of a command). Refusals have exit code 1.

| Command | Steps | What differs for an SB1 bank |
|---|---|---|
| `give` | 1 to 8 | step 3: at least one configured account, `adapters.sb1` is there (else `<bank>: adapters.sb1 is not set`), and its `redirect_url` has no parameter `state`, `code` or `error`; no `checkBank`. Step 4: `loadFacts`, `sb1LoginOptions` and then `sb1ReaderOptions` (T178); `bank-key-missing` gives `<bank>: bank_key is not set`; no consent length. Step 5: `createClient` |
| `status`, `status --check` | as now | an SB1 bank adds no step and no refusal: what it needs is read just before its request |
| `revoke` | 1, 2, 3, 5, 6, 7, 8 | no facts and no credentials, because nothing is sent. Step 5 reads only the store path and key |
| `revoke --forget` | as now | an SB1 bank is a configured bank |

**`give`** (T178) has the steps of § Give and renew, with these differences. The accounts come from `listAccounts` of the adapter
(`src/adapters/sb1/SPEC.md` § Fetching). § Details of give says the rest.

1. *Start, address and paste.* `loginUrl` makes the address; no request is sent. The rules for the address and the paste are unchanged, with
   `adapters.sb1.redirect_url`. The redirect has the parameters `code` and `state` after an approval [L]; that it has `error` after a refusal is [?]
   (fact `sb1.personal_client.api.login_request`). These names are used, and an address without them is not usable. The line of "Telling the user" is written for an earlier access that
   is still usable, because it is unknown whether a new login ends the earlier one [?] (fact `sb1.personal_client.api.new_login_effect`).
2. *Note the exchange.* `now` + `refreshTokenDays` + 1 day is added to `mayBeOpen`. The extra day keeps it from being too early.
3. *Exchange.* `exchangeCode`. After `code-refused`, `state-mismatch`, `rate-limited` or `client-error` with a status from 400 to 499 the note is
   removed. After any other error it stays. Each is reported as `exchange failed: <kind>`, and step 7 follows.
4. *Save the login.* One change puts the new refresh token and its end in `unlinked`, in place of what is there, and replaces the note by that end.
   If it fails, the note stays, the access token is not used, and step 7 follows.
5. *Link.* The accounts are asked for once with the access token. An error, also for an answer that is malformed or too large, is reported as
   `<bank>: listing the accounts failed: <kind>`, and step 7 follows. Then § Linking holds, with the account key in place of the uid. An account
   without a known currency counts as one in another currency. While it is unknown whether an account keeps its id after a new login [?] (fact
   `sb1.personal_client.api.account_id_stable`), the adapter gives no `matchKey`, so there is no suggestion and the user answers each question.
6. *Use it.* One change makes the login `current`, with a new id, and clears `unlinked`, `refreshing` and the entry of step 4 in `mayBeOpen`. The
   end of the earlier access is added to `mayBeOpen` when its refresh token is not null and that end is after `now`. The result is `conflict`,
   without a save, when `unlinked` does not hold this refresh token, or when the links of `current` are not those read at the start (null and null
   are the same). A refresh in between changes neither, so it does not disturb a renewal.
7. *Clean up.* When step 6 did not succeed, one change clears `unlinked` if it still holds this refresh token. Nothing is sent, and there is no
   check after a renewal. The summary follows.

The end of a login in `unlinked` needs no line of its own: step 4 saves it in `mayBeOpen` in the same change, and only step 6 takes it out. So
`status`, `revoke` and `revoke --forget` have it in their line about access that may last, also after a crash during the linking.

**`status`** shows an SB1 bank in config order between the others, with the same lines: `usable until`, `expired on` or `no consent`, and each
account. When `mayBeOpen` has an entry after `now`, the last line is `<bank>: access that the app no longer uses may last until <time>; end it at the
bank by hand`, with the latest one. `no bank uses the aggregator` is written only when no bank of the config uses either route. An id that is not in
the config is judged by the kind of its document.

**`status --check`** refreshes, because that is the only way to ask this bank. It follows the steps of § Status, for an SB1 bank like this:

- The bank needs a request when `current` and its refresh token are not null, also when the counted end has passed. That is how the user of the app
  can see whether the access outlives the counted end. Only here does step 2 of § Getting an access token not look at `validUntil`.
- Before the request it reads the facts file, the options and the credentials. When that fails, it writes `check failed: ` with `config-missing` (no
  `adapters.sb1`), `facts-unreadable`, `fact-unknown <id>`, `fact-invalid <id>`, `bank-key-missing`, `invalid-credentials` or the kind of the secret's
  error, sends nothing, shows the lines of `status`, and goes on with the next bank. The exit code is 2.
- After a refresh that succeeded, the last line is `<bank>: checked, active until <time>` with the stored end, or, when that end is not after `now`,
  `<bank>: checked, active after the end that the app counts`. After `consent-expired` it is `<bank>: checked, not active`. Each alone gives exit code 0.
- Any other error gives `check failed: <kind>`, with the kind of the cause for `refresh-failed`, and exit code 2.
- There is nothing to end: § Ending sessions is not done.

**`revoke`** cannot end the access at the bank. Whether the API has a request for it is unknown [?] (fact `sb1.personal_client.api.revocation`); while it
is, none is sent. With an empty document it writes `nothing is stored`. Else one change sets `current`, `refreshing` and `unlinked` to null, and adds the
end of `current` to `mayBeOpen` when its refresh token is not null and that end is after `now`. From then on the app holds no token, and imports find no
consent. The lines of `status` follow. The exit code is 0 when the change was saved; else `not saved: <kind>` is written and it is 2.

**`revoke --forget`** works as in § Revoke for either kind of document. For a `StoredAccess` the line after `removed from the store` is the one about
access that may last, with the latest of the entries of `mayBeOpen` and the end of a `current` with a refresh token, when that is after `now`. It has no
count.

At the bank, the user ends the access by deleting the client in the developer portal [L] (fact `sb1.personal_client.api.revocation`;
`docs/runbooks/sb1-personal-client.md`).

**Output.** Every line of § Output and § Messages can also be about an SB1 bank, except those about sessions. New on `out`: the line about access that may
last, and `checked, active after …`. New on `err`: `listing the accounts failed: <kind>`, the lines about accounts that this route cannot import and
about a list with errors (T178), the new texts after `check failed: `, `adapters.sb1 is not set`, `bank_key is not set`, and the line about the other route. The rules of § Exit codes hold; a saved claim counts as a change.

### Details of status and revoke (T156)

They settle what § The commands for an SB1 bank leaves open for `status`, `status --check`, `revoke` and `revoke --forget`. No rule there changes.
"The other-route line" is `<bank>: what is stored is for the other route; remove it with revoke --forget`.

**Stored document**

- Each command first decides the kind of the document, then checks it by the rules of that kind. One that is not valid gives the same line as
  before, `the stored consent cannot be read: stored-invalid`, whatever its kind.
- When a change of a command finds a newest document of the other route that is valid and not empty, it saves nothing, is not made again, and has the
  error `conflict`. This holds for both routes. It can only happen when another process has used another config in between.
- The other-route line is written at most once per bank and run, as is the line about a document that cannot be read.

**`status --check`** for an SB1 bank, in this order:

1. Load the document. When it cannot be read or is of the other route, its line is written, and the next bank follows.
2. The bank **needs a request** when `current` and its refresh token are not null.
3. The stop signal is handled as in step 3 of `status --check` in § Status, together with the aggregator banks: `stopped by a signal` is written at most
   once per run. A bank that is left out gets the lines of `status`.
4. A bank that needs no request gets the lines of `status` from step 1 and no `checked` line. Its document is not changed, also when it has expired
   entries. No facts and no credentials are read for it.
5. For the others these are read in this order, and the first one that fails gives the one `check failed` line: `adapters.sb1`, the facts file,
   `sb1LoginOptions`, the text of `credentials_ref`, `createClient`. The lines of `status` from step 1 follow.
6. One refresh, for the `id` of the document of step 1. `refreshSb1Access` stays as it is: the command uses the same steps through an internal function
   that differs only in not looking at `validUntil` in step 2 of § Getting an access token. No export is added. The access token is not used, and
   `accessToken()` is not called.
7. The document is loaded again. When it cannot be read or is of the other route, only its line is written. Else the lines of `status` follow, and then
   the `checked` line, when there is one. Both are judged with one reading of `now`, made after the refresh.

- `checked, active until <time>` has the end that the refresh saved, also when another command has changed the document since.
- `no-consent`, `conflict`, `busy`, `not-saved`, `storage` and `stored-invalid` are written as `check failed: <kind>`. `consent-expired` gives
  `checked, not active`, also when it comes from step 2 of the refresh because another process was refused in between.
- `facts-unreadable` can be seen only when the config has no aggregator bank: with one, step 4 of § Start has already refused.
- A refresh that has begun is finished, with its tries to save, also after a stop signal.
- An exception after a claim was saved gives exit code 2. One before the first request or saved change of the run gives 1, as in § Exit codes.

**`revoke`** for an SB1 bank:

- "Empty" is judged on the document of the start. For every other document the change is made on the newest one, so a login or a refresh that was saved
  in between is taken out of use too. The end that is added is then that of the newest `current`.
- When the change fails, `not saved: <kind>` is written, and the lines of `status` from the stored document follow. No stop signal is read after the start.
- When `current` has a refresh token and its counted end has passed, nothing is added to `mayBeOpen`: the app knows no later end.

**`revoke --forget`** takes the kind, the count and the end in its lines from the document that was replaced, not from the one at the start.

### Details of give (T178)

They settle what § The commands for an SB1 bank leaves open for `give`. The numbers are those of its steps there.

**Start**

- Step 3 checks in this order: the bank is in the config; it has a configured account; `adapters.sb1` is there; the parameters of its `redirect_url`.
- Step 4 reads the facts file once. The options of the login come first, then `bank-key-missing`, then the options of the reader. A failing fact gives
  `fact <id>: <unknown or invalid>`. So a fact that is unknown stops the command before an address is printed, and the run uses these options to its end.
- `now()` is read once in step 4. It only decides whether the earlier access is still usable, for the line of "Telling the user".
- Step 7 reads `current` with its links. Nothing in a valid document of this route refuses `give`, also not a claim or an `unlinked` that is left over.

**Before the exchange** (steps 1 and 2)

- The address of `loginUrl` is checked like that of the aggregator. One that breaks the rules gives `start failed: invalid-response`.
- `now()` is read once for the note, just before its change, and each try of the change adds the same instant.
- The stop signal is handled as in § Give and renew: before and after each question, and before and after the change of step 2. The line is
  `stopped before the exchange`, and a note that was saved is removed.
- When the attempt ends here, no login exists. Step 7 changes nothing, the summary follows, and the exit code is 2.

**Exchange and save** (steps 3 and 4)

- A kind that cannot come from an exchange (`consent-expired`) counts as `invalid-response` "shape": the note stays.
- When the note stays, the line about access that may last comes once, on `out` in the summary, with the end of the note.
- Once the exchange has begun, a stop signal is read again only after the change of step 4. When it is true then, the list of accounts is not asked for:
  `not linked: stopped`, and step 7 follows.

**The list of accounts** (step 5)

- `listAccounts` is called once; the adapter repeats its `GET` by its own rules. `access-refused` is reported like any other error, without a refresh.
- Before the first question, and before `not linked: nothing-to-link`, these lines are written on `err`, in this order and each only when it applies.
  None of them changes the exit code:
  1. `<bank>: <n> accounts in another currency`: accounts of the list whose `currency` is not NOK, null included;
  2. `<bank>: <n> accounts without an id`: `accountsWithoutKey`;
  3. `<bank>: <n> accounts that this route cannot import, such as credit cards`: `accountsWithoutOwner`. An ordinary account that the bank
     lists without an owner is counted here too;
  4. `<bank>: the bank reported errors with the list of accounts; an account can be missing`: `incomplete` is true.
- The number in a prompt is the place in `accounts`, so an account that the adapter only counts leaves no gap.
- **An account that is missing from the list**, whether `incomplete` is true or not, cannot be linked. When it is linked in the earlier access and still
  configured, the overview has `changed: <account id> is not linked any more`, and only `yes` saves. Without an earlier link it is under `not linked: …`. To
  keep the links in use, the user stops the command or skips every account, and tries again later. The app never takes over a link of the earlier
  access: its account key belongs to an account that the new login did not show.
- The suggestions and the rules of "Details of a changed link" use the `matchKey` of the list and of the earlier links, as for the aggregator. The
  adapter gives either every account a match key, equal to its account key, or none.

**Use and clean up** (steps 6 and 7)

- The new id is asked for once, before the change. The end of the earlier access is that of the newest `current`.
- "The same links" means the same entries in the same order, each with the same account id, account key and match key.
- A login whose end has passed during the linking was dropped from `unlinked`, which gives `conflict`.
- Step 7 makes a change only when that of step 4 was saved. When the newest document does not hold this refresh token in `unlinked`, or is of the other route,
  nothing is saved and no line is written. A change that fails gives `not saved: <kind>`.
- The entry of step 4 in `mayBeOpen` stays when step 6 did not succeed, so the summary says until when the new login may last.

**Summary and exit code**

- The document is loaded again. The lines of `status` follow, and when step 6 did not succeed `the consent that imports use was not changed` on `err`.
- The exit code is 0 when step 6 was saved and the document could then be read. The line about access that may last does not change it.
- An exception before the first saved change or request gives `unexpected error` and 1, a later one 2; loadings and questions do not count. No summary follows it.
  When an entry of this run may still be in `mayBeOpen`, that of the note or of step 4, the line about access that may last is written on `err` with its
  instant. When step 4 was saved, step 6 was not and step 7 has not begun, step 7 is then tried once.

### Acceptance criteria of this section

Tests use a store in a temporary directory, synthetic facts, a fixed clock, a fake `ask`, and the real adapter on a fake `HttpClient` that plays the bank.
Every token is invented. No test sends a request outside the machine. SL1 to SL6 are for the first code task, SL7 to SL9 and SL13 for the second (T156),
SL10, SL11 and SL14 to SL16 for the third (T178); SL12 holds for each. T178 also has CC1 and CC2 as amended. T156 also has CC15 to CC18, CC29 and CC30 as amended. Its tests write each `StoredAccess` through the
store, because no command can save one yet. The first code task is T155. It also has CC1, CC13 and CC23 as amended, and CC21 for V1 to V6, P1 to P9 and F1 to F15.
In its tests, what a command would save (F11, F14 and F15 among them) is saved through the store, because no command handles this route yet.

- [ ] SL1 **Document.** The document `A` is read by `readSb1Consent` and `readBankConsent`. Each change of it that breaks one rule of "Check on read" gives
      `stored-invalid` from both: each key missing, one more key in each object, a wrong type, `route` `"SB1"`, an id of 31 digits, an empty token, one with
      a space and one of 8193 characters, no links, an account id or account key twice, an instant without milliseconds, and `refreshing` with `current`
      null. A token of 8192 characters is valid.
- [ ] SL2 **Reading.** V1 to V6 give the stated results. No call changes a row, and no result holds a refresh token, a match key or a claim. For `Bank-A` both
      functions reject with `RangeError`. With the clock of the machine after `validUntil`, V2 and V3 give the same.
- [ ] SL3 **Options.** `sb1LoginOptions` gives P1 to P9. For each of the first eight facts, "unknown" and a missing fact give `fact-unknown` and a wrong unit
      gives `fact-invalid`, each with the full id. With two failing facts the first in the order of the table is reported. No error holds a part of a value.
- [ ] SL4 **Refresh.** F1 to F3 give the stated document and result. At the moment of the request the stored document has the claim and still the token that
      is sent; when the function resolves it has the new token and no claim. Exactly one request is sent, and the access token is in no stored document.
- [ ] SL5 **Failures.** F4 to F9 and F12 give the stated result, document and number of requests. A document that is not valid gives `stored-invalid`, and a
      closed store `storage`, without a request. `JSON.stringify` and `util.inspect` of every result and error hold no token. Random bytes of another length,
      for either of the two calls, make the promise reject without a save or a request. When `login` throws, the promise rejects and the stored document is `A`
      with the claim.
- [ ] SL6 **In between.** F10, F11 and F13 to F15 give the stated result and document, with two open stores that take turns. When the save after a grant
      fails four times and then succeeds, the result is the access token. When a process ends after the claim, another one gets `busy`, and once the claim has
      run out it sends a request with the stored token.
- [ ] SL7 **Status.** T1, T2 and T8 to T10 give the stated lines and exit codes. `status` sends no request and changes no row, also without `adapters.sb1`,
      the facts file and the credentials.
- [ ] SL8 **Status with check.** T3 to T7 give the stated lines, exit codes and documents. A failure of an SB1 bank before or during its request does not stop
      the check of the next bank. After a stop signal no further SB1 bank is refreshed. A bank without `current`, or with a refresh token that is null, gets no
      request, and its credentials are not read.
- [ ] SL9 **Revoke and forget.** R6 to R11 give the stated lines, exit codes and documents, and send no request, also when the facts file and the credentials
      are missing. When the change of `revoke` fails, `readSb1Consent` still gives the consent, and the exit code is 2.
- [ ] SL10 **Login.** W1 to W3, W9, W10, W12 and W15 give the stated requests, lines and documents. The rules of § Give and renew for the address, the three
      pastes and the questions hold. When the code is exchanged, `mayBeOpen` already holds the note, and when the list of accounts is asked for, `unlinked`
      already holds the refresh token and `mayBeOpen` its end. A refresh by another process during the linking of W2 gives no `conflict`, and the new login is
      used (W15). The exchange has the code of the paste and the configured `redirect_url`.
- [ ] SL11 **Login that does not succeed.** Each refusal in the table of **Start** gives 1, no request and no change; with two causes, the first one in the
      order of § Details of give is reported. W4 to W8, W11, W13, W14, W16 and W17 give the stated result. After a
      failed list of accounts, a failed save in step 4 or 6, and a stop at each question, `current` is unchanged, `unlinked` is null unless its own change
      failed, and the exit code is 2. A `revoke`, a `revoke --forget` or another `give` that is saved during the linking gives `not saved: conflict`, and what
      it saved stays.
- [ ] SL12 **Secrecy and wiring.** With markers as tokens, code, state, client id and secret, claim, account keys, match keys, names, number ends and texts
      from the bank, no line holds one (the bank's address, with the client id and the state, aside), and no file in the store directory holds one as UTF-8.
      The module's index file exports only the names of § Public API and of "Functions for a run" that are built, and the module imports only what § Imports and
      disk allows. Every example that belongs to the task passes as a test, and fixtures carry `"_synthetic": true` where they have a place for it.
      For T155, which writes no line, this is about the results, the errors and the log entries of the adapter: none holds a marker, except that `accessToken()`
      gives the access token and `readSb1Consent` the account keys. The stored files are checked after each of F1 to F15.
      For T156 it is about every line of the runs of T1 to T17 and R6 to R19, and the stored files after each. The markers are then the tokens, the client
      id and secret, the claim, account keys, match keys and texts from the bank. T156 adds no name to the index file.
      For T178 it is about every line of the runs of W1 to W17, R20 and R21, and the stored files after each, with all the markers of the first sentence.
      Names and number ends then occur only in prompts. T178 adds `sb1ReaderOptions` to the index file and no other name.
- [ ] SL13 **Status and revoke, details (T156).** T11 to T17 and R12 to R19 give the stated lines, requests, documents and exit codes. The other-route line
      of T9 comes with `status --check` too, without a request and without reading `credentials_ref`. `config-missing`, `facts-unreadable`,
      `fact-unknown <id>`, `fact-invalid <id>`, `bank-key-missing`, the kind of a secret's error and `invalid-credentials` each give their `check failed`
      line, and with several causes only the first in the order of step 5. Until T178 `give` refuses an SB1 bank in the config with the message of step 3 of
      § Start, no request and no change. When `http` throws during the refresh, the result is `unexpected error` and 2, and the claim is still stored. When
      `randomBytes` throws and the run has sent and saved nothing, it is `unexpected error` and 1, and the document is unchanged.
- [ ] SL14 **Options of the reader (T178).** `sb1ReaderOptions` gives Q1 to Q8. For each of the first five facts, "unknown" and a missing fact give
      `fact-unknown` and a wrong unit gives `fact-invalid`, each with the full id. With two failing facts the first in the order of the table is reported. No
      error holds a part of a value. For any texts in the facts the function does not throw, and `createSb1Reader` accepts the options that it gives.
- [ ] SL15 **Give, details (T178).** For each error of the exchange the note is removed or stays as step 3 says. A stop signal before the exchange sends no
      request and leaves no note; one that comes during the exchange gives `not linked: stopped`, no `GET`, `unlinked` null and exit code 2. `http` that throws
      during the exchange, or during the request for the list, gives `unexpected error`, the line about access that may last on `err`, exit code 2 and
      `unlinked` null. `randomBytes` that throws for `state` gives `unexpected error` and 1, without a change. `y` does not save the overview of W10, and `yes`
      does. When another process has replaced `unlinked`, step 7 saves nothing. R20 and R21 give the stated lines and documents.
- [ ] SL16 **Refresh, two results (T178).** F16 to F18 give the stated result and document. This needs no change of the code.

### Invariants of this section

The § Invariants above are about aggregator banks. For SB1 banks these hold, as property tests over sequences of refreshes and commands of two processes that
take turns at every read, save and request, with a fake bank that replaces the refresh token or not, and any one request or save that fails. T155 tests all but the
one about `status`, `revoke` and `revoke --forget`: its sequences have refreshes, and documents that the test saves as a `give` or a `revoke` would. The later code
tasks add their commands: T156 adds `status`, `status --check`, `revoke` and `revoke --forget`, and its test still saves what a `give` would. T178 adds the
command `give`, with generated answers and lists of accounts, a stop or an exception at any point, and a process that ends after any one request or save.

- **No older token.** A stored refresh token is replaced only by the one received for it, by null after the bank refused it, or by a `give`. When no answer is
  lost, no save fails and no claim runs out, the stored token is the newest one that the bank gave for this login.
- An access token is returned only when the refresh token that goes with it is in the store. No stored document holds an access token.
- While a claim counts, and until a `give` or `revoke` clears it, no other process sends a refresh for that bank. `refreshSb1Access` sends at most one request.
- With `refreshRollsForward` false, `validUntil` is never later than the last login plus `refreshTokenDays`.
- At a refresh the `id` changes exactly when `validUntil` becomes later than the stored one. No id occurs for two logins.
- For every document, `readBankConsent` and `readSb1Consent` agree on `consent`, except that the second gives null for a document of an aggregator bank.
- `status` and `status --check` never change the links. `status`, `revoke` and `revoke --forget` send no request for an SB1 bank.
- After a `revoke` or `revoke --forget` of an SB1 bank with exit code 0, and until the next login, its stored document holds no refresh token (T156).
- No function or command changes the document of another bank, or one of the other route that is not empty, except `revoke --forget`.
- The only requests for an SB1 bank are the `POST` to the token address and the `GET` for the list of accounts. No transfer or payment address is asked for.
- **No login without a word** (T178). With `refreshRollsForward` false, for each login that the fake bank gave tokens for and whose refresh token it has not
  refused: while its counted end is after `now`, that end is the one of `current`, or it is not after the latest entry of `mayBeOpen`. The only exception is
  a login that `revoke --forget` removed from the document.
- For an SB1 bank, `give` sends at most one `POST`, and only after its note was saved. `links` changes only in step 6 of `give`, in `revoke` and by `--forget`.
- After a `give` that ended by itself and whose saves did not fail, `unlinked` does not hold its refresh token. Exit code 1 means no request and no change.
- A `give` with exit code 2 has not changed `current`, unless only the reading of the document after step 6 failed or an exception came after it.

### Synthetic examples of this section

Setup: `bank-a` (adapter `sb1`) with the accounts `acc-001` and `acc-002`; time zone `Europe/Oslo`; `adapters.sb1.redirect_url`
`https://app.example/consent/callback`. The options are those of the adapter's examples: 5 minutes, 20 days (not the values of the facts),
`refreshRollsForward` false, `refreshEndField` null, `grantRefusedCodes` `["invalid_grant"]`. `ID` is `000000000000000000000000000000a1`. `NEW` is
`{"access_token":"AT-2","token_type":"Bearer","refresh_token":"RT-2"}`. `A` is the document after a login on `2026-03-01T10:00:00Z`:

```json
{ "route": "sb1",
  "current": { "id": "000000000000000000000000000000a1", "refreshToken": "RT-1", "validUntil": "2026-03-21T10:00:00.000Z",
    "links": [ { "accountId": "acc-001", "accountKey": "K-1", "matchKey": "m1" }, { "accountId": "acc-002", "accountKey": "K-2", "matchKey": null } ] },
  "refreshing": null, "unlinked": null, "mayBeOpen": [] }
```

`D` is the document of an aggregator bank from § Synthetic examples, "`readBankConsent` (T073)".

Reading, for `bank-a`:

| # | Stored | Call | Result |
|---|---|---|---|
| V1 | nothing | both functions, `["acc-001"]` | `consent` null, `links` `[]` |
| V2 | `A` | `readSb1Consent`, `["acc-002", "acc-009", "acc-001", "acc-002"]` | `ID` until 2026-03-21T10:00:00Z; acc-002 → K-2, acc-001 → K-1 |
| V3 | `A` | `readBankConsent`, `["acc-001"]` | `ID` until 2026-03-21T10:00:00Z; `links` `[]` |
| V4 | `D` | `readSb1Consent`, `["acc-003"]` | `consent` null, `links` `[]` |
| V5 | `A` with `current` null | both functions, `["acc-001"]` | `consent` null, `links` `[]` |
| V6 | `A`, after `close()` | both functions, `["acc-001"]` | `storage` |

Options. The setup has the facts `authorize_url` `https://login.example/authorize`, `token_url` `https://login.example/token`, `client_authentication` `body`,
`login_scope` `none`, `bank_parameter` `none`, `grant_refused_codes` `invalid_grant`, 5 minutes, 20 days, and the last two "unknown"; `request_timeout_ms` is
10000 and the bank has no `bank_key`:

| # | Change | Result |
|---|---|---|
| P1 | none | the two addresses, `"body"`, `scope` and `bankParameter` null, 5, 20, false, `refreshEndField` null, `["invalid_grant"]`, `requestTimeoutMs` 10000 |
| P2 | `refresh_rolls_forward` is `yes`; `refresh_end_field` is `syn_end` | as P1 with true and `"syn_end"` |
| P3 | `refresh_rolls_forward` is `perhaps`; `refresh_end_field` is `two words` | as P1 |
| P4 | `bank_parameter` is `syn_bank`; `bank_key` is `bank-x` | as P1 with `{name: "syn_bank", value: "bank-x"}` |
| P5 | `bank_parameter` is `syn_bank` | `bank-key-missing` |
| P6 | `token_url` is `http://login.example/token` | `fact-invalid`, `sb1.personal_client.api.token_url` |
| P7 | `client_authentication` is `form`, and `login_scope` is "unknown" | `fact-invalid`, `sb1.personal_client.api.client_authentication` |
| P8 | `grant_refused_codes` is `a a` | `fact-invalid`, `sb1.personal_client.api.grant_refused_codes` |
| P9 | `refresh_token_lifetime` is `0`, or `20` with the unit `minutes` | `fact-invalid`, `sb1.personal_client.refresh_token_lifetime` |

Options of the reader (T178). The setup has the facts `base_url` `https://api.example`, `accept_header` `application/json`, `accounts_request`
`/syn/accounts?all=true`, `transactions_request` `/syn/transactions?account={account}&from={from}&to={to}`, `row_limit` `3` and `account_id_stable`
"unknown", all with the unit `text`. In the config `max_retries` is 2, `retry_backoff_ms` 1000 and `request_timeout_ms` 10000:

| # | Change | Result |
|---|---|---|
| Q1 | none | the five values of the facts with `rowLimit` 3 as a number, `accountKeyStable` false, 2, 1000, 10000 |
| Q2 | `account_id_stable` is `yes` | as Q1 with true |
| Q3 | `account_id_stable` is `perhaps`, or is missing, or has the unit `days` | as Q1 |
| Q4 | `base_url` is `https://api.example/` | `fact-invalid`, `sb1.personal_client.api.base_url` |
| Q5 | `row_limit` is "unknown" | `fact-unknown`, `sb1.personal_client.api.row_limit` |
| Q6 | `row_limit` is `0`, `03` or `1.5` | `fact-invalid`, `sb1.personal_client.api.row_limit` |
| Q7 | `transactions_request` has no `{to}`, and `accept_header` is "unknown" | `fact-unknown`, `sb1.personal_client.api.accept_header` |
| Q8 | `accounts_request` is `/syn/../x` or `/syn/%2e%2e/x` | `fact-invalid`, `sb1.personal_client.api.accounts_request` |

Refresh. The store holds `A`, the clock stands at `2026-03-11T10:00:00Z`, the call has `ID`, and the answer is `NEW` unless stated. The claim then ends at
`2026-03-11T10:11:00.000Z`:

| # | Situation | Result | Stored afterwards |
|---|---|---|---|
| F1 | none | `AT-2` until 10:05:00Z; `ID` until 2026-03-21T10:00:00Z | `A` with `RT-2` |
| F2 | `refreshRollsForward` true | `AT-2`; a new id until 2026-03-31T10:00:00Z | `A` with `RT-2`, that id and that end |
| F3 | `NEW` without `refresh_token` | `AT-2`; `ID` until 2026-03-21T10:00:00Z | `A` |
| F4 | 400 `{"error":"invalid_grant"}`; then a second call | `consent-expired` twice; one request in all | `A` with `refreshToken` null and `validUntil` `2026-03-11T10:00:00.000Z` |
| F5 | 503 | `refresh-failed`, `server-error` 503 | `A` |
| F6 | 429 with `retry-after: 60` | `refresh-failed`, `rate-limited` 60 | `A` |
| F7 | no answer in time | `refresh-failed`, `network` "timeout" | `A` |
| F8 | the clock at `2026-03-21T10:00:00Z` | `consent-expired`; no request | `A` |
| F9 | every save after that of the claim fails | `not-saved`; `sleep(1000)` 4 times | `A` with the claim |
| F10 | the store holds `A` with a claim of another process until 10:11:00.000Z; the clock at 10:10:59.999Z / at 10:11:00.000Z / at 09:59:59.999Z | `busy` without a request / `AT-2` / `AT-2` | unchanged / `A` with `RT-2` / `A` with `RT-2` |
| F11 | during the request another process saves the document of R6 | `conflict` | `A` with `current` null and `mayBeOpen` with `2026-03-21T10:00:00.000Z` twice |
| F12 | the store holds nothing / `D` / `A`, and the call has another id | `no-consent` / `no-consent` / `conflict`; no request | unchanged |
| F13 | two calls at the same time | one as F1, the other `busy`; one request | `A` with `RT-2` |
| F14 | the answer comes when the claim has run out and another process has saved `RT-3` for `RT-1` with the same end | `conflict` | `A` with `RT-3`, and `mayBeOpen` with `2026-03-21T10:00:00.000Z` |
| F15 | the answer comes when the claim has run out and another process has sent `RT-1` and was refused | `AT-2`; a new id until 2026-03-21T10:00:00Z | `A` with `RT-2` and that id |
| F16 (T178) | during the request another process saves `D`; the answer is `NEW` / that of F4 / 503 | `conflict` / `conflict` / `refresh-failed`, `server-error` 503; no `sleep` | `D` |
| F17 (T178) | the answer of F4; every save after that of the claim fails / every load after it fails too | `consent-expired` for both | `A` with the claim |
| F18 (T178) | the answer of F4; during the request another process saves the document of R6, and every save after that fails | `conflict` | the document of R6 |

Commands without a login. The clock stands at `2026-03-11T10:00:00Z` and the store holds `A` unless stated. `LINKED` is `bank-a: acc-001 linked` and
`bank-a: acc-002 linked`, `NOT` the same with `not linked`, and `LASTS` is `bank-a: access that the app no longer uses may last until 2026-03-21 11:00; end it
at the bank by hand`. The lines of other banks and of the adapter's log are left out:

| # | Command and situation | Lines and stored document | Exit |
|---|---|---|---|
| T1 | `status` | `bank-a: usable until 2026-03-21 11:00`, `LINKED` | 0 |
| T2 | `status`, empty store | `bank-a: no consent`, `NOT` | 0 |
| T3 | `status --check`, `NEW` | the lines of T1, `bank-a: checked, active until 2026-03-21 11:00`; stored as in F1 | 0 |
| T4 | `status --check` on `2026-03-25T10:00:00Z`, `NEW` | `bank-a: expired on 2026-03-21 11:00`, `LINKED`, `bank-a: checked, active after the end that the app counts`; stored as in F1 | 0 |
| T5 | `status --check`, the answer of F4 | `bank-a: expired on 2026-03-11 11:00`, `LINKED`, `bank-a: checked, not active`; stored as in F4 | 0 |
| T6 | `status --check`; the fact of `tokenUrl` is unknown | on `err` `bank-a: check failed: fact-unknown sb1.personal_client.api.token_url`; the lines of T1; no request | 2 |
| T7 | `status --check`, the answer of F5 | on `err` `bank-a: check failed: server-error 503`; the lines of T1; stored: `A` | 2 |
| T8 | `status`; the store holds `D` for `bank-a` | on `err` `bank-a: what is stored is for the other route; remove it with revoke --forget`; nothing on `out` for `bank-a` | 2 |
| T9 | `status`; the store holds `A` for `bank-b`, an aggregator bank | the line of T8 for `bank-b` | 2 |
| T10 | `status`; the store holds `A` for `bank-x`, which is not in the config | the lines of T2 for `bank-a`; at the end `bank-x: stored, but not in the config` | 0 |
| R6 | `revoke bank-a` | `bank-a: no consent`, `NOT`, `LASTS`; `A` with `current` null and `mayBeOpen` `["2026-03-21T10:00:00.000Z"]` | 0 |
| R7 | `revoke bank-a` after F4 | `bank-a: no consent`, `NOT`; the document is empty | 0 |
| R8 | `revoke bank-a`, empty store | `bank-a: nothing is stored`; no row | 0 |
| R9 | `revoke --forget bank-a` | `bank-a: removed from the store`, `LASTS`; the empty document of § Stored document | 0 |
| R10 | `revoke bank-a`; the store holds `D` for it | on `err` the line of T8; nothing changes | 1 |
| R11 | `revoke --forget bank-a`; the store holds `D` for it | `bank-a: removed from the store`, `bank-a: sessions that may be open until 2026-05-30 12:00: 1`; as R9 | 0 |

More of these commands (T156), with the same setup. `bank-b` is the aggregator bank of § Synthetic examples, with `acc-003` and `acc-004`. `OTHER` is the line
of T8, and `E` is the empty `StoredAccess`: `route`, three times null, and `mayBeOpen` `[]`. A stored document that is not named does not change:

| # | Command and situation | Lines and stored document | Requests | Exit |
|---|---|---|---|---|
| T11 | `status --check`; `A` with a claim of another process until `2026-03-11T10:11:00.000Z` | on `err` `bank-a: check failed: busy`; the lines of T1 | none | 2 |
| T12 | `status --check`; the store holds the document of F4; the secret of `credentials_ref` is missing | `bank-a: expired on 2026-03-11 11:00`, `LINKED`; no `checked` line | none | 0 |
| T13 | `status --check`; no `adapters.sb1`, no facts file, and no aggregator bank in the config | on `err` `bank-a: check failed: config-missing`; the lines of T1 | none | 2 |
| T14 | `status --check` on `2026-03-25T10:00:00Z` with `refreshRollsForward` true, `NEW` | `bank-a: usable until 2026-04-14 12:00`, `LINKED`, `bank-a: checked, active until 2026-04-14 12:00`; stored: `A` with `RT-2`, a new id and the end `2026-04-14T10:00:00.000Z` | `POST` token | 0 |
| T15 | `status --check`, `NEW`; during the request another process saves the document of R6 | on `err` `bank-a: check failed: conflict`; `bank-a: no consent`, `NOT`, `LASTS`; stored as in F11 | `POST` token | 2 |
| T16 | `status --check`; `bank-b` has a usable consent too; a stop signal comes right after the start | on `err` `stopped by a signal` once; the lines of `status` for both banks | none | 2 |
| T17 | `status`; the store holds the empty document of § Stored document for `bank-a` and `E` for `bank-b`, each with revision 2 | the lines of T2; `bank-b: no consent` and its accounts `not linked`; nothing on `err` | none | 0 |
| R12 | `revoke bank-b`; the store holds `A` for it | on `err` `OTHER` for `bank-b` | none | 1 |
| R13 | `give bank-b`; the store holds `A` for it | as R12; no question is asked | none | 1 |
| R14 | `revoke --forget bank-b`; the store holds `A` for it | `bank-b: removed from the store`, `LASTS` for `bank-b`; stored: the empty document of § Stored document | none | 0 |
| R15 | `revoke bank-a`; every save fails with `storage` | on `err` `bank-a: not saved: storage`; the lines of T1 | none | 2 |
| R16 | `revoke bank-a`; after the start another process saves `D` for it | on `err` `bank-a: not saved: conflict`, then `OTHER`; nothing on `out`; stored: `D` | none | 2 |
| R17 | `revoke bank-a` on `2026-03-25T10:00:00Z` | `bank-a: no consent`, `NOT`; stored: `E` | none | 0 |
| R18 | `revoke --forget bank-x`; the store holds `A` for it, and it is not in the config | `bank-x: removed from the store`, `LASTS` for `bank-x`; stored as in R14 | none | 0 |
| R19 | `give bank-b` as in G1, with its clock; the store holds `E` for it with revision 1 | as G1 | as G1 | 0 |

A login that was left over (T178). The store holds `A` with `unlinked` `{"refreshToken": "RT-8", "validUntil": "2026-03-30T10:00:00.000Z"}` and `mayBeOpen`
`["2026-03-30T10:00:00.000Z"]`, as after a crash during the linking. `LASTS-30` is `LASTS` with `2026-03-30 12:00`:

| # | Command | Lines and stored document | Requests | Exit |
|---|---|---|---|---|
| R20 | `revoke bank-a` | `bank-a: no consent`, `NOT`, `LASTS-30`; stored: `E` with `mayBeOpen` `["2026-03-30T10:00:00.000Z", "2026-03-21T10:00:00.000Z"]` | none | 0 |
| R21 | `revoke --forget bank-a` | `bank-a: removed from the store`, `LASTS-30`; stored as in R9 | none | 0 |

Logins (T178). The facts and the config are those of the two examples of options above, so the adapter gives no match key unless `account_id_stable` is `yes`. The
fake bank answers an exchange with `{"access_token":"AT-9","token_type":"Bearer","refresh_token":"RT-9"}`, and the list of accounts with `LIST`:

```json
{ "accounts": [
  { "key": "K-1", "name": "Example Current", "accountNumber": "00000001111", "owner": {}, "currencyCode": "NOK" },
  { "key": "K-2", "name": "Example Savings", "accountNumber": "00000002222", "owner": {}, "currencyCode": "NOK" } ] }
```

`B` is `A` with both match keys null, and `K` is `A` with the match keys `K-1` and `K-2`. `good` is a paste with the right `state` and a code. W1, W4 to W6, W12,
W13 and W16 are on `2026-03-01T10:00:00Z` with an empty store, the others on `2026-03-11T10:00:00Z` with `B`, each unless stated. The lines with the address and
those of the adapter's log are left out. Every example with exit code 2 also has `bank-a: the consent that imports use was not changed` on `err`:

| # | Situation | Answers | Requests | Result |
|---|---|---|---|---|
| W1 first login | `give bank-a` | `good`, `1`, `1`, `y` | `POST` token, `GET` accounts | exit 0; the lines of T1; stored: `B` with `RT-9` and an id of its own |
| W2 renewal | `give bank-a` | `good`, `1`, `1`, `y` | as W1 | exit 0; first `bank-a: approving can end the consent in use at once; finish the renewal to keep imports going`; at the end `bank-a: usable until 2026-03-31 12:00`, `LINKED`, `LASTS`; stored: `B` with `RT-9`, a new id, the end `2026-03-31T10:00:00.000Z` and `mayBeOpen` `["2026-03-21T10:00:00.000Z"]` |
| W3 stop while linking | as W2 | `good`, null | as W1 | exit 2; `not linked: stopped`; the lines of T1, then `LASTS` with `2026-03-31 12:00`; stored: `B` with `mayBeOpen` `["2026-03-31T10:00:00.000Z"]` |
| W4 code refused | 400 `{"error":"invalid_grant"}` | `good` | `POST` token | exit 2; `exchange failed: code-refused`; the document is empty |
| W5 time-out | no answer to the exchange | `good` | `POST` token | exit 2; `exchange failed: network`; `LASTS` with `2026-03-22 11:00`; `mayBeOpen` is `["2026-03-22T10:00:00.000Z"]` |
| W6 no list | the list of accounts gives 503 at every attempt | `good` | `POST` token, `GET` accounts with the adapter's retries | exit 2; `listing the accounts failed: server-error 503`; `current` and `unlinked` are null; `mayBeOpen` is `["2026-03-21T10:00:00.000Z"]` |
| W7 other route | the store holds `D` for `bank-a` | none | none | exit 1; the line of T8; nothing changes |
| W8 revoked meanwhile | `revoke bank-a` is saved at the last question of W2 | as W2 | as W1 | exit 2; `not saved: conflict`; `current` and `unlinked` are null; `mayBeOpen` has the ends of both logins |
| W9 keys that stay the same | as W2 with `K`; `account_id_stable` is `yes` | `good`, empty, empty, `y` | as W1 | exit 0; the questions suggest `acc-001` and then `acc-002`; the lines of W2; stored: `K` with the changes of W2 |
| W10 list with errors | as W2; the list has only the entry of `K-1`, and `"errors": ["E"]` | `good`, `1`, `yes` | as W1 | exit 0; on `err` `bank-a: the bank reported errors with the list of accounts; an account can be missing`; the overview is below; at the end `bank-a: usable until 2026-03-31 12:00`, `bank-a: acc-001 linked`, `bank-a: acc-002 not linked`, `LASTS`; stored: as W2 with only the link of `acc-001` |
| W11 the same, stopped | as W10 | `good`, `1`, null | as W1 | exit 2; the line of W10, `not linked: stopped`; the rest as W3 |
| W12 accounts left out | `LIST` with `K-2` in `EUR`, and with the entries `{"key":"K-3","currencyCode":"NOK"}` and `{"key":42,"owner":{}}` | `good`, `1`, `y` | as W1 | exit 0; on `err`, in this order, `bank-a: 1 accounts in another currency`, `bank-a: 1 accounts without an id`, `bank-a: 1 accounts that this route cannot import, such as credit cards`; `bank-a: usable until 2026-03-21 11:00`, `bank-a: acc-001 linked`, `bank-a: acc-002 not linked`; stored: as W1 with only the link of `acc-001` |
| W13 nothing to link | the list has only the entry of `K-3` in W12 | `good` | as W1 | exit 2; the third line of W12, `not linked: nothing-to-link`; `bank-a: no consent`, `NOT`, `LASTS`; `mayBeOpen` is `["2026-03-21T10:00:00.000Z"]`, the rest of the document is empty |
| W14 a fact of the reader | `row_limit` is "unknown" | none | none | exit 1; only `fact sb1.personal_client.api.row_limit: unknown`; no address; nothing changes |
| W15 refreshed meanwhile | at the last question of W2 another process does a refresh with the answer `NEW` | as W2 | as W1, and the `POST` of the other process | as W2 |
| W16 login not saved | every save after that of the note fails with `storage` | `good` | `POST` token | exit 2; `not saved: storage`; `bank-a: no consent`, `NOT`, `LASTS` with `2026-03-22 11:00`; stored as in W5 |
| W17 empty list with errors | as W2; the list is `{"accounts":[],"errors":"E"}` | `good` | as W1 | exit 2; the line of W10 on `err`, then `not linked: nothing-to-link`; the rest as W3 |

The overview of W10 (the space at the end of the last line is not shown here):

```text
account 1: Example Current …1111 -> acc-001
not linked: acc-002
changed: acc-002 is not linked any more
yes saves, n starts again:
```

### Config options of this section

No option of its own. The table names what it reads; `src/config/SPEC.md` § SB1 route options (T154) has the type and default of the first four rows.
`accounts[]`, `sync.timezone` and `store` are read as before.

| Option | Use here | Synthetic example |
|---|---|---|
| `adapters.sb1.redirect_url` | the page the bank sends the user back to; it need not exist | `"https://app.example/consent/callback"` |
| `adapters.sb1.request_timeout_ms` | time limit of one request | `10000` |
| `adapters.sb1.max_retries`, `adapters.sb1.retry_backoff_ms` (T178) | how often the `GET` for the list of accounts is sent again, and the wait before it | `2`, `1000` |
| `banks[].bank_key` | names the bank within the group, when the login needs it | `"bank-x"` |
| `banks[].credentials_ref` (existing) | the secret with the client id and the client secret; the app only reads it | `"secret:bank-a"` |
| `alerts.consent_warn_days` (existing) | the alerts use it for this route too | `[14, 3]` |

Technical constants: `REFRESH_CLAIM_MS` (660000), 5 tries of the save after a grant with 1000 ms between them, and 1 day on top of the note before an exchange.

### Existing rules and tests that change

Each of these is changed by the spec and tests phases of the code task named, and by no other. No rule for an aggregator bank with a document of its own route
changes. Until its task is merged, each command keeps its present behaviour for an SB1 bank: `give` and `revoke` refuse it, and `status` does not show it.

| Code task | Rule or criterion in this SPEC | Approved test or helper |
|---|---|---|
| Stored access (T155) | § Public API, § Imports and disk, and CC1: the lists of exports and imports | `consent-command.exports.test.ts`: the two lists of exports, the list `ALLOWED`, and the names of these tests ("those three", "the six index files"). CC31 there stays as it is |
| Stored access (T155) | § Reading for an import, CC13 and CC23: a valid `StoredAccess` is not `stored-invalid` | none: no test has a document with a key `route` |
| Status and revoke (T156) | § Purpose; § Start, steps 3 and 7 and the table of T077; § Status ("Without a bank on this route", "A bank in the config on another route"); § Revoke; § Output; § Messages; CC15 to CC18, CC29 and CC30 | `status.test.ts`, `status-check.test.ts`, `revoke.forget.test.ts`, `other.refusals.test.ts` and `other.output.test.ts`: `bank-a` counts there as a bank on another route |
| Status and revoke (T156) | § Invariants, "The new commands never send a `POST`" and "`current` changes only in …": then for aggregator banks only | `give.properties.test.ts`, when its config has an SB1 bank |
| Status and revoke (T156) | S1 to S6, R1 to R5 and E3 to E7: their lines leave out the SB1 banks of the config | `world` and the lists of forms in `tests/helpers/consent-give.ts`, and `configure` in `tests/helpers/consent-entry.ts`, as below the table; through them `entry.start.test.ts` and `entry.signals.test.ts`, only when they need it |
| Status and revoke (T156) | none: `give` still refuses an SB1 bank | `give.refusals.test.ts`: only the config of the case `bank-a` in the list of refused banks, and of the two cases in which `bank-b` has no account. They need an SB1 bank in the config; what they expect does not change |
| Give (T178) | § Purpose; § Start, steps 3 to 5; § Output; § Messages; CC2 ("on another route"); SL13 (`give` refuses an SB1 bank) | `give.refusals.test.ts`: only `bank-a` leaves the list of refused banks. `sb1-commands.test.ts`: only the block "SL13 give for an SB1 bank" goes. `give.output.test.ts`, only when the lists of forms need it |
| Give (T178) | § Public API and CC1: one more function | `consent-command.exports.test.ts`: only the two lists of exports and the names of their tests |
| Give (T178) | § Invariants of this section: `give` joins the sequences | `sb1-commands.properties.test.ts`: its `give` runs the command instead of saving a document, or a new file does so and this one stays as it is |
| Give (T178) | the new lines; the fake bank | `tests/helpers/consent-give.ts`: the lists of forms, the forms that a run of `give` may have for an SB1 bank, and what the checks of every run know of a `StoredAccess`; `tests/helpers/consent-sb1-commands.ts`: the answers to the exchange and to the `GET`. No check gets weaker for the other tests |

**The config of the consent tests** (T156). `setUp` and `writeConfig` in `tests/helpers/consent-give.ts` also serve the tests of the import, check and loan
commands, and some of those need `bank-a` or its account `acc-001`. So what these two functions write does not change. Recommended: `world` and `configure`,
which only the consent tests use, take out `bank-a`, its accounts and the loans that name them, before the edits of a test. Only a test that needs an SB1
bank puts one in.

### Out of scope of this section

Follow-up tasks, in the order in which they must be built. Those marked (adapter) are also listed in `src/adapters/sb1/SPEC.md` § Out of scope; each is one task:

- Follow-up task: SB1 adapter: login, tokens and HTTP client (T135) (adapter).
- Follow-up task: Config: settings of the SB1 route (T154) (adapter).
- Follow-up task: Consent command: stored access and refresh for the SB1 route (T155). SL1 to SL6 and SL12. No command changes.
- Follow-up task: Consent command: status and revoke for the SB1 route (T156). SL7 to SL9, SL12 and SL13.
- Follow-up task: SB1 adapter: fetching (spec) (T160) (adapter).
- Follow-up task: SB1 adapter: fetching (T177) (adapter). Its list of accounts is what `give` needs.
- Follow-up task: Consent command: give on the SB1 route (T178). SL10 to SL12 and SL14 to SL16, with § Options of the reader and § Details of give.
- Follow-up task: SB1 adapter: parsing and profiles (spec) (T179) (adapter). `give` does not wait for it.
- Follow-up task: SB1 adapter: parsing and profiles (T180) (adapter).
- Follow-up task: Ingest: route for the SB1 adapter (T184) (adapter). It takes the consent, the links and a function that gives the access token, and maps
  `Sb1AccessError` to its own outcomes. Specified in T183 (`src/ingest/SPEC.md` § SB1 route). T182 (§ Incomplete answer there) is built before it.
- Follow-up task: Import command: import the banks on the SB1 route (T186) (adapter). Specified in T185 (`src/import-command/SPEC.md` § Banks on the SB1 route). It uses
  `readSb1Consent`, `refreshSb1Access`, `sb1LoginOptions` and `sb1ReaderOptions`, as § Imports and disk of this SPEC allows.
- The runbook for the SB1 personal client (adapter), with the checks by hand of these commands and how the access is ended at the bank: done by T188.

Not planned here:

- A request that ends the access at the bank, until the fact `sb1.personal_client.api.revocation` is checked. It would need a change to the adapter's closed list
  of requests and a new look at ADR 0024.
- Moving a consent from one route to the other, and ending a session of the other route.
- Taking over the link of an account that is missing from the list of accounts, and asking for the list a second time when it has errors (T178). The user stops
  and tries again later.
- Sending the field `state` in the exchange. It would be a task for the adapter, only if the first login by hand is refused.
- Waiting for another process that refreshes: the caller gets `busy` and decides.
- Resuming an interrupted linking, a listener for the redirect, and opening a browser, as for the aggregator.
- Refreshing only to keep the access alive. An import run refreshes when it fetches, and nothing else does but `status --check`.
- Sending an alert (`src/alerts/SPEC.md`).

### Open questions of this section

- Whether a refresh gives a new period [?] (fact `sb1.personal_client.refresh_rolls_forward`). While it is unknown the app counts from the last login, so a warning
  comes too early, and imports stop at that end although the access may still work. T4 is how it can be seen by hand.
- Whether the refresh token that was sent still works after a lost answer [?] (fact `sb1.personal_client.api.token_answer`). At worst the user logs in again.
- Whether a new login ends the earlier one, and whether the bank ends the whole access when a replaced refresh token is used again [?] (new fact
  `sb1.personal_client.api.new_login_effect`). While it is unknown the user is told before the login that the consent in use can end, and a renewal that is stopped
  halfway can leave imports without access; the next refresh then gives `consent-expired`.
- Whether an account keeps its id after a refresh [?] (fact `sb1.personal_client.api.account_id_stable`). The spec of fetching (T160, `src/adapters/sb1/SPEC.md`
  § Fetching) says what happens while this is unknown: the link is used as it is stored. For an id that the bank no longer knows, the transactions give
  `client-error` 404 [L] and the balance `account-not-listed`, so nothing is imported for that account and the run says so; the user then logs in and links again.
  The fact itself stays open and is checked by hand before the first import. If ids do change at a refresh, links work only until the next refresh, and a spec task
  must first find another way to recognise an account.
- Of the first eight facts in § Options of the login only `api.login_scope` is still [?] (2026-12-29). It stops the login and the refresh, as
  `src/adapters/sb1/SPEC.md` § Open questions says. Of the first five in § Options of the reader only `api.row_limit` is [?]. It stops `give` too. Neither
  holds up building or testing `give`.
- Whether a list of accounts for ordinary accounts can always carry errors, for example about credit cards only [?] (`src/adapters/sb1/SPEC.md` § Open questions
  of fetching). The line about a list with errors would then come at every login, and the user would learn to ignore it.
- Whether up to 11 minutes of `busy` after a crash is short enough [U]. Imports run hours apart, so only a check by hand would notice it.
- When the access outlives the counted end [?], a `revoke` after that end writes no line about access that may last, because the app knows no later end
  [U: decision]. A `status --check` before the `revoke` shows whether the access still works; the runbook has to say so.
- An older store that is brought back from a backup can hold a refresh token that the bank has replaced since [L]. The refresh is then refused, and the user logs in
  again.
