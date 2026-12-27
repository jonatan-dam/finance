// Public API of src/tax (SPEC.md § Public API › Withholding, T003; › Tax-card gap, T100).
/* eslint-disable @typescript-eslint/no-unused-vars -- interface stub; the implementation uses the arguments */
import type { TaxConfig } from "../config/index.js";
import type { FactsData } from "../facts/index.js";
import type { TaxCardGap } from "./types.js";

export type {
  HolidayPayRule,
  Month,
  MonthRule,
  MonthWithholding,
  PayPeriod,
  TableParseError,
  TaxCardGap,
  TaxCardGapUnknown,
  Withholding,
  WithholdingBasis,
  WithholdingCard,
  WithholdingError,
  WithholdingRules,
  WithholdingTables,
} from "./types.js";

export { cardFromConfig } from "./card.js";
export { monthWithholding, yearWithholding } from "./month.js";
export { periodWithholding } from "./period.js";
export { withholdingRules } from "./rules.js";
export { parseWithholdingTables } from "./tables.js";

/** The yearly tax on the difference between the expected interest and that of the tax card. Pure. `RangeError` for wrong input. */
export function taxCardGap(
  data: FactsData,
  tax: Pick<
    TaxConfig,
    "income_year" | "finnmark_zone" | "card_interest_ore" | "expected_interest_ore"
  >,
): TaxCardGap {
  throw new Error("not implemented");
}
