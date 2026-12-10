// Public API of src/tax (SPEC.md § Public API › Withholding, T003).
// Only re-exports: the implementation lives in the internal files of this module.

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

export { cardFromConfig } from "./card.js";
export { monthWithholding, yearWithholding } from "./month.js";
export { periodWithholding } from "./period.js";
export { withholdingRules } from "./rules.js";
export { parseWithholdingTables } from "./tables.js";
