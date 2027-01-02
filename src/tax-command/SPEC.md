# Tax command: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

Specified by T211; no code yet. The code waits for `projectTax` and for the loan interest of a year (§ Out of scope).

## Purpose

The command with which the user of the app sees the estimated tax of the income year, the estimated withholding, and the difference between the two (roadmap G11). It is a composition root: it reads the instance config, the facts and tax
rules in `data/`, the stored loan interest and the downloaded withholding tables, calls `projectTax` (`src/tax/SPEC.md` § Projection) once, prints the result and gives an exit code. How tax, withholding and interest are estimated is the work of
`src/tax` and `src/loan-interest`; this module repeats none of it and computes no amount.

It is a command of its own, because the exit code of the check command is about the import and the balances. **Everything it shows is an estimate**, and it says so. It gives no advice about the tax card.

<a id="tax-command"></a>

## Tax command

### Public API

All exports go through `src/tax-command/index.ts`.

```ts
/** Everything the tax command takes from the process; injected so tests need no real one. */
export type TaxCommandIo = {
  /** The command-line arguments after the program, for example ["--show-amounts"]. */
  readonly args: readonly string[];
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of this repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Absolute path of the repository's `data` directory, with the facts and the tax files. Only read. */
  readonly dataDir: string;
  /** Whether stdout is a terminal. Amounts and days are printed only when it is. */
  readonly stdoutIsTerminal: boolean;
  /** Writes one line to stdout: the result. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: refusals. */
  readonly err: (line: string) => void;
  readonly now: () => Date;
};

/** Shows the projection of `tax.income_year`; resolves with the exit code. Never rejects. */
export function runTaxCommand(io: TaxCommandIo): Promise<0 | 1 | 2>;
```

Internal, for this module and its tests only; not exported from `index.ts`, because many results cannot be brought about at will through `io`:

```ts
import type { IsoDate } from "../core/index.js";
import type { LoanInterestOfYear } from "../loan-interest/index.js";
import type { TablesError } from "../store/index.js";
import type { TableParseError, TaxProjection } from "../tax/index.js";

/** What became of the withholding tables of a table card. */
export type TablesCheck =
  | { readonly kind: "read" }
  | { readonly kind: "none"; readonly reason: "no-directory" | "not-downloaded" }
  | { readonly kind: "none"; readonly reason: "no-pinned-values"; readonly factId: string }
  | { readonly kind: "error"; readonly code: Exclude<TablesError["kind"], "missing"> | TableParseError["kind"] };

/** Everything that the lines are made from. `tables` is null for a percentage card. */
export type TaxCommandResult = {
  readonly projection: TaxProjection;
  readonly interest: LoanInterestOfYear;
  /** One element per configured loan, with the user's own share; both lists are empty without a loan. */
  readonly tables: TablesCheck | null;
};

/** src/tax-command/output.ts: all lines of § Output, in order. Pure. */
export function resultLines(result: TaxCommandResult, showAmounts: boolean): readonly string[];

/** src/tax-command/output.ts: whether the result gives exit code 2 (§ Exit codes). Pure. */
export function needsAttention(result: TaxCommandResult): boolean;

/** src/tax-command/day.ts: the calendar day of `now` in `timezone`, by the rules of `dayIn` in `src/loan-command/SPEC.md` § Day. Pure. */
export function dayIn(now: Date, timezone: string): IsoDate;
```

### Order of a command

A failure in steps 1 to 6 is a refusal: exit code 1 and its message (§ Messages). The first one is reported, and nothing has been written on `out`.

1. **Arguments.** Either none, or exactly `--show-amounts`, once. Anything else is refused without being repeated in the message, because it could be a pasted secret.
2. **Terminal.** `--show-amounts` needs `stdoutIsTerminal`, so that amounts and days do not end up in a file. Nothing of the config, `data/`, the secrets or the store has been read yet. Without the option `stdoutIsTerminal` has no effect.
3. **Config**: `configPathFromEnv(env)`, then `loadConfig`.
4. **Data**: `loadData(dataDir)`, called once.
5. **Secrets**, only when a loan is configured: `openSecrets(env, repoDir)`, then `store.path_ref` as a path and `store.key_ref` as a key of 32 bytes.
6. **Store**, only when a loan is configured: `openStore`. The key is overwritten with zeros once `openStore` has returned. From here on the store is closed before the command resolves, whatever happens.
7. **Loan interest** (§ Loan interest).
8. **Withholding tables** (§ Withholding tables), then `withholdingRules(data, tax.income_year, tables)` with the parsed tables or null.
9. **Projection**: `projectTax(data, rules, tax, loans)`, called once, with the result of step 8 unchanged, also when it is an error, and the `loans` of step 7.
10. **Lines** (§ Output), then the exit code. All lines are made before the first one is written.

**Steps 5 to 8 do not depend on the amounts in the config.** The store is read when `tax.expected_interest_ore` is set too, so that the sum over the loans can stand next to the entered amount. Loans and tables are also read when
`tax.projection` is null: the lines then show what else is missing.

The command sends no request, opens no port, and contacts no bank and no Actual server. It writes no row of the store. Opening the store can create or migrate its file, as with every command of the app (`src/store/SPEC.md` § Scenarios, Open).
It takes no stop signal: it only reads, so a process that is ended in the middle loses only its output.

### Loan interest

- With a loan: `readLoanInterestData(store, config.loans)`, once. Then `now()` is read, once per command, and **today** is `dayIn(now, sync.timezone)`. The clock comes after the reading, so that an entry made just before is not after today.
  Then `loanInterestOfYear(config.loans, data read, data.facts, tax.income_year, today)`, once.
- Without a loan: none of the three is called, and the interest is `{ loans: [], unknown: [] }`.

`loanInterestOfYear` is still a draft (`src/loan-interest/SPEC.md` § Draft: the interest of an income year). This section uses its signature, `LoanInterestOfYear` and the kinds of `LoanInterestReason`. When its spec task changes one of them, this file is
changed before the tests are written.

### Withholding tables

Only when `tax.withholding` is `"table"`. With a percentage card no table is read, also when `store.tables_dir` is set, and there is no line about them. The first case that applies:

| Case | `TablesCheck` | Line |
|---|---|---|
| `store.tables_dir` is not set | `none`, `no-directory` | `withholding tables: none, store.tables_dir is not set in the config` |
| `pinnedTables(data.facts, tax.income_year)` gives an error | `none`, `no-pinned-values` | `withholding tables: none, no pinned values for this year: the fact <id> is missing, unknown or malformed` |
| `loadWithholdingTables` gives `missing` | `none`, `not-downloaded` | `withholding tables: none, not downloaded yet: run pnpm finance:tables` |
| `loadWithholdingTables` gives another error | `error` | `withholding tables: error, <kind>` |
| `parseWithholdingTables` gives an error | `error` | `withholding tables: error, <kind>` |
| else | `read` | `withholding tables: read` |

- `loadWithholdingTables` gets `store.tables_dir` and the value of `pinnedTables`, both unchanged. `parseWithholdingTables` gets its text, the year `tax.income_year` and `{ tables: [tax.table_number] }`. Each is called at most once.
- Without `read`, the tables are null for `withholdingRules`. The withholding is then unknown, by the rules of `src/tax`, and the tax is not affected. No percentage and no other year takes their place.
- `<kind>` is the kind of the error. The command names no size, checksum, line number or path. `pnpm finance:tables` (`src/tables-command/SPEC.md`) checks the same file and says more.

### Output

Every line on `out` is one of the forms below, in this order. In the forms, *[with amounts: …]* is added directly after the line only with `--show-amounts`.

`<amount>` is core's `toDecimalString`: kroner with two decimals, a point and no separators, with `-` when negative. `<day>` is the `YYYY-MM-DD` of the result. `<loan>` is the id of a loan in the config. Other placeholders are values of the types
in `src/tax` and `src/loan-interest`, as they are.

**1. Estimate.** Always the first line:
`estimate for income year <year>, for the whole year with the tax card in the config; not a tax assessment`

**2. Tax.**

| Result | Line |
|---|---|
| `projected` | `tax: estimated` *[with amounts: `, <total> kr`]* |
| `unknown` | `tax: unknown, <kind>: <text>` (§ Reasons) |

With amounts, a known tax has these 12 lines after it: `tax step: <name>, <amount> kr`, with the names `wages`, `holiday pay`, `gross income`, `minimum deduction`, `interest deducted`, `ordinary income`, `personal allowance`, `zone deduction`,
`taxed ordinary income`, `tax on ordinary income`, `national insurance` and `bracket tax`. The amounts are, in this order, `wages`, `holidayPay`, `grossIncome`, `standardDeduction`, `interest.counted`, `ordinaryIncome`, `personalAllowance`,
`zoneDeduction`, `taxedOrdinaryIncome`, `ordinaryIncomeTax`, `nationalInsurance` and `bracketTax`.

**3. Withholding.** As for the tax, with `withholding:` in place of `tax:`. With amounts, a known withholding has 12 lines after it, in the order of `months`: `withholding in month <month>: <amount> kr, <monthRule>`.

**4. Difference.**

| `difference` | Line | With amounts |
|---|---|---|
| above 0 | `difference: estimated` | that, then `, <amount> kr, too much is withheld` |
| below 0 | `difference: estimated` | that, then `, <amount> kr, too little is withheld` |
| 0 | `difference: estimated` | that, then `, 0.00 kr, withholding and tax are equal` |
| null | `difference: unknown` | the same line |

The amount is withholding minus tax, as in `src/tax/SPEC.md` § The difference. Without the option the line tells no size and no direction.

**5. Label.** `lowest label of the published values: <label>`, or `lowest label of the published values: none, no part is known` when `label` is null. It is shown as it is, also `?`. It is about the values in `data/` only, hence the words.

**6. Interest**, only when the tax is known. Two lines:

| Field | Line |
|---|---|
| `interest.from` `config` | `interest that counts: from tax.expected_interest_ore` *[with amounts: `, <counted> kr`]* |
| `interest.from` `loans` | `interest that counts: from the loans` *[with amounts: `, <counted> kr`]* |
| `fromLoans` is an amount | `own part of the interest on the loans: known` *[with amounts: `, <fromLoans> kr`]* |
| `fromLoans` is null, and a loan is configured | `own part of the interest on the loans: unknown` |
| `fromLoans` is null, and no loan is configured | `own part of the interest on the loans: no loan is configured` |

So an entered amount and the sum over the loans stand next to each other. The command does not compare them.

**7. Loans.** For each loan, in the order of the config, also when an entered amount counts: `loan <loan>: <interest>, <share>`, and then one line for each of its reasons (§ Reasons of a loan).

- `<interest>` is `interest unknown`, or `interest estimated, rate label <label>`, or `interest estimated, no rate from a fact` when `rateLabel` is null.
- `<share>` is `own share not set: loans[].own_interest_percent is null in the config` when `ownShare` is null. Otherwise it is `own share set`, and with amounts `own share <percent> %` in its place, with core's `rateToPercentString`.

**8. Withholding tables.** The line of § Withholding tables, only for a table card.

**9. Inputs**, only with amounts. One line for each element of `inputs`, in its order: `input <name>: <value>, <source>, <when>`, and for the two loan inputs `input <name> of <loan>: <value>, <source>, <when>, whole loan`.

- `<value>` is `<amount> kr`, or `unknown` when the amount is null.
- `<when>` is `no day` when the day is null. Otherwise it is `checked on <day>` for `config`, `paid up to <day>` for `stored-payments` and `from the balance of <day>` for `loan-forecast`. So an old amount can be seen; the command does not judge its age.

**10. Not covered.** `not covered: <omission>, <omission>, …` with the whole list `notCovered`, in its order. Always there.

**11. Sources.** `source of the tax: <source>` for each element of the `sources` of a known tax, then `source of the withholding: <source>` for those of a known withholding, in their order. An unknown part has none.

### Reasons

`<kind>` and `<text>` for a part that is unknown. For the reason `withholding` they are those of its `error`, a `WithholdingError`. The tax and the withholding each have their own line, so an unknown withholding never hides a known tax, or the other way round.

| `kind` | `<text>` | Added with amounts |
|---|---|---|
| `no-inputs` | `the config has no tax.projection` | |
| `no-monthly-wages` | `tax.projection.monthly_wages_ore is null in the config` | |
| `no-holiday-month-wages` | `tax.projection.holiday_month_wages_ore is null in the config` | |
| `no-holiday-pay-base` | `tax.projection.holiday_pay_base_ore is null in the config` | |
| `no-interest` | `no loan is configured; enter tax.expected_interest_ore in the config, 0 for no interest` | |
| `no-own-share` | `loan <loan> has no own share; enter its own_interest_percent or tax.expected_interest_ore in the config` | |
| `no-loan-interest` | `the interest on loan <loan> is unknown; see the lines of the loan, or enter tax.expected_interest_ore in the config` | |
| `missing-year` | `data/ has no tax file for this year` | |
| `proposal-year` | `the tax file for this year is a proposal` | |
| `unknown-value` | `the value <source> is not known` | |
| `no-tables` | `the withholding tables could not be used; see their line` | |
| `table-year-mismatch` | `the withholding tables are for another year` | |
| `unknown-table` | `the withholding tables do not have the table number in the config` | `, <tableNumber>` |
| `no-period-in-table` | `the table in the config has no lines for monthly pay` | `, <tableNumber>` |
| `above-table` | `the pay of a month is above the highest line of the table` | `, <highestBasis> kr` |
| `negative-amount`, `holiday-pay-outside-month` | `the pay of a month is not valid` | |

`table-year-mismatch` and the last row cannot happen here. They have a text so that every kind has one. `missing-year`, `proposal-year` and `unknown-value` are in both types and have the same text.

### Reasons of a loan

For a loan in `interest.unknown`, each of its `reasons` in order. The first two are errors: `loan <loan>: error, <text>`. All others are `loan <loan>: unknown because <text>`.

| `kind` | `<text>` | Added with amounts |
|---|---|---|
| `account-not-read` | `its account cannot be read, <error>` | |
| `balances-not-read` | `its stored balances cannot be read, <error>` | |
| `not-covered` | `the stored records do not cover all days that are needed` | `, covered <from> to <to>, needed <from> to <to>`, with `covered none` when `days` is null |
| `missing` | `payment days have no payment, <n>` | `: <day>, <day>, …` |
| `unclear` | `records do not clearly belong to one loan, <n>` | |
| `undivided` | `a payment cannot be divided into interest and instalment` | `, <amount> kr` |
| `returned` | `money came back from the lender` | `, <amount> kr` |
| `open-payment` | `payments of the end of the year can still come, <n>` | `: <day>, <day>, …` |
| `no-balance` | `no entered balance can start the forecast` | |
| `no-schedule` | `there is no forecast, <reason>` | for `rate-unavailable`: `, ` and its `factId`, or its `prefix` when it has none |
| `out-of-range` | `an amount is too large` | |

`<n>` is the number of days or of records. `<reason>` is that of § Show in `src/loan-command/SPEC.md`: the kind of the error, and its `reason` or `field` when it has one. The way out of every unknown loan is in the line of the tax: enter what is missing, or
`tax.expected_interest_ore`, which counts for all loans. When an entered amount counts already, an unknown loan changes nothing in the tax.

### Messages

On `err`, each line starts with `finance tax: `. A message of several lines is one call of `err` per line. Nothing else is written on `err`, and all of them go with exit code 1.

| Cause | Rest of the line |
|---|---|
| Arguments | `usage: [--show-amounts]` |
| Terminal | `--show-amounts needs a terminal as standard output` |
| Config | the lines of `formatConfigIssues` |
| Data | `data: cannot be read` |
| Secrets | the text of `formatSecretError` |
| Store | `store: <kind>`, with the kind of `StoreOpenError` |
| Exception | `unexpected error` |

`data: cannot be read` does not say what is wrong. `pnpm facts:due` loads the same files and names each problem.

### Exit codes

- **0**: a result was shown, and no line says `error`. An unknown tax, withholding, difference or loan does not change the code, and neither does a difference of any size: the lines say it.
- **1**: refused (§ Order of a command), or ended by an exception. No line was written on `out`.
- **2**: a result was shown, and at least one line says `error`: stored data of a loan could not be read, or the file of the withholding tables is there but cannot be used. That holds also when the tax and the withholding are both known.

`--show-amounts` never changes the code of a result.

### Failures

- `runTaxCommand` never rejects and never throws. An exception from `out` or `err` is ignored, and the command goes on with the next line.
- Any other exception gives `unexpected error` and 1, also one from `now`, a rejected `loadWithholdingTables`, and a `RangeError` of `projectTax` for a sum outside the safe range. The text of an exception is never used.
- An exception from closing the store is ignored.
- A failure of one loan is in its own lines; the other loans, the tables and the withholding are still shown.

### Input from outside

| Input | Missing, malformed or too large |
|---|---|
| Arguments, config, files of `data/`, secrets, store file | refused (§ Messages); the limits are those of the modules that read them. A missing store file is created, and every loan is then `interest unknown` |
| Stored state, records and balances of a loan | `error` for that loan. Nothing is skipped or repaired |
| File of the withholding tables | `none` when it is not there, else `error`. The size and the checksums are checked by `src/store` |
| A fact or tax value that is unknown | the part that needs it is `unknown, unknown-value`; never a default, never 0 |

### Privacy

- **Without `--show-amounts`** the output holds no amount, day, share, table number or rate, nothing about the size or direction of the difference, and no fact id of a loan's rate. It holds the income year, kinds, reasons, loan ids, counts of records and days, labels, fixed words, sources
  and what is not covered, as `src/tax/SPEC.md` § Privacy of the projection allows. A source can name which of the two zone rates was used.
- **With it** it also holds what § Output names for it, and only at a terminal.
- Never in the output: a nickname, a lender, an account id, a record, a text from a bank, a detection rule, a secret, an argument, the text of an exception, or a path of the machine. The one exception is the config file, in the lines of `formatConfigIssues`.
- No line on `err` holds an amount, a day, a loan id or the income year, apart from what `formatConfigIssues` writes.
- The result is stored nowhere and given to no other module.

### Imports and disk

`src/tax-command` imports only the index files of these modules, and besides types only the functions named here:

| Module | Functions |
|---|---|
| `src/core` | any |
| `src/config` | `configPathFromEnv`, `loadConfig`, `formatConfigIssues` |
| `src/facts` | `loadData`, `pinnedTables` |
| `src/secret-refs` | any, only in `src/tax-command/start.ts` (`src/secret-refs/SPEC.md` SR1) |
| `src/store` | `openStore`, `loadWithholdingTables` |
| `src/loan-interest` | `readLoanInterestData`, `loanInterestOfYear` |
| `src/tax` | `parseWithholdingTables`, `withholdingRules`, `projectTax` |

It imports no package and no `node:` built-in, adds no dependency, and does not use the global `process`, `console`, a timer, `fetch` or the real clock. `Date` is used only for the value of `now()`, and `Intl` only in `day.ts`. Disk is reached only through those
modules. Nothing imports this module but its tests and, later, its entry file, which is the one exception to these rules and is specified by its own task.

### Known limits

- The limits of `src/tax/SPEC.md` § Known limits of the projection and of `src/loan-interest/SPEC.md` hold here too.
- For an income year without withholding facts and pinned tables, which today is every year but 2026 [V] (read in `data/facts.json` on 2027-01-02), the withholding and the difference are unknown. The tax can still be known.
- Only the first reason of an unknown part is shown, as `projectTax` gives it. After it is solved, the next one can appear.
- The amounts belong to `tax.income_year`. The command cannot see that an amount is still that of the year before; with amounts it shows the day on which they were last checked.
- With a wrong store path in the secret, the command uses an empty store there, as the other commands do. Every loan then has unknown interest.

## Acceptance criteria

For the follow-up task that builds `runTaxCommand`. E1 to E8 are in § Synthetic examples. One approved test changes: the list of files that import `src/secret-refs` gets `src/tax-command/start.ts` (SR1).

- [ ] TX1 `src/tax-command/index.ts` exports the function `runTaxCommand` and the type `TaxCommandIo`, and nothing else. The module's files import and use only what § Imports and disk names, and only `start.ts` imports `src/secret-refs`.
- [ ] TX2 Refusals: each row of § Messages but the last gives its exact lines on `err`, nothing on `out`, and 1. With several causes the first in the order of § Order of a command is reported, and nothing of a later step is read. Every argument list but `[]` and `["--show-amounts"]` is
      refused, a repeated option and an empty argument included, and no argument is in the output.
- [ ] TX3 Store: with a configured loan it is opened once, also when `tax.expected_interest_ore` is set or `tax.projection` is null, and it is closed before the promise resolves, also after an exception. Every row of a filled store is the same before and after. Without a loan the command works
      without secrets and without a store file, makes none, and does not read `now`.
- [ ] TX4 Wiring: `TaxCommandResult` is made from the values that the functions of § Order of a command give for the same config, data and store, with the year `tax.income_year` and the calendar day of `now()` in `sync.timezone` (E3, and a moment whose day differs between UTC and that zone). `now` is read
      once, after the last read of the store.
- [ ] TX5 Tables: each case of § Withholding tables gives its exact line, and in every case but `read` the withholding is unknown and the lines of the tax are the same as with `read`. With a percentage card there is no such line, and a file in `store.tables_dir` is not read.
- [ ] TX6 Without the option, `resultLines` gives the lines of § Output in the stated order, for both kinds of tax, withholding and difference, each label and null, both values of `interest.from`, and the three cases of `fromLoans`. The lines are the same for a difference above 0, below 0 and 0.
- [ ] TX7 With `--show-amounts` the lines are those of TX6 with exactly the stated additions: the total, 12 steps, 12 months, the difference with its words for above 0, below 0 and 0, the interest, the share, and each input with its value, source and day, also when amount or day is null.
- [ ] TX8 Reasons: each kind of `ProjectionUnknown` and of `WithholdingError` gives its exact text, without and with amounts.
- [ ] TX9 Loans: every loan has its line, in the order of the config. Each kind of `LoanInterestReason` gives its exact text, without and with amounts, and several reasons of a loan are all shown, in order. A loan without a share is named as such, whether its interest is known or not.
- [ ] TX10 Exit codes and failures: `needsAttention` is true exactly when a line says `error`, and then the code is 2, else 0. A throwing `now`, a throwing `out` or `err`, and an entered amount so large that `projectTax` throws end as § Failures says. The promise never rejects.
- [ ] TX11 Privacy: with markers in the config (nickname, lender, detection rule, account id, directory), the store, the secrets and the environment, no marker is in any line of any result. Without the option no line holds an amount, a day, a share, a table number or the fact id of a loan's rate.
- [ ] TX12 E1 to E8 give the stated lines and codes, and property tests (fast-check) check every invariant below.

## Invariants

- Every result starts with the line that says it is an estimate, and has the whole list of what is not covered. This holds with and without amounts, and for unknown results.
- Unknown is never shown as 0, and never without a reason: the line of an unknown part has its kind and text, and never an amount of its own.
- The tax and the withholding are shown independently: the lines of one do not change when only the other becomes unknown.
- Each line without the option is the start of, or equal to, one line with it, in the same order. The only exception is the share of a loan.
- A line says `error` exactly when the exit code is 2. The code is the same with and without the option.
- `resultLines` and `needsAttention` are pure and deterministic, and change no argument.
- The command writes no row of the store, uses no network, and never rejects.

## Synthetic examples

All values are invented. The synthetic `data/` directory, cards P and T and the base case Q1 are those of `src/tax/SPEC.md` § Synthetic examples, Projection. Loan A, its stored records and balances (X1) are those of `src/loan-interest/SPEC.md`.

**E1: `[]`, the base case Q1** (percentage card, no loan). Code 0:

```
estimate for income year 2030, for the whole year with the tax card in the config; not a tax assessment
tax: estimated
withholding: estimated
difference: estimated
lowest label of the published values: V
interest that counts: from tax.expected_interest_ore
own part of the interest on the loans: no loan is configured
not covered: extra-pay, pay-changes, part-of-year, own-pension-contribution, union-fees, commuting, ips, other-deductions, other-income, wealth-tax, spouse-or-partner
```

Then 17 lines `source of the tax: …`, for the sources that Q1 states, in order, and these five:

```
source of the withholding: data/tax/2030.json#status
source of the withholding: tax.withholding.half_tax_month_rule
source of the withholding: tax.withholding.holiday_pay_month_rule
source of the withholding: tax.withholding.percent_card_month_rules
source of the withholding: tax.withholding.rounding
```

**E2: `["--show-amounts"]`, the same config**, at a terminal. Code 0. Up to the line `not covered: …`, after which the lines are those of E1:

```
estimate for income year 2030, for the whole year with the tax card in the config; not a tax assessment
tax: estimated, 120500.00 kr
tax step: wages, 450000.00 kr
tax step: holiday pay, 60000.00 kr
tax step: gross income, 510000.00 kr
tax step: minimum deduction, 100000.00 kr
tax step: interest deducted, 60000.00 kr
tax step: ordinary income, 350000.00 kr
tax step: personal allowance, 50000.00 kr
tax step: zone deduction, 0.00 kr
tax step: taxed ordinary income, 300000.00 kr
tax step: tax on ordinary income, 60000.00 kr
tax step: national insurance, 51000.00 kr
tax step: bracket tax, 9500.00 kr
withholding: estimated, 129000.00 kr
withholding in month 1: 12000.00 kr, ordinary
```

The months 2 to 5 and 7 to 11 have the same amount and rule as month 1. Month 6 is `withholding in month 6: 3000.00 kr, holiday-pay-month`, and month 12 is `withholding in month 12: 6000.00 kr, half-tax-month`. Then:

```
difference: estimated, 8500.00 kr, too much is withheld
lowest label of the published values: V
interest that counts: from tax.expected_interest_ore, 60000.00 kr
own part of the interest on the loans: no loan is configured
input monthly-wages: 40000.00 kr, config, checked on 2030-01-15
input holiday-month-wages: 10000.00 kr, config, checked on 2030-01-15
input holiday-pay-base: 480000.00 kr, config, checked on 2030-01-15
input expected-interest: 60000.00 kr, config, no day
```

**E3: `["--show-amounts"]`, the interest from a loan.** As E2, but `tax.expected_interest_ore` is null, loan A has the share 50 % and the store of X1, and `now` is on 2030-04-20. The own part is 50 % of 420.00 + 360.00 kr. The taxed ordinary income is 359 610.00 kr and the tax on
it 71 922.00 kr. Code 0. The lines that differ from E2, apart from the steps:

```
tax: estimated, 132422.00 kr
difference: estimated, -3422.00 kr, too little is withheld
interest that counts: from the loans, 390.00 kr
own part of the interest on the loans: known, 390.00 kr
loan loan-a: interest estimated, no rate from a fact, own share 50 %
input expected-interest: unknown, config, no day
input loan-interest-paid of loan-a: 420.00 kr, stored-payments, paid up to 2030-04-20, whole loan
input loan-interest-ahead of loan-a: 360.00 kr, loan-forecast, from the balance of 2030-03-31, whole loan
```

Without the option, the line of the loan is `loan loan-a: interest estimated, no rate from a fact, own share set`.

**E4: `[]`, a table card without tables.** As E1 with card T, and `store.tables_dir` is an empty directory. The pinned values for 2030 are known. Code 0. Up to the sources, which are only those of the tax:

```
estimate for income year 2030, for the whole year with the tax card in the config; not a tax assessment
tax: estimated
withholding: unknown, no-tables: the withholding tables could not be used; see their line
difference: unknown
lowest label of the published values: V
interest that counts: from tax.expected_interest_ore
own part of the interest on the loans: no loan is configured
withholding tables: none, not downloaded yet: run pnpm finance:tables
not covered: …
```

When a file of another size is there instead, the line of the tables is `withholding tables: error, size-mismatch`, and the code is 2.

**E5: `[]`, two loans with problems.** As E1, but `tax.expected_interest_ore` is null. The store is that of X1 without the payment of 2030-02-15, and `now` is on 2030-04-20. Loan A has no share. Loan E has the share 100 %, and reading
its account fails with `storage`. Code 2. The lines 2 to 7:

```
tax: unknown, no-own-share: loan loan-a has no own share; enter its own_interest_percent or tax.expected_interest_ore in the config
withholding: estimated
difference: unknown
lowest label of the published values: V
loan loan-a: interest unknown, own share not set: loans[].own_interest_percent is null in the config
loan loan-a: unknown because payment days have no payment, 1
```

and then `loan loan-e: interest unknown, own share set` and `loan loan-e: error, its account cannot be read, storage`. With amounts, the sixth of these lines goes on with `: 2030-02-15`.

**E6: `[]`, the loans of E5 and an entered amount.** With `tax.expected_interest_ore` for 60 000 kr the tax is estimated, with the lines `interest that counts: from tax.expected_interest_ore` and `own part of the interest on the loans: unknown`. The lines of the loans are those of E5, and the code
is still 2, because stored data could not be read.

**E7: `[]`, nothing entered.** As E1 with `tax.projection` null. Code 0. All lines:

```
estimate for income year 2030, for the whole year with the tax card in the config; not a tax assessment
tax: unknown, no-inputs: the config has no tax.projection
withholding: unknown, no-inputs: the config has no tax.projection
difference: unknown
lowest label of the published values: none, no part is known
not covered: …
```

**E8: `[]`, a year without data.** As E1 with card T, `store.tables_dir` set and `tax.income_year` 2031, for which there is no tax file and no fact. Code 0. The lines 2 to 6:

```
tax: unknown, missing-year: data/ has no tax file for this year
withholding: unknown, missing-year: data/ has no tax file for this year
difference: unknown
lowest label of the published values: none, no part is known
withholding tables: none, no pinned values for this year: the fact <id> is missing, unknown or malformed
```

`<id>` is the id that `pinnedTables` gives.

## Config options

No new field. These exist and are used here or by the functions that the command calls:

| Option | Type | Default | Used for | Synthetic example |
|---|---|---|---|---|
| `tax.income_year` | integer 2000–2100 | required | the year of the projection, the tables and the interest | `2030` |
| `tax.projection` and its four fields | object or null | `null` | the entered amounts (`src/tax/SPEC.md` § Config options) | see there |
| `tax.expected_interest_ore` | Money or null | required | the interest that counts; null: the sum over the loans | `6000000` |
| `tax.withholding`, `tax.table_number` and the other fields of the card | see `src/tax/SPEC.md` | – | the kind of card, and whether tables are read | `"percent"` |
| `loans[]`, `loans[].own_interest_percent` | list; percent string or null | –; `null` | the loans and the user's own share | `"50"` |
| `store.tables_dir` | absolute path | not set | the directory of the downloaded tables | `"/srv/example/tables"` |
| `store.path_ref`, `store.key_ref` | secret reference | required | the store, only with a loan | `"secret:store-path"` |
| `sync.timezone` | time zone | see `src/config/SPEC.md` | the calendar day for the loan interest | `"Europe/Oslo"` |

## Out of scope

Later work, in the order in which it must be built:

- Follow-up task: Tax command: show the projection of the year's tax and withholding (the function `runTaxCommand`, TX1 to TX12). It waits for `projectTax` (`src/tax/SPEC.md` TP1 to TP12), which waits for four facts, and for the four tasks of `src/loan-interest/SPEC.md` § Out of scope. Before its tests
  are written, this file is compared with the two specs as they are then.
- Follow-up task: Tax command: entry file, script `pnpm finance:tax` and check by hand. It specifies and builds `main.ts`, as for the other commands.
- Follow-up task: Docs: the runbook for the tax projection. When to enter and check the amounts, how to read the output, and what to do for each reason.

Not planned here:

- Any change to `projectTax`, to the loan interest, or to the check command and its line of the tax card.
- Downloading the tables: `pnpm finance:tables` does that.
- A page, an alert, or storing a result; comparing with what has been withheld so far or with the tax return.
- Another year than `tax.income_year`, amounts as arguments or questions, and output for other programs, such as JSON.
- Advice about the tax card, and a judgement of whether a difference is large.

## Open questions

None holds back the approval of this section. The code waits for the first two:

- [?] How the yearly tax is computed (facts `tax.yearly_tax.standard_deduction_rule`, `.ordinary_income_rule`, `.national_insurance_rule` and `.bracket_tax_rule`). If a fact changes the steps of `ProjectedTax`, the lines `tax step: …` change too.
- [?] For which year loan interest is deducted, and whether fees count (facts `tax.interest_deduction.timing` and `.loan_fees`). If they change the kinds of `LoanInterestReason`, § Reasons of a loan changes too.
- [U] Whether the list of sources is useful without amounts, or only makes the output long. Kept at the end for now, where it does not hide the result.
