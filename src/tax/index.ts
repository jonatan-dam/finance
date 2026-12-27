// Public API of src/tax (SPEC.md § Public API › Withholding, T003; › Tax-card gap, T100).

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
export { taxCardGap } from "./tax-card-gap.js";
