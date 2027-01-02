// T003 withholding: the card from the instance config's tax section (src/tax/SPEC.md § Acceptance
// criteria › Withholding (T003) › Card; § Rules › Card; synthetic example 24).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { rate } from "../../tests/helpers/tax.js";
import { parseConfig, type TaxConfig } from "../config/index.js";
import { cardFromConfig, type HolidayPayRule } from "./index.js";

/** The T003 fields of the tax section (src/config/SPEC.md § TaxConfig). */
type T003TaxFields = {
  readonly holiday_pay_month: number;
  readonly half_tax_month: 11 | 12;
  readonly holiday_pay_rule: HolidayPayRule;
};

/** A synthetic tax section with table withholding. */
function tableTax(over: Partial<T003TaxFields> = {}): TaxConfig & T003TaxFields {
  return {
    income_year: 2026,
    withholding: "table",
    table_number: "1234",
    finnmark_zone: false,
    holiday_pay_rate: rate("10"),
    expected_interest_ore: null,
    card_interest_ore: null,
    holiday_pay_month: 7,
    half_tax_month: 11,
    holiday_pay_rule: "month-pay-exempt",
    projection: null,
    ...over,
  };
}

/** A synthetic tax section with percentage withholding. */
function percentTax(over: Partial<T003TaxFields> = {}): TaxConfig & T003TaxFields {
  return {
    income_year: 2026,
    withholding: "percent",
    withholding_percent: rate("30"),
    finnmark_zone: false,
    holiday_pay_rate: rate("10"),
    expected_interest_ore: null,
    card_interest_ore: null,
    holiday_pay_month: 5,
    half_tax_month: 12,
    holiday_pay_rule: "holiday-pay-exempt",
    projection: null,
    ...over,
  };
}

describe("Card: cardFromConfig maps the tax section", () => {
  it('a "table" config → { method: "table", tableNumber, holidayPayMonth, halfTaxMonth, holidayPayRule }', () => {
    expect(cardFromConfig(tableTax())).toEqual({
      method: "table",
      tableNumber: "1234",
      holidayPayMonth: 7,
      halfTaxMonth: 11,
      holidayPayRule: "month-pay-exempt",
    });
  });

  it('a "percent" config → { method: "percent", percent, holidayPayMonth, halfTaxMonth, holidayPayRule }', () => {
    expect(cardFromConfig(percentTax())).toEqual({
      method: "percent",
      percent: rate("30"),
      holidayPayMonth: 5,
      halfTaxMonth: 12,
      holidayPayRule: "holiday-pay-exempt",
    });
  });

  it("each month choice and rule is passed through unchanged", () => {
    for (const holiday_pay_month of [1, 6, 10, 12]) {
      const half_tax_month = holiday_pay_month === 12 ? 11 : 12;
      for (const holiday_pay_rule of ["holiday-pay-exempt", "month-pay-exempt"] as const) {
        const card = cardFromConfig(
          tableTax({ holiday_pay_month, half_tax_month, holiday_pay_rule }),
        );
        expect(card).toMatchObject({
          holidayPayMonth: holiday_pay_month,
          halfTaxMonth: half_tax_month,
          holidayPayRule: holiday_pay_rule,
        });
      }
    }
  });
});

describe("Card: holidayPayMonth is 6 when tax.holiday_pay_month is absent from the config", () => {
  /** The synthetic valid config with the given tax edits, through the config loader. */
  function loadedTax(edit: (c: ReturnType<typeof validConfig>) => void): TaxConfig {
    const c = validConfig();
    setAt(c, "tax.half_tax_month", 12);
    setAt(c, "tax.holiday_pay_rule", "holiday-pay-exempt");
    edit(c);
    return valueOf(parseConfig(c, "synthetic-config.json")).tax;
  }

  it("SPEC example 24: config tax without holiday_pay_month → cardFromConfig(...).holidayPayMonth === 6", () => {
    const tax = loadedTax((c) => {
      deleteAt(c, "tax.holiday_pay_month");
    });
    expect(cardFromConfig(tax).holidayPayMonth).toBe(6);
  });

  it("an explicit holiday_pay_month from the loader is used", () => {
    const tax = loadedTax((c) => setAt(c, "tax.holiday_pay_month", 8));
    expect(cardFromConfig(tax).holidayPayMonth).toBe(8);
  });

  it("a percent config through the loader gives a percent card", () => {
    const tax = loadedTax((c) => {
      setAt(c, "tax.withholding", "percent");
      deleteAt(c, "tax.table_number");
      setAt(c, "tax.withholding_percent", "33");
    });
    expect(cardFromConfig(tax)).toEqual({
      method: "percent",
      percent: rate("33"),
      holidayPayMonth: 6,
      halfTaxMonth: 12,
      holidayPayRule: "holiday-pay-exempt",
    });
  });
});
