// Card from the instance config (SPEC.md § Withholding › Rules › Card).

import type { TaxConfig } from "../config/index.js";
import type { Month, WithholdingCard } from "./types.js";

const FIRST_MONTH = 1;
const LAST_MONTH = 12;

/** Narrows a config month to Month; the config loader guarantees 1–12. */
export function toMonth(n: number): Month {
  if (!Number.isInteger(n) || n < FIRST_MONTH || n > LAST_MONTH)
    throw new RangeError("month must be an integer from 1 to 12");
  return n as Month;
}

/** Builds a card from the instance config's `tax` section. */
export function cardFromConfig(tax: TaxConfig): WithholdingCard {
  const choices = {
    holidayPayMonth: toMonth(tax.holiday_pay_month),
    halfTaxMonth: tax.half_tax_month,
    holidayPayRule: tax.holiday_pay_rule,
  };
  if (tax.withholding === "table") {
    // The config loader requires table_number for table withholding.
    if (tax.table_number === undefined)
      throw new TypeError("tax.table_number is required when withholding is table");
    return { method: "table", tableNumber: tax.table_number, ...choices };
  }
  // The config loader requires withholding_percent for percentage withholding.
  if (tax.withholding_percent === undefined)
    throw new TypeError("tax.withholding_percent is required when withholding is percent");
  return { method: "percent", percent: tax.withholding_percent, ...choices };
}
