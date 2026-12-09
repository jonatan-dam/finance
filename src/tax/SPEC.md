# Tax: specification

Status: draft, awaiting spec gate (T003: Withholding)

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Withholding (by lookup in Skatteetaten's published withholding tables, which are fetched and never
committed; ADR 0008), a yearly tax projection, and the tax-card interest gap alert (threshold from
config).

## Public API (TypeScript signatures)

All exports go through `src/tax/index.ts`.

### Withholding

Table and percentage withholding for one pay period, one calendar month and a whole income year
(T003). Scope: wage tables, all pay-period types in the published tables, income year 2026.

How a table amount is found (ADR 0008): Skatteetaten has not published how a 2026 table amount is
computed (annualisation, period factors, intermediate rounding: fact
`tax.withholding.calculation_method.2026` [V], unknown parts). So `src/tax` does not compute table
amounts. It **looks them up** in the published text-format tables, which the caller reads from a file
and passes in as text. `src/tax` parses that text with a pure function and does no I/O. The
golden test and, in a later task, the running app read the file; T003 covers only the golden test.

```ts
import type { Money, MoneyResult, Rate } from "../core/index.js";
import type { FactsData } from "../facts/index.js";
import type { TaxConfig } from "../config/index.js";

/** Calendar month, 1 = January. */
export type Month = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

/** Pay-period type of the published wage tables; text-format codes 1–7 in this order (fact `tax.withholding.periods` [V]). */
export type PayPeriod = "month" | "14-days" | "week" | "4-days" | "3-days" | "2-days" | "1-day";

/** Which of the two holiday-pay-month exemptions the payer uses (fact `tax.withholding.holiday_pay_month_rule` [V]). */
export type HolidayPayRule = "holiday-pay-exempt" | "month-pay-exempt";

/** What the tax card says about withholding, plus the payer's month choices. */
export type WithholdingCard =
  | {
      readonly method: "table";
      readonly tableNumber: string;
      readonly holidayPayMonth: Month;
      readonly halfTaxMonth: 11 | 12;
      readonly holidayPayRule: HolidayPayRule;
    }
  | {
      readonly method: "percent";
      readonly percent: Rate;
      readonly holidayPayMonth: Month;
      readonly halfTaxMonth: 11 | 12;
      readonly holidayPayRule: HolidayPayRule;
    };

/** Parsed lines of the text-format wage tables for one income year; opaque outside this module. */
export type WithholdingTables = { readonly year: number; readonly __brand: "WithholdingTables" };

/** Why a table text could not be parsed. `line` is 1-based. */
export type TableParseError =
  | { readonly kind: "empty" }
  | { readonly kind: "bad-line"; readonly line: number }
  | { readonly kind: "unknown-period-code"; readonly line: number; readonly code: string }
  | { readonly kind: "unknown-table-type"; readonly line: number; readonly code: string }
  | { readonly kind: "duplicate-line"; readonly line: number }
  | { readonly kind: "not-monotone"; readonly tableNumber: string; readonly period: PayPeriod };

/** The resolved rules for one income year (and its tables, if any); opaque outside this module. */
export type WithholdingRules = { readonly year: number; readonly __brand: "WithholdingRules" };

/** Which month rule produced a monthly amount. */
export type MonthRule = "ordinary" | "holiday-pay-month" | "half-tax-month";

/** How an amount was found: enough to explain a golden mismatch or a tax-card gap. */
export type WithholdingBasis = {
  readonly year: number;
  readonly method: "table" | "percent";
  /** Null for percentage withholding. */
  readonly tableNumber: string | null;
  readonly period: PayPeriod;
  /** Null from `periodWithholding`; set by `monthWithholding` and `yearWithholding`. */
  readonly monthRule: MonthRule | null;
  /** The amount the table or percentage was applied to, after any month rule. */
  readonly appliedTo: Money;
  /** The table line used (its basis, whole NOK as øre); null for percentage withholding. */
  readonly lineBasis: Money | null;
  /** True when the line amount was above `appliedTo` and the amount was capped (see rules). */
  readonly capped: boolean;
  /** Every value relied on, sorted and unique: fact ids as-is, tax-year values as `data/tax/<year>.json#<path>`. */
  readonly sources: readonly string[];
};

/** A withholding amount with its basis. */
export type Withholding = { readonly amount: Money; readonly basis: WithholdingBasis };

/** A withholding amount for one calendar month. */
export type MonthWithholding = Withholding & { readonly month: Month };

/** Data-dependent failures; programmer errors (e.g. a month outside 1–12 at runtime) throw RangeError. */
export type WithholdingError =
  | { readonly kind: "missing-year"; readonly year: number }
  | { readonly kind: "proposal-year"; readonly year: number }
  | { readonly kind: "unknown-value"; readonly source: string }
  | { readonly kind: "table-year-mismatch"; readonly year: number; readonly tablesYear: number }
  | { readonly kind: "no-tables" }
  | { readonly kind: "unknown-table"; readonly tableNumber: string }
  | { readonly kind: "no-period-in-table"; readonly tableNumber: string; readonly period: PayPeriod }
  | { readonly kind: "above-table"; readonly tableNumber: string; readonly period: PayPeriod; readonly highestBasis: Money }
  | { readonly kind: "negative-amount"; readonly field: "gross" | "wages" | "holidayPay" }
  | { readonly kind: "holiday-pay-outside-month"; readonly month: Month };

/** Parses the text-format wage tables of one income year; `options.tables` keeps only the listed table numbers (all lines are still validated). */
export function parseWithholdingTables(
  text: string,
  year: number,
  options?: { readonly tables?: readonly string[] },
): MoneyResult<WithholdingTables, TableParseError>;

/** Resolves the withholding rules for `year`; `tables` may be null (percentage cards need none). */
export function withholdingRules(
  data: FactsData,
  year: number,
  tables: WithholdingTables | null,
): MoneyResult<WithholdingRules, WithholdingError>;

/** Builds a card from the instance config's `tax` section. */
export function cardFromConfig(tax: TaxConfig): WithholdingCard;

/** Withholding on `gross` for one pay period, without any month rule (table lookup, or gross × percent). */
export function periodWithholding(
  rules: WithholdingRules,
  card: WithholdingCard,
  period: PayPeriod,
  gross: Money,
): MoneyResult<Withholding, WithholdingError>;

/** Withholding for one calendar month of monthly pay, applying the holiday-pay-month and half-tax-month rules. */
export function monthWithholding(
  rules: WithholdingRules,
  card: WithholdingCard,
  input: { readonly month: Month; readonly wages: Money; readonly holidayPay: Money },
): MoneyResult<MonthWithholding, WithholdingError>;

/** Twelve months of withholding for the same monthly wages, with holiday pay in the card's holiday-pay month, and the total. */
export function yearWithholding(
  rules: WithholdingRules,
  card: WithholdingCard,
  input: { readonly monthlyWages: Money; readonly holidayPay: Money },
): MoneyResult<{ readonly months: readonly MonthWithholding[]; readonly total: Money }, WithholdingError>;
```

#### Rules

"Round down to whole krone" below means core rounding to a multiple of 100 øre, mode down (fact
`tax.withholding.rounding` [V], forskrift § 5-5-4 for amounts, § 5-10-4 for the percentage basis).

**Parsing** (fact `tax.withholding.text_table_format` [V]):
- Lines are split on LF; one trailing `\r` per line is removed; one empty last line (after a final
  newline) is ignored. Every other line is exactly 18 ASCII digits, else `bad-line`.
- Fields: table number (4 digits, kept as a string), period code (1), table type (1), basis (6),
  amount (6). Period codes `1`–`7` map to `PayPeriod` in the order of the type above, any other code
  gives `unknown-period-code`. Table type `0` is wages, any other code gives `unknown-table-type`.
  These layout constants are format, not rates or limits; the code cites the fact id beside them.
- Basis and amount are taken as whole NOK and stored as øre (× 100) [U: the unit is not stated by
  the source; whole NOK is only consistent with the values, see open questions].
- Line order does not matter: lines are grouped per (table, period) and sorted by basis. The same
  (table, period, basis) twice gives `duplicate-line` (the line number of the second). Within a
  series, an amount lower than the one before gives `not-monotone`.
- No lines at all gives `empty`. The first error in file order is returned (`not-monotone` is
  checked after all lines are read; the first offending series in table, then period order).
- `options.tables` filters which series are kept. A listed table with no lines is not an error here.

**Rules resolution** (`withholdingRules`), checked in this order:
1. No `data/tax/<year>.json` in `data`: `missing-year`. Its `status` is `"proposal"`: `proposal-year`.
2. `tables` is not null and `tables.year !== year`: `table-year-mismatch`.
3. Each fact below must be known (label not `?`), else `unknown-value` with the first unknown id in
   sorted order: `tax.withholding.text_table_format`, `tax.withholding.periods`,
   `tax.withholding.table_number_scheme.<year>`, `tax.withholding.income_bands.<year>`,
   `tax.withholding.rounding`, `tax.withholding.holiday_pay_month_rule`,
   `tax.withholding.half_tax_month_rule`, `tax.withholding.percent_card_month_rules`. `<year>` is the
   argument. The code relies on these facts as described in this SPEC; it does not parse their text.
   A tax-year value that is unknown gives `unknown-value` with `data/tax/<year>.json#<path>`.

**Period withholding** (`periodWithholding`), checked in this order:
1. `gross < 0`: `negative-amount` with field `gross`.
2. Percentage card: amount = (gross rounded down to whole krone) × percent, rounded down to whole
   krone. `lineBasis` null, `capped` false, `appliedTo` = gross.
3. Table card: rules without tables give `no-tables`. A table number with no lines in the tables gives
   `unknown-table`. A table without lines for `period` gives `no-period-in-table` (tables 0100 and
   0101 have only month, 14-day and week lines in 2026: fact `tax.withholding.table_number_scheme.2026`
   [V]). Gross above the series' highest basis gives `above-table` with that `highestBasis`: what
   applies above the highest line is not published (fact `tax.withholding.above_table_rule.2026`).
4. Lookup: the line with the **smallest basis ≥ gross** (compared in øre; no rounding of gross first).
   Below the first line this is the first line. [U: the rule between lines is not published (fact
   `tax.withholding.income_bands.2026`); "at or above" is the owner's choice, the higher of the two
   candidate lines.]
5. Amount = the line amount, but never above gross: if the line amount is greater than gross, amount =
   gross rounded down to whole krone and `capped` is true [U: decision; no line in the 2026 file has an
   amount above its basis, so the cap never changes a golden line; fact
   `tax.withholding.amount_above_pay_rule` is open].
6. `gross` 0 gives amount 0 (by 5).

**Month withholding** (`monthWithholding`): the period is always `"month"`.
1. `wages < 0` or `holidayPay < 0`: `negative-amount` with that field (wages first).
2. `holidayPay > 0` in a month other than the card's `holidayPayMonth`: `holiday-pay-outside-month`.
3. Ordinary month: the same result as `periodWithholding(rules, card, "month", wages)`, with
   `monthRule: "ordinary"`.
4. Holiday-pay month (fact `tax.withholding.holiday_pay_month_rule` [V]; for percentage cards also
   `tax.withholding.percent_card_month_rules` [L]), `monthRule: "holiday-pay-month"`:
   - `"holiday-pay-exempt"`: holiday pay is not withheld; amount = period amount on `wages`.
   - `"month-pay-exempt"`: `wages` is taken to be the one ordinary month's pay, which is exempt;
     amount = period amount on `holidayPay`.
   The holiday pay is taken to be statutory holiday pay; the part of agreed holiday pay above the
   statutory amount plus 21 % is out of scope.
5. Half-tax month (fact `tax.withholding.half_tax_month_rule` [L]; percentage cards also
   `tax.withholding.percent_card_month_rules` [L]), `monthRule: "half-tax-month"`:
   - Table card: the month amount on `wages` (by the period rules, including `above-table`), divided
     by 2 and rounded down to whole krone. `appliedTo` = wages.
   - Percentage card: `appliedTo` = wages ÷ 2 rounded down to whole krone; amount = that × percent,
     rounded down to whole krone.
6. Errors from the period rules pass through unchanged.

**Year withholding** (`yearWithholding`): months 1–12 in order, each
`monthWithholding(rules, card, { month, wages: monthlyWages, holidayPay: month === holidayPayMonth ?
holidayPay : 0 })`. The first error (lowest month) is returned. `total` is the sum of the 12 amounts.

**Card** (`cardFromConfig`): `tax.withholding` `"table"` gives `method: "table"` with
`tableNumber = tax.table_number`; `"percent"` gives `method: "percent"` with
`percent = tax.withholding_percent`. `holidayPayMonth = tax.holiday_pay_month` (6 when absent, by the
config loader), `halfTaxMonth = tax.half_tax_month`, `holidayPayRule = tax.holiday_pay_rule`.

**Sources** (`basis.sources`, sorted and unique, with `<year>` substituted):
- Always: `data/tax/<year>.json#status`, `tax.withholding.rounding`.
- Table card: `tax.withholding.text_table_format`, `tax.withholding.periods`,
  `tax.withholding.table_number_scheme.<year>`, `tax.withholding.income_bands.<year>`.
- Holiday-pay month: `tax.withholding.holiday_pay_month_rule`. Half-tax month:
  `tax.withholding.half_tax_month_rule`. Percentage card in either month also
  `tax.withholding.percent_card_month_rules`.

### Projection

TBD (spec phase)

### Tax-card gap

TBD (spec phase)

## Acceptance criteria

### Withholding (T003)

Exports and boundaries
- [ ] `src/tax/index.ts` exports exactly the Withholding names above (types and functions), and
      nothing else from this module is imported from outside.
- [ ] `src/tax` imports only `src/core/index.ts`, `src/config/index.ts` and `src/facts/index.ts`, does
      no I/O, and has no rate, limit or tax literal (boundaries test).

Parsing (synthetic text fixtures)
- [ ] A synthetic table text parses with `ok: true`; with LF and with CRLF line endings, and with or
      without a final newline, the results give identical lookups.
- [ ] Shuffling the lines of a synthetic text gives identical lookups for every line.
- [ ] A line that is not exactly 18 digits (17 digits, 19 digits, a letter, an empty line in the middle)
      gives `{ kind: "bad-line", line }` with the 1-based line number.
- [ ] Period code `0`, `8` or `9` gives `unknown-period-code`; table type other than `0` gives
      `unknown-table-type`; both name the line and the code.
- [ ] The same table, period and basis twice gives `duplicate-line` naming the second line.
- [ ] An amount that falls as the basis rises within one table and period gives `not-monotone`
      naming the table and period.
- [ ] An empty text (or only a newline) gives `{ kind: "empty" }`.
- [ ] With `options.tables: ["1234"]`, a lookup in table 1234 works and a lookup in another table of
      the same text gives `unknown-table`; a bad line in a filtered-out table still fails the parse.

Rules
- [ ] `withholdingRules(loadData("data"), 2026, tables)` returns `ok: true` with tables parsed for
      2026, and with `tables` null.
- [ ] A year with no tax file returns `{ kind: "missing-year", year }`.
- [ ] A year whose tax file has `status: "proposal"` returns `{ kind: "proposal-year", year }`.
- [ ] Tables parsed for another year return `{ kind: "table-year-mismatch", year, tablesYear }`.
- [ ] Each of the eight facts listed under Rules resolution, made unknown (`?`) in synthetic
      `FactsData`, returns `{ kind: "unknown-value", source }` naming that fact id (with the year
      substituted); with two unknown, the first in sorted order is named.

Card
- [ ] `cardFromConfig` maps a `"table"` config to `{ method: "table", tableNumber, holidayPayMonth,
      halfTaxMonth, holidayPayRule }` and a `"percent"` config to `{ method: "percent", percent, ... }`.
- [ ] `holidayPayMonth` is 6 when `tax.holiday_pay_month` is absent from the config.

Period withholding (golden, from Skatteetaten's text-format tables)
- [ ] `tests/golden/sources.json` pins the 2026 zip (name, url from fact `tax.text_tables.2026.url`,
      sha256 of the zip); `pnpm golden:fetch` downloads and verifies it into `.cache/golden/`. The
      golden test extracts its single entry with `node:zlib` (no new dependency) and checks the text
      file's SHA-256 against a second pinned value; a mismatch fails the test.
- [ ] The whole file parses with `ok: true`, no filter.
- [ ] For every line of the 2026 file, `periodWithholding(rules, tableCard, period, basis)` returns
      `ok: true` with `amount` equal to the line's amount (both × 100 øre), `lineBasis` equal to the
      line's basis, and `capped` false. Tolerance zero.
- [ ] For every line except the first of its series, gross = previous line's basis + 1 øre gives
      `ok: true` with amount = min(line amount, gross rounded down to whole krone) and `lineBasis`
      equal to this line's basis.
- [ ] For every series, gross = highest basis + 1 øre gives `above-table` with that `highestBasis`.
- [ ] For tables 0100 and 0101, each of `"4-days"`, `"3-days"`, `"2-days"`, `"1-day"` gives
      `no-period-in-table`.
- [ ] The golden test fails if it compares zero lines or if any `PayPeriod` has no line in the file.
      It prints the number of lines, series and tables compared.
- [ ] On mismatch the failure message gives the number of lines compared, the number of mismatches,
      and the first 20 mismatches (table, period, gross, expected, actual).
- [ ] When the file is missing and `CI` is not set, the golden test is skipped with a message that
      names the expected path and says to run `pnpm golden:fetch`. When `CI` is set, a missing file
      fails the test.
- [ ] No part of the fetched file is committed; `.cache/` stays ignored (existing `public:check`).

Period withholding (unit, synthetic tables)
- [ ] `gross` 0 gives `amount` 0 for every period of a valid synthetic table, including a series whose
      first line has an amount above 0.
- [ ] A negative `gross` returns `{ kind: "negative-amount", field: "gross" }`.
- [ ] A gross between two lines uses the higher line; a gross below the first line uses the first line.
- [ ] A line amount above gross gives amount = gross rounded down to whole krone and `capped: true`.
- [ ] A table card with rules built from `tables` null returns `{ kind: "no-tables" }`.
- [ ] A table number not in the tables returns `unknown-table`; a period without lines in the table
      returns `no-period-in-table`; gross above the highest basis returns `above-table`.
- [ ] A percentage card returns (gross rounded down to whole krone) × percent, rounded down to whole
      krone, for every period, with `lineBasis` null; it works with rules built from `tables` null.
- [ ] `basis.sources` equals the set listed under Sources for each case, sorted and unique, and every
      entry names a fact id present in the data or an existing `data/tax/<year>.json#<path>`.

Month and year withholding
- [ ] In a month that is neither the holiday-pay month nor the half-tax month, `monthWithholding`
      equals `periodWithholding(..., "month", wages)` except for `monthRule: "ordinary"`.
- [ ] Half-tax month, table card: amount = the month amount on `wages` ÷ 2 rounded down to whole krone
      (an odd number of kroner loses 50 øre); `monthRule: "half-tax-month"`.
- [ ] Half-tax month, percentage card: amount = (wages ÷ 2 rounded down to whole krone) × percent,
      rounded down to whole krone.
- [ ] Holiday-pay month with `"holiday-pay-exempt"`: amount equals the month amount on `wages`, for any
      `holidayPay`; with `"month-pay-exempt"`: amount equals the month amount on `holidayPay`, for any
      `wages`; both for table and percentage cards; `monthRule: "holiday-pay-month"`.
- [ ] `holidayPay` above 0 in any other month returns `{ kind: "holiday-pay-outside-month", month }`;
      negative `wages` or `holidayPay` return `negative-amount` with that field (wages first).
- [ ] `yearWithholding` returns 12 entries, months 1 to 12 in order; entry m equals `monthWithholding`
      for month m (holiday pay only in the holiday-pay month), and `total` is their sum. An error in
      any month is returned as the result (lowest month first).
- [ ] A month outside 1–12 at runtime throws `RangeError`.

Config (src/config, T003 change)
- [ ] `tax.holiday_pay_month` accepts integers 1–12 and is optional; 0, 13, fractions and strings are
      rejected with `invalid-schema` at `tax.holiday_pay_month`.
- [ ] `tax.half_tax_month` is required and accepts 11 or 12; any other value or absence is rejected
      with `invalid-schema` at `tax.half_tax_month`.
- [ ] An explicit `tax.holiday_pay_month` equal to `tax.half_tax_month` is rejected with
      `invalid-schema` at `tax.holiday_pay_month` (the default 6 never clashes).
- [ ] `tax.holiday_pay_rule` is required and accepts `"holiday-pay-exempt"` or `"month-pay-exempt"`;
      any other value or absence is rejected with `invalid-schema` at `tax.holiday_pay_rule`.
- [ ] `config/example.json` carries all three fields with synthetic values and still loads with
      `ok: true`.

## Invariants

- Every rate, threshold and allowance is read from `data/tax/<year>.json` or facts by id.
- Never copy Skatteetaten's trekktabell Java code (no licence file [V]); implement from published rules.
- The projection is a forecast and a check, never a source of budget money.
- Golden tests use synthetic or illustrative profiles only, never real income.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.
- `src/tax` does no I/O; the published tables reach it only as text passed by the caller.

Withholding (property tests, over synthetic tables and random non-negative gross):
- Every returned `amount` is a safe integer ≥ 0 (core `isMoney`) and whole kroner
  (`amount % 100 === 0`).
- `amount ≤ gross` for `periodWithholding` (table and percentage), and `amount ≤ appliedTo` for every
  month rule.
- Monotone: for one table and period, a higher `gross` never gives a lower amount, up to the highest
  basis.
- Lookup at or above: `lineBasis ≥ gross` and no line of the series lies in `[gross, lineBasis)`.
- Line order of the text does not change any result.
- Pure and deterministic: the same arguments give the same result; the arguments are not mutated.
- `yearWithholding(...).total` equals the sum of its 12 month amounts.
- In ordinary months `monthWithholding` equals the monthly `periodWithholding` for the same wages.
- Under `"holiday-pay-exempt"`, `holidayPay` never changes the holiday-month amount.

## Synthetic examples

Every example and fixture carries `"_synthetic": true` (a text fixture is held as a `lines` array in
a JSON file with that marker). Amounts in øre unless marked NOK. Synthetic table text (format
`TTTT P Y BBBBBB AAAAAA`, spaces only for reading here):

```
1234 1 0 000100 000000     table 1234, month: basis 100 NOK → 0 NOK
1234 1 0 000200 000015                         basis 200 NOK → 15 NOK
1234 1 0 000300 000040                         basis 300 NOK → 40 NOK
1234 3 0 000020 000000     table 1234, week:   basis 20 NOK → 0 NOK
1234 3 0 000040 000005                         basis 40 NOK → 5 NOK
5678 1 0 000100 000100     table 5678, month:  basis 100 NOK → 100 NOK
5678 1 0 000200 000150                         basis 200 NOK → 150 NOK
```

Cards: T = table 1234, P = percent `"30"`, both with `holidayPayMonth: 6, halfTaxMonth: 12,
holidayPayRule: "holiday-pay-exempt"` unless stated. `r` = rules for 2026 with these tables.

| # | Call | Expected |
|---|---|---|
| 1 | `periodWithholding(r, T, "month", 20_000)` | amount `1_500`, `lineBasis 20_000`, `capped: false` |
| 2 | `periodWithholding(r, T, "month", 15_000)` | amount `1_500` (line at or above: 200 NOK) |
| 3 | `periodWithholding(r, T, "month", 5_000)` | amount `0` (below the first line: first line) |
| 4 | `periodWithholding(r, T, "month", 30_001)` | `{ kind: "above-table", tableNumber: "1234", period: "month", highestBasis: 30_000 }` |
| 5 | `periodWithholding(r, card 5678, "month", 5_050)` | amount `5_000`, `lineBasis 10_000`, `capped: true` |
| 6 | `periodWithholding(r, card 5678, "month", 0)` | amount `0`, `capped: true` |
| 7 | `periodWithholding(r, T, "1-day", 1_000)` | `{ kind: "no-period-in-table", tableNumber: "1234", period: "1-day" }` |
| 8 | table card `"4321"` | `{ kind: "unknown-table", tableNumber: "4321" }` |
| 9 | `periodWithholding(r, T, "month", -100)` | `{ kind: "negative-amount", field: "gross" }` |
| 10 | `periodWithholding(r, P, "month", 4_000_000)` | amount `1_200_000`, `lineBasis: null` |
| 11 | percent `"33"`, `periodWithholding(r, card, "week", 1_050)` | basis 10 NOK; 3.30 NOK rounded down: amount `300` |
| 12 | `monthWithholding(r, T, { month: 12, wages: 20_000, holidayPay: 0 })` | 15 NOK ÷ 2 = 7.50 rounded down: amount `700`, `monthRule: "half-tax-month"` |
| 13 | `monthWithholding(r, P, { month: 12, wages: 4_000_100, holidayPay: 0 })` | `appliedTo 2_000_000`, amount `600_000` |
| 14 | `monthWithholding(r, T, { month: 6, wages: 30_000, holidayPay: 20_000 })` | amount `4_000` (holiday pay exempt) |
| 15 | as 14 with `holidayPayRule: "month-pay-exempt"` | amount `1_500` (table on 20_000) |
| 16 | `monthWithholding(r, T, { month: 4, wages: 20_000, holidayPay: 100 })` | `{ kind: "holiday-pay-outside-month", month: 4 }` |
| 17 | `yearWithholding(r, T, { monthlyWages: 20_000, holidayPay: 30_000 })` | 10 × `1_500` + June `1_500` + December `700`; `total 17_200` |
| 18 | as 17 with `holidayPayRule: "month-pay-exempt"` | June `4_000`; `total 19_700` |
| 19 | `withholdingRules(syntheticData, 2026, tables)` with `tax.withholding.rounding` at `?` | `{ kind: "unknown-value", source: "tax.withholding.rounding" }` |
| 20 | `withholdingRules(data, 1999, null)` | `{ kind: "missing-year", year: 1999 }` |
| 21 | tables parsed for 2025, `withholdingRules(data, 2026, tables)` | `{ kind: "table-year-mismatch", year: 2026, tablesYear: 2025 }` |
| 22 | `parseWithholdingTables("1234100001000000\n", 2026)` (16 digits) | `{ kind: "bad-line", line: 1 }` |
| 23 | a line with period code `8` on line 3 | `{ kind: "unknown-period-code", line: 3, code: "8" }` |
| 24 | config `tax` without `holiday_pay_month` | `cardFromConfig(...).holidayPayMonth === 6` |

Expected amounts from the real 2026 file come only from the golden test, never from this table.

## Config options

New in T003 (`src/config` schema, `src/config/SPEC.md`, `config/example.json`):

| Option | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `tax.holiday_pay_month` | integer 1–12 | `6` | Month in which the payer pays holiday pay; the holiday-pay-month rule applies to it. Must differ from `half_tax_month` | `6` |
| `tax.half_tax_month` | `11` \| `12` | required | Month in which the payer takes half withholding (the payer chooses) | `12` |
| `tax.holiday_pay_rule` | `"holiday-pay-exempt"` \| `"month-pay-exempt"` | required | Which holiday-month exemption the payer uses: holiday pay not withheld, or one ordinary month's pay exempt and the table applied to the holiday pay | `"holiday-pay-exempt"` |

Required, not defaulted, where a wrong default would silently misstate a month. Used from existing
options: `tax.withholding`, `tax.table_number`, `tax.withholding_percent`, `tax.income_year`. Real
values live in the private instance config.

## Out of scope

- Computing table amounts from rules (the method is not published for 2026); a later task may add it
  and check it against the same golden file (ADR 0008).
- Withholding above a table's highest line (typed error `above-table`).
- Fetching the tables for the running app and loading them at startup (a follow-up task: fetch with a
  pinned checksum into the instance's private data directory, outside this repository).
- Day periods for tables 0100 and 0101 (typed error `no-period-in-table`).
- Pension: the 2026 scheme has no pension tables (fact `tax.withholding.table_number_scheme.2026` [V]);
  a table-type code other than wages fails the parse.
- Half-tax rules for weekly, 14-day or daily pay; extra pay in the half-tax month above the average
  (forskrift § 5-7-2 (4)); `monthWithholding` covers monthly pay only.
- Agreed holiday pay above statutory plus 21 %, the Holiday Act monthly-pay supplement as a separate
  amount, holiday pay lower than the monthly wage, overtime in the holiday month.
- Computing holiday pay from `tax.holiday_pay_rate` or last year's pay (the projection task).
- Benefits in kind and one-off payments outside the pay period.
- Checking `tax.finnmark_zone` against the table number (open question).
- Income years other than 2026; 2027 once its text tables are used (a new task).
- The yearly tax projection and the tax-card gap alert (their own sections, later tasks).

## Open questions

- Unit of the basis and amount fields [U]: not stated by the source; whole NOK is consistent with the
  values (fact `tax.withholding.text_table_format`). The golden test would not detect a wrong unit,
  since both sides use it.
- Lookup between lines and below the first line [?] (fact `tax.withholding.income_bands.2026`, unknown
  part). The SPEC uses "line at or above" [U: owner's choice].
- Whether withholding may exceed the pay of the period [?] (new fact
  `tax.withholding.amount_above_pay_rule`). The SPEC caps at gross [U: decision].
- What an employer withholds above the highest line [?] (fact `tax.withholding.above_table_rule.2026`,
  unknown part); the SPEC returns `above-table`.
- Half-tax month amount = half the month amount on full pay [L] (fact
  `tax.withholding.half_tax_month_rule`); percentage cards follow the same months [L] (fact
  `tax.withholding.percent_card_month_rules`).
- Reuse terms of the text-format tables [?] (fact `tax.text_tables.reuse_terms`): fetched with a
  checksum, never committed; the follow-up task needs the same answer for the running app.
- The 2026 calculation method [?] (fact `tax.withholding.calculation_method.2026`, unknown parts):
  needed only if a later task computes amounts.
- Default 6 for `tax.holiday_pay_month` is a common choice [U], not a rule.
- Whether `tax.finnmark_zone` should be checked against the table number [?].
- Run time of the golden test (about 1.06 million lines, three lookups each) [?]; the plan should
  use a binary search per series.
- 2027 values are a proposal [V] with budget-deal changes [L]; Trekktabell 2027 was published on
  2026-12-07 [V] (fact `tax.trekktabell.2027_available`); its text tables are a new task.
