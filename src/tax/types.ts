// Public types of src/tax (SPEC.md § Public API › Withholding, T003; › Tax-card gap, T100).

import type { Money, Rate } from "../core/index.js";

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
  | {
      readonly kind: "no-period-in-table";
      readonly tableNumber: string;
      readonly period: PayPeriod;
    }
  | {
      readonly kind: "above-table";
      readonly tableNumber: string;
      readonly period: PayPeriod;
      readonly highestBasis: Money;
    }
  | { readonly kind: "negative-amount"; readonly field: "gross" | "wages" | "holidayPay" }
  | { readonly kind: "holiday-pay-outside-month"; readonly month: Month };

// ---- Tax-card gap (SPEC.md § Public API › Tax-card gap, T100) ----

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
