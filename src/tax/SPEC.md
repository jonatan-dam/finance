# Tax: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Withholding (by lookup in Skatteetaten's published withholding tables, which are fetched and never
committed; ADR 0008), a yearly tax projection, and the gap in yearly tax between the interest that the
tax card counts on and the expected interest. Whether a gap is an alert is decided in `src/alerts`.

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

Specified in T157; no code yet. One pure function estimates the tax of a whole income year for a wage earner and the amount
that is withheld from the pay in that year, and compares the two. It reads the amounts that the user of the app entered in
the config, the loan interest that the caller passes, and the rules in `data/`. **Every result is an estimate**: never a tax
assessment, and never a source of budget money.

```ts
import type { TaxConfig } from "../config/index.js";
import type { IsoDate, Money, MoneyResult, Rate } from "../core/index.js";
import type { FactsData, Label } from "../facts/index.js";

/** Interest on one configured loan in the income year, for the whole loan and not only the user's share. */
export type LoanYearInterest = {
  readonly loanId: string;
  /** The user's own share, 0 to 1, from `loans[].own_interest_percent`; null when the config has none. */
  readonly ownShare: Rate | null;
  readonly interest:
    | { readonly kind: "unknown" }
    | {
        readonly kind: "estimated";
        /** Interest in the payments from 1 January up to and including `through`; null when the stored records cover no day of the year. */
        readonly paid: { readonly amount: Money; readonly through: IsoDate } | null;
        /** Forecast for the rest of the year, from the entered balance of `balanceDay`; null exactly when `through` is 31 December. */
        readonly ahead: { readonly amount: Money; readonly balanceDay: IsoDate } | null;
        /** Lowest label of the rate facts behind the two amounts; null when every rate comes from the config. */
        readonly rateLabel: Exclude<Label, "?"> | null;
      };
};

/** One entered or estimated amount with its source and its day. `amount` and `day` are null when unknown. */
export type ProjectionInput = {
  readonly name:
    | "monthly-wages" | "holiday-month-wages" | "holiday-pay-base" | "expected-interest"
    | "loan-interest-paid" | "loan-interest-ahead";
  /** Set for the two loan inputs only, whose `amount` is for the whole loan. */
  readonly loanId: string | null;
  readonly source: "config" | "stored-payments" | "loan-forecast";
  readonly amount: Money | null;
  readonly day: IsoDate | null;
};

/** Why a part of the projection is unknown. `source` names the unknown value as in §Withholding. */
export type ProjectionUnknown =
  | { readonly kind: "no-inputs" }
  | { readonly kind: "no-monthly-wages" }
  | { readonly kind: "no-holiday-month-wages" }
  | { readonly kind: "no-holiday-pay-base" }
  | { readonly kind: "no-interest" }
  | { readonly kind: "no-own-share"; readonly loanId: string }
  | { readonly kind: "no-loan-interest"; readonly loanId: string }
  | { readonly kind: "missing-year" }
  | { readonly kind: "proposal-year" }
  | { readonly kind: "unknown-value"; readonly source: string }
  | { readonly kind: "withholding"; readonly error: WithholdingError };

/** The interest that lowers the tax, and the sum over the loans next to it. */
export type ProjectedInterest = {
  readonly counted: Money;
  /** `config`: `tax.expected_interest_ore`. `loans`: the sum over the loans. */
  readonly from: "config" | "loans";
  /** The user's own part of the interest on all loans; null when it is unknown for one of them, or when there is no loan. */
  readonly fromLoans: Money | null;
};

/** The estimated tax of the year with every step. All amounts are ≥ 0, except `ordinaryIncome`. */
export type ProjectedTax = {
  readonly kind: "projected";
  readonly wages: Money;                    // eleven ordinary months and the holiday-pay month
  readonly holidayPay: Money;
  readonly grossIncome: Money;              // wages + holidayPay
  readonly standardDeduction: Money;        // the minimum deduction
  readonly interest: ProjectedInterest;
  readonly ordinaryIncome: Money;           // can be below 0
  readonly personalAllowance: Money;
  readonly zoneDeduction: Money;            // 0 outside the zone
  readonly taxedOrdinaryIncome: Money;
  readonly ordinaryIncomeTax: Money;
  readonly nationalInsurance: Money;
  readonly bracketTax: Money;
  readonly total: Money;                    // the sum of the three taxes
  /** Every value relied on, sorted and unique, as in `WithholdingBasis`. */
  readonly sources: readonly string[];
};

/** The estimated withholding of the year: 12 months in order, and their sum. */
export type ProjectedWithholding = {
  readonly kind: "projected";
  readonly months: readonly MonthWithholding[];
  readonly total: Money;
  readonly sources: readonly string[];
};

/** Part of a tax return, or of a year's pay, that the projection leaves out. */
export type ProjectionOmission =
  | "extra-pay" | "pay-changes" | "part-of-year" | "own-pension-contribution" | "union-fees" | "commuting" | "ips"
  | "other-deductions" | "other-income" | "wealth-tax" | "spouse-or-partner";

/** The projection of one income year. */
export type TaxProjection = {
  /** Always true: the result is never final. */
  readonly estimate: true;
  readonly year: number;
  readonly tax: ProjectedTax | { readonly kind: "unknown"; readonly reason: ProjectionUnknown };
  readonly withheld: ProjectedWithholding | { readonly kind: "unknown"; readonly reason: ProjectionUnknown };
  /** withheld − tax, in øre. Above 0: too much is withheld. Below 0: too little. Null exactly when one of the two is unknown. */
  readonly difference: Money | null;
  /** Lowest label behind the known parts, in the order V, L, U, `?`; null when neither part is known. `?` only when the tax file itself has it. */
  readonly label: Label | null;
  readonly inputs: readonly ProjectionInput[];
  /** Always the whole list of `ProjectionOmission`, in the order of the type. */
  readonly notCovered: readonly ProjectionOmission[];
};

/** Estimate the tax and the withholding of `tax.income_year`. Pure. `rules` is the result of `withholdingRules` for that year. `RangeError` for wrong input. */
export function projectTax(
  data: FactsData,
  rules: MoneyResult<WithholdingRules, WithholdingError>,
  tax: TaxConfig,
  loans: readonly LoanYearInterest[],
): TaxProjection;
```

The caller builds `rules` with `withholdingRules(data, tax.income_year, tables)`. It passes null for `tables` when the card is a
percentage card or when the tables have not been downloaded. `loans` has one element for each configured loan, in the order of
the config (§ Loan interest of the year).

#### Income of the year

The config fields are in § Config options. In this section `M` is `monthly_wages_ore`, `Mh` is `holiday_month_wages_ore` and `B` is
`holiday_pay_base_ore`, all from `tax.projection`.

1. `wages` = 11 × `M` + `Mh`. The wages of the holiday-pay month have a field of their own, because an employer usually takes the pay
   for the days of holiday out of that month [L]. Twelve ordinary months plus holiday pay would then count about one month too much.
2. `holidayPay` = `B` × `tax.holiday_pay_rate`, rounded once to whole øre toward zero.
3. `grossIncome` = `wages` + `holidayPay`.

These three amounts are the smallest set for a wage earner. The projection is for a whole year with one ordinary monthly wage. The
user of the app enters an average when the wage changes during the year; the withholding is then less exact, because the tables move in steps.

#### Tax of the year

`Y` is `data/tax/<income_year>.json`. The steps are done in this order:

| Step | Result | Computed as | Paths in `Y` |
|---|---|---|---|
| 1 | `standardDeduction` | the smaller of `grossIncome` × rate and the maximum | `standard_deduction_wages.rate`, `.max` |
| 2 | `ordinaryIncome` | `grossIncome` − `standardDeduction` − `interest.counted` | – |
| 3 | `personalAllowance` | the amount | `personal_allowance` |
| 4 | `zoneDeduction` | the amount when `tax.finnmark_zone` is true, else 0 | `finnmark_deduction` |
| 5 | `taxedOrdinaryIncome` | `ordinaryIncome` − `personalAllowance` − `zoneDeduction`, but never below 0 | – |
| 6 | `ordinaryIncomeTax` | `taxedOrdinaryIncome` × rate | `ordinary_income.rate_finnmark_nord_troms` in the zone, else `ordinary_income.rate` |
| 7 | `nationalInsurance` | 0 when `grossIncome` is at or below the floor; else the smaller of `grossIncome` × rate and (`grossIncome` − floor) × share | `national_insurance_wages.rate`, `.floor`, `.cap_share_above_floor` |
| 8 | `bracketTax` | for each bracket, the part of `grossIncome` above its threshold and up to the next one × its rate; the sum of these | `bracket_tax[i].threshold`, `.rate` |
| 9 | `total` | `ordinaryIncomeTax` + `nationalInsurance` + `bracketTax` | – |

- **What is left over is lost.** When the deductions and allowances are larger than the income, the tax on ordinary income is 0. Nothing
  is moved to national insurance, to bracket tax or to another year.
- Interest lowers step 2 only (fact `tax.interest_deduction.scope` [V]).
- The order of steps 3 and 4 has no effect on the tax, because both are subtracted from the same amount before the limit of 0.

**These readings are not checked yet.** `data/` holds the rates and amounts, but no text that says how they are applied. The steps for
the standard deduction, the personal allowance, the rate of national insurance and the brackets agree with the illustrative results in
`tests/golden/illustrative-2026.json` [L]. The floor and the cap of national insurance and the zone deduction are read from the names
of the keys alone [U]. So each reading has a fact, and the tax is unknown until all of them are known (§ Rules that are not in data yet).

**Rounding.** Each product (steps 1, 6 and 7, and each bracket of step 8) is exact and is rounded once, to whole øre, toward zero, as in
§ Tax-card gap. Sums and differences are exact. This is the app's own choice [U], and not the official rounding, which is unknown (fact
`tax.yearly_tax.rounding`). An estimate does not need it; a golden test does.

**Deductions.** The first version counts the standard deduction, the personal allowance, the zone deduction and the loan interest.
`union_fees_max`, `commuting` and `ips_max` of `Y` are not read: they need more entered amounts, and they are listed in `notCovered`. An
unknown value there has no effect.

#### Withholding of the year

The card is `cardFromConfig(tax)`, and `h` is its holiday-pay month. Months 1 to 12 are computed in order with `monthWithholding`:

| Month | `wages` | `holidayPay` |
|---|---|---|
| any month but `h` | `M` | 0 |
| `h`, rule `"holiday-pay-exempt"` | `Mh` | `holidayPay` |
| `h`, rule `"month-pay-exempt"` | `M` | `Mh` + `holidayPay` − `M`, but never below 0 |

- This is `yearWithholding` with one difference: the wages of month `h`. When `Mh` equals `M`, the 12 months and the total are those of
  `yearWithholding(rules, card, { monthlyWages: M, holidayPay })`. That function has no input for another wage in one month, and § Withholding does not
  change.
- In the last row the pay of the month is `Mh` + `holidayPay`, and one ordinary month's pay of it is exempt (fact
  `tax.withholding.holiday_pay_month_rule` [V]). The table or the percentage applies to the rest [U: derived from that fact].
- `total` is the sum of the 12 amounts. `sources` is the union of the 12 lists in `basis.sources`.
- The first error is returned unchanged as `{ kind: "withholding", error }`: that of `rules`, else that of the lowest month. So `no-tables`
  and `above-table` make the withholding **unknown**. No month is left out, no amount above the highest line is guessed, and no percentage is used in place of a
  table (ADR 0008).
- The projection covers the whole year with today's card. It does not know what has been withheld so far.

#### Loan interest of the year

**Which interest counts.** When `tax.expected_interest_ore` is not null, it counts, for the whole year and for all loans: the user of the app entered
it on purpose, it can hold loans that the config does not have, and § Tax-card gap uses the same amount. It is the user's own interest, so no
share is applied to it. When it is null, the sum over `loans` counts. `interest.fromLoans` is given in both cases, so
that a caller can show the two amounts next to each other.

**The sum over the loans.** For each loan it is (`paid.amount` + `ahead.amount`) × `ownShare`, where a part that is null adds nothing, rounded once to whole øre toward zero.
A loan with a share of 0 adds 0, also when its interest is unknown.

**A shared loan.** The app cannot see who pays the interest on a loan, or who may deduct it. So each loan has the config field
`own_interest_percent`, and its default is null, not 100. A loan without it makes the sum unknown (`no-own-share`). It never counts silently
as the user's own.

**A loan without stored interest** has the kind `unknown` and makes the sum unknown (`no-loan-interest`), and it is named. It is never 0. An empty `loans` gives
`no-interest`, because a config without loans does not say that there is none. The way out is the same in all these
cases: the user of the app enters `tax.expected_interest_ore`, which is 0 for no interest.

**What the caller passes.** `src/tax` does no I/O and may not import `src/loans`. The module `src/loan-interest` reads the stored data and makes `loans`.
T210 specified the reading (`src/loan-interest/SPEC.md` § Loan interest of a year). The interest itself is a draft there, and a follow-up task completes it. It has to follow these requirements:

- `through` is the imported day of the loan's account, but at most the current day and at most 31 December of the income year. `paid` is null when no day of the year is covered.
- `paid.amount` is `interest` of `totalLoanPayments` (`src/loans/SPEC.md` § Totals) for 1 January to `through`. It is used only when the stored records
  cover all these days, `undivided`, `returned` and `unclear` are 0, and `missingLoanPayments` gives no day among them, or among the payment days before the year that the estimate needs
  (`src/loans/SPEC.md` § The interest). Otherwise the loan is `unknown`: a sum that lacks a payment is not shown as the year's interest.
- `ahead.amount` is the interest of the rows of `loanScheduleFromConfig` that belong to the rest of the year. The schedule starts from the newest entered balance before the
  first payment day that counts in `ahead`. That balance's day is `balanceDay`. Without a balance or a schedule the loan is `unknown`.
- Each planned payment day of the year counts once. One on or before `through` whose payment can still come counts in `ahead`, and one after `through`
  that is already paid does not. A payment day of the December before counts in `ahead` too, when its payment can still come in the year. With `through` 31 December there is no `ahead`, and a payment that can still come makes the loan `unknown`.
- T210 changed four things here: the current day, the payment days before the year, the balance that the forecast starts from, which was the newest one on or before `through` and then had no row for a payment that
  is late, and the payments that cross the end of a year. The types and the rules of `projectTax` are unchanged.
- Both amounts are estimates of what is **paid** in the year. Whether the tax follows the day of payment, whether fees count as
  interest, and how two borrowers divide the interest is unknown [?] (§ Rules that are not in data yet).

#### The difference

`difference` = `withheld.total` − `tax.total`. The sign is that of § Tax-card gap: **above 0 means that too much is withheld**, below 0 too little, and 0 that
the two are equal. It is null when one of the two is unknown. Null is never shown as 0. It is never −0.

It is not the gap. The gap compares two amounts of interest on the same card; the difference also has the income, the deductions
and the way in which the card withholds. More interest raises both.

#### What the result carries

- `estimate` is true in every result, also an unknown one, and `notCovered` is always the whole list. A caller shows both with every amount.
- `inputs` is filled in every result, in this order: `monthly-wages`, `holiday-month-wages`, `holiday-pay-base`, `expected-interest`, and then for each
  loan `loan-interest-paid` and `loan-interest-ahead`.
  - The first three have the source `config` and the day `tax.projection.as_of`; without `tax.projection` both their amount and day are null.
    An amount that is null in the config keeps the day.
  - `expected-interest` has the source `config` and the day null, because the config holds no day for it.
  - `loan-interest-paid` has the source `stored-payments` and the day `through`; `loan-interest-ahead` has the source `loan-forecast` and the day `balanceDay`. A
    part that is null in an estimated loan has no entry. A loan of kind `unknown` has both entries with amount and day null.
- `sources` of the tax are `Y#status`, each path of § Tax of the year that was read, for all brackets and only for the zone in use, and the five
  facts of § When a part is unknown, step 7.
- `label` is the lowest among the known parts of: the label of `Y` itself (for `Y#status`), the labels of the values and facts in their `sources`, and
  `rateLabel` of each loan with a share above 0 when the tax is known and `interest.from` is `loans`. It is about the values in `data/` only. V does not make the result exact, because the method is
  an estimate.

The settings `income_year`, `finnmark_zone`, `holiday_pay_rate` and those of the card also come from the config. They have no day, and
they are not in `inputs`; the caller has them.

#### When a part is unknown

The tax and the withholding are decided separately. Unknown withholding never hides a known tax, or the other way round. For the
**tax**, the first reason that applies is returned, in this order:

1. `tax.projection` is null: `no-inputs`.
2. `M`, `Mh` or `B` is null: `no-monthly-wages`, `no-holiday-month-wages`, `no-holiday-pay-base`, in this order.
3. `tax.expected_interest_ore` is null and `loans` is empty: `no-interest`.
4. `tax.expected_interest_ore` is null: the first loan in `loans` that has a problem, with its `loanId`. A null share is `no-own-share`; else an unknown
   interest with a share above 0 is `no-loan-interest`.
5. `data` has no tax file for the year: `missing-year`. Its `status` is `"proposal"`: `proposal-year`.
6. A value of `Y` in the table of § Tax of the year is unknown: `unknown-value` with `data/tax/<income_year>.json#<path>`. The values are looked at in the order of the table,
   from left to right, and the brackets by index, each threshold before its rate. The rate and the deduction of the zone not in use have no effect. All
   brackets are needed, also those above the income.
7. One of these facts has the label `?` or is not in `data`: `unknown-value` with the first such id in this order:
   `tax.interest_deduction.scope`, `tax.yearly_tax.bracket_tax_rule`, `tax.yearly_tax.national_insurance_rule`,
   `tax.yearly_tax.ordinary_income_rule`, `tax.yearly_tax.standard_deduction_rule`.

For the **withholding** it is steps 1 and 2, and then `withholding` with the first error of § Withholding of the year. A missing file, a proposal year or an unknown value is then
in that error, by the rules of § Withholding. The interest has no effect on the withholding.

An amount of 0 is known. Unknown is never treated as 0 and never reported as 0.

#### Rules that are not in data yet

T157 added these facts to `data/facts.json` with the label [?] and the value "unknown", to be checked from the day they were added (`pnpm task facts <id>`).
The code relies on the first four as this section describes them; it does not parse their text. When a source says otherwise,
this section changes first, and then the tests and the code.

| Fact | What it has to say | Cannot be built without it |
|---|---|---|
| `tax.yearly_tax.standard_deduction_rule` | from which income the minimum deduction is computed, whether holiday pay is part of it, and whether there is a lower limit | TP2, TP3 |
| `tax.yearly_tax.ordinary_income_rule` | from what the personal allowance and the zone deduction are subtracted, and that what is left over is lost | TP2, TP3 |
| `tax.yearly_tax.national_insurance_rule` | what the floor and the share above it mean, and whether holiday pay counts | TP2, TP4 |
| `tax.yearly_tax.bracket_tax_rule` | from which income bracket tax is computed, and that each rate applies to the part between two thresholds | TP2, TP5 |
| `tax.yearly_tax.rounding` | how each step and the total are rounded | no TP criterion; the golden tests |
| `tax.interest_deduction.timing` | whether interest is deducted for the year in which it is paid, due or accrued | no TP criterion; the interest of an income year (`src/loan-interest/SPEC.md`, the draft) |
| `tax.interest_deduction.loan_fees` | whether fees on a loan are deducted as interest | the same |
| `tax.interest_deduction.joint_loans` | how two borrowers divide the interest of one loan | no TP criterion; the description of `own_interest_percent` for the user |
| `tax.holiday_pay.base` | which earnings of the year before holiday pay is computed from, and how pay for the days of holiday is taken out of the wages | no TP criterion; the description of the two config fields for the user |

TP8, TP9, TP10 and TP12 use whole results, so they too wait for the first four. The function's task therefore starts after these four are checked.

#### Wrong input

`projectTax` throws `RangeError`, also when the result would be unknown, and before anything else. The message names the field, and for a loan its index in the list, and never holds
a value. In use it cannot happen, because `src/config` and the caller refuse such values:

- an entered amount (`M`, `Mh`, `B`, `tax.expected_interest_ore`) that is neither null nor a `Money` ≥ 0, or a `paid.amount` or `ahead.amount` that is not a `Money` ≥ 0;
- `tax.holiday_pay_rate` below 0, or an `ownShare` below 0 or above 1;
- `tax.projection.as_of`, `through` or `balanceDay` that is not a valid calendar date, or `through` outside the income year;
- a loan with both parts null, with `ahead` null while `through` is not 31 December, or with `ahead` not null while it is;
- the same `loanId` twice;
- `rules` that are resolved for another year than `tax.income_year`.

A sum outside the safe range throws core's `RangeError`.

#### Privacy of the projection

The function logs nothing. Its result is financial data. A caller may show the kinds of the results and reasons, loan ids, labels, sources and
`notCovered` without being asked. Amounts and days it shows only at a terminal and on request, as in the check command. The spec of the command
decides the rest.

#### Known limits of the projection

- **One employer and one card.** Wages from several employers are entered as one sum, which can give another withholding than two cards do.
- **The planner can differ.** Its baseline can hold an income too, which is what the user receives after tax. The projection reads the config only.
- **Income years after 2026.** `withholdingRules` needs the facts `tax.withholding.table_number_scheme.<year>` and
  `tax.withholding.income_bands.<year>`, also for a percentage card. Only those for 2026 exist today [V], so for 2027 the withholding is `unknown-value`, while the tax can be known.
- **Agreed holiday pay** above the exempt limit and extra pay in the half-tax month are not withheld for (§ Out of scope).
- **With `month-pay-exempt`**, a pay in month `h` below one ordinary month's pay gives no withholding in that month.

<a id="tax-card-gap"></a>

### Tax-card gap

The tax card counts on an amount of deductible interest for the income year. When the user of the app
expects another amount, the tax card withholds too much or too little over the year. This pure function
says how much yearly tax that is. Specified in T097, built in T100.

```ts
import type { TaxConfig } from "../config/index.js";
import type { Money } from "../core/index.js";
import type { FactsData } from "../facts/index.js";

/** Why the gap cannot be computed. `source` names the unknown value as in §Withholding. */
export type TaxCardGapUnknown =
  | { readonly kind: "no-card-interest" }
  | { readonly kind: "no-expected-interest" }
  | { readonly kind: "missing-year" }
  | { readonly kind: "proposal-year" }
  | { readonly kind: "unknown-value"; readonly source: string };

/** The gap for one income year, or why it is unknown. */
export type TaxCardGap =
  | {
      readonly kind: "gap";
      readonly year: number;
      /** The interest that the tax card counts on. */
      readonly cardInterest: Money;
      readonly expectedInterest: Money;
      /** Yearly tax, in øre. Above 0: the card withholds too much. Below 0: too little. */
      readonly gap: Money;
      /** Every value relied on, sorted and unique, as in `WithholdingBasis`. */
      readonly sources: readonly string[];
    }
  | { readonly kind: "unknown"; readonly year: number; readonly reason: TaxCardGapUnknown };

/** The yearly tax on the difference between the expected interest and that of the tax card. Pure. `RangeError` for wrong input. */
export function taxCardGap(
  data: FactsData,
  tax: Pick<TaxConfig, "income_year" | "finnmark_zone" | "card_interest_ore" | "expected_interest_ore">,
): TaxCardGap;
```

`card_interest_ore` is the config field of T099 (`src/config/SPEC.md` §Tax card interest).

#### How the gap is computed

`gap` = (`expected_interest_ore` − `card_interest_ore`) × rate, where the rate is that on ordinary
income in `data/tax/<income_year>.json`:

- `ordinary_income.rate_finnmark_nord_troms` when `finnmark_zone` is true, else `ordinary_income.rate`.
- Only this rate counts, because interest is deducted from ordinary income only (fact
  `tax.interest_deduction.scope` [V]).

The product is exact and is rounded once, to whole øre, toward zero (`multiply` of `src/core`). So a gap
is never larger than the exact amount, and both directions round alike.

| Interest | Tax on the card's assumption | `gap` |
|---|---|---|
| more expected than on the card | higher than the expected tax | above 0: too much is withheld |
| less expected than on the card | lower than the expected tax | below 0: too little is withheld |
| the same | the same | 0 |

A small difference can round to a gap of 0. It is then 0 and never −0.

The gap is an estimate of the yearly **tax**. It does not say what an employer withholds in a month, and
it does not count what has already been withheld (§Open questions).

#### When the gap is unknown

The first reason that applies is returned, in this order:

1. `card_interest_ore` is null: `no-card-interest`.
2. `expected_interest_ore` is null: `no-expected-interest`.
3. `data` has no tax file for `income_year`: `missing-year`.
4. The `status` of that file is `"proposal"`: `proposal-year`, as for the withholding.
5. The rate that is needed is unknown: `unknown-value` with
   `data/tax/<income_year>.json#ordinary_income.<rate or rate_finnmark_nord_troms>`.
6. The fact `tax.interest_deduction.scope` has the label `?` or is not in `data`: `unknown-value` with that
   id.

An interest of 0 is a known amount: the tax card counts on no interest, or none is expected. Unknown is
never treated as 0 and never reported as a gap of 0. An unknown rate for the other zone has no effect.

`sources` of a gap are `data/tax/<income_year>.json#status`, the path of the rate that was used, and
`tax.interest_deduction.scope`.

#### Wrong input

`taxCardGap` throws `RangeError` when an interest amount is neither null nor a core `Money` ≥ 0. The message
names the field and never holds the value. This is checked before anything else, so also when the gap would be
unknown. In use it cannot happen, because `src/config` refuses such amounts.

#### What uses the gap

- `src/alerts` decides whether a gap is an alert, with the threshold `alerts.tax_card_gap_ore`
  (`src/alerts/SPEC.md` §Tax-card gap). This module does not know the threshold.
- The check command has to show the gap, because the text of the alert sends the user of the app there. T102
  specifies and builds that (`src/check-command/SPEC.md` §Output, Tax card). Requirements: `pnpm finance:check`
  names the kind of the result, and for `unknown` its reason, without an amount; amounts are printed only with
  `--show-amounts`.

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

### Tax-card gap (T097)

Specified in T097, built in T100. One approved test changes: `src/tax/withholding.exports.test.ts` lists every exported
function, so its list and the wording about their number get `taxCardGap`. No other approved test changes.

- [ ] TG1 `src/tax/index.ts` exports, next to the Withholding names, exactly the function `taxCardGap` and the
      types `TaxCardGap` and `TaxCardGapUnknown`. The rules for imports, I/O and literals of T003 hold for the
      new code too, and there is no new dependency.
- [ ] TG2 With known values, `gap` is (expected − card) × rate, computed exactly and rounded once toward zero to
      whole øre: above 0 when more interest is expected than on the card, below 0 when less is expected, and 0
      when they are equal. It is never −0.
- [ ] TG3 The rate is `rate_finnmark_nord_troms` with `finnmark_zone` true and `rate` with false. When only the
      other one is unknown, the result does not change.
- [ ] TG4 A null interest amount gives `unknown` with `no-card-interest` or `no-expected-interest`. An amount of 0
      on either side, or on both, gives a gap.
- [ ] TG5 A missing tax file, a proposal, an unknown rate, and the scope fact when it is unknown or absent, each
      give `unknown` with the reason of §When the gap is unknown. With several reasons, the first in that order
      is returned.
- [ ] TG6 A gap carries the income year, both interest amounts as given and exactly the three `sources`, sorted.
      An unknown result carries the income year.
- [ ] TG7 Each interest amount that is negative, a fraction or not a safe integer throws `RangeError`, also when
      the gap would be unknown. The message names the field and does not hold the value.
- [ ] TG8 The examples G1 to G20 give the results shown.

### Projection (T157)

Specified in T157, for the follow-up task that builds `projectTax`. That task needs the config fields first, and the four checked facts that
§ Rules that are not in data yet names. Q1 to Q31 are in § Synthetic examples. Two approved tests change:
`src/tax/withholding.exports.test.ts` and `src/tax/tax-card-gap.exports.test.ts` list every exported name, so their lists and the wording about
their number get the new names. No other approved test changes in that task. What the config fields change in approved tests belongs to the config
task before it, and § Config options lists it.

- [ ] TP1 `src/tax/index.ts` exports, next to the names it has, exactly the function `projectTax` and the types `LoanYearInterest`,
      `ProjectedInterest`, `ProjectedTax`, `ProjectedWithholding`, `ProjectionInput`, `ProjectionOmission`, `ProjectionUnknown` and
      `TaxProjection`. The rules for imports, I/O and literals of T003 hold for the new code too, and there is no new dependency.
- [ ] TP2 Income and steps: Q1 gives every field of `ProjectedTax` as stated, and Q2 the same with the rate and the deduction of the zone. With
      `holiday_pay_base_ore` 0 (Q3) the holiday pay is 0 and the rest follows. With all three amounts and the interest 0 (Q4) every tax is 0.
- [ ] TP3 Ordinary income: the standard deduction is the rate below the maximum and the maximum above it (Q8, Q1). When the deductions are larger than
      the income (Q6, Q7), the tax on ordinary income is 0, `ordinaryIncome` can be below 0, and national insurance and bracket tax are those of Q1.
- [ ] TP4 National insurance is 0 at the floor, limited by the share above the floor just after it, and the full rate from where the two are equal
      (Q8 to Q11).
- [ ] TP5 Bracket tax is 0 at the first threshold; above it each rate applies only to the income between its threshold and the next, and the last without an end (Q1, Q12 to
      Q14). Each product is rounded once to whole øre toward zero (Q13).
- [ ] TP6 Interest: Q15 to Q19 give the stated `interest`. An entered amount counts as it is, 0 included, also when a loan has no share or no
      interest; without one, each loan counts by its share, rounded once per loan. A loan with the share 0 adds 0, also with unknown interest.
- [ ] TP7 Withholding: Q1 and Q20 to Q22 give the stated 12 amounts and total, for both kinds of card and both holiday-pay rules. When `Mh` equals `M`,
      `months` and `total` equal those of `yearWithholding`. With `month-pay-exempt` and `Mh` + holiday pay below `M`, month `h` is 0 (Q23).
- [ ] TP8 Difference: it is `withheld.total` − `tax.total`, above 0 when too much is withheld (Q1) and below 0 when too little is (Q5). Q24 (`above-table`),
      card T with rules without tables (`no-tables`) and `rules` that are an error themselves give unknown withholding with that error, the same known tax as with other
      `rules`, and `difference` null. With unknown tax and known withholding (Q25) it is null too.
- [ ] TP9 Unknown: Q25 to Q31 give the stated reasons. Each reason of § When a part is unknown is returned when it alone applies, for each value and each of the
      five facts, unknown or absent; with several, the first in that order. An unknown value of the zone not in use, or of union fees, commuting or
      IPS, changes nothing.
- [ ] TP10 What the result carries: `estimate` is true and `notCovered` is the whole list, in known and unknown results. `inputs` has the stated entries,
      order, sources and days, with an unknown loan, without `tax.projection` and with an amount that is null. `sources` of Q1 are exactly the stated ones, and those of
      Q2 have the paths of the zone in place of the other. `label` is V when all is V, and L or U when one value, fact or `rateLabel` that
      was relied on is; a lower label on a value that was not relied on has no effect.
- [ ] TP11 Wrong input: each case of § Wrong input throws `RangeError`, also when the result would be unknown. The message names the field and does not hold the
      value.
- [ ] TP12 Property tests (fast-check) check every projection invariant below.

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

Tax-card gap (property tests, over random interest amounts ≥ 0 and synthetic rates from 0 to 100 %):
- Every `gap` is a core `Money`, and its size is at most the size of the difference in interest.
- The size of `gap` is at most the exact amount and less than 1 øre below it, compared in integers.
- Swapping the two interest amounts gives the same size with the other sign.
- With the same card, more expected interest never gives a lower `gap`.
- The result is a gap exactly when none of the six reasons of §When the gap is unknown applies.
- Pure and deterministic: the same arguments give the same result; the arguments are not mutated.

Projection (property tests, over random entered amounts, interest and shares, synthetic rates and shares from 0 to 100 %, and one
to five brackets with rising thresholds; amounts small enough that no sum leaves the safe range):
- Every amount of a known result is a core `Money`, and all but `ordinaryIncome` and `difference` are ≥ 0.
- `total` is `ordinaryIncomeTax` + `nationalInsurance` + `bracketTax`, and `grossIncome` is `wages` + `holidayPay`.
- `standardDeduction` is at most the maximum and at most `grossIncome`. `nationalInsurance` is at most `grossIncome` × rate.
- With the same income, more interest never gives a higher tax and never changes `nationalInsurance` or `bracketTax`.
- With the same interest, a higher `M` or `Mh` never gives a lower tax.
- Agreement with the tax-card gap: for a card's interest and an expected interest that both leave `taxedOrdinaryIncome` above 0, the
  total with the card's interest minus the total with the expected one differs from `gap` by at most 1 øre, and has the same sign when neither is 0.
- When `Mh` equals `M`, the withholding equals `yearWithholding` for the same wages and holiday pay.
- `difference` is null exactly when one of the two parts is unknown; otherwise `tax.total` + `difference` is `withheld.total`.
- The tax does not depend on the card or on `rules`; the withholding does not depend on the interest, the loans or the zone.
- The order of `loans` changes neither the amounts nor `label`.
- Pure and deterministic: the same arguments give the same result; the arguments are not mutated.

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

### Tax-card gap

The synthetic tax file for 2030 is adopted, with the invented rates `ordinary_income.rate` 20 % and
`rate_finnmark_nord_troms` 15 %, and the scope fact is known. `finnmark_zone` is false and `income_year` is 2030
unless stated. Amounts in øre.

| # | `card_interest_ore` | `expected_interest_ore` | Change | Result |
|---|---|---|---|---|
| G1 more expected | 10_000_000 | 15_000_000 | – | `gap` 1_000_000 |
| G2 less expected | 15_000_000 | 10_000_000 | – | `gap` −1_000_000 |
| G3 equal | 10_000_000 | 10_000_000 | – | `gap` 0 |
| G4 other zone | 10_000_000 | 15_000_000 | `finnmark_zone` true | `gap` 750_000 |
| G5 no interest on the card | 0 | 5_000_000 | – | `gap` 1_000_000 |
| G6 none expected | 5_000_000 | 0 | – | `gap` −1_000_000 |
| G7 both 0 | 0 | 0 | – | `gap` 0 |
| G8 rounding, 1.8 øre | 0 | 9 | – | `gap` 1 |
| G9 rounding, −1.8 øre | 9 | 0 | – | `gap` −1 |
| G10 rounding, −0.8 øre | 4 | 0 | – | `gap` 0 |
| G11 rate with decimals, 125.125 øre | 0 | 1_001 | `rate` 12.5 % | `gap` 125 |
| G12 largest amount | 0 | 9_007_199_254_740_991 | – | `gap` 1_801_439_850_948_198 |
| G13 card not entered | null | 15_000_000 | – | unknown, `no-card-interest` |
| G14 nothing entered, no file | null | null | `income_year` 2031 | unknown, `no-card-interest`, year 2031 |
| G15 no estimate | 10_000_000 | null | – | unknown, `no-expected-interest` |
| G16 no tax file | 10_000_000 | 10_000_000 | `income_year` 2031 | unknown, `missing-year`, year 2031 |
| G17 proposal | 10_000_000 | 15_000_000 | `status` `"proposal"`, `rate` unknown | unknown, `proposal-year` |
| G18 unknown rate | 10_000_000 | 15_000_000 | `rate` and scope fact unknown | unknown, `unknown-value`, `data/tax/2030.json#ordinary_income.rate` |
| G19 other rate unknown | 10_000_000 | 15_000_000 | `rate_finnmark_nord_troms` unknown | `gap` 1_000_000 |
| G20 unknown scope | 10_000_000 | 15_000_000 | scope fact `?` | unknown, `unknown-value`, `tax.interest_deduction.scope` |

G1 in full: `{ kind: "gap", year: 2030, cardInterest: 10_000_000, expectedInterest: 15_000_000, gap: 1_000_000,
sources: ["data/tax/2030.json#ordinary_income.rate", "data/tax/2030.json#status", "tax.interest_deduction.scope"] }`.

### Projection

All rates and amounts are invented. The synthetic tax file for 2030 is adopted, and every label is V:

| Value | Amount or rate |
|---|---|
| `ordinary_income.rate`, `.rate_finnmark_nord_troms` | 20 %, 15 % |
| `personal_allowance`, `finnmark_deduction` | 50 000 NOK, 20 000 NOK |
| `standard_deduction_wages.rate`, `.max` | 50 %, 100 000 NOK |
| `national_insurance_wages.rate`, `.floor`, `.cap_share_above_floor` | 10 %, 50 000 NOK, 20 % |
| `bracket_tax` | above 200 000 NOK 2 %, above 400 000 NOK 5 % |

The five facts of § When a part is unknown and those of the withholding for 2030 are known. Card P is a percentage card with 30 %. Card T is a table card with these month lines (basis → amount, in
NOK): 10 000 → 2 000, 40 000 → 11 000, 60 000 → 20 000. Both have holiday-pay month 6, half-tax month 12 and `"holiday-pay-exempt"`.

**The base case** has card P, `finnmark_zone` false, `holiday_pay_rate` `"12.5"`, `as_of` 2030-01-15, `M` 40 000, `Mh` 10 000, `B` 480 000,
`tax.expected_interest_ore` for 60 000 NOK and no loans. The tables below give amounts in **NOK** (the function has øre) and only what differs from it.

Q1, the base case in full:

| Field | NOK | Because |
|---|---|---|
| `wages` | 450 000 | 11 × 40 000 + 10 000 |
| `holidayPay` | 60 000 | 480 000 × 12.5 % |
| `grossIncome` | 510 000 | |
| `standardDeduction` | 100 000 | 50 % is 255 000, above the maximum |
| `interest` | 60 000 | `from` `config`, `fromLoans` null |
| `ordinaryIncome` | 350 000 | 510 000 − 100 000 − 60 000 |
| `personalAllowance`, `zoneDeduction` | 50 000, 0 | |
| `taxedOrdinaryIncome` | 300 000 | |
| `ordinaryIncomeTax` | 60 000 | 20 % |
| `nationalInsurance` | 51 000 | 10 % of 510 000; 20 % of 460 000 is 92 000 |
| `bracketTax` | 9 500 | 2 % of 200 000 is 4 000, and 5 % of 110 000 is 5 500 |
| `tax.total` | 120 500 | |
| `withheld.total` | 129 000 | ten months of 12 000, June 3 000 (30 % of 10 000), December 6 000 |
| `difference` | 8 500 | too much is withheld |

Its `tax.sources` are the paths `bracket_tax[0].rate`, `bracket_tax[0].threshold`, `bracket_tax[1].rate`, `bracket_tax[1].threshold`,
`national_insurance_wages.cap_share_above_floor`, `national_insurance_wages.floor`, `national_insurance_wages.rate`, `ordinary_income.rate`,
`personal_allowance`, `standard_deduction_wages.max`, `standard_deduction_wages.rate` and `status`, each after `data/tax/2030.json#`, and then
`tax.interest_deduction.scope`, `tax.yearly_tax.bracket_tax_rule`, `tax.yearly_tax.national_insurance_rule`,
`tax.yearly_tax.ordinary_income_rule` and `tax.yearly_tax.standard_deduction_rule`. `label` is V. `inputs` are the four config entries: 40 000, 10 000 and 480 000
with the day 2030-01-15, and 60 000 with the day null.

Tax:

| # | Change | Taxed ordinary income | Tax on it | National insurance | Bracket tax | Total |
|---|---|---|---|---|---|---|
| Q2 | `finnmark_zone` true | 280 000 | 42 000 | 51 000 | 9 500 | 102 500 |
| Q3 | `B` 0: gross income 450 000 | 240 000 | 48 000 | 45 000 | 6 500 | 99 500 |
| Q4 | `M`, `Mh`, `B` and interest 0 | 0 | 0 | 0 | 0 | 0; withheld 0, `difference` 0 |
| Q5 | interest 0 | 360 000 | 72 000 | 51 000 | 9 500 | 132 500; `difference` −3 500 |
| Q6 | interest 400 000: ordinary income 10 000 | 0 | 0 | 51 000 | 9 500 | 60 500 |
| Q7 | interest 500 000: ordinary income −90 000 | 0 | 0 | 51 000 | 9 500 | 60 500 |

With `B` 0 and interest 0, so that the gross income is 11 × `M` + `Mh`:

| # | `M` | `Mh` | Gross income | Standard deduction | Taxed ordinary income | Tax on it | National insurance | Bracket tax | Total |
|---|---|---|---|---|---|---|---|---|---|
| Q8 at the floor | 4 000 | 6 000 | 50 000 | 25 000 | 0 | 0 | 0 | 0 | 0 |
| Q9 just above | 4 000 | 6 001 | 50 001 | 25 000.50 | 0 | 0 | 0.20 | 0 | 0.20 |
| Q10 limited | 5 000 | 5 000 | 60 000 | 30 000 | 0 | 0 | 2 000 | 0 | 2 000 |
| Q11 both equal | 9 000 | 1 000 | 100 000 | 50 000 | 0 | 0 | 10 000 | 0 | 10 000 |
| Q12 first threshold | 18 000 | 2 000 | 200 000 | 100 000 | 50 000 | 10 000 | 20 000 | 0 | 30 000 |
| Q13 rounding | 18 000 | 2 000.49 | 200 000.49 | 100 000 | 50 000.49 | 10 000.09 | 20 000.04 | 0 | 30 000.13 |
| Q14 second threshold | 36 000 | 4 000 | 400 000 | 100 000 | 250 000 | 50 000 | 40 000 | 4 000 | 94 000 |

In Q13 the exact products are 10 000.098, 20 000.049 and 0.0098.

Interest. Loan a has the share 50 %, `paid` 30 000 through 2030-06-30 and `ahead` 28 000 from the balance of 2030-06-15. Loan b has the share 100 %, 16 000 and
15 000 with the same days. Both have `rateLabel` null.

| # | Expected interest | Loans | `interest` |
|---|---|---|---|
| Q15 | null | a, b | 60 000 from `loans` (29 000 + 31 000), `fromLoans` 60 000; the tax of Q1 |
| Q16 | 60 000 | a, and b with 1 000 less in `ahead` | 60 000 from `config`, `fromLoans` 59 000 |
| Q17 | 0 | a, and b unknown | 0 from `config`, `fromLoans` null; the tax of Q5 |
| Q18 | null | a, and b unknown with the share 0 | 29 000 from `loans`, `fromLoans` 29 000 |
| Q19 | null | one loan, share 50 %, `paid` 0.01, `ahead` 0.02 | 0.01 from `loans` (0.015 rounded once) |

Withholding:

| # | Card and rule | Ordinary month | June | December | Total | `difference` |
|---|---|---|---|---|---|---|
| Q20 | P, `month-pay-exempt` | 12 000 | 9 000 (30 % of 10 000 + 60 000 − 40 000) | 6 000 | 135 000 | 14 500 |
| Q21 | T | 11 000 | 2 000 (table on 10 000) | 5 500 | 117 500 | −3 000 |
| Q22 | T, `month-pay-exempt` | 11 000 | 11 000 (table on 30 000) | 5 500 | 126 500 | 6 000 |
| Q23 | P, `month-pay-exempt`, `B` 80 000: holiday pay 10 000 | 12 000 | 0 (10 000 + 10 000 is below 40 000) | 6 000 | 126 000 | – |

Unknown:

| # | Change | Tax | Withholding |
|---|---|---|---|
| Q24 | T, `M` 60 001 | total 197 503.85 | `withholding`, `above-table` with table, month and highest basis 60 000 |
| Q25 | expected interest null, no loans | `no-interest` | 129 000 |
| Q26 | expected interest null, a without a share and with unknown interest, b unknown | `no-own-share`, a | 129 000 |
| Q27 | expected interest null, a, and b unknown | `no-loan-interest`, b | 129 000 |
| Q28 | `tax.projection` null, `income_year` 2031 without a file | `no-inputs` | `no-inputs` |
| Q29 | `income_year` 2031 without a file | `missing-year` | `withholding`, `missing-year` 2031 |
| Q30 | the file is a proposal and `personal_allowance` is unknown | `proposal-year` | `withholding`, `proposal-year` 2030 |
| Q31 | `bracket_tax[1].rate` and `tax.yearly_tax.bracket_tax_rule` unknown | `unknown-value`, `data/tax/2030.json#bracket_tax[1].rate` | 129 000 |

In Q24 the gross income is 730 011, the taxed ordinary income 520 011, and the three taxes are 104 002.20, 73 001.10 and 20 500.55.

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

Tax-card gap (T097). All four options exist; T099 added the first one (`src/config/SPEC.md` §Tax card interest):

| Option | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `tax.card_interest_ore` | Money or null | `null` | The deductible interest that the tax card for `tax.income_year` counts on, typed in from the card by the user of the app. Null means unknown, 0 means that the card counts on none | `10000000` |
| `tax.expected_interest_ore` | Money or null | required (exists) | The deductible interest that the user of the app expects for the same whole year; null when unknown | `15000000` |
| `tax.income_year` | integer 2000–2100 | required (exists) | The income year of both amounts and of the rate | `2030` |
| `tax.finnmark_zone` | boolean | required (exists) | Which of the two rates on ordinary income applies | `false` |

- `tax.card_interest_ore` is optional, so an instance config from before it still loads. The loader then returns
  null, so `TaxConfig` always has the field, as `Money | null`.
- The two amounts and `income_year` belong together. When the year changes, all three have to be changed; the app
  cannot see that an amount still belongs to the year before.
- The app does not compute the card's amount from the factor of the facts `tax.card.interest_factor.<year>`. The
  card itself is the better source, and the factor for a new year is not needed.

Projection (T157). T207 adds these fields to `src/config`; their rules are in `src/config/SPEC.md` § Tax projection:

| Option | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `tax.projection` | object or null | `null` | The amounts for the projection of `tax.income_year`. Null means that no projection is made | see below |
| `tax.projection.as_of` | date | required in the object | The day on which the user of the app last checked these amounts | `"2030-01-15"` |
| `tax.projection.monthly_wages_ore` | Money ≥ 0 or null | required in the object | Expected wages before tax in an ordinary month; an average when they change in the year | `4000000` |
| `tax.projection.holiday_month_wages_ore` | Money ≥ 0 or null | required in the object | Expected wages before tax in the holiday-pay month, next to the holiday pay and after the pay for the days of holiday is taken out; 0 when nothing is left | `1000000` |
| `tax.projection.holiday_pay_base_ore` | Money ≥ 0 or null | required in the object | The earnings that the holiday pay of the year is computed from; 0 when there is no holiday pay | `48000000` |
| `loans[].own_interest_percent` | percent string from 0 to 100, or null | `null` | The share of the loan's interest that the user of the app deducts; `"100"` for a loan of their own | `"50"` |

- In the amounts, null means unknown and 0 is a known amount. They are required in the object, so that a forgotten or misspelled one is an error of the config and not a guess.
- The two defaults are null, so a config from before stays valid. The loader always returns both keys: `TaxConfig` gets
  `projection: TaxProjectionConfig | null`, and `LoanConfig` gets `own_interest_percent: Rate | null`. `src/config` exports the new type.
- What the two keys make wrong, for the config task. Both keys are required in the types, so four approved test files stop type checking, as with T099 (TI1)
  and T142 (BT1) in `src/config/SPEC.md`. In its tests phase each of these seven objects gets one line, and nothing else in the four files changes:

  | File | Objects | Line |
  |---|---|---|
  | `src/tax/withholding.card.test.ts` | what the helpers `tableTax` and `percentTax` return | `projection: null,` |
  | `tests/helpers/schedule-from-config.ts` | `LOAN_F` and `LOAN_Q` | `own_interest_percent: null,` |
  | `tests/helpers/schedule-input.ts` | `LOAN_S` and `LOAN_P` | `own_interest_percent: null,` |
  | `tests/helpers/stored-baseline.ts` | what the helper `loanOf` returns | `own_interest_percent: null,` |

  These five loans are the only typed ones that are written out in full. Elsewhere `balance_tolerance_ore`, which the type requires, is set only on a copy or in the input of the loader.
  The other typed loans in the tests spread one of the five or come from the loader (`LOAN_1` and `LOAN_2` of `tests/helpers/baseline-data.ts` are made by `loanOf`).
  `tests/helpers/tax-card-gap.ts` uses only four tax fields that exist, and all other tax sections go through the loader. So no other approved test, helper or fixture changes, and `fixtures/config/valid.json` stays without the new fields. If another approved test fails, the phase
  stops and reports it. In `src/config/SPEC.md`, the defaults listed for the synthetic loan example (§ Synthetic examples) get `own_interest_percent = null`.
  No import list changes: `src/tax` may already import `src/config`.
- The config task also corrects two places in `src/loans/SPEC.md` that the new field makes out of date: § A shared loan ("The config has no field for a share") and the line under
  "Not planned" about a config field for a share. The year-end check does not use the field: its amounts stay those of the whole loans, with `amountsOf`.
- No other rule: `as_of` is not compared with the clock or the income year, and `Mh` may be above `M`.
- The amounts belong to `tax.income_year`, as those of the tax-card gap do. The app cannot see that they are from the year before, but it shows `as_of`.
- Used from existing options: `tax.income_year`, `tax.finnmark_zone`, `tax.holiday_pay_rate`, `tax.expected_interest_ore` and those of the card.

## Out of scope

- Computing table amounts from rules (the method is not published for 2026); a later task may add it
  and check it against the same golden file (ADR 0008).
- Withholding above a table's highest line (typed error `above-table`).
- Fetching the tables for the running app: the tables command (`src/tables-command/SPEC.md`, specified by
  T158, built by T159). Loading them at startup: the planner page (T032).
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
- The yearly tax projection (§ Projection).

Tax-card gap. Later work, in the order in which it must be built:

- T099: Config: the interest that the tax card counts on (`tax.card_interest_ore`, by §Config options).
- T100: Tax: compute the tax-card gap (TG1 to TG8).
- T102: Check command: show the tax-card gap (spec and code), by §What uses the gap (`src/check-command/SPEC.md`, CG1 to CG12).
- T104: Alerts: the alert for the tax-card gap (`src/alerts/SPEC.md` §Tax-card gap, TA1 to TA4). It comes after the three above.
- T112: Docs: the runbook `docs/runbooks/tax-card-check.md`, by §What uses the gap.

Not planned here for the tax-card gap:

- Computing the expected interest from the configured loans, or the card's interest from the factor.
- Reading a tax card from Skatteetaten, or changing one.
- The gap from anything but interest: income, other deductions, wealth tax.
- What was already withheld this year, the gap per month, and which table number or percentage would fit better.
- Several tax cards in one income year.

Projection. Later work, in the order in which it must be built:

- T207: Config: the amounts for the tax projection and the own share of a loan's interest (`src/config/SPEC.md` § Tax projection, TJ1 to TJ12).
- Follow-up task: Tax: project the tax and the withholding of a year (TP1 to TP12). It needs the config fields, and the first four facts of
  § Rules that are not in data yet, checked.
- The loan interest of a year for the tax projection, by § Loan interest of the year. It is a module of its own, `src/loan-interest`, because neither `src/tax` nor `src/loans` may import what it needs.
  T210 specified its first part, the reading and the planned payment days. The follow-up tasks are in `src/loan-interest/SPEC.md` § Out of scope: two for the code of that part, then a spec and the code for the interest itself. That spec needs the
  facts about the timing and the fees, and that code also needs `projectTax`.
- The command that shows the tax projection, `src/tax-command`. T211 specified its function (`src/tax-command/SPEC.md`, TX1 to TX12), and the follow-up tasks for the code, the
  entry file and the runbook are in § Out of scope there. The code needs `projectTax` and the loan interest.
- Follow-up task: Golden tests for the tax projection. By `docs/runbooks/tax-golden-runs.md`, with synthetic profiles; needs the fact about the
  rounding, and also uses `tests/golden/illustrative-2026.json`, which has the label [L].

Not planned here for the projection:

- Union fees, commuting, IPS and other deductions; pay in part of a year, extra pay, and the employee's own pension contribution.
- Wealth tax, business and capital income other than the loan interest, pensions, and tax for a spouse or partner.
- What has been withheld so far, taken from pay slips or stored records: the bank's records hold only the pay after tax.
- Table amounts from rules (ADR 0008), and the comparison with the pre-filled tax return (roadmap G8).
- Advice about changing the tax card.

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
  checksum, never committed. The tables command has the same open question (`src/tables-command/SPEC.md`).
- The 2026 calculation method [?] (fact `tax.withholding.calculation_method.2026`, unknown parts):
  needed only if a later task computes amounts.
- Default 6 for `tax.holiday_pay_month` is a common choice [U], not a rule.
- Whether `tax.finnmark_zone` should be checked against the table number [?].
- Run time of the golden test (about 1.06 million lines, three lookups each) [?]; the plan should
  use a binary search per series.
- 2027 values are a proposal [V] with budget-deal changes [L]; Trekktabell 2027 was published on
  2026-12-07 [V] (fact `tax.trekktabell.2027_available`); its text tables are a new task.

Tax-card gap:

- Where the tax card shows its interest, whether as one amount or as several, and which of them are
  deductible interest [U]. The user of the app enters the sum of what the card counts on. The function does
  not depend on it.
- The gap assumes that the whole difference in interest changes the tax. With little or no ordinary income
  left after the other deductions, the effect is smaller [L].
- The withheld amount follows the table or percentage of the card, which moves in steps, so it can differ
  somewhat from the yearly tax [L].
- After a change of the tax card during the year, the new card probably takes into account what was already
  withheld [L]. The gap compares whole years, so it follows only the interest that is entered.
- A gap for a proposal year is `unknown` [U: decision]. A new card can come before the file for its year is
  adopted; the gap then has to wait for that.

Projection:

- How the standard deduction, the personal allowance with the zone deduction, national insurance and bracket tax are applied [?] (facts
  `tax.yearly_tax.standard_deduction_rule`, `.ordinary_income_rule`, `.national_insurance_rule`, `.bracket_tax_rule`). The section states a reading of each;
  the function waits for the check.
- The official rounding of the yearly tax [?] (fact `tax.yearly_tax.rounding`). The section rounds each product to whole øre [U: decision].
- In which year interest is deducted, whether fees count, and how two borrowers divide it [?] (facts `tax.interest_deduction.timing`, `.loan_fees`,
  `.joint_loans`).
- What holiday pay is computed from, and how the days of holiday are taken out of the wages [?] (fact `tax.holiday_pay.base`). The user of the
  app enters both amounts, so the function does not depend on it.
- Withholding in the holiday-pay month under `month-pay-exempt` when the wages of that month are not an ordinary month's pay [U: derived].
- Whether the employee's own pension contribution is taken out of the pay before the withholding [?]. It is not covered, and it is in `notCovered`.
