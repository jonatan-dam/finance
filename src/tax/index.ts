// Public API of src/tax (SPEC.md § Public API › Withholding, T003).
// Interface stubs from the tests phase: every function throws until the implement phase.
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stubs; remove with the implementation */

import type { Money, MoneyResult } from "../core/index.js";
import type { FactsData } from "../facts/index.js";
import type { TaxConfig } from "../config/index.js";
import type {
  Month,
  MonthWithholding,
  PayPeriod,
  TableParseError,
  Withholding,
  WithholdingCard,
  WithholdingError,
  WithholdingRules,
  WithholdingTables,
} from "./types.js";

export type {
  HolidayPayRule,
  Month,
  MonthRule,
  MonthWithholding,
  PayPeriod,
  TableParseError,
  Withholding,
  WithholdingBasis,
  WithholdingCard,
  WithholdingError,
  WithholdingRules,
  WithholdingTables,
} from "./types.js";

/** Parses the text-format wage tables of one income year; `options.tables` keeps only the listed table numbers (all lines are still validated). */
export function parseWithholdingTables(
  text: string,
  year: number,
  options?: { readonly tables?: readonly string[] },
): MoneyResult<WithholdingTables, TableParseError> {
  throw new Error("not implemented");
}

/** Resolves the withholding rules for `year`; `tables` may be null (percentage cards need none). */
export function withholdingRules(
  data: FactsData,
  year: number,
  tables: WithholdingTables | null,
): MoneyResult<WithholdingRules, WithholdingError> {
  throw new Error("not implemented");
}

/** Builds a card from the instance config's `tax` section. */
export function cardFromConfig(tax: TaxConfig): WithholdingCard {
  throw new Error("not implemented");
}

/** Withholding on `gross` for one pay period, without any month rule (table lookup, or gross × percent). */
export function periodWithholding(
  rules: WithholdingRules,
  card: WithholdingCard,
  period: PayPeriod,
  gross: Money,
): MoneyResult<Withholding, WithholdingError> {
  throw new Error("not implemented");
}

/** Withholding for one calendar month of monthly pay, applying the holiday-pay-month and half-tax-month rules. */
export function monthWithholding(
  rules: WithholdingRules,
  card: WithholdingCard,
  input: { readonly month: Month; readonly wages: Money; readonly holidayPay: Money },
): MoneyResult<MonthWithholding, WithholdingError> {
  throw new Error("not implemented");
}

/** Twelve months of withholding for the same monthly wages, with holiday pay in the card's holiday-pay month, and the total. */
export function yearWithholding(
  rules: WithholdingRules,
  card: WithholdingCard,
  input: { readonly monthlyWages: Money; readonly holidayPay: Money },
): MoneyResult<
  { readonly months: readonly MonthWithholding[]; readonly total: Money },
  WithholdingError
> {
  throw new Error("not implemented");
}
