# Loan command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

The command with which the user of the app enters the balance of each loan once a month and sees how it differs from the forecast
(roadmap G8). It is a composition root: it reads the instance config, the facts and the two store secrets, opens the store, asks its
questions in the terminal, and calls `loanBalances` (`src/store/SPEC.md` § Loan balances) and the functions of `src/loans/SPEC.md`
§ Monthly balances. What an entry holds, which one counts and how it is compared is the work of those two modules; this module repeats none
of it and computes no amount.

The command comes in parts, each tested and merged on its own:

1. `runLoanCommand`, with everything from the process injected (§ Loan command). T144 specifies it; it has no code yet.
2. The entry file, the `package.json` script and the runbook (§ Out of scope).
3. The payments on a loan (§ Out of scope).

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

`show` only reads, so it can be ended at any time. In `enter` and `withdraw` a stop signal ends the open question with null. After the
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
  `formatConfigIssues` name the config file), and never a text that was typed, but for the day and the amount in the summary, in the form of the app.
- Without `--show-amounts`, `show` holds only loan ids, fixed words, kinds, reasons and codes. So it tells that a loan has a balance, and
  whether the difference is large, but no amount, day, rate or fact id.
- The command contacts no bank and no Actual server, opens no port, and gives nothing to Actual Budget.

#### Imports and disk

`src/loan-command` imports only the index files of `src/core`, `src/config`, `src/facts` (only `loadFacts` and types), `src/secret-refs`, `src/store` (only
`openStore` and types) and `src/loans` (only `createLoanBalance`, `readLoanBalances`, `compareLoanBalances` and types). It imports no package and no `node:` built-in, adds no
dependency, and does not use the global `process`, a timer, `fetch` or the real clock. `Date` is used only for the value of `now()`. Disk is reached only through those
modules. Only the file `src/loan-command/start.ts` imports `src/secret-refs` (`src/secret-refs/SPEC.md` SR1). Nothing imports this module but its tests and,
once it is built, its entry file.

#### Known limits

- The summary and the lines about an older entry are from the moment the store was read. When two commands for one loan run at the same time, both entries are stored and
  the last one counts, but neither command shows the other's.
- An entry for an earlier day also changes the comparison of the balance after it. The summary names the newer balance but does not compare it again.
- A balance that is dated after today, because the clock was wrong when it was entered, can be withdrawn only once that day has come.
- With one stored entry that is not valid, no balance of that loan can be shown or entered. The app has no repair for it.
- With a wrong store path in the secret, the command uses an empty store there, as the other commands do. Every loan then has `no balance`, and
  the summary of `enter` says `first balance`.

## Acceptance criteria

### Loan command (T144)

T144 wrote no code; the task that builds `runLoanCommand` meets these criteria. Tests use temporary directories for the config, the secrets and a
real store, a synthetic facts file, and a stand-in for `ask` that gives prepared answers and records the prompts. No test uses the internet, a real
key or the instance config. K1 to K16 are the examples below.

- [ ] LC1 `src/loan-command/index.ts` exports exactly `runLoanCommand` and the type `LoanCommandIo`. A test that reads the module's source files finds only the
      imports that § Imports and disk allows, `start.ts` as the only one that imports `src/secret-refs`, and no global `process`, `fetch` or timer. `package.json` has no
      new dependency. The test-writer adds `src/loan-command/start.ts` to the list in the approved test of SR1
      (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included.
- [ ] LC2 Each of these `args` gives 1, the usage line and nothing on `out`, with and without a terminal and with `FINANCE_CONFIG` unset: `[]`, `["show", "x"]`,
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

## Invariants

Property tests with generated configs of 0 to 4 loans, facts, stored entries and answers:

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

Money is integer øre; no floating point for money. No rate, limit or tax literal in code.

## Synthetic examples

All values are invented. The config has the loans `loan-c` and `loan-q`, in this order, and `sync.timezone` `Europe/Oslo`. Both are serial, with `principal_ore` 1 200 000, `term_months` 12,
`start_date` 2030-01-01 and `payment_day` 20. `loan-c` has the config rate `"12"` and the tolerance 5 000. `loan-q` has the fact series `example.loan_rate` and the tolerance 0. The facts are
`example.loan_rate.p1` (6 `percent_per_year`, 2030-01-01 to 2030-01-31, label L) and `example.loan_rate.p2` (unknown, 2030-02-01 to 2030-03-31, label ?). `now` is 2030-04-05T12:00:00Z unless stated.

A stored entry is written `day: øre`, in the order in which it was added. Lines on `err` are shown without `finance loans: `. Answers are in the order in which they are given. The comparisons with a forecast were computed with the
functions of `src/loans` in the spec phase [L].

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

## Out of scope

Later pieces, in the order in which they must be built:

- Follow-up task: Backup command: name the loan balances after a restore (`src/store/SPEC.md` § Out of scope, T128; one task can add the line about the investment entries too). Needed
  before this command is used.
- Follow-up task: Loan command: the function (LC1 to LC12).
- Follow-up task: Terminal: the questions of the consent command in a module of their own. `src/consent-command/terminal.ts` and its tests move to a module with an `index.ts`, without a change in behaviour, so
  that both entry files use the same code (§ Open questions).
- Follow-up task: Loan command: the entry file and the script. It specifies and builds `main.ts` and `pnpm finance:loans`, with the start checks of the other commands (ADR 0017) and its check by hand,
  and brings `docs/runbooks/monthly-loan-balances.md` in line with this section and with `src/loans/SPEC.md` § What the runbook leaves open.
- Follow-up task: Loan command: show the payments, what is unclear and what is missing (spec, then the command), after the functions of `src/loans/SPEC.md` § Payment detection (LP1 to LP12).

Not part of the command:

- Any change to what an entry holds, which one counts or how it is compared (`src/loans`), and to the store.
- Deleting, changing or repairing a stored entry, and entries of loans that are not in the config.
- A list of all balances of a loan, the older entries of a day, and a comparison of any balance but the newest and the one being entered.
- Entering several loans in one command, reading balances from a file, a pipe or an argument, and output in another format such as JSON.
- A rate or a note with a balance, and saying why a difference is large.
- The year-end check, a page (ADR 0013 allows one later, with the same functions), a reminder and an alert.
- Starting the command from a scheduler: only plain `show` would work there, and nothing needs it.

## Open questions

None of them blocks the function.

- Whether moving `terminal.ts` to a module of its own is the best way to share it [U]. The other ways are to export it from `src/consent-command/index.ts`, which would load the code for the aggregator in this command, and to
  write it a second time, although it handles pasted text and stop signals with care. `runLoanCommand` does not depend on the choice: it gets `ask`.
- A typed amount is visible and can stay in the scroll-back or a recording of the terminal, as with `--show-amounts` [U]. The user of the app must be able to check what is typed.
- Whether a list of all balances of a loan is needed, for example to find an entry with a wrong year, shows in use [U]. The summary of `enter` shows the day before anything is stored.
- Whether an amount copied from a lender's page often has points between the groups [?]. It is then refused, and the message shows the form to write.
- That a large difference gives exit code 0 [U]. The command is started by hand, and with the default tolerance another code would come nearly every time.
