# Tax: specification

Status: draft, awaiting spec gate (T003: Withholding)

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Withholding (Skatteetaten's trekktabell logic; the published tables are fetched for tests, never committed), a yearly tax projection, and the tax-card interest gap alert (threshold from config).

## Public API (TypeScript signatures)

All exports go through `src/tax/index.ts`.

### Withholding

Table and percentage withholding for one pay period, one calendar month and a whole income year
(T003). Scope: wage tables only, all pay-period types in the published tables, income year 2026. The
rules come from `data/tax/<year>.json` and from facts by id. Nothing is read from files here: the
caller passes `FactsData` (from `src/facts` `loadData`).

```ts
import type { Money, MoneyResult, Rate } from "../core/index.js";
import type { FactsData } from "../facts/index.js";
import type { TaxConfig } from "../config/index.js";

/** Calendar month, 1 = January. */
export type Month = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

/** One pay-period type of the published tables; the final set is fixed by fact `tax.withholding.periods` [?]. */
export type PayPeriod = "month" | "14-days" | "week" | "4-days" | "3-days" | "2-days" | "1-day"; // [U] until that fact is verified

/** What the tax card says about withholding, plus the two month choices made by the payer. */
export type WithholdingCard =
  | {
      readonly method: "table";
      readonly tableNumber: string;
      readonly holidayPayMonth: Month;
      readonly halfTaxMonth: 11 | 12;
    }
  | {
      readonly method: "percent";
      readonly percent: Rate;
      readonly holidayPayMonth: Month;
      readonly halfTaxMonth: 11 | 12;
    };

/** The resolved rules for one income year; opaque outside this module. */
export type WithholdingRules = { readonly year: number; readonly __brand: "WithholdingRules" };

/** Which month rule produced a monthly amount; null for a plain period amount. */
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
  /** True when the income was above the table's highest line and the above-table rule applied. */
  readonly aboveTable: boolean;
  /** Every value read, sorted and unique: fact ids as-is, tax-year values as `data/tax/<year>.json#<path>`. */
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
  | { readonly kind: "unknown-table"; readonly tableNumber: string }
  | { readonly kind: "pension-table"; readonly tableNumber: string }
  | { readonly kind: "negative-amount"; readonly field: "gross" | "wages" | "holidayPay" }
  | { readonly kind: "holiday-pay-outside-month"; readonly month: Month };

/** Resolves the withholding rules for `year` from the loaded data; fails if the year is missing, a proposal, or a needed value is unknown. */
export function withholdingRules(data: FactsData, year: number): MoneyResult<WithholdingRules, WithholdingError>;

/** Builds a card from the instance config's `tax` section. */
export function cardFromConfig(tax: TaxConfig): WithholdingCard;

/** Withholding on `gross` for one pay period, without any month rule (the table line, or gross × percent). */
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

Rules behind the functions, each read from data or facts (no literal in code):

- Table amount for a period: computed from the published calculation method (fact
  `tax.withholding.calculation_method.2026` [?]) with the 2026 values of `data/tax/2026.json` [V],
  the table number's meaning (fact `tax.withholding.table_number_scheme.2026` [?]), the income bands
  (fact `tax.withholding.income_bands.2026` [?]), the number of withholding months (fact
  `tax.withholding.months` [V]) and rounding (fact `tax.withholding.rounding` [?]).
- Income above a table's highest line: fact `tax.withholding.above_table_rule.2026` [?].
- Percentage withholding: gross × card percent, rounded per `tax.withholding.rounding` [?]; month rules
  per `tax.withholding.percent_card_month_rules` [?].
- Holiday-pay month: fact `tax.withholding.holiday_pay_month_rule` [?]. Half-tax month: fact
  `tax.withholding.half_tax_month_rule` [?].
- When these facts are verified, the fact-checker records numeric parameters as separate facts with
  units (NOK, percent) and the plan phase lists their ids. The code reads them by id.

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

Rules
- [ ] `withholdingRules(loadData("data"), 2026)` returns `ok: true` once the withholding facts are
      verified.
- [ ] A year with no tax file returns `{ kind: "missing-year", year }`.
- [ ] A year whose tax file has `status: "proposal"` (e.g. synthetic data, or 2027 while it is a
      proposal) returns `{ kind: "proposal-year", year }`.
- [ ] A needed fact or tax-year value that is unknown (`?`) returns `{ kind: "unknown-value", source }`
      naming that fact id or `data/tax/<year>.json#<path>`; tested with synthetic `FactsData`.

Card
- [ ] `cardFromConfig` maps a `"table"` config to `{ method: "table", tableNumber, holidayPayMonth,
      halfTaxMonth }` and a `"percent"` config to `{ method: "percent", percent, ... }`.
- [ ] `holidayPayMonth` is 6 when `tax.holiday_pay_month` is absent from the config.

Period withholding (golden, from Skatteetaten's text-format tables)
- [ ] `tests/golden/sources.json` pins the 2026 text-format tables (name, url, sha256);
      `pnpm golden:fetch` downloads and verifies them into `.cache/golden/`.
- [ ] For every wage-table line of the 2026 file, across all period types,
      `periodWithholding(rules, tableCard, period, kroner(income))` returns `ok: true` with `amount`
      equal to the line's withholding (whole NOK × 100 øre). Tolerance zero.
- [ ] The golden test fails if it compares zero lines, if any `PayPeriod` has no line in the file, or
      if the file holds a period or table-type code the parser does not know.
- [ ] On mismatch the failure message gives the number of lines compared, the number of mismatches,
      and the first 20 mismatches (table, period, income, expected, actual).
- [ ] Pension-table lines are skipped and counted; the count is printed.
- [ ] When the file is missing and `CI` is not set, the golden test is skipped with a message that
      names the expected path and says to run `pnpm golden:fetch`. When `CI` is set, a missing file
      fails the test.
- [ ] No part of the fetched file is committed; `.cache/` stays ignored (existing `public:check`).

Period withholding (unit)
- [ ] `gross` 0 gives `amount` 0 for every period and a valid table.
- [ ] A negative `gross` returns `{ kind: "negative-amount", field: "gross" }`.
- [ ] A table number outside the 2026 scheme returns `{ kind: "unknown-table", tableNumber }`; a
      pension table number returns `{ kind: "pension-table", tableNumber }`.
- [ ] Income above a table's highest line follows `tax.withholding.above_table_rule.2026` and sets
      `basis.aboveTable` to true; below or at the top line it is false. Expected values in these tests
      are derived by hand from the verified fact and labelled with that fact's label.
- [ ] A percentage card returns `multiply(gross, percent, <rounding from fact>)` for every period.
- [ ] `basis.sources` is non-empty, sorted and unique, and every entry names a fact id present in the
      data or an existing `data/tax/<year>.json#<path>`.

Month and year withholding
- [ ] In a month that is neither the holiday-pay month nor the half-tax month,
      `monthWithholding` equals `periodWithholding(..., "month", wages)` and `monthRule` is `"ordinary"`.
- [ ] In the half-tax month the amount follows `tax.withholding.half_tax_month_rule` and `monthRule` is
      `"half-tax-month"`.
- [ ] In the holiday-pay month the amount follows `tax.withholding.holiday_pay_month_rule` and
      `monthRule` is `"holiday-pay-month"`.
- [ ] A percentage card follows `tax.withholding.percent_card_month_rules` in those two months.
- [ ] `holidayPay` above 0 in any other month returns `{ kind: "holiday-pay-outside-month", month }`;
      negative `wages` or `holidayPay` return `negative-amount` with that field.
- [ ] `yearWithholding` returns 12 entries, months 1 to 12 in order; entry m equals `monthWithholding`
      for month m (holiday pay only in the holiday-pay month), and `total` is their sum.
- [ ] A month outside 1–12 at runtime throws `RangeError`.

Config (src/config, T003 change)
- [ ] `tax.holiday_pay_month` accepts integers 1–12 and is optional; 0, 13, fractions and strings are
      rejected with `invalid-schema` at `tax.holiday_pay_month`.
- [ ] `tax.half_tax_month` is required and accepts 11 or 12; any other value or absence is rejected
      with `invalid-schema` at `tax.half_tax_month`.
- [ ] `config/example.json` carries both fields with synthetic values and still loads with `ok: true`.

## Invariants

- Every rate, threshold and allowance is read from `data/tax/<year>.json` or facts by id.
- Never copy Skatteetaten's trekktabell Java code (no licence file [V]); implement from published rules.
- The projection is a forecast and a check, never a source of budget money.
- Golden tests use synthetic or illustrative profiles only, never real income.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

Withholding (property tests):
- Every returned `amount` is a safe integer ≥ 0 (core `isMoney`).
- Table amounts are whole kroner (`amount % 100 === 0`) [L, pending `tax.withholding.rounding`].
- Monotone: for one table and period, a higher `gross` never gives a lower amount [L].
- `amount ≤ gross` for every wage table and period [L].
- Pure and deterministic: the same arguments give the same result; the arguments are not mutated.
- `yearWithholding(...).total` equals the sum of its 12 month amounts.
- In ordinary months `monthWithholding` equals the monthly `periodWithholding` for the same wages.

## Synthetic examples

Every example and fixture carries `"_synthetic": true`. Amounts in øre. Table values are not given
here: they follow from facts still marked [?], and expected table amounts come from the golden file.

| # | Call | Expected |
|---|---|---|
| 1 | percent card `"30"`, `periodWithholding(r, card, "month", 4_000_000)` | `ok`, amount `1_200_000`, basis `{ method: "percent", tableNumber: null, monthRule: null, aboveTable: false }` |
| 2 | table card, any valid table, `periodWithholding(r, card, "week", 0)` | `ok`, amount `0` |
| 3 | table card, `periodWithholding(r, card, "month", -100)` | `{ kind: "negative-amount", field: "gross" }` |
| 4 | table card with `tableNumber: "SYNTHETIC"` | `{ kind: "unknown-table", tableNumber: "SYNTHETIC" }` |
| 5 | `withholdingRules(syntheticData, 2026)` where `personal_allowance` is `?` | `{ kind: "unknown-value", source: "data/tax/2026.json#personal_allowance" }` |
| 6 | `withholdingRules(data, 1999)` | `{ kind: "missing-year", year: 1999 }` |
| 7 | card `holidayPayMonth: 6, halfTaxMonth: 12`, `monthWithholding(r, card, { month: 3, wages: 5_000_000, holidayPay: 0 })` | equals `periodWithholding(r, card, "month", 5_000_000)`, `monthRule: "ordinary"` |
| 8 | same card, `{ month: 4, wages: 5_000_000, holidayPay: 100_000 }` | `{ kind: "holiday-pay-outside-month", month: 4 }` |
| 9 | same card, `yearWithholding(r, card, { monthlyWages: 5_000_000, holidayPay: 5_500_000 })` | 12 entries; month 6 has `monthRule: "holiday-pay-month"`, month 12 `"half-tax-month"`, the rest `"ordinary"`; `total` = sum |
| 10 | config `tax` without `holiday_pay_month` | `cardFromConfig(...).holidayPayMonth === 6` |

Example 1 needs no rounding (4 000 000 × 30 % is exact). Examples for the half-tax, holiday-pay and
above-table amounts are added by the tests phase from the verified facts, with their labels.

## Config options

New in T003 (`src/config` schema, `src/config/SPEC.md`, `config/example.json`):

| Option | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `tax.holiday_pay_month` | integer 1–12 | `6` | Month in which the payer pays holiday pay; the holiday-pay-month rule applies to it | `6` |
| `tax.half_tax_month` | `11` \| `12` | required | Month in which the payer takes half withholding (the payer chooses) | `12` |

Used from existing options: `tax.withholding`, `tax.table_number`, `tax.withholding_percent`,
`tax.income_year`. Owner values live in the private instance config.

## Out of scope

- Pension tables (typed error `pension-table`); wages only.
- Computing holiday pay from `tax.holiday_pay_rate` or last year's pay (the projection task).
- Withholding on holiday pay beyond the rule in the fact (e.g. a sixth holiday week), on benefits in
  kind, or on one-off payments outside the pay period.
- Checking `tax.finnmark_zone` against the table number (open question).
- Income years other than 2026; 2027 once its tables and rules are published (a new task).
- The yearly tax projection and the tax-card gap alert (their own sections, later tasks).
- Reading files: the golden test and `pnpm golden:fetch` do the I/O, not `src/tax`.

## Open questions

- Reuse terms of the text-format withholding tables [?] (fact `tax.text_tables.reuse_terms`); hence
  fetch with checksum, never commit.
- Download URL and file layout of the 2026 text tables [?] (facts `tax.text_tables.2026.url`,
  `tax.withholding.text_table_format`). The SHA-256 is pinned by the tests phase after a first download.
- Period types and their codes [?] (`tax.withholding.periods`); `PayPeriod` is [U] until verified.
- Table-number scheme for 2026, including the regional variant and pension tables [?]
  (`tax.withholding.table_number_scheme.2026`).
- Published calculation method, income bands and rounding per step [?]
  (`tax.withholding.calculation_method.2026`, `tax.withholding.income_bands.2026`,
  `tax.withholding.rounding`).
- Rule above the highest table line [?] (`tax.withholding.above_table_rule.2026`).
- Holiday-pay-month and half-tax-month rules, and month rules for percentage cards [?]
  (`tax.withholding.holiday_pay_month_rule`, `tax.withholding.half_tax_month_rule`,
  `tax.withholding.percent_card_month_rules`).
- Default 6 for `tax.holiday_pay_month` is a common choice [U], not a rule.
- Whether `tax.finnmark_zone` should be checked against the table number [?].
- Run time of the golden test over every line of the file [?]; the plan may cache per table and period.
- 2027 values are a proposal [V] with budget-deal changes [L]; trekktabell 2027 not yet published [V].
