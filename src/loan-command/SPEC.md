# Loan command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The command with which the user of the app enters the balance of each loan once a month and sees how it differs from the forecast
(roadmap G8). It is a composition root: it reads the instance config, the facts and the two store secrets, opens the store, asks its
questions in the terminal, and calls `loanBalances` (`src/store/SPEC.md` § Loan balances) and the functions of `src/loans/SPEC.md`
§ Monthly balances. What an entry holds, which one counts and how it is compared is the work of those two modules; this module repeats none
of it and computes no amount.

The command comes in parts, each tested and merged on its own:

1. `runLoanCommand`, with everything from the process injected (§ Loan command). Specified by T144, built by T146.
2. The entry file `main.ts`, the `package.json` script, how to start the command and the check by hand (§ Entry file). T150.
3. The runbook. T151.
4. The command `payments`, which shows the payments on each loan that were recognised in the stored records (§ Payments). Specified by T152, built by T164.
5. The command `year-end`, which compares a year's debt and interest with the figures of the pre-filled tax return (§ Year-end check). Specified by T166, built by T167.

## Public API (TypeScript signatures)

<a id="loan-command"></a>

### Loan command

All exports go through `src/loan-command/index.ts`.

```ts
/** Everything the loan command takes from the process; injected so tests need no real one. */
export type LoanCommandIo = {
  /** The command-line arguments after the program, for example ["enter", "loan-c"]. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Absolute path of the facts file. Only read. */
  readonly factsPath: string;
  /** Whether stdout is a terminal. `show` prints amounts and days only when it is. */
  readonly stdoutIsTerminal: boolean;
  /** Whether stdin and stdout are both a terminal. `enter` and `withdraw` need it. */
  readonly interactive: boolean;
  /** Writes one line to stdout. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr. */
  readonly err: (line: string) => void;
  /** Shows `prompt` in the terminal and reads one line, which is visible while it is typed. Null: stop signal or end of input. */
  readonly ask: (prompt: string) => Promise<string | null>;
  /** True once a stop signal has come. */
  readonly stopped: () => boolean;
  readonly now: () => Date;
};

/** Shows the balances, or enters or withdraws one; resolves with the exit code. Never rejects. */
export function runLoanCommand(io: LoanCommandIo): Promise<0 | 1 | 2>;
```

Internal, for this module and its tests only; not exported from `index.ts`:

```ts
import type { IsoDate, Money } from "../core/index.js";

/** src/loan-command/amount.ts: the typed amount as Money, or null when it is not usable (§ Amount). Pure. */
export function parseKroner(text: string): Money | null;

/** src/loan-command/day.ts: the calendar day of `now` in `timezone` (§ Day). Pure. */
export function dayIn(now: Date, timezone: string): IsoDate;
```

#### Arguments

| Arguments | Does |
|---|---|
| `show` | One line per configured loan about its newest balance, without amounts and days (§ Show) |
| `show --show-amounts` | The same with amounts, days and the rates of the forecast |
| `enter <loan>` | Asks for a day and an amount, and stores them after a `yes` (§ Enter) |
| `withdraw <loan>` | Asks for a day, and withdraws the balance that counts for it after a `yes` (§ Withdraw) |

`<loan>` is the `id` of a loan in the config. Anything else gives the usage message: no arguments, an unknown or repeated one, another order,
one too many, and a `<loan>` that is empty or starts with `-`. So a day or an amount is never taken from the arguments, which end up in the
shell history. A refusal never repeats an argument.

§ Payments adds a fourth command, `payments`, and says what it changes here and in the sections below. § Year-end check does the same for a fifth, `year-end`.

#### Start of a command

In this order. The first failure is a refusal: exit code 1 and its message (§ Messages). Nothing has then been printed on `out`, asked or
stored.

1. **Arguments** (§ Arguments).
2. **Terminal.** `show --show-amounts` needs `stdoutIsTerminal`, so that amounts and days do not end up in a file. `enter` and `withdraw`
   need `interactive`. Plain `show` needs neither. Nothing of the config, the facts, the secrets or the store has been read yet.
3. **Config**: `configPathFromEnv(env)`, then `loadConfig`.
4. **Loan.** `enter` and `withdraw`: `<loan>` is in `loans`. `show` without a configured loan prints `no loan is configured` and gives 0; it
   reads no fact and no secret and opens no store.
5. **Facts** (not `withdraw`): `loadFacts(factsPath)`.
6. **Secrets**: `openSecrets(env, repoDir)`, then `store.path_ref` as a path and `store.key_ref` as a key of 32 bytes.
7. **Store**: `openStore`. The key is overwritten with zeros once `openStore` has returned. From here on the store is closed before the
   command resolves, whatever happens.
8. **Stored balances of the loan** (`enter` and `withdraw`): `list`, then `readLoanBalances`. When either fails, the command refuses, because
   a new entry would not make the stored ones readable. `withdraw` also refuses when no balance counts for the loan. `show` reads the
   balances of each loan later (§ Show).

Opening the store can create or migrate its file, as with every command of the app (`src/store/SPEC.md` § Scenarios, Open).

#### Show

For each configured loan, one after the other in config order: `list` (once), `readLoanBalances`, then the comparison of the **newest**
balance, which is the last element of the list. All lines are made before the first one is written. `show` asks nothing, adds nothing, and
reads neither the clock nor `stopped`: a balance dated after today (§ Known limits) is shown like any other.

**Comparison of a balance.** The command calls `compareLoanBalances` with a list of the balance before it (if there is one) and the balance
itself, and uses the last element of the result. By the invariants of `src/loans/SPEC.md`, that equals the element for this balance in the
whole list. So amounts elsewhere in the list that cannot be compared do not matter. A `RangeError` from the call gives the error
`out-of-range` for this comparison (`src/loans/SPEC.md` § Comparison rules, Thrown errors); any other exception is an unexpected error.

The line of a loan. The second column is all that `show` prints; `show --show-amounts` adds the third directly after it:

| Result | Line | Added with amounts |
|---|---|---|
| no balance counts | `<loan>: no balance` | nothing |
| `first` | `<loan>: first balance` | `, <balance>` |
| `compared`, not `large` | `<loan>: compared, within tolerance` | `, <balance>, <forecast>` |
| `compared`, `large` | `<loan>: compared, large difference` | `, <balance>, <forecast>` |
| `no-forecast` | `<loan>: no forecast, <reason>` | `, <balance>, forecast from <day>`, and then `, <rate>` for `rate-unavailable` |
| `RangeError` | `<loan>: error, out-of-range` | `, <balance>` |
| `list` fails | `<loan>: error, storage` | nothing |
| `readLoanBalances` fails | `<loan>: error, stored-invalid` | nothing |

- `<balance>` is `balance <amount> kr on <day>`: the entered balance and its day.
- `<forecast>` is `forecast <amount> kr from <day>, payments <n>, difference <amount> kr`: `expected`, the day of `from`, `rows` and
  `difference`. A positive difference means more debt than the forecast. In `no-forecast`, `<day>` is the day of `from` too.
- `<reason>` is the `kind` of the error, followed by `, ` and its `reason` or its `field` when it has one: `rate-unavailable, no-period`,
  `invalid-terms, termMonths`, `term-ended`.
- `<rate>` is the error's `factId`, or its `prefix` when it has none. It is printed only with amounts, because it tells which published
  series the loan follows.
- `<amount>` is core's `toDecimalString`: kroner with two decimals, a point and no separators, with `-` when negative. `<day>` is the
  stored `YYYY-MM-DD`.

With amounts, a `compared` loan has one more line for each element of `rateSteps`, in order, directly after its own line:

- `<loan>: rate from payment <fromRow>: <percent> %, config` for a rate from the config, or
  `<loan>: rate from payment <fromRow>: <percent> %, fact <factId> [<label>]` with the fact's label as it is stored. `<percent>` is core's
  `rateToPercentString` of the yearly rate.
- When `carried` is not null, `, carried on, <reason>` follows, and then `, <factId>` when `carried` has one.

The command does not say why a difference is large. `docs/runbooks/monthly-loan-balances.md` names the usual causes.

#### Questions

Rules for every question of `enter` and `withdraw`:

- `now()` is read once, directly before the first question. **Today** is `dayIn(now, sync.timezone)` and stays the same for the whole command.
- White space around an answer is ignored, as `String.prototype.trim` removes it.
- An answer that is not usable gives its message on `err`, and the same question is asked again: at most 3 answers for the day and 3 for the
  amount. The message never repeats what was typed.
- When `stopped()` is true before or after an `ask`, that counts as null from `ask`.
- **Ending without storing.** Null from `ask`, a third unusable answer, and any answer but `yes` to the last question end the command. It
  writes `<loan>: nothing was stored` on `err` and gives exit code 2.

| Question | `prompt` |
|---|---|
| Day, `enter` | `day of the balance, YYYY-MM-DD, or Enter for today: ` |
| Day, `withdraw` | `day to withdraw, YYYY-MM-DD: ` |
| Amount | `debt in kroner, for example 1234567,89: ` |
| Confirmation | `type yes to store this: ` |

<a id="day"></a>

**Day.** Only the form `YYYY-MM-DD` with the digits 0 to 9 is accepted, because other forms can be read in two ways. For `enter`, an empty answer is
today. The command then calls `createLoanBalance` with this day, the balance null and today; its error says why a day is refused:

- another form, or `invalid-input`: `<loan>: the day is not usable: write it as YYYY-MM-DD`;
- `day-in-future`: `<loan>: the day is not usable: it is after today`.

For `withdraw`, a day for which no balance counts is not usable either: `<loan>: the day is not usable: no balance counts for it`.

`dayIn` gives the calendar day in the time zone, as `YYYY-MM-DD` in the Gregorian calendar. An invalid `Date`, a local year outside 1970 to
9999 (technical bounds, as in `src/ingest`) and an unknown time zone throw a `RangeError` whose message holds no value.

<a id="amount"></a>

**Amount.** `parseKroner` takes the debt in kroner. The text, without the white space around it, has at most 64 characters and this form:

- **Kroner**: digits 0 to 9 without separators, or in groups of three with one space between the groups; the first group has one to three
  digits. A space is U+0020, U+00A0, U+2009 or U+202F, as in text copied from a web page.
- **Øre**, optional: a comma or a point, then exactly two digits.

So `1234567`, `1 234 567,89` and `1234567.89` are usable. Everything else gives null, and `parseMoney` is only called for a text of this form.
Its `out-of-range` gives null too. In particular:

- **An amount that can be read in two ways is refused, never guessed**: `1.234` and `1,234` could be 1234 kroner or a little more than one
  krone. A point or comma is therefore never a separator between groups, also not in `1.234.567,89`.
- A sign is refused. A debt is entered without one, whatever the lender shows, and a lender that owes the user of the app money is entered as `0`.
- `kr`, one or three decimals, an exponent, other digits and an empty text are refused.

The message is `<loan>: the amount is not usable: write kroner without a sign, for example 1234567,89 or 1 234 567,89`.

#### Enter

1. The day, then the amount (§ Questions).
2. `createLoanBalance` with the day, the amount and today makes the document. It cannot fail here; if it does, that is an unexpected error.
3. **Summary on `out`, before anything is stored**:
   1. The lines of § Show with amounts for the new balance, compared as if it were stored: `readLoanBalances` of the documents read at the
      start with the new one after them, then § Show, "Comparison of a balance". So an amount with a digit too many shows a large difference before
      it is stored. No result of the comparison stops the entry.
   2. When a balance counts for this day already: `<loan>: replaces <amount> kr for this day; the older entry stays in the store`.
   3. When the loan has a balance for a later day: `<loan>: a newer balance is stored, for <day>`, with the newest day.
4. The confirmation. Only the exact text `yes` stores.
5. `add` with the document, called once. On success `<loan>: stored` on `out` and exit code 0. On an error `<loan>: not stored: <kind>` on `err` and exit
   code 2; it is not tried again.

Entering a day again is how a wrong amount is corrected: the entry that was added last counts. The same day and amount twice is allowed.

#### Withdraw

1. The day (§ Questions). The document is the result of `createLoanBalance` with this day, null and today.
2. Summary on `out`: `<loan>: withdraws the balance <amount> kr on <day>; the older entry stays in the store`.
3. Steps 4 and 5 of § Enter.

It is for a balance that was entered for the wrong day or the wrong loan. Afterwards no balance counts for that day until one is entered again.

#### Messages

On `err`, each line starts with `finance loans: `. A message of several lines is one call of `err` per line. Nothing else is written on
`err`. No line on `err` holds an amount or a day but the fixed example in the message for the amount, because `stderr` can go to a file.

| Cause | Rest of the line | Exit code |
|---|---|---|
| Arguments | `usage: show [--show-amounts] \| enter <loan> \| withdraw <loan>` (as written here, without the backslashes) | 1 |
| Terminal | `--show-amounts needs a terminal as standard output`; `enter needs a terminal`; `withdraw needs a terminal` | 1 |
| Config | the lines of `formatConfigIssues` | 1 |
| Loan | `the loan is not in the config` | 1 |
| Facts | `facts: cannot be read` | 1 |
| Secrets | the text of `formatSecretError` | 1 |
| Store | `store: <kind>`, with the kind of `StoreOpenError` | 1 |
| Stored balances | `<loan>: the stored balances cannot be read: <storage or stored-invalid>` | 1 |
| Nothing to withdraw | `<loan>: no balance to withdraw` | 1 |
| An unusable answer | the messages of § Questions | none by itself |
| Ended without storing | `<loan>: nothing was stored` | 2 |
| `add` gives an error | `<loan>: not stored: <kind>` | 2 |
| Exception | `unexpected error` | § Exit codes |

#### Exit codes

- **0**: `show` could read and compare every loan as far as there is something to compare, or the entry was stored. A large difference, `no forecast` and
  `no balance` do not change the code: the default tolerance 0 calls every difference large, and the lines say it.
- **1**: refused at the start, or an exception before `add` was called. Nothing was stored.
- **2**: a line of `show` says `error`; or `enter` or `withdraw` ended after the start without `<loan>: stored`.

#### Failures

- `runLoanCommand` never rejects. The text of an exception is never used.
- An exception before `add` is called gives `unexpected error` and 1: also one from `now`, `ask`, `stopped`, and from `out` while the summary
  is written, because nobody can confirm what was not shown.
- An exception from the call of `add` gives `unexpected error` and 2. It is then not known whether the entry was stored; `show --show-amounts`
  shows it.
- An exception from `err`, from `out` in `show` and after `add`, and from closing the store is ignored.
- An exception from `list` counts as `storage`, in every command. In `show` a loan with an `error` line does not affect the other loans.

#### Stop signal

`show` only reads, so it can be ended at any time. § Entry file, "Stop signals", says what the program does with a signal. In `enter` and `withdraw` a stop signal ends the open question with null. After the
`yes`, and once `stopped()` has been read as false, the entry is stored: it is one transaction, so it is there completely or not at all
(`src/store/SPEC.md` § Loan balances).

#### Input from outside

| Input | Missing, malformed or too large |
|---|---|
| Arguments | refused (§ Arguments) |
| Config, facts, secrets, store file | refused (§ Messages); the limits are those of `src/config`, `src/facts`, `src/secret-refs` and `src/store`. A missing store file is created |
| Stored entries | not valid or not readable: `error` for that loan in `show`, a refusal in `enter` and `withdraw`. Nothing is skipped or repaired. Their number has no limit here, as in `src/store` |
| Typed day and amount | not usable, asked again, at most 3 answers (§ Questions). A long text has no other effect than being unusable |
| End of input | nothing is stored, exit code 2 |
| A fact that a loan's rate needs is unknown, missing or has another unit | `no forecast, rate-unavailable, …`, or a rate that is `carried on`; never a default |

#### Loans that are not in the config

The store cannot name the loans that it holds entries of (`src/store/SPEC.md` § Out of scope, T128). So the entries of a loan that is no longer in
the config stay in the store and have no line, and `enter` and `withdraw` refuse its id. When a loan with the same id is in the config again, its
entries count again. A loan that replaces another therefore gets a new id (`src/loans/SPEC.md` § Known limits of the comparison).

#### Privacy

- Every line holds only what this section names. Never a nickname, a lender, a secret or a path (only the lines of
  `formatConfigIssues` name the config file), and never a text that was typed, but for the day and the amount in the summary, in the form of the app, and what
  "Privacy of `year-end`" names (§ Year-end check).
- Without `--show-amounts`, `show` holds only loan ids, fixed words, kinds, reasons and codes. So it tells that a loan has a balance, and
  whether the difference is large, but no amount, day, rate or fact id.
- The command contacts no bank and no Actual server, opens no port, and gives nothing to Actual Budget.

#### Imports and disk

`src/loan-command` imports only the index files of `src/core`, `src/config`, `src/facts` (only `loadFacts` and types), `src/secret-refs`, `src/store` (only
`openStore` and types) and `src/loans` (only `createLoanBalance`, `readLoanBalances`, `compareLoanBalances` and types). It imports no package and no `node:` built-in, adds no
dependency, and does not use the global `process`, a timer, `fetch` or the real clock. `Date` is used only for the value of `now()`. Disk is reached only through those
modules. Only the file `src/loan-command/start.ts` imports `src/secret-refs` (`src/secret-refs/SPEC.md` SR1). Nothing imports this module but its tests and
its entry file.

The one exception is the entry file `main.ts` (T150). It imports only this module's index file, the index file of `src/terminal`, `node:module` and `node:path`. It is the only file of
the module that uses the global `process`, `import.meta` and the real clock. It has no timer and no `fetch`.

#### Known limits

- The summary and the lines about an older entry are from the moment the store was read. When two commands for one loan run at the same time, both entries are stored and
  the last one counts, but neither command shows the other's.
- An entry for an earlier day also changes the comparison of the balance after it. The summary names the newer balance but does not compare it again.
- A balance that is dated after today, because the clock was wrong when it was entered, can be withdrawn only once that day has come.
- With one stored entry that is not valid, no balance of that loan can be shown or entered. The app has no repair for it.
- With a wrong store path in the secret, the command uses an empty store there, as the other commands do. Every loan then has `no balance`, and
  the summary of `enter` says `first balance`.

<a id="entry-file"></a>

### Entry file

`main.ts` is the program behind the command (T150). It exports nothing, and no other file imports it. It holds no logic of loans or balances: it gives `LoanCommandIo` the parts of the real process, and
everything else is `runLoanCommand`.

| Command | Runs |
|---|---|
| `pnpm finance:loans …` | `node --disable-sigusr1 src/loan-command/main.ts` with the same arguments |

It does these steps in order:

1. **Check the start.** Two checks, in this order. Each one that fails writes one line to stderr and ends with exit code 1, so there is never more than one line. No other file of the app has been loaded then.
   - **The flag.** When `process.execArgv` does not hold `--disable-sigusr1`, the line is `finance loans: start Node.js with --disable-sigusr1` (ADR 0017: the process holds the store key). It has then read no
     argument, variable or file. The flag in `NODE_OPTIONS` alone is refused too, because it is not in `process.execArgv` [L, `src/push-command/SPEC.md` § Entry file].
   - **The environment.** When `NODE_DEBUG` is set, whatever its value and also when it is empty, the line is `finance loans: unset NODE_DEBUG`. Node.js then writes lines of its own to stderr, with paths in them for some
     values [L, `src/check-command/SPEC.md` § Entry file]. The line never repeats the value. It has then read only this variable.

   `NODE_TLS_REJECT_UNAUTHORIZED` is not checked: this command makes no connection.
2. **Output.** An error of stdout or stderr, for example because the reading program or the terminal is gone, is ignored. Without a listener it would end the process halfway.
3. **Signals.** One `AbortController` takes every stop. The handlers of SIGINT, SIGTERM and SIGHUP call its `abort` and nothing else, and stay until the process ends.
4. **Load** this module's `index.ts` and that of `src/terminal`. As in `src/import-command/main.ts`, a relative `.js` specifier is retried as `.ts`. When loading fails, it writes `finance loans: unexpected error` and ends with
   exit code 1, without the error's text.
5. **Run** `runLoanCommand` with:

   | Field | Value |
   |---|---|
   | `args` | the arguments after the program file |
   | `env` | the process's environment |
   | `repoDir` | the repository's directory, from the location of `main.ts` and never from the working directory |
   | `factsPath` | `data/facts.json` in `repoDir` |
   | `stdoutIsTerminal` | `process.stdout.isTTY === true`, read in this step |
   | `interactive` | `process.stdin.isTTY === true` and `process.stdout.isTTY === true`, read in this step |
   | `out`, `err` | one line plus a line feed to stdout and stderr |
   | `ask` | the function of `createAsk` (`src/terminal/SPEC.md` § Terminal), called with the prompt and `{ hidden: false }` |
   | `stopped` | true once the `AbortController` has been aborted |
   | `now` | the present time |

   `createAsk` is called once, with `process.stdin`, `process.stdout`, the signal of the `AbortController`, and an `interrupt` that aborts it.
6. **End** with its result as the exit code. Steps 1 and 4 end in the same way: first wait until both outputs have taken everything or have failed, then `process.exit`. So all output arrives, and an open input cannot keep the
   process alive.

**Terminal.** Only the value `true` counts. A pipe, a file, `/dev/null` and a closed stream have no such value [L], and anything unexpected counts as no terminal. So a doubt never prints amounts or days, and never asks a question.
What is typed is visible, because the user of the app must be able to check it. The prompts are fixed texts without control characters (§ Questions), as `src/terminal/SPEC.md` § What the caller must do asks.

**Stop signals.** Ctrl+C is a SIGINT while a line is typed, and a character while `src/terminal` drops input before and after a line. Both abort the same `AbortController`, so both have the same effect. Closing the terminal gives a
SIGHUP, the end of the input, or both.

| When the first stop comes | Effect |
|---|---|
| before step 3 | the signal ends the process at once. No config, secret, fact or store has been read, and nothing is stored |
| while the files are loaded, or during the start of `enter` or `withdraw` | the start goes on, and a refusal keeps its message and code 1. Then no question is asked: `<loan>: nothing was stored`, code 2 |
| while a question is open, or between two questions | the question ends with null: `<loan>: nothing was stored`, code 2. What was typed is dropped and does not reach the shell |
| after the Enter of the `yes`, while `src/terminal` still drops input (about 100 ms) | the same: `stopped()` is read after the answer. Nothing is stored |
| later | the entry is stored completely, with `<loan>: stored` and code 0, or `add` fails, with its message and code 2 |
| during `show` | none: `show` writes all its lines and gives its own code |

- Later signals have no effect. A terminal and `pnpm` can both pass on one Ctrl+C [U], so a second signal does not mean that the user of the app wants more than the first.
- `show` is not ended by a signal, although that would be safe. `main.ts` does not know which command runs, because it reads no argument. `show` asks nothing and waits for nothing but the store, whose busy timeout is 1 second for each wait, so it ends by itself.
- SIGKILL, a crash and a power cut can come at any moment. The store then holds the entry completely or not at all (§ Stop signal). When `<loan>: stored` was not shown, `show --show-amounts` tells which.

**Known limits of the entry file.** With a terminal that is gone, `out` does not fail at once, so the summary can be written to nobody. No `yes` can come from that terminal then, so nothing is stored. The limits of the questions are those of
`src/terminal/SPEC.md` § Known limits.

The command opens no listening port and makes no connection.

§ Payments, further down, changes nothing in this section. § Year-end check changes no code of the entry file; it says what a stop signal does to `year-end`.

<a id="starting-the-command"></a>

#### Starting the command

Requirements for whoever starts the command. The app checks only `--disable-sigusr1` and `NODE_DEBUG`:

- Node.js gets `--disable-sigusr1` on its command line. Other options that open the inspector, such as `--inspect`, are not used, not even through `NODE_OPTIONS`. Nor are options that write the memory or a report of the process to a
  file, because the memory holds the store key and financial data, and nor is `NODE_DEBUG_NATIVE`, a second variable with which Node.js prints lines of its own [L].
- The environment has `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. No secret, day or amount is put in the environment or in an argument.
- A person starts it in a terminal. No scheduler starts it (§ Out of scope). The terminal is not recorded, because typed amounts are visible.

<a id="check-by-hand"></a>

#### Check by hand

The user of the app does this check once, **before first use**. It does not hold back the merge. No AI session and no automated test does it. It uses synthetic data only: a config with one invented loan with a rate from the config, a new store and
secrets made for the check, all outside this repository. The result of each step (`ok`, or a generic description of the problem) and the date go in the table of the task file of T150: never an amount, a day, a loan id or a path. Lines that
`pnpm` itself adds do not count in any step.

| # | Step | Expected |
|---|---|---|
| H1 | `pnpm finance:loans show` in a terminal | `<loan>: no balance` |
| H2 | `pnpm finance:loans enter <loan>`: a day in another form first, then a day in the past; paste two lines, an amount and a second one; then `yes` | the wrong day is refused once; everything typed is visible; the first amount is in the summary, and the second line answers nothing; `<loan>: stored`, exit code 0 |
| H3 | `show`, then `show --show-amounts` | the balance without and with its amount and day, as entered |
| H4 | `enter <loan>`, then Ctrl+C at the amount; again, with Ctrl+C at the last question; again, and close the terminal window at the amount | twice `<loan>: nothing was stored` and exit code 2; afterwards, also in a new terminal, `show --show-amounts` gives the lines of H3 |
| H5 | `withdraw <loan>` for the day of H2, then `show` | the summary names the balance; `<loan>: stored`, exit code 0; then `<loan>: no balance` |
| H6 | After each of H2, H4 and H5: type in the terminal, and look at the shell history | typing is visible as usual; nothing typed or pasted is waiting at the prompt of the shell; the history holds no day or amount |
| H7 | `node --disable-sigusr1 src/loan-command/main.ts show --show-amounts`, once with stdout to a file and once through a pipe to `cat` | both times only `finance loans: --show-amounts needs a terminal as standard output`; the file is empty |

If a step fails, a new task repairs it before first use.

<a id="payments"></a>

### Payments

Specified by T152, built by T164. A fourth command, `payments`, shows for each loan which payments the rules in the config recognised in the stored records, which records are unclear, and which payment days have no payment. It joins
`storedImportedTo` and `storedRecords` (`src/ingest/SPEC.md` § Imported day, § Stored records) with the four functions of `src/loans/SPEC.md` § Payment detection. What a payment is, how it is divided, which day is missing and what the
amounts add up to is the work of those functions. This module repeats none of it and computes no amount; it only counts.

The command only reads: it asks nothing, stores nothing, and reads neither the clock nor `stopped`. `show`, `enter` and `withdraw` keep their output.

**What it changes in the sections above.** § Show, § Questions, § Enter and § Withdraw are not about `payments`. What the other sections say about `show` holds for `payments` too, but for the changes in this table and the rules below.

| Section | Change |
|---|---|
| Public API | none: `runLoanCommand` and `LoanCommandIo` stay as they are, and nothing new is exported |
| § Arguments | the two forms below |
| § Messages | the usage message is `usage: show [--show-amounts] \| payments [--show-amounts] \| enter <loan> \| withdraw <loan>` (as written here, without the backslashes) |
| § Exit codes | "Exit codes of `payments`" below |
| § Imports and disk | also the index file of `src/ingest` (only `storedRecords`, `storedImportedTo` and types), and of `src/loans` also `findLoanPayments`, `divideLoanPayments`, `missingLoanPayments` and `totalLoanPayments` |
| § Entry file, § Check by hand | none: `main.ts` passes the arguments on and knows no command, and `payments` uses the terminal only as `show` does |

| Arguments | Does |
|---|---|
| `payments` | Numbers of payments, returns, unclear records and missing payment days for each configured loan, and why records are unclear; no amounts and no days |
| `payments --show-amounts` | The same with days, amounts, the estimated parts and the totals of each calendar year |

There is no argument for a loan or for a range of days: the command covers every configured loan and all stored records, and the totals are per calendar year.

#### Start of `payments`

The steps of § Start of a command as for `show`, in that order: arguments; terminal (only with `--show-amounts`, which needs `stdoutIsTerminal`); config; loan (without a configured loan `no loan is configured` and 0, and nothing more is read); facts; secrets; store.
Both forms need the facts, because both make the same calls and so give the same exit code.

#### Reading for `payments`

1. **Accounts.** Each account that is the `detection.from_account` of a loan is read once, one after the other, in the order in which the loans name them first. First `storedImportedTo`, called once; then `storedRecords`, called once, unless the
   first gave an error or null. In this order an import that runs at the same time can only add records that the imported day does not cover yet. The other way round, the day could cover records that were not read, and a payment would wrongly be missing.
2. **Payments unknown.** The loans of an account without a result are left out of every later step, and each has only the one line for it:
   - an error of either function: `storage` for any error of the store and for an exception, `stored-invalid` as it is;
   - null as the imported day: not imported. That is also so when records are stored for the account, because nobody can say which days they cover.
3. **Payments.** `findLoanPayments` is called once, with all other loans in config order and the records of all accounts that were read, in one list. A loan whose balances cannot be read (step 4) is in this call too: without it, a record that fits two
   loans would wrongly be given to the other one.
4. **Each of these loans**, in config order:
   1. Its stored balances, as in § Show: `list` once, then `readLoanBalances`. When either fails, the loan has only its error line, because both the estimate and the missing payment days depend on the balances. A loan without a balance goes on with an
      empty list.
   2. `divideLoanPayments` with these balances, all `payments` and the facts.
   3. **The days that the records cover**: `from` is the earliest `bookingDate` among all `booked` records of the loan's account, whatever they are for, and `to` is the imported day. When no booked record is dated on or before `to`, there are
      no such days. After a first import that was not complete, the first of these days can lack records (§ Known limits of `payments`, T182).
   4. `missingLoanPayments` with these days. Without them it is not called, and the number is `unknown`, never 0. So a payment from before the first stored record is never called missing (`src/loans/SPEC.md` § Missing payments, rule 1).
   5. `totalLoanPayments` once for each year that is shown (below), with 1 January to 31 December of that year.

   A `RangeError` from 2, 4 or 5 gives the loan only the error line `out-of-range`.

Any other exception, among them every `TypeError` of `src/loans`, is an unexpected error (§ Failures). All lines are made before the first one is written. A loan with an error or without an import does not affect the other loans.

#### Lines of `payments`

**Loan line.** One for each configured loan, in config order. The second column is all that `payments` prints; `--show-amounts` adds the third directly after it:

| Result | Line | Added with amounts |
|---|---|---|
| its account was not imported | `<loan>: payments unknown, not imported` | nothing |
| its account cannot be read | `<loan>: error, payments unknown, <storage or stored-invalid>` | nothing |
| its balances cannot be read | `<loan>: error, balances, <storage or stored-invalid>` | nothing |
| `RangeError` | `<loan>: error, out-of-range` | nothing |
| otherwise | `<loan>: payments <n>, returns <n>, unclear <n>, missing <n or unknown>` | `, records from <from> to <to>`; without days that the records cover `, no booked record up to <imported day>` |

The numbers are those of the loan's elements in the result of `divideLoanPayments` (returns are the ones of kind `return`), of the elements of `unclear` with the loan among their candidates, and of the missing payment days. A record that is unclear between
two loans counts for both.

**Unclear lines**, with and without the option. The loan's unclear records are grouped by why they are unclear. Each group has one line, in the order of its first record in `unclear`:

`<loan>: unclear <n>, <why>`

- `<why>` is `<matcher> not found` or `<matcher> and <matcher> not found`, with the names in `notFound` of this loan in their order (at most two, because at least one rule fits), or `every rule fits` when `notFound` is empty.
- For each other candidate, in the order of the candidates, `, also <loan>` follows.

**Lines with amounts only.** After the loan line and before the unclear lines, in this order:

1. **Years**, ascending: one line for each calendar year in which the loan has a payment, a return, an unclear record or a missing payment day, by the payment's own day and not by its `dueDay`:

   `<loan>: year <yyyy>, paid <amount> kr, without estimate <amount> kr, returned <amount> kr, unclear <n>, missing <n or unknown>, estimate: fee <amount> kr, interest <amount> kr, principal <amount> kr`

   The amounts are `paid`, `undivided`, `returned`, `fee`, `interest` and `principal`, and the first number is `unclear`. `missing` counts the missing payment days in the year. After the year comes ` (in part)`, unless the covered days start on or before
   1 January and end after 31 December: on the imported day itself more records can still come.
2. **Payments and returns**, in the order of `divideLoanPayments`:

   | Result | Line |
   |---|---|
   | `estimated` | `<loan>: payment <amount> kr on <day>, due <dueDay>, estimate from the balance on <day of from>: fee <amount> kr, interest <amount> kr, principal <amount> kr` |
   | `not-divided` | `<loan>: payment <amount> kr on <day>, due <dueDay>, no estimate, <reason>` |
   | `return` | `<loan>: return <amount> kr on <day>` |

3. **Missing payment days**, ascending: `<loan>: no payment for <day>`.

And directly after each unclear line, one line for each record of its group, in the order of `unclear`: `<loan>: unclear <payment or return> <amount> kr on <day>`.

`<amount>` and `<day>` are as in § Show. The three parts are printed only after the word `estimate`, and `no estimate` always has its reason. The estimated balance after a payment is not shown, because the entered balance is the truth and `show`
compares it. The rate is not shown (§ Known limits of `payments`).

#### Unclear records and missing payments

The command changes nothing about an unclear record. What the user of the app does with one:

- **Finding it at the bank**: its day and amount, with `--show-amounts`, in the account that `detection.from_account` of the loan names. All candidates of a record name the same account.
- **`<matcher> not found`**: the other rules of the loan fit, but the bank delivered nothing to compare this one with. When the record is a payment on the loan, the user corrects this field of `loans[].detection`, or removes it. Without it, another loan with
  the same other rules can no longer be told apart.
- **`every rule fits, also <loan>`**: two loans have rules that fit the same record. Each needs a rule of its own, for example its `kid`.
- **A missing payment day and no unclear record near it**: no payment was made, or a rule differs from what the bank delivers. The rules have to be compared with the payment at the bank.

A changed rule holds from the next run on, also for older records, because nothing is stored (`src/loans/SPEC.md` § How the stored records reach these functions).

#### Exit codes of `payments`

- **0**: every loan has its numbers or `not imported`. Unclear records, missing payment days, returns and payments without an estimate do not change the code: the lines say it, as for a large difference in `show`.
- **1**: refused at the start, or an exception that is not named above. Nothing has then been printed on `out`.
- **2**: a line says `: error, `.

#### Privacy of `payments`

- Never shown, with or without the option: a record id, a description, an account number, an account id of the config, a payment reference, the name of another party, a value of `loans[].detection`, a rate or a fact id. The names of the matchers are the names of
  config fields and hold no value.
- Without the option the lines hold loan ids, fixed words, reasons, names of matchers and numbers of records and days: never an amount, a day or a year. With it, days, years and amounts, and only in a terminal.
- No line on `err` holds any of this.

#### Known limits of `payments`

- An unclear record that is a payment also leaves its payment day missing, so it can show in both numbers. The day of an unclear record helps to see this.
- The imported day can be long ago, and plain `payments` cannot say so. With `--show-amounts` the user of the app sees the day, and the check command tells about imports that stopped.
- The covered days start at the first booked record. An account without any record between its first import and that day covers a little less than it could, and a year can say ` (in part)` although nothing is missing from it.
- (T182) The covered days can also start too early. When the first import was not complete, the days before the first complete window can lack records (`src/ingest/SPEC.md` § Incomplete answer, What it means for the readers), and the first booked
  record can be one of those days. A payment that was made then can be called missing and is in no total, and its year can lack ` (in part)`. `year-end` uses the same days, so it can lack the gap `not-covered`. The app cannot tell. The user of the app looks up
  a missing payment at the bank; a follow-up spec task named there would settle it.
- An estimate can rest on a rate from a fact that is not a primary source. The functions do not return the rate or its label, so the command cannot show it next to the estimate; `show --show-amounts` shows the rates of the forecast with their labels.
- With a wrong store path in the secret, every loan is `not imported` (§ Known limits).
- The limits of `src/loans/SPEC.md` § Known limits of payment detection hold too.

<a id="year-end-check"></a>

### Year-end check

Specified by T166, built by T167. A fifth command, `year-end`, puts the debt at the end of a year and the interest of that year next to the two figures that the user of the app reads in the pre-filled tax return. The comparison is
`checkLoanYear` (`src/loans/SPEC.md` § Year-end check). This module reads the data for it, asks for the figures and writes the result as lines. It computes no amount, does not say which side is right, and stores nothing.

`show`, `enter`, `withdraw` and `payments` keep their output.

**What it changes in the sections above.** What they say about the other commands is not about `year-end`, but for the changes in this table and the rules below.

| Section | Change |
|---|---|
| Public API | none: `runLoanCommand` and `LoanCommandIo` stay as they are, and nothing new is exported. `interactive`, `ask`, `stopped` and `now` are used as for `enter`, and the comments of `interactive` and `runLoanCommand` also name `year-end` |
| § Arguments | the form below |
| § Start of a command | "Start of `year-end`" below |
| § Questions | "Questions of `year-end`" below. The rules for white space, for an unusable answer and for `stopped()` hold; `now()` is read during the start |
| § Messages | the usage message is `usage: show [--show-amounts] \| payments [--show-amounts] \| enter <loan> \| withdraw <loan> \| year-end <year> <loan> ...` (as written here, without the backslashes), and the messages below are added |
| § Exit codes, § Failures | "Exit codes and failures of `year-end`" below |
| § Input from outside | the typed figures are as the typed amount. At the end of input nothing is compared, with exit code 2. Stored balances that are not usable are a refusal for a loan in the group; stored import data that is not usable gives `not-readable` ("Reading for `year-end`") |
| § Privacy | the typed year and the two typed figures are shown in the result ("Privacy of `year-end`" below). The rule there names this exception |
| § Imports and disk | of `src/loans` also `checkLoanYear` |
| § Stop signal, § Entry file | the code of the entry file does not change: `main.ts` passes the arguments on and knows no command. In the table of the stop signals, what is said about `enter` holds for `year-end`, with `nothing was compared` for "nothing was stored" and the last answer for the `yes`. So a signal after the Enter of the last answer, while `src/terminal` still drops input, also gives `nothing was compared` and code 2, because `stopped()` is read after the answer. Only a signal after that reading has no effect: all lines are written |
| § Check by hand | none: the questions use the same `ask` as those of `enter` |
| § Invariants | the last one for `main.ts` names the typed year and figures; "For `year-end` (T166)" is added. The others hold as they are |

| Arguments | Does |
|---|---|
| `year-end <year> <loan> ...` | Asks for the debt and the interest in the tax return, and shows them next to the app's amounts for these loans together |

- `<year>` is exactly four digits 0 to 9, and not `0000`.
- One or more `<loan>` follow, each as in § Arguments. **They are the group that one pair of figures is for** (`src/loans/SPEC.md` § One figure for several loans). For another pair of figures the command is run again. The command never proposes or
  completes a group.
- Anything else gives the usage message: no loan, a loan that is named twice, another form of the year, `--show-amounts`.
- A figure is never an argument, because arguments end up in the shell history. A year and the ids of loans say nothing about an amount.

The command has no form without amounts: it needs a terminal for its questions, and starting it is the request to see the amounts.

#### Start of `year-end`

In this order. The first failure is a refusal: exit code 1 and its message, nothing on `out`, and nothing asked.

1. **Arguments.**
2. **Terminal**: `interactive`, else `year-end needs a terminal`. Nothing of the config, the facts, the secrets or the store has been read yet.
3. **Config**, as in § Start of a command.
4. **Loans**: every `<loan>` is in `loans`, else `the loan is not in the config`.
5. **Year**: `now()` is read once, and today is `dayIn(now, sync.timezone)`. The year is over when today is later than its 31 December, else `the year is not over`. So nobody types figures for a year that cannot be compared yet.
6. **Facts**, 7. **Secrets** and 8. **Store**, as in § Start of a command.
9. **Stored balances** of the named loans, in the order of the arguments: `list` once for each, then `readLoanBalances`. The first loan for which either fails gives the refusal
   `<loan>: the stored balances cannot be read: <storage or stored-invalid>`. A group without this loan would compare a wrong sum (`src/loans/SPEC.md` § Year-end check). A loan without a balance is no failure.

#### Reading for `year-end`

After the start and before the first question, the accounts are read as in § Reading for `payments`, step 1: those of all configured loans, each once, first the imported day and then the records. After the last answer nothing is read any more. Then:

1. `findLoanPayments` is called once, as in § Reading for `payments`, step 3: with every configured loan whose account was read, also those that are not in the group, and the records of all these accounts. So a record that fits a loan in the group and another one is
   `unclear`, and is never wrongly given to the loan in the group. The balances of the loans outside the group are not read.
2. For each loan in the group, in the order of the arguments, `payments` of its `LoanYearInput` is:

   | The loan's account | `payments` |
   |---|---|
   | was read | `read`: `divisions` from `divideLoanPayments` with the loan's balances, all `payments` and the facts; `unclear`, the whole list; `days`, the days that the records cover (§ Reading for `payments`, step 4.3), or null |
   | has no imported day | `unknown`, `not-imported` |
   | gives an error or an exception | `unknown`, `not-readable` |

3. `checkLoanYear` is called once, with the year, the group, the two figures and the facts.

An account that cannot be read does not end the command: the debt can still be compared. An account of a loan outside the group that cannot be read changes nothing.

#### Questions of `year-end`

| Question | `prompt` |
|---|---|
| Debt | `tax return, debt of these loans at the end of the year, in kroner, or Enter if it is not there: ` |
| Interest | `tax return, interest of these loans in the year, in kroner, or Enter if it is not there: ` |

- Always both, in this order. Each answer is empty or an amount as in § Amount: without a sign, whatever sign the tax return shows. A figure in whole kroner is typed as it is.
- **An empty answer means that the figure is not there**: it is null for `checkLoanYear`. It is never 0, and `0` is never "not there". Both answers may be empty; the app's own amounts are then shown without a difference.
- An answer that is not usable gives `the amount is not usable: write kroner without a sign, for example 1234567,89 or 1 234 567,89` on `err`, without a loan id, and the same question is asked again: at most 3 answers for each figure.
- **Ending without a comparison.** Null from `ask` and a third unusable answer end the command. It writes `nothing was compared` on `err`, nothing on `out`, and gives exit code 2.
- There is no confirmation, because nothing is stored. The result repeats the figures, so a digit too many is seen there. The command is then run again.

What a figure of the tax return holds is not known (facts `tax.return.loan_figures`, `tax.return.loan_interest_basis` and `tax.return.joint_loans`, all [?]). The prompts, the lines and this section claim nothing about it. How it can show is in `src/loans/SPEC.md` § The differences.

#### Lines of `year-end`

All lines are made before the first one is written. `<amount>` and `<day>` are as in § Show, and `<yyyy>` is the year as it was typed. The lines about the group start with `year <yyyy>: `, which no loan id can be, because an id holds no space.

**1. The group**: `year <yyyy>: <loan>, <loan>, amounts of whole loans`, with every loan in the order of the arguments. This line is always there, also with one loan and when every difference is 0 (`src/loans/SPEC.md` § A shared loan).

**2. For each loan**, in the order of the arguments, these lines in this order:

- The debt:

  | `debt.loans` | Line |
  |---|---|
  | `entered` | `<loan>: debt <amount> kr, balance on <day>, later records up to 31 December <recordsAfter, or unknown for null>` |
  | `no-balance` | `<loan>: debt unknown, no-balance` |
  | `payment-after` | `<loan>: debt unknown, payment-after, newest balance <amount> kr on <day>` |

- The interest:

  | `interest.loans` | Line |
  |---|---|
  | `estimated` | `<loan>: estimated interest <interest> kr, fees not in it <fee> kr, gaps <number of gaps>` |
  | `no-estimate` | `<loan>: interest unknown, no-estimate, gaps <number of gaps>` |
  | `not-imported` | `<loan>: interest unknown, not imported` |
  | `not-readable` | `<loan>: error, interest unknown, not readable` |

- One line for each gap, in the order of `gaps`:

  | Gap | Line |
  |---|---|
  | `not-covered` | `<loan>: gap, records from <from> to <to>, needed from <from> to <to>`; with `days` null `<loan>: gap, no booked record, needed from <from> to <to>` |
  | `missing` | `<loan>: gap, no payment for <day>, <day>`, with all its days in one line, ascending |
  | `unclear` | `<loan>: gap, unclear records <n>` |
  | `undivided` | `<loan>: gap, payments without an estimate <amount> kr` |
  | `returned` | `<loan>: gap, returned <amount> kr` |

- One line for each of the `rates` of an `estimated` loan, in their order: `<loan>: rate <percent> %, config` or `<loan>: rate <percent> %, fact <factId> [<label>]`, with the label as it is stored. `<percent>` is as in § Show.

**3. The two comparisons**, the debt and then the interest:

- `year <yyyy>: debt <total> kr, tax return <figure> kr, app minus tax return <difference> kr`
- `year <yyyy>: estimated interest <estimate> kr, tax return <figure> kr, app minus tax return <difference> kr`. When `complete` is false, ` with gaps` follows directly after the amount of the estimate.

In both, an amount of the app that is null gives `debt unknown` or `interest unknown`, a figure that is null gives `tax return not given`, and a difference that is null gives `no difference` in place of the last part.

- **An interest is always called estimated**, also without a gap. No line calls it exact or complete.
- **No difference is called large, small, fine or wrong**, also not one of 0. The lines give no cause. The runbook names the usual ones (§ Out of scope).
- `payments --show-amounts` shows more about a gap: the single payments, the unclear records and why they are unclear, and why an account cannot be read.

#### Exit codes and failures of `year-end`

- **0**: the result was shown and no line says `: error, `. A gap, an unknown debt or interest, an account that was not imported, a figure that is not given and any difference do not change the code: the lines say it.
- **1**: refused at the start, or an exception that is not named here: `unexpected error`. That is also so for an exception from `now`, `ask` or `stopped` and for every `TypeError` of `src/loans`, before and after the questions. Nothing has then been written on `out`.
- **2**: the command ended without a comparison, or a line says `: error, `.
- **An amount outside the safe range**: a `RangeError` from `divideLoanPayments` or `checkLoanYear` gives only the line `year <yyyy>: error, out-of-range` on `out`, and code 2.
- An exception from `err`, from `out`, and from closing the store is ignored, as in `show`.
- After a stop signal during the start or during the reading, both go on, and a refusal keeps its message and code 1. Then no question is asked. A signal during a question, or after its Enter and before `stopped()` is read, ends that question, also the last one. Each of these gives
  `nothing was compared` and code 2. Once `stopped()` has been read as false after the last answer, a signal has no effect and all lines are written.

The messages that are added to § Messages, on `err`:

| Cause | Rest of the line | Exit code |
|---|---|---|
| Terminal | `year-end needs a terminal` | 1 |
| Year | `the year is not over` | 1 |
| An unusable answer | `the amount is not usable: …`, as above | none by itself |
| Ended without a comparison | `nothing was compared` | 2 |

#### Privacy of `year-end`

- **Nothing is stored**: not the figures, not the result, and not that the command was run. The store is only read. Opening it can create or migrate its file, as with every command.
- Of what is typed, only this is shown: the year and the ids of the loans, and each usable figure in the last two lines, in the form of the app and only there. An answer that is not usable is in no line. The figures and every amount, day and rate go only to `out`, which is a terminal. A line on `err` holds none of them but the fixed example in the message for the amount.
- Never shown: a record id, a description, an account number, an account id of the config, a payment reference, the name of another party, a value of `loans[].detection`, a nickname, a lender, a secret or a path (only the lines of `formatConfigIssues` name the config file).
- The command contacts nobody. It does not read the tax return from a file or from Skatteetaten.

#### Known limits of `year-end`

- A loan that is missing in the group, or one too many, shows only as a difference of about its size. The command does not know which loans the tax return puts together.
- In the first days of January the last records of December are often not covered yet. The estimate then has a gap that a later import closes. The debt is known only once a balance that counts for 31 December was entered.
- `later records` counts every payment, return and unclear record of the loan after the day of the balance, up to 31 December of the year. When a balance of 0 from an earlier year counts, that includes records of the years between.
- With a wrong store path in the secret, every loan has `no-balance` and `not imported` (§ Known limits).
- A figure cannot be changed once it was answered. Ctrl+C at the second question ends the command, and nothing is lost but the first answer.
- The limits of `src/loans/SPEC.md` § Known limits of the year-end check hold too.

## Acceptance criteria

### Loan command (T144)

T144 wrote no code; T146 builds `runLoanCommand` and meets these criteria. Tests use temporary directories for the config, the secrets and a
real store, a synthetic facts file, and a stand-in for `ask` that gives prepared answers and records the prompts. No test uses the internet, a real
key or the instance config. K1 to K16 are the examples below.

- [ ] LC1 (amended by LE1, LY1 and LR1) `src/loan-command/index.ts` exports exactly `runLoanCommand` and the type `LoanCommandIo`. A test that reads the module's source files finds only the
      imports that § Imports and disk allows, `start.ts` as the only one that imports `src/secret-refs`, and no global `process`, `fetch` or timer. `package.json` has no
      new dependency. The test-writer adds `src/loan-command/start.ts` to the list in the approved test of SR1
      (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included.
- [ ] LC2 (usage line amended by LY2 and LR2) Each of these `args` gives 1, the usage line and nothing on `out`, with and without a terminal and with `FINANCE_CONFIG` unset: `[]`, `["show", "x"]`,
      `["--show-amounts"]`, `["--show-amounts", "show"]`, `["show", "--show-amounts", "--show-amounts"]`, `["enter"]`, `["enter", ""]`, `["enter", "-x"]`, `["enter", "loan-c", "100"]`,
      `["withdraw"]`, `["Enter", "loan-c"]`, and an argument with a marker, which is in no line.
- [ ] LC3 `show --show-amounts` with `stdoutIsTerminal` false, and `enter` and `withdraw` with `interactive` false, give 1 and their message, also with both environment variables unset.
      With a valid setup no store file has been made and `ask` was not called. Plain `show` gives the same lines and code with both values of both fields.
- [ ] LC4 Each failure of steps 3 to 8 of § Start of a command gives 1, its message and nothing on `out`, asks nothing and leaves the stored entries as they are: an unset `FINANCE_CONFIG`; a
      config that is not valid; K11 and K12; a missing facts file and one that is not valid (`show` and `enter`; `withdraw` works with both); an unset `FINANCE_SECRETS_DIR`; a missing store key; another key than that of the existing store; a stored entry that
      is not valid; one that cannot be opened. When two steps would fail, the message is that of the first. The store file is closed afterwards.
- [ ] LC5 `show`: K1, K3 and K4 without the option give the stated lines and code 0. Each of these gives `no forecast` with its `<reason>` and code 0: `rate-unavailable` with
      `unknown-series`, `no-period`, `unknown-value` and `unit-mismatch`; `invalid-input, annualRate` (a negative fact); `term-ended`; `payment-too-low`; and `invalid-terms, termMonths` (more months left than
      `max_schedule_rows`).
- [ ] LC6 `show --show-amounts`: K2 to K4 give exactly the stated lines, the rate lines with a config rate, a fact with its label and a rate that is carried on. Each line of plain `show` is the
      beginning of the loan's first line with the option.
- [ ] LC7 K14: one loan with `out-of-range`, `stored-invalid` or `storage` gives its `error` line and code 2, and the other loans have the lines they have without it, in config order. K15 gives its line and 0
      with `FINANCE_SECRETS_DIR` unset and without a facts file, and makes no store file. Entries of a loan that is not in the config change no line.
- [ ] LC8 Amounts: `parseKroner` gives the stated øre or null for each case of K16. In a command, each null gives the message and the question again, and an answer with a marker is in no line.
- [ ] LC9 Days: K9 gives today in `sync.timezone` for an empty answer. `2030-2-10`, `10.02.2030`, `2030-02-30`, `20300210`, and for `withdraw` an empty answer, give the message for the form; the day after today gives the message for a day after today; for
      `withdraw` a day without a balance, or one that was withdrawn, gives its own. `dayIn` throws a `RangeError` without the value for an invalid `Date` and an unknown time zone.
- [ ] LC10 `enter`: K5, K7, K9 and K13 give the stated prompts, lines and code, and the store then holds exactly one entry more, the stated document. When `ask` is called for the confirmation, the whole summary has been written and nothing has
      been stored. A summary with `no forecast` or `out-of-range` can still be confirmed. A write lock on the store during `add` gives `not stored: storage` and 2.
- [ ] LC11 `withdraw`: K8 gives the stated prompts, lines, document and code, and `show` afterwards no longer counts that balance. Entering the day again after that makes a balance count for it.
- [ ] LC12 Ending and properties: K6, K10, null from `ask` at each question, `stopped()` true before and after each question, and the confirmations `y`, `YES`, `no` and an empty one give `nothing was stored` and 2, and store nothing. An exception from
      `now`, `ask`, `stopped` and, during the summary, `out` gives `unexpected error` and 1, stores nothing, and its text is in no line. Property tests (fast-check) check every invariant below.

### Entry file (T150)

Tests start `main.ts` as a child process with pipes, from an unrelated working directory, with `--disable-sigusr1` unless stated, and with temporary directories, keys made by the test and synthetic values. They compare the whole of stdout and stderr.
The command contacts nothing, so they can start the repository's own `main.ts`, also with a store. No test needs a real terminal: that is § Check by hand. LC2 to LC12 still hold.

- **A copy** is the program files in a temporary directory, with a link to the installed packages and the facts of § Synthetic examples as its `data/facts.json`.
- **A stand-in** is a copy whose module index file is replaced by one of the test that gives another `runLoanCommand`.
- **The terminal copy** is a copy whose module index file, while it is loaded, makes the pipes look like a terminal (`isTTY` true on stdin and stdout, and `setRawMode` a function that takes notes). It then gives the real `runLoanCommand`, with `now` replaced by
  2030-04-05T12:00:00Z. A test waits for each prompt before it writes the answer and a line feed.

- [ ] LE1 (amends LC1) `src/loan-command/main.ts` exists, exports nothing and is imported by no file. It imports only what § Imports and disk names for it, has no computed import, no timer and no `fetch`. `index.ts` exports no new name. The test-writer changes these approved
      tests and nothing else in them: in `src/loan-command/loan-command.exports.test.ts` the test of every import ("every import is a file of the module or one of the six index files …") and the test of the global `process`, `fetch`, timers, console and clock ("no file uses the global
      process …") leave out `main.ts`; in `src/terminal/terminal.exports.test.ts` the list of TQ3 gets `src/loan-command/main.ts`. `package.json` has the script `finance:loans` with exactly `node --disable-sigusr1 src/loan-command/main.ts`, no other changed script and no new
      dependency; that part is checked in the review.
- [ ] LE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the command gives N1. This also holds with a wrong argument, without `FINANCE_CONFIG`, with `NODE_DEBUG=http` (N3), and in a directory that holds no
      file of the app but `main.ts`.
- [ ] LE3 With the flag and with `NODE_DEBUG` set to `http`, `tls`, `undici` or an empty text, the command gives N2. This also holds with a wrong argument, without `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`. With
      `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, `show` with the setup of K4 gives its result.
- [ ] LE4 The repository's own `main.ts` gives the stdout, stderr and exit code of K4 (`show`) and K15. Each of these gives 1, an empty stdout and its message of § Messages: no arguments, an unset `FINANCE_CONFIG`, and a secrets directory inside the repository. A copy gives K1 with
      code 0, and K14 without its option with code 2. A copy without `data/facts.json` gives 1 and `facts: cannot be read`, also when the working directory has a valid `data/facts.json`. A copy without the link to the packages, one without `src/loans` and one without `src/terminal` give 1, an empty stdout and on
      stderr only `finance loans: unexpected error`, with no path.
- [ ] LE5 With pipes, the repository's own `main.ts` gives N4 and N5, and `withdraw loan-c` gives `withdraw needs a terminal` in the same way. N5 also holds with stdout as a regular file, which stays empty, and as `/dev/null`. When the store path names no file, none has been made. In stand-ins that
      set `isTTY` while they are loaded, `stdoutIsTerminal` is true only when that of stdout is exactly `true`, and `interactive` only when those of stdin and stdout both are. `false`, `1`, `"true"` and an unset value are tried on each of the two, with `true` on the other.
- [ ] LE6 The terminal copy gives K2 with `show --show-amounts`. It gives N6, N7 (K7) and N8 (K8): exactly the stated stdout, so nothing typed is repeated but in the summary; the store holds exactly one entry more, the stated document; and the last call of `setRawMode`
      was with false. An amount pasted with a second line after it in one piece gives the result of the first line alone.
- [ ] LE7 In the terminal copy with the setup of K5, each of SIGINT, SIGTERM and SIGHUP, sent while each of the three prompts of `enter` waits, gives exit code 2, `loan-c: nothing was stored` as the only line on stderr, and a stdout that ends with that prompt and one line break
      (N9). The same holds for the end of the input at each prompt, when a part of a line was typed before the signal, and when all three signals are sent directly after each other. The character U+0003 in the same piece as an answer, after its line feed, gives code 2 and
      `loan-c: nothing was stored`, also after `yes`, and no further prompt. Each time the stored entries are unchanged, the last call of `setRawMode` was with false, and the process is gone within 5 s although the test keeps its standard input open (but for the case in which it ends).
- [ ] LE8 In the terminal copy with the setup of K5, SIGTERM is sent at 10 or more moments, spread from the writing of the `yes` to the usual end of the command. Each time exactly one of two things holds: stdout ends with `loan-c: stored`, stderr is empty and the store holds the document of K5
      as its one new entry; or stderr is `loan-c: nothing was stored` and the stored entries are unchanged. The code is 0 or 2 accordingly, unless the signal came after that line and ended the process. With SIGKILL at the same moments the store holds the earlier entries
      unchanged and the document of K5 or no new entry, with the document whenever stdout has `loan-c: stored`, and a next `show` gives code 0.
- [ ] LE9 The repository's own `main.ts` gets SIGTERM at 10 or more moments, spread over a whole `show` with the setup of K4. Each time the result is that of K4, or the signal ended the process, stderr is empty and stdout is empty or that of K4. The stored entries are unchanged,
      and the next `show` gives K4. In the terminal copy a SIGTERM that comes while the files are loaded gives N10 for `enter loan-c`, and for `show` with the setup of K4 the result of K4.
- [ ] LE10 While a stand-in waits, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the process listens on no port, and it goes on and ends by itself with the result of the stand-in. The same check on a small test program that runs without the flag does see an inspector, so
      the test can fail. Both use a free inspector port.
- [ ] LE11 When the reading ends of stdout and stderr are closed before the first line, K4 with `show` still gives 0, K14 without its option gives 2 in a copy, and no arguments gives 1. In the terminal copy with the setup of K5, when both are closed after the prompt of the confirmation and `yes` is
      written then, the code is 0 and the store holds the document of K5 as its one new entry.
- [ ] LE12 A stand-in gets exactly the fields of `LoanCommandIo`: `args` are the arguments given, `env` has a variable set by the test, `repoDir` is the directory of the copy, `factsPath` is `data/facts.json` in it, `now()` is the time between the start and the end of the process and later at a later
      call, and `stopped()` is false before a SIGTERM and true after it. With pipes, `ask` gives null and writes no prompt. The results 0, 1 and 2 each become the exit code. When it writes 1 MiB of lines to `out` and to `err` just before its result, every line arrives, also with a slow
      reader, and an open timer of 60 s and an open standard input do not keep the process alive for 5 s. Every fixture carries `"_synthetic": true` where it has a place for it.

T150 has 12 criteria. The entry file is one small file that cannot be merged in parts, so it is not split.

### Payments (T152)

T152 wrote no code; T164 builds `payments` and meets these criteria. The tests work as those of T144, with records and import states put in the real store. V1 to V9 are the examples below. LC1 to LC12 and LE1 to LE12 still hold, as amended here.

- [ ] LY1 (amends LC1; amended by LR1) `src/loan-command/index.ts` exports no new name. The module's source files import only what § Imports and disk allows with the change of § Payments: of `src/ingest` only `storedRecords`, `storedImportedTo` and types, and of `src/loans` only the seven
      named functions and types. No new dependency. The test-writer changes the approved tests of "Approved tests that change (T152)" below, only as stated there.
- [ ] LY2 (amends the usage message of LC2; amended by LR2) Each of these `args` gives 1, the new usage line and nothing on `out`, with and without a terminal and with `FINANCE_CONFIG` unset: `["payments", "x"]`, `["payments", "loan-c"]`, `["payments", "2030"]`, `["--show-amounts", "payments"]`,
      `["payments", "--show-amounts", "--show-amounts"]`, `["Payments"]`, and `["payments", <marker>]`, whose marker is in no line. `payments --show-amounts` with `stdoutIsTerminal` false gives 1 and `--show-amounts needs a terminal as standard output`, also with both environment variables unset,
      and no store file has been made. Plain `payments` gives the same lines and code with both values of `stdoutIsTerminal` and `interactive`.
- [ ] LY3 Start: an unset `FINANCE_CONFIG`, a config that is not valid, a missing facts file, an unset `FINANCE_SECRETS_DIR` and another key than that of the existing store each give 1, the message of § Messages and nothing on `out`, with both forms. When two steps would fail, the message is that of
      the first. A config without loans gives `no loan is configured` and 0 with `FINANCE_SECRETS_DIR` unset and without a facts file, and makes no store file.
- [ ] LY4 `payments`: V1 gives exactly the stated lines and code 0.
- [ ] LY5 `payments --show-amounts`: V2 gives exactly the stated lines and code 0: payments with an estimate and without one, a payment that is late, a return, a missing payment day, an unclear record of two loans, and the totals. Without stored balances, every payment has `no estimate, no-balance`, `paid` equals
      `without estimate`, and the numbers of the loan lines are those of V1.
- [ ] LY6 Accounts: V3 gives the stated lines and code. The same holds with a stored import state that is not valid (`stored-invalid`), and with a record that cannot be opened and an exception from the store (both `storage`). Two loans of one such account each have the line. An account with stored records and no imported day is
      `not imported`. A loan that is `not imported`, and no other error, gives code 0. The word `payments` is never followed by a number for any of these loans.
- [ ] LY7 Unclear and covered days: V4 and V5 give the stated lines and code 0. Two unclear records of one loan with the same `<why>` share one line, and two with another `<why>` have two, each followed by its own records with the option. A loan with all three matchers of which one fits gives
      `<matcher> and <matcher> not found`. When the only booked record is dated after the imported day, `missing` is `unknown`, and the payment is still counted and shown.
- [ ] LY8 Order and number of calls, with the functions of `src/ingest` and the store observed: each account that a loan names is read once, also when two loans name it, first its imported day and then its records; an account that no loan names is not read; `list` is called once for each loan whose account was read. `out` is first
      called after the last read. When a commit adds a record and a later imported day between the two reads of an account, no payment day is missing that the commit paid.
- [ ] LY9 One loan with an error: V6 and V7 give the stated lines and code 2, with both forms. With the balances of `loan-c` that cannot be opened, V6 has `storage` in its place. The loan with the error still counts in the search: in V6 with `KID 000111` in r7, which `loan-c` then fits completely, `loan-q` has `unclear 0`
      and no unclear line; with V5's records and rules and the balance of V6 for `loan-c`, `loan-q` has the lines of V5 and no payment.
- [ ] LY10 Years: V8 gives the stated lines and code 0. With the imported day 2030-12-31 and without the payment of 2031, the year 2030 is `(in part)`; with 2031-01-01 it is not; with the first record on 2030-01-02 it is again. A payment on 2031-01-02 with the due day 2030-12-20 counts in 2031.
- [ ] LY11 Privacy: with distinctive markers in the record ids, the descriptions, every value of `fields`, the account ids, the nicknames, the lenders and the three matchers, no marker is in a line on `out` or `err`, with both forms, in V1 to V8 and with an unexpected error. No line holds a rate or the id of a fact.
- [ ] LY12 Whole command and properties: the repository's own `main.ts`, started with pipes, gives V9; `payments --show-amounts` gives 1, an empty stdout and the message for the terminal. An exception from `out` changes neither the code nor the other lines; a `TypeError` from a function of `src/loans` gives `unexpected error`, 1 and nothing on
      `out`, and its text is in no line. After each form the import data and the loan balances are stored unchanged, and the store file is closed. Property tests (fast-check) check every T152 invariant below.

T152 has 12 criteria in one task, T164. The two forms share every step and most lines, so splitting them would build the same reading twice.

**Approved tests that change (T152).** The test-writer of T164 changes only these, and only as stated. If any other approved test fails, it stops and reports it.

| Approved test or helper | Change |
|---|---|
| `src/loan-command/loan-command.exports.test.ts`, "every import is a file of the module or one of the six index files …" | its list of allowed modules also holds `ingest`; "six" in the title becomes "seven" |
| the same file, "of src/facts, src/store and src/loans it uses only the functions that the SPEC names, and types" | the list for `src/loans` also holds `divideLoanPayments`, `findLoanPayments`, `missingLoanPayments` and `totalLoanPayments`; a new list for `src/ingest` holds `storedImportedTo` and `storedRecords`; the title also names `src/ingest` |
| `tests/helpers/loan-command.ts` | the constant `USAGE` is the new usage message, which LC2 and LE4 compare with |

New helper functions may be added to the helper files. Comments in these files may change to match.

### Year-end check (T166)

T166 wrote no code; T167 builds `year-end` and meets these criteria. The tests work as those of T152. X1 to X10 are the examples below. LC1 to LC12, LE1 to LE12 and LY1 to LY12 still hold, as amended here.

- [ ] LR1 (amends LC1 and LY1) `src/loan-command/index.ts` exports no new name. The module's source files import only what § Imports and disk allows with the changes of § Payments and § Year-end check: of `src/loans` only the eight named functions and types. No new dependency.
      The test-writer changes the approved tests of "Approved tests that change (T166)" below, only as stated there.
- [ ] LR2 (amends the usage message of LC2 and LY2) Each of these `args` gives 1, the new usage line and nothing on `out`, with and without a terminal and with `FINANCE_CONFIG` unset: `["year-end"]`, `["year-end", "2030"]`, `["year-end", "loan-y"]`, `["year-end", "loan-y", "2030"]`, `["year-end", "30", "loan-y"]`,
      `["year-end", "02030", "loan-y"]`, `["year-end", "0000", "loan-y"]`, `["year-end", "२०३०", "loan-y"]`, `["year-end", "2030", ""]`, `["year-end", "2030", "-x"]`, `["year-end", "2030", "loan-y", "loan-y"]`, `["year-end", "2030", "loan-y", "--show-amounts"]`, `["Year-end", "2030", "loan-y"]`, and
      `["year-end", <marker>, "loan-y"]`, whose marker is in no line. With `interactive` false, `year-end 2030 loan-y` gives 1 and `year-end needs a terminal`, also with both environment variables unset, and no store file has been made.
- [ ] LR3 Start: X9 gives the stated refusals. An unset `FINANCE_CONFIG`, a config that is not valid, a missing facts file, an unset `FINANCE_SECRETS_DIR`, another key than that of the existing store, and a stored balance of a loan in the group that is not valid or cannot be opened each give 1, their message and nothing on
      `out`, and `ask` is not called. When two steps would fail, the message is that of the first; with two loans whose balances cannot be read, it names the first in the arguments. A balance that is not valid of a loan outside the group changes nothing.
- [ ] LR4 Comparison: X1 and X2 give exactly the stated prompts, lines and code 0: both differences 0; and two loans in the order of the arguments, not of the config, with one difference above 0 and one below.
- [ ] LR5 A figure that is not there: X3 gives the stated lines and code 0. With only the first or only the second answer empty, the other comparison is as in X1. An answer of only spaces counts as empty. The answers `0` and `0` give `tax return 0.00 kr` and the app's amounts as differences.
- [ ] LR6 Ending: `1.234`, `-100` and `kr 100` at either question give the message for the amount three times, then `nothing was compared`, nothing on `out` and code 2; two unusable answers and then a usable one go on. Null from `ask` at each question, and `stopped()` true before and after each question, also after the last answer, give
      `nothing was compared`, nothing on `out` and code 2. A `stopped()` that turns true after it was read as false after the last answer changes nothing.
- [ ] LR7 Gaps: X4 and X7 give the stated lines and code 0: each of the five gaps, in the order of the table, `with gaps` in the comparison, and an interest that is unknown with its gaps. X7 with the record y0 has the gap `no payment for` with the 12 payment days of 2030 in one line.
- [ ] LR8 Unknown amounts: X5 and X6 give the stated lines and codes 0 and 2. X6 is the same with an imported day that is not valid, with a record that cannot be opened, and with an exception from the store. Without `loan-y` in the arguments, X6 has code 0 and only the lines of `loan-c` and its group.
- [ ] LR9 Fees, rates and later records: X8 gives the stated lines and code 0. X1 with the last balance on 2030-12-20 and the December payment on 2030-12-22 has `loan-y: debt 12000.00 kr, balance on 2030-12-20, later records up to 31 December 1`.
- [ ] LR10 Calls, with the store and the functions of `src/ingest` and `src/loans` observed: `list` is called once for each loan in the group and for no other; each account that a configured loan names is read once, first its imported day and then its records; `ask` is first called after the last read; `checkLoanYear` is called once,
      after the last answer. A record without a KID, which also fits a configured loan outside the group in part, is in `unclear records` of the loan in the group; a record that fits only the loan outside the group completely is not. A sum outside the safe range (X9) gives its one line and code 2.
- [ ] LR11 Privacy and failures: with distinctive markers in the record ids, the descriptions, every value of `fields`, the account ids, the nicknames, the lenders and the three matchers, no marker is in a line on `out` or `err` in X1 to X9 and with an unexpected error. An answer with a marker, which is not usable, is in no line on `out` or `err`. In X1 with the debt typed as `12 345,60`, no line holds that text, `12345.60` is on `out` only in `tax return 12345.60 kr`, and it is not on `err`. An exception from `now`, `ask` or
      `stopped`, and a `TypeError` from a function of `src/loans`, give `unexpected error`, 1 and nothing on `out`, and their text is in no line. An exception from `out` changes neither the code nor the other lines. After every run each row of the store is unchanged, and the store file is closed.
- [ ] LR12 Whole command and properties: the terminal copy gives X10. SIGTERM at each of its two prompts gives code 2, `nothing was compared` as the only line on stderr, and a stdout that ends with that prompt and one line break. The repository's own `main.ts`, started with pipes, gives `year-end needs a terminal`, code 1 and an empty stdout.
      Property tests (fast-check) check every T166 invariant below.

T166 has 12 criteria in one task, T167. A split would build a command without its result, or a result that nothing shows.

**Approved tests that change (T166).** The test-writer of T167 changes only these, and only as stated. If any other approved test fails, it stops and reports it.

| Approved test or helper | Change |
|---|---|
| `src/loan-command/loan-command.exports.test.ts`, "of src/facts, src/store, src/loans and src/ingest it uses only the functions that the SPEC names, and types" | the list for `src/loans` also holds `checkLoanYear` |
| `src/loan-command/payments.start.test.ts`, "$args gives 1 and the new usage line" | the text that it compares `USAGE` with is the new usage message |
| `tests/helpers/loan-command.ts`, the constant `USAGE` | the new usage message, which LC2, LE4 and LY2 compare with |
| `tests/helpers/loan-command.ts`, the checks after every command in `run` | `year-end` may ask, read `stopped`, and read the clock at most once. For it, too, no entry is added. The checks of the other commands stay as they are |

New helper functions may be added to the helper files. Comments in these files may change to match.

## Invariants

For `runLoanCommand`: property tests with generated configs of 0 to 4 loans, facts, stored entries and answers:

- `runLoanCommand` resolves with 0, 1 or 2 and never rejects. After it the store file is closed.
- The entries that were stored before a command are stored unchanged after it, in the same order. `enter` and `withdraw` add exactly one entry when they give 0, and none when they give 1 or 2.
- What is added is accepted by `readLoanBalances` for that loan. It changes the balance of that loan on that day only, and no entry of another loan.
- Nothing is stored without an answer that is `yes` after trimming, given after the summary.
- `show` never adds an entry and never calls `ask`, `now` or `stopped`. It gives 0 or 2 once the start has succeeded, and 2 exactly when a line has `: error, `.
- With code 0 or 2, `show` has exactly one line per configured loan in config order that is no rate line, or only `no loan is configured`.
- Plain `show` holds no digit outside the loan ids. The first line of each loan with `--show-amounts` starts with its line without the option, and the code is the same.
- Reading each `<amount>` back with `parseMoney` gives the øre of the balance, `expected` and `difference`.
- With the fixed example of the message for the amount taken out, no line on `err` holds an amount or a day, and none holds an answer with a marker in it.
- `parseKroner(toDecimalString(m))` is `m` for every Money `m` ≥ 0, also with a comma for the point and with any of the four spaces between groups of three. For any text it gives null or a Money ≥ 0, and never throws.
- `dayIn` gives a valid calendar date that is the UTC day of `now`, the day before it or the day after it. In the zone `UTC` it is the UTC day.

For `main.ts` (checked by LE2 to LE12, because every case starts a process):

- The exit code is always 0, 1 or 2, unless a signal ends the process: SIGKILL or another one that it does not handle, or a stop signal before its handlers are in place or once it is ending.
- Without `--disable-sigusr1` in `process.execArgv`, or with `NODE_DEBUG` set, nothing of the config, the secrets, the store, the facts or the standard input is read.
- Whatever signal comes and whenever, the stored entries are those from before, unchanged, and at most one complete entry more. There is one only after a `yes`.
- Amounts and days are written to stdout only when it is a terminal, and never to stderr but for the fixed example of the message for the amount. What is typed is never written by the program, but for the day and the amount in the summary,
  and for the year and the two figures in the result of `year-end` (T166).

For `payments` (T152): property tests with generated configs of 0 to 4 loans on 1 to 3 accounts, 0 to 20 records for each account, import states, stored balances and facts:

- It resolves with 0, 1 or 2, never calls `ask`, `now` or `stopped`, and changes nothing in the store. After the start it gives 2 exactly when a line has `: error, `, and otherwise 0. Both forms give the same code.
- Every configured loan has exactly one loan line, in config order, or the only line is `no loan is configured`. Every line starts with the id of its loan, and the lines of a loan stand together.
- The lines of plain `payments` are in the output with `--show-amounts` in the same order, each unchanged or as the beginning of its line.
- Taking the loan ids out, plain `payments` has digits only as the numbers after `payments`, `returns`, `unclear` and `missing`.
- A loan whose account was not imported or cannot be read has no number. Changing the stored data of one account changes no line of a loan of another account.
- For each loan with numbers: `payments`, `returns` and `missing` are the numbers of its lines with amounts for payments, returns and missing payment days; `unclear` is the sum of the numbers in its unclear lines and the number of its lines for unclear records.
- Over the year lines of a loan, the numbers of `unclear` and of `missing` add up to those of its loan line. Reading the amounts back with `parseMoney`, `paid` is the sum of the payments, `returned` that of the returns, and in each year line `paid` = `without estimate` + `fee` + `interest` + `principal`.
- In each payment line with an estimate, `fee` + `interest` + `principal` is the amount of the payment. No line has one of these three words without `estimate` before it.
- The order in which the records were stored changes no line.

For `year-end` (T166): property tests with the generated configs, records, import states, balances and facts of `payments`, a group of 1 to all of the loans in any order, a year before, in or after the records that is over, and answers that are empty, an amount from 0 to 10¹² øre or not usable:

- It resolves with 0, 1 or 2 and changes nothing in the store. It calls `now` at most once and `ask` at most 6 times.
- With code 0, and with code 2 when `err` holds no `nothing was compared`, the lines are either only `year <yyyy>: error, out-of-range`, or: one line for the group, then for each loan in the order of the arguments its lines, and then the two comparisons. Otherwise nothing is on `out`.
- After the start the code is 2 exactly when a line has `: error, ` or `err` holds `nothing was compared`, and else 0, unless there is an unexpected error.
- Each loan has exactly one line with `debt` and one with `interest`. The number after `gaps` is the number of its lines that start with `<loan>: gap, `.
- When an amount comes directly after the word `interest`, the word `estimated` is directly before it.
- Reading the amounts back with `parseMoney`: in each comparison with a difference, it is the amount of the app minus the figure. A debt or an interest in a comparison is the sum of those in the lines of the loans, and `unknown` exactly when one of them is.
- `with gaps` is in the comparison of the interest exactly when that is an amount and a loan has a gap.
- A figure in the last two lines is the amount that was typed, and `not given` exactly for an empty answer. Another figure changes only the figures and the differences, never another part of a line, nor the code.
- Another order of the loans in the arguments gives the same lines for each loan and the same two comparisons.
- The lines of a loan depend only on the year, the config, the facts, its own balances and what is stored for its own account. The order in which the records were stored changes no line.
- No line on `err` holds a digit outside a loan id and the fixed example of the message for the amount, but for the lines of `formatConfigIssues`.

Money is integer øre; no floating point for money. No rate, limit or tax literal in code.

## Synthetic examples

All values are invented. The config has the loans `loan-c` and `loan-q`, in this order, and `sync.timezone` `Europe/Oslo`. Both are serial, with `principal_ore` 1 200 000, `term_months` 12,
`start_date` 2030-01-01 and `payment_day` 20. `loan-c` has the config rate `"12"` and the tolerance 5 000. `loan-q` has the fact series `example.loan_rate` and the tolerance 0. The facts are
`example.loan_rate.p1` (6 `percent_per_year`, 2030-01-01 to 2030-01-31, label L) and `example.loan_rate.p2` (unknown, 2030-02-01 to 2030-03-31, label ?). `now` is 2030-04-05T12:00:00Z unless stated.

A stored entry is written `day: øre`, in the order in which it was added. Lines on `err` are shown without `finance loans: `. Answers are in the order in which they are given. The comparisons with a forecast were computed with the
functions of `src/loans` in the spec phase of T144, and again in that of T146 [L].

**Stored S**: `loan-c` 2030-01-31: 1 100 000 and 2030-02-28: 1 015 000; `loan-q` 2030-02-10: 1 100 000 and 2030-02-28: 1 000 000.

| # | Setup and command | Expected |
|---|---|---|
| K1 | S; `show` | `loan-c: compared, large difference`<br>`loan-q: no forecast, rate-unavailable, unknown-value`<br>code 0 |
| K2 | S; `show --show-amounts` | `loan-c: compared, large difference, balance 10150.00 kr on 2030-02-28, forecast 10000.00 kr from 2030-01-31, payments 1, difference 150.00 kr`<br>`loan-c: rate from payment 1: 12 %, config`<br>`loan-q: no forecast, rate-unavailable, unknown-value, balance 10000.00 kr on 2030-02-28, forecast from 2030-02-10, example.loan_rate.p2`<br>code 0 |
| K3 | `loan-c` 2030-01-10: 1 200 000, 2030-01-31: 1 100 000; `loan-q` 2030-01-10: 1 200 000, 2030-03-31: 1 000 000; `show --show-amounts` | `loan-c: compared, within tolerance, balance 11000.00 kr on 2030-01-31, forecast 11000.00 kr from 2030-01-10, payments 1, difference 0.00 kr`<br>`loan-c: rate from payment 1: 12 %, config`<br>`loan-q: compared, large difference, balance 10000.00 kr on 2030-03-31, forecast 9000.00 kr from 2030-01-10, payments 3, difference 1000.00 kr`<br>`loan-q: rate from payment 1: 6 %, fact example.loan_rate.p1 [L]`<br>`loan-q: rate from payment 3: 6 %, fact example.loan_rate.p1 [L], carried on, unknown-value, example.loan_rate.p2`<br>code 0. Without the option: `loan-c: compared, within tolerance`, `loan-q: compared, large difference` |
| K4 | `loan-c` 2030-01-31: 1 100 000; nothing for `loan-q`; `show`, then with `--show-amounts` | `loan-c: first balance`, `loan-q: no balance`; then `loan-c: first balance, balance 11000.00 kr on 2030-01-31`, `loan-q: no balance`; code 0 |
| K5 | `loan-c` 2030-01-31: 1 100 000; `enter loan-c`; answers `2030-02-28`, `10 150,00`, `yes` | the two lines of `loan-c` in K2, then `loan-c: stored`; code 0; added: `{ version: 1, loanId: "loan-c", day: "2030-02-28", balance: 1015000 }` |
| K6 | as K5 with the answers `2030-02-28`, `101 500,00`, `no` | `out`: `loan-c: compared, large difference, balance 101500.00 kr on 2030-02-28, forecast 10000.00 kr from 2030-01-31, payments 1, difference 91500.00 kr` and `loan-c: rate from payment 1: 12 %, config`; `err`: `loan-c: nothing was stored`; code 2; nothing added |
| K7 | `loan-c` 2030-01-31: 1 100 000, 2030-02-28: 10 150 000; `enter loan-c`; answers `2030-02-28`, `10150`, `yes` | the two lines of `loan-c` in K2, `loan-c: replaces 101500.00 kr for this day; the older entry stays in the store`, `loan-c: stored`; code 0; added: the document of K5 |
| K8 | S; `withdraw loan-c`; answers `2030-02-28`, `yes` | `loan-c: withdraws the balance 10150.00 kr on 2030-02-28; the older entry stays in the store`, `loan-c: stored`; code 0; added: the document of K5 with `balance` null. `show` then has `loan-c: first balance` |
| K9 | nothing stored; `now` 2030-02-09T23:30:00Z, which is 2030-02-10 in the time zone; `enter loan-c`; answers `10.02.2030`, `2030-02-11`, an empty one, `1.234`, `1 234`, `yes` | `err`: `loan-c: the day is not usable: write it as YYYY-MM-DD`, `loan-c: the day is not usable: it is after today`, `loan-c: the amount is not usable: write kroner without a sign, for example 1234567,89 or 1 234 567,89`; `out`: `loan-c: first balance, balance 1234.00 kr on 2030-02-10`, `loan-c: stored`; code 0; added: day `2030-02-10`, balance 123 400. Six prompts: the day three times, the amount twice, the confirmation |
| K10 | nothing stored; `enter loan-c`; answers `2030-02-28`, `-100`, `1.234`, `kr 100` | `err`: the message for the amount three times, then `loan-c: nothing was stored`; nothing on `out`; code 2; four prompts |
| K11 | `enter loan-x`, `withdraw loan-x` | `err`: `the loan is not in the config`; code 1 |
| K12 | S, and then `loan-c` 2030-01-31: null, 2030-02-28: null; `withdraw loan-c` | `err`: `loan-c: no balance to withdraw`; code 1; no prompt |
| K13 | S; `enter loan-c`; answers `2030-01-10`, `12000`, `yes` | `loan-c: first balance, balance 12000.00 kr on 2030-01-10`, `loan-c: a newer balance is stored, for 2030-02-28`, `loan-c: stored`; code 0; added: balance 1 200 000 |
| K14 | `loan-c` has `term_months` 1 and the entries 2030-01-10: 9 007 199 254 740 991 and 2030-01-31: 1 100 000; `loan-q` as in S; `show --show-amounts` | `loan-c: error, out-of-range, balance 11000.00 kr on 2030-01-31`, then the line of `loan-q` in K2; code 2 |
| K15 | a config without loans; `show` | `no loan is configured`; code 0 |

K16, `parseKroner`:

| Text | Expected (øre) |
|---|---|
| `10150`; `10 150`; `10150,00`; `10150.00`; `10 150,00` with each of the four spaces; ` 10150 ` | 1 015 000 |
| `1 234 567,89`; `1234567.89` | 123 456 789 |
| `0`; `0,00` | 0 |
| `90071992547409,91` | 9 007 199 254 740 991 |
| `90071992547409,92`; `0` 65 times | null |
| `1.234`; `1,234`; `1.234.567,89`; `1,234,567.89` | null |
| `10,5`; `10,505`; `10150,`; `,50` | null |
| `-10150`; `+10150`; `−10150` (U+2212) | null |
| `10 15`; `1234 567`; `10  150` (two spaces) | null |
| `kr 10150`; `10150 kr`; `1e4`; `१०`; an empty text; only spaces | null |

Entry file (T150), started as a process. N1 to N5 have the setup of K4. N6 to N10 run in the terminal copy (§ Acceptance criteria, "Entry file (T150)"). Lines on stderr are shown without `finance loans: `. `<day>`, `<withdraw day>`, `<amount>` and `<confirm>` stand for the four prompts of
§ Questions, with the space at their end, and `⏎` for a line break in stdout. The terminal, and not the program, shows what is typed, so it is not in stdout.

| # | Command | stdout | stderr | Exit |
|---|---|---|---|---|
| N1 no flag | `node src/loan-command/main.ts show` | nothing | `start Node.js with --disable-sigusr1` | 1 |
| N2 Node.js would print | with the flag and `NODE_DEBUG=http`: `show` | nothing | `unset NODE_DEBUG` | 1 |
| N3 both | without the flag, with `NODE_DEBUG=http`: `show` | nothing | as N1, and no other line | 1 |
| N4 no terminal | `enter loan-c` | nothing | `enter needs a terminal` | 1 |
| N5 amounts in a pipe | `show --show-amounts` | nothing | `--show-amounts needs a terminal as standard output` | 1 |
| N6 a balance is entered | the setup, command and answers of K5 | `<day><amount>`, the two lines of `loan-c` in K2, each with ⏎, `<confirm>loan-c: stored⏎` | nothing | 0 |
| N7 a day again | those of K7 | `<day><amount>`, the first three lines of K7, each with ⏎, `<confirm>loan-c: stored⏎` | nothing | 0 |
| N8 a balance is withdrawn | those of K8 | `<withdraw day>loan-c: withdraws the balance 10150.00 kr on 2030-02-28; the older entry stays in the store⏎<confirm>loan-c: stored⏎` | nothing | 0 |
| N9 stopped at the amount | the setup and command of K5, the answer `2030-02-28`, then SIGTERM at the second prompt | `<day><amount>⏎` | `loan-c: nothing was stored` | 2 |
| N10 stopped while loading | the setup and command of K5, SIGTERM while the files are loaded | nothing | `loan-c: nothing was stored` | 2 |

Payments (T152). The account numbers are invented, and their check digits are wrong. The config and the facts are those above, with `detection` `{ from_account: "acc-001", payee_account: "0000.00.00001", kid: "000111" }` for `loan-c`, and the same with `kid` `"000222"` for `loan-q`. The config also has the accounts
`acc-002` and `acc-003`. Each loan has one stored balance, 2030-01-10: 1 200 000. The interest is 1 % a month for `loan-c`, and 0.5 % for `loan-q` as long as its rate is known.

**Records R**, all `booked` in `acc-001`, whose imported day is 2030-04-05. `P` stands for `fields` with `creditor_account` `"00000000001"`, and `D` for `debtor_account` `"00000000001"`; the other fields are null:

| Record | Booking date | Amount (øre) | Description | Fields |
|---|---|---|---|---|
| r1 | 2030-01-05 | −50 000 | `GROCERY 1` | `creditor_account` `"00000000009"` |
| r2 | 2030-01-20 | −112 000 | `KID 000111` | P |
| r3 | 2030-01-21 | −106 000 | `KID 000222` | P |
| r4 | 2030-02-20 | −111 000 | `KID 000111` | P |
| r5 | 2030-02-20 | −105 500 | `KID 000222` | P |
| r6 | 2030-03-20 | −105 000 | `KID 000222` | P |
| r7 | 2030-03-21 | −110 000 | `PAYMENT` | P |
| r8 | 2030-03-25 | 5 000 | `KID 000222` | D |

r7 has no KID, so it is unclear between both loans, and `loan-c` has no payment for March. The estimates follow the approved PS1 for `loan-c`; those of `loan-q`, the due days and the sums were worked out by hand from the rules of `src/loans/SPEC.md` [L]. The tests phase confirms them
with the functions, and stops if one differs.

| # | Setup and command | Expected |
|---|---|---|
| V1 | R; `payments` | `loan-c: payments 2, returns 0, unclear 1, missing 1`<br>`loan-c: unclear 1, kid not found, also loan-q`<br>`loan-q: payments 3, returns 1, unclear 1, missing 0`<br>`loan-q: unclear 1, kid not found, also loan-c`<br>code 0 |
| V2 | R; `payments --show-amounts` | the lines below the table; code 0 |
| V3 | three loans: `loan-c` with r1, r2, r4 and r7 in `acc-001`; `loan-q` with `from_account` `acc-002`, for which nothing is stored; `loan-e`, which is `loan-c` with another id and `from_account` `acc-003`, imported to 2030-04-05 with one stored record that is not valid; `payments` | `loan-c: payments 2, returns 0, unclear 1, missing 1`<br>`loan-c: unclear 1, kid not found`<br>`loan-q: payments unknown, not imported`<br>`loan-e: error, payments unknown, stored-invalid`<br>code 2 |
| V4 | no records, imported day 2030-04-05; `payments --show-amounts` | `loan-c: payments 0, returns 0, unclear 0, missing unknown, no booked record up to 2030-04-05`, and the same for `loan-q`; code 0 |
| V5 | r1 and r2, imported day 2030-02-10, `loan-q` with `kid` `"000111"` too; `payments` | `loan-c: payments 0, returns 0, unclear 1, missing 1`<br>`loan-c: unclear 1, every rule fits, also loan-q`<br>`loan-q: payments 0, returns 0, unclear 1, missing 1`<br>`loan-q: unclear 1, every rule fits, also loan-c`<br>code 0 |
| V6 | R, and a stored balance of `loan-c` that is not valid; `payments` | `loan-c: error, balances, stored-invalid`, then the two lines of `loan-q` in V1; code 2 |
| V7 | R without r7, no balance for `loan-c`, and r2, r4 and one more record like r2 on 2030-03-20 each with the amount −4 503 599 627 370 495; `payments` | `loan-c: error, out-of-range` (the sum of the year)<br>`loan-q: payments 3, returns 1, unclear 0, missing 0`<br>code 2 |
| V8 | only `loan-c`, with `start_date` 2030-12-01 and the balance 2030-12-10: 1 200 000; r1 on 2030-01-01, r2 on 2030-12-20, r4 on 2031-01-20; imported day 2031-02-01; `payments --show-amounts` | `loan-c: payments 2, returns 0, unclear 0, missing 0, records from 2030-01-01 to 2031-02-01`<br>`loan-c: year 2030, paid 1120.00 kr, without estimate 0.00 kr, returned 0.00 kr, unclear 0, missing 0, estimate: fee 0.00 kr, interest 120.00 kr, principal 1000.00 kr`<br>`loan-c: year 2031 (in part), paid 1110.00 kr, without estimate 0.00 kr, returned 0.00 kr, unclear 0, missing 0, estimate: fee 0.00 kr, interest 110.00 kr, principal 1000.00 kr`<br>`loan-c: payment 1120.00 kr on 2030-12-20, due 2030-12-20, estimate from the balance on 2030-12-10: fee 0.00 kr, interest 120.00 kr, principal 1000.00 kr`<br>`loan-c: payment 1110.00 kr on 2031-01-20, due 2031-01-20, estimate from the balance on 2030-12-10: fee 0.00 kr, interest 110.00 kr, principal 1000.00 kr`<br>code 0 |
| V9 | only `loan-c` (its rate is in the config, so the facts of the repository do not matter), with r1, r2, r4 and r7; `payments` as a process with pipes | `loan-c: payments 2, returns 0, unclear 1, missing 1` and `loan-c: unclear 1, kid not found`, each with a line feed; nothing on stderr; code 0 |

V2, all lines in order:

```text
loan-c: payments 2, returns 0, unclear 1, missing 1, records from 2030-01-05 to 2030-04-05
loan-c: year 2030 (in part), paid 2230.00 kr, without estimate 0.00 kr, returned 0.00 kr, unclear 1, missing 1, estimate: fee 0.00 kr, interest 230.00 kr, principal 2000.00 kr
loan-c: payment 1120.00 kr on 2030-01-20, due 2030-01-20, estimate from the balance on 2030-01-10: fee 0.00 kr, interest 120.00 kr, principal 1000.00 kr
loan-c: payment 1110.00 kr on 2030-02-20, due 2030-02-20, estimate from the balance on 2030-01-10: fee 0.00 kr, interest 110.00 kr, principal 1000.00 kr
loan-c: no payment for 2030-03-20
loan-c: unclear 1, kid not found, also loan-q
loan-c: unclear payment 1100.00 kr on 2030-03-21
loan-q: payments 3, returns 1, unclear 1, missing 0, records from 2030-01-05 to 2030-04-05
loan-q: year 2030 (in part), paid 3165.00 kr, without estimate 1050.00 kr, returned 50.00 kr, unclear 1, missing 0, estimate: fee 0.00 kr, interest 115.00 kr, principal 2000.00 kr
loan-q: payment 1060.00 kr on 2030-01-21, due 2030-01-20, estimate from the balance on 2030-01-10: fee 0.00 kr, interest 60.00 kr, principal 1000.00 kr
loan-q: payment 1055.00 kr on 2030-02-20, due 2030-02-20, estimate from the balance on 2030-01-10: fee 0.00 kr, interest 55.00 kr, principal 1000.00 kr
loan-q: payment 1050.00 kr on 2030-03-20, due 2030-03-20, no estimate, no-rate
loan-q: return 50.00 kr on 2030-03-25
loan-q: unclear 1, kid not found, also loan-c
loan-q: unclear payment 1100.00 kr on 2030-03-21
```

Year-end check (T166). All loans have `payment_day` 20, `start_date` 2030-01-01, a serial plan of 100 000 a month and `detection` with `payee_account` `"0000.00.00001"` and `from_account` `"acc-001"`. The config has, in this order:

| Loan | Terms | Balances | Payments in the records |
|---|---|---|---|
| `loan-c` | that of the examples above: 1 200 000 over 12 months, 12 %; `kid` `"000111"` | 2030-01-10: 1 200 000; 2030-12-31: 3 000 | on the 20th of each month of 2030: 112 000, 111 000, …, 101 000 (interest 12 000, …, 1 000, together 78 000) |
| `loan-y` | 2 400 000 over 24 months, 12 %; `kid` `"000333"` | 2030-01-10: 2 400 000; 2030-07-31: 1 700 000; 2030-12-31: 1 200 000 | on the 20th of each month of 2030: 124 000, 123 000, …, 113 000 (interest 24 000, …, 13 000, together 222 000) |

These are Loan C and Loan Y of the approved YE1 and YE6 of `src/loans/SPEC.md`. All records are `booked` in `acc-001`, whose imported day is 2031-01-31, with `P` and the description `KID` and the number, as in "Records R". The record y0 is `GROCERY 1` on 2030-01-01, like r1. `now` is
2031-02-01T12:00:00Z. The answers are in the order debt, interest; `""` is an empty one. The lines are below the table. The amounts of X1 to X7 come from the approved examples YE1 to YE24; X8 was worked out by hand [L].
None of the examples was run. The tests phase confirms them, and stops if one differs.

| # | Setup and command | Answers | Expected |
|---|---|---|---|
| X1 | `year-end 2030 loan-y` | `12 000,00`, `2220` | the lines X1; the two prompts; code 0 |
| X2 | `year-end 2030 loan-y loan-c` | `12000`, `3100,50` | the lines X2; code 0 |
| X3 | as X1 | `""`, `""` | the lines of X1 without the last two, then the lines X3; code 0 |
| X4 | as X1, without the balance of `loan-y` of 2030-01-10, without its June payment and with y0 on 2030-01-02; also a record of −119 000 on 2030-06-20 with `P` and the description `PAYMENT`, and one of 113 000 on 2030-12-28 with `D` and `KID 000333` | `""`, `2220` | the lines X4; code 0 |
| X5 | as X2, without the balance of `loan-c` of 2030-12-31, with only y0 and the payments of `loan-c` in `acc-001`, and `loan-y` with `from_account` `acc-002`, for which nothing is stored | `12030`, `3000` | the lines X5; code 0 |
| X6 | as X5, and `acc-002` imported to 2031-01-31 with one stored record that is not valid | `12030`, `3000` | the lines of X5, with `loan-y: error, interest unknown, not readable` as the third; code 2 |
| X7 | as X1, without balances of `loan-y` and without any record | `""`, `""` | the lines X7; code 0 |
| X8 | only `loan-q`: 1 200 000 over 12 months, `fees_per_payment_ore` 5 000, `kid` `"000222"`, the fact series `example.loan_rate` with p1 (6 `percent_per_year`, 2030-01-01 to 2030-01-31, label L) and p2 (12, 2030-02-01 to 2030-12-31, label V); balances 2030-01-10: 1 200 000 and 2030-03-31: 0; y0 and payments of 111 000 on 2030-01-20, 110 500 on 2030-02-20 and 1 015 000 on 2030-03-20; `year-end 2030 loan-q` | `0`, `365,00` | the lines X8; code 0 |
| X9 | `year-end 2030 loan-x`; `year-end 2030 loan-y loan-x`. `year-end 2030 loan-y` with `now` 2030-12-31T22:59:59Z (a second before the new year in the time zone); `year-end 2031 loan-y`. X2 with the balance of `loan-c` of 2030-12-31 at 9 007 199 254 740 991 | none; none; none; none; those of X2 | `the loan is not in the config`, twice, and `the year is not over`, twice, on `err`, each with code 1. Then only `year 2030: error, out-of-range` on `out`, code 2. With `now` 2030-12-31T23:00:00Z, X1 has the same result as with its own `now` |
| X10 | the terminal copy with the setup of K4, whose `now` is in 2030; `year-end 2029 loan-c` as a process | `""`, `""` | stdout: the two prompts without a line break between them, then the lines X10, each with a line feed; nothing on stderr; code 0 |

In X8 the interest is 6 000 and 5 500 at 6 %, then 10 000 at 12 %, together 21 500, and the fees are 15 000.

```text
X1
year 2030: loan-y, amounts of whole loans
loan-y: debt 12000.00 kr, balance on 2030-12-31, later records up to 31 December 0
loan-y: estimated interest 2220.00 kr, fees not in it 0.00 kr, gaps 0
loan-y: rate 12 %, config
year 2030: debt 12000.00 kr, tax return 12000.00 kr, app minus tax return 0.00 kr
year 2030: estimated interest 2220.00 kr, tax return 2220.00 kr, app minus tax return 0.00 kr

X2
year 2030: loan-y, loan-c, amounts of whole loans
loan-y: debt 12000.00 kr, balance on 2030-12-31, later records up to 31 December 0
loan-y: estimated interest 2220.00 kr, fees not in it 0.00 kr, gaps 0
loan-y: rate 12 %, config
loan-c: debt 30.00 kr, balance on 2030-12-31, later records up to 31 December 0
loan-c: estimated interest 780.00 kr, fees not in it 0.00 kr, gaps 0
loan-c: rate 12 %, config
year 2030: debt 12030.00 kr, tax return 12000.00 kr, app minus tax return 30.00 kr
year 2030: estimated interest 3000.00 kr, tax return 3100.50 kr, app minus tax return -100.50 kr

X3, the last two lines
year 2030: debt 12000.00 kr, tax return not given, no difference
year 2030: estimated interest 2220.00 kr, tax return not given, no difference

X4
year 2030: loan-y, amounts of whole loans
loan-y: debt 12000.00 kr, balance on 2030-12-31, later records up to 31 December 0
loan-y: estimated interest 750.00 kr, fees not in it 0.00 kr, gaps 5
loan-y: gap, records from 2030-01-02 to 2031-01-31, needed from 2030-01-01 to 2031-01-04
loan-y: gap, no payment for 2030-06-20
loan-y: gap, unclear records 1
loan-y: gap, payments without an estimate 7280.00 kr
loan-y: gap, returned 1130.00 kr
loan-y: rate 12 %, config
year 2030: debt 12000.00 kr, tax return not given, no difference
year 2030: estimated interest 750.00 kr with gaps, tax return 2220.00 kr, app minus tax return -1470.00 kr

X5
year 2030: loan-y, loan-c, amounts of whole loans
loan-y: debt 12000.00 kr, balance on 2030-12-31, later records up to 31 December unknown
loan-y: interest unknown, not imported
loan-c: debt unknown, payment-after, newest balance 12000.00 kr on 2030-01-10
loan-c: estimated interest 780.00 kr, fees not in it 0.00 kr, gaps 0
loan-c: rate 12 %, config
year 2030: debt unknown, tax return 12030.00 kr, no difference
year 2030: interest unknown, tax return 3000.00 kr, no difference

X7
year 2030: loan-y, amounts of whole loans
loan-y: debt unknown, no-balance
loan-y: interest unknown, no-estimate, gaps 1
loan-y: gap, no booked record, needed from 2030-01-01 to 2031-01-04
year 2030: debt unknown, tax return not given, no difference
year 2030: interest unknown, tax return not given, no difference

X8
year 2030: loan-q, amounts of whole loans
loan-q: debt 0.00 kr, balance on 2030-03-31, later records up to 31 December 0
loan-q: estimated interest 215.00 kr, fees not in it 150.00 kr, gaps 0
loan-q: rate 6 %, fact example.loan_rate.p1 [L]
loan-q: rate 12 %, fact example.loan_rate.p2 [V]
year 2030: debt 0.00 kr, tax return 0.00 kr, app minus tax return 0.00 kr
year 2030: estimated interest 215.00 kr, tax return 365.00 kr, app minus tax return -150.00 kr

X10
year 2029: loan-c, amounts of whole loans
loan-c: debt unknown, no-balance
loan-c: interest unknown, not imported
year 2029: debt unknown, tax return not given, no difference
year 2029: interest unknown, tax return not given, no difference
```

## Config options

No new config option and no new fact. The command reads these existing fields (`src/config/SPEC.md`); all values are synthetic:

| Name | Type | Default | Use here | Example |
|---|---|---|---|---|
| `loans[]` | list | required | the loans, in this order; `src/loans` reads the terms, the rate and the plan | see `config/example.json` |
| `loans[].balance_tolerance_ore` | Money ≥ 0 | `0` | the largest difference that is not called large; read by `compareLoanBalances` | `5000` |
| `sync.timezone` | IANA zone | required | the time zone of today | `"Europe/Oslo"` |
| `store.path_ref`, `store.key_ref` | secret references | required | the store | `"secret:store-path"` |

The rate of a loan can come from a fact series (`loans[].rate.fact_prefix`). The command never uses a rate that is unknown: it says `no forecast`, or that a rate
is carried on. The environment variables are `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. The number of answers (3), the longest amount (64 characters), the store's busy timeout
and `maxScenarioBytes` are technical constants; the last two are chosen in the plan, as in the other commands.

`payments` (T152) adds no option and no fact either. It also uses `loans[].detection`: this module reads only `from_account` (an account id, required, for example `"acc-001"`), and `src/loans` reads the three matchers. The fields for the rate, the fee, the payment day and the holidays are read
by `src/loans` as well (`src/loans/SPEC.md` § Config options).

`year-end` (T166) adds no option and no fact either, and none for a lender or a share of a loan (`src/loans/SPEC.md` § Config options, T153). It uses the options of `payments`, and `sync.timezone` for whether the year is over.

## Out of scope

Later pieces, in the order in which they must be built:

- The line about loan balances in the output of the restore command, needed before this command is used: done in T145 (`src/backup-command/SPEC.md` § Output of a restore).
- The function (LC1 to LC12): built by T146.
- The questions of the consent command in a module of their own, so that both entry files use the same code: specified by T148 (`src/terminal/SPEC.md`), and `src/consent-command/terminal.ts` and its tests
  move there in T149, without a change in behaviour.
- The entry file and the script `pnpm finance:loans` (LE1 to LE12): specified and built by T150 (§ Entry file).
- The runbook `docs/runbooks/monthly-loan-balances.md` describes this command and follows `src/loans/SPEC.md` § What the runbook leaves open: done by T151.
- The payments on each loan, what is unclear and what is missing: specified by T152 and built by T164 (§ Payments, LY1 to LY12).
- The runbook `docs/runbooks/monthly-loan-balances.md` also describes `payments`: when to run it, how to read its lines, and what to do with an unclear record or a missing payment day (§ Unclear records and missing payments): done by T168.
- The year-end check: specified by T166 and built by T167 (§ Year-end check, LR1 to LR12), with the function `checkLoanYear` of T165.
- The runbook `docs/runbooks/monthly-loan-balances.md` also describes `year-end`: the steps for the end of the year, how to read its lines, and the usual causes of a gap and of a difference (`src/loans/SPEC.md` § The differences, with its labels): done by T169.

Not part of `year-end`:

- Any change to `checkLoanYear`, to how a balance counts, or to how payments are found, divided and added up (`src/loans`).
- Storing the figures or the result, comparing with the year before, and reading the tax return from a file or from Skatteetaten. Filing or correcting a tax return.
- A config field for the lender or for a share of a loan, a proposal for the group, and more than one group in one command.
- Calling a difference large, naming its cause, and a form without amounts or for a scheduler.
- A page, and the projection of the year's tax (roadmap G11).

Not part of `payments`:

- Giving an unclear record to a loan by hand, an alert for a missing payment, and a page.
- Any change to how payments are found, divided, missed or added up, to the detection rules, or to a stored record (`src/loans`, `src/config`, `src/ingest`).
- An argument for one loan, a year or a range of days, and totals between two balance entries.
- Comparing the year's interest with the pre-filled tax return: that is `year-end` (§ Year-end check).
- The rate and its label next to an estimate: `src/loans` would first have to return them.

Not part of the command:

- Any change to what an entry holds, which one counts or how it is compared (`src/loans`), and to the store.
- Deleting, changing or repairing a stored entry, and entries of loans that are not in the config.
- A list of all balances of a loan, the older entries of a day, and a comparison of any balance but the newest and the one being entered.
- Entering several loans in one command, reading balances from a file, a pipe or an argument, and output in another format such as JSON.
- A rate or a note with a balance, and saying why a difference is large.
- A page (ADR 0013 allows one later, with the same functions), a reminder and an alert.
- Starting the command from a scheduler: only plain `show` would work there, and nothing needs it.
- One shared file for the start checks, the resolve hook and the signals of the entry files, and an automated test with a real terminal (`src/terminal/SPEC.md` § Out of scope).

## Open questions

None of them blocks the function or the entry file.

- That `show` goes on after a stop signal [U: decision] (§ Entry file, "Stop signals"). The other way is that `main.ts` reads the arguments, or sets its handlers only while a question is open. Both put logic in the entry file to save about a second.
- Whether `pnpm` passes on a Ctrl+C as a second signal, or gives the shell its prompt back before the command has ended [?]. The first does no harm, because later signals have no effect. H4 and H6 look at the second.

- Decided in T148: `terminal.ts` of the consent command moves to a module of its own, `src/terminal` [U]. The other ways were to export it from `src/consent-command/index.ts`, which would load the code for the aggregator in this command, and to
  write it a second time, although it handles pasted text and stop signals with care. `runLoanCommand` does not depend on the choice: it gets `ask`.
- A typed amount is visible and can stay in the scroll-back or a recording of the terminal, as with `--show-amounts` [U]. The user of the app must be able to check what is typed.
- Whether a list of all balances of a loan is needed, for example to find an entry with a wrong year, shows in use [U]. The summary of `enter` shows the day before anything is stored.
- Whether an amount copied from a lender's page often has points between the groups [?]. It is then refused, and the message shows the form to write.
- That a large difference gives exit code 0 [U]. The command is started by hand, and with the default tolerance another code would come nearly every time.

Payments (T152), none of them blocking:

- That an unclear record, a missing payment day and an account that was not imported give exit code 0 [U: decision]. A person reads the lines, and an account that is not linked would otherwise give 2 at every run.
- Whether the output gets too long after some years of records [U]. An argument for a year can be added later without changing the lines.
- Whether the numbers of plain `payments` tell too much for a file or a log [U]. `src/loans/SPEC.md` § Privacy of payment detection allows them.

Year-end check (T166), none of them blocking:

- What the figures of the tax return hold, how its interest is counted and how it divides a shared loan [?]: the facts `tax.return.loan_figures`, `tax.return.loan_interest_basis` and `tax.return.joint_loans`, for `pnpm task facts <id>`. No line depends on them.
- That an empty answer means "not there" [U: decision]. A key pressed too early then gives `tax return not given`, which the result shows, and nothing is stored. The other way is a word such as `none`, which has to be explained.
- That the figures are asked for also when the app has no amount to compare them with [U: decision]. The questions are then always the same two, and the figure is shown next to `unknown`.
- Whether a bank delivers the KID, and the account or the name of the lender [?] (`src/loans/SPEC.md` § Open questions). The unclear lines show which one is not found, and the user of the app checks it with their own data, outside this repository.
