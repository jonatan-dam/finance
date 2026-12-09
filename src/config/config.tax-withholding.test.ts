// T003 change to src/config: tax.holiday_pay_month, tax.half_tax_month and tax.holiday_pay_rule
// (src/tax/SPEC.md § Acceptance criteria › Withholding (T003) › Config; src/config/SPEC.md §
// Validation rules and Config options).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import { loadConfig, parseConfig } from "./index.js";

/** The synthetic valid config (half_tax_month 12, holiday_pay_rule set, no holiday_pay_month), edited. */
function parseEdited(edit: (c: JsonObject) => void) {
  const c = validConfig();
  edit(c);
  return parseConfig(c, "synthetic-config.json");
}

const parseWith = (path: string, value: Json) => parseEdited((c) => setAt(c, path, value));

describe("Config: the synthetic valid config carries the T003 fields and loads", () => {
  it("fixtures/config/valid.json loads with ok: true", () => {
    expect(parseEdited(() => undefined).ok).toBe(true);
  });
});

describe("Config: tax.holiday_pay_month is optional and accepts integers 1–12", () => {
  it("absent → accepted, and the loaded value is 6", () => {
    const tax = valueOf(parseEdited((c) => deleteAt(c, "tax.holiday_pay_month"))).tax;
    expect(tax).toMatchObject({ holiday_pay_month: 6 });
  });

  for (let month = 1; month <= 12; month++) {
    it(`${String(month)} → accepted and returned unchanged`, () => {
      const half = month === 12 ? 11 : 12;
      const tax = valueOf(
        parseEdited((c) => {
          setAt(c, "tax.half_tax_month", half);
          setAt(c, "tax.holiday_pay_month", month);
        }),
      ).tax;
      expect(tax).toMatchObject({ holiday_pay_month: month, half_tax_month: half });
    });
  }

  const bad: [string, Json][] = [
    ["0", 0],
    ["13", 13],
    ["-1", -1],
    ["a fraction 6.5", 6.5],
    ['a string "6"', "6"],
    ["a month name", "June"],
    ["null", null],
    ["a boolean", true],
  ];
  for (const [what, value] of bad) {
    it(`${what} → invalid-schema at tax.holiday_pay_month`, () => {
      expectIssueAt(
        parseWith("tax.holiday_pay_month", value),
        "invalid-schema",
        "tax.holiday_pay_month",
      );
    });
  }
});

describe("Config: tax.half_tax_month is required and accepts 11 or 12", () => {
  for (const month of [11, 12]) {
    it(`${String(month)} → accepted`, () => {
      const tax = valueOf(parseWith("tax.half_tax_month", month)).tax;
      expect(tax).toMatchObject({ half_tax_month: month });
    });
  }

  it("absent → invalid-schema at tax.half_tax_month", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "tax.half_tax_month")),
      "invalid-schema",
      "tax.half_tax_month",
    );
  });

  const bad: [string, Json][] = [
    ["10", 10],
    ["1", 1],
    ["6", 6],
    ["13", 13],
    ["0", 0],
    ["11.5", 11.5],
    ['a string "12"', "12"],
    ["null", null],
  ];
  for (const [what, value] of bad) {
    it(`${what} → invalid-schema at tax.half_tax_month`, () => {
      expectIssueAt(parseWith("tax.half_tax_month", value), "invalid-schema", "tax.half_tax_month");
    });
  }
});

describe("Config: an explicit holiday_pay_month equal to half_tax_month is rejected", () => {
  for (const month of [11, 12]) {
    it(`holiday_pay_month ${String(month)} with half_tax_month ${String(month)} → invalid-schema at tax.holiday_pay_month`, () => {
      expectIssueAt(
        parseEdited((c) => {
          setAt(c, "tax.half_tax_month", month);
          setAt(c, "tax.holiday_pay_month", month);
        }),
        "invalid-schema",
        "tax.holiday_pay_month",
      );
    });
  }

  it("the default 6 never clashes: absent holiday_pay_month loads with half_tax_month 11 and 12", () => {
    for (const half of [11, 12]) {
      const result = parseEdited((c) => {
        deleteAt(c, "tax.holiday_pay_month");
        setAt(c, "tax.half_tax_month", half);
      });
      expect(result.ok, `half_tax_month ${String(half)}`).toBe(true);
    }
  });
});

describe('Config: tax.holiday_pay_rule is required: "holiday-pay-exempt" or "month-pay-exempt"', () => {
  for (const rule of ["holiday-pay-exempt", "month-pay-exempt"]) {
    it(`"${rule}" → accepted and returned unchanged`, () => {
      const tax = valueOf(parseWith("tax.holiday_pay_rule", rule)).tax;
      expect(tax).toMatchObject({ holiday_pay_rule: rule });
    });
  }

  it("absent → invalid-schema at tax.holiday_pay_rule", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "tax.holiday_pay_rule")),
      "invalid-schema",
      "tax.holiday_pay_rule",
    );
  });

  const bad: [string, Json][] = [
    ["another string", "exempt"],
    ["an empty string", ""],
    ["a different case", "Holiday-Pay-Exempt"],
    ["null", null],
    ["a number", 1],
  ];
  for (const [what, value] of bad) {
    it(`${what} → invalid-schema at tax.holiday_pay_rule`, () => {
      expectIssueAt(
        parseWith("tax.holiday_pay_rule", value),
        "invalid-schema",
        "tax.holiday_pay_rule",
      );
    });
  }
});

describe("Config: config/example.json carries the three fields and still loads", () => {
  it("has tax.holiday_pay_month, tax.half_tax_month and tax.holiday_pay_rule", () => {
    const example = readJson("config/example.json") as { tax: JsonObject };
    expect(Object.keys(example.tax)).toEqual(
      expect.arrayContaining(["holiday_pay_month", "half_tax_month", "holiday_pay_rule"]),
    );
  });

  it("loads with ok: true and the values from the file", () => {
    const example = readJson("config/example.json") as { tax: JsonObject };
    const tax = valueOf(loadConfig(repoPath("config/example.json"))).tax;
    expect(tax).toMatchObject({
      holiday_pay_month: example.tax.holiday_pay_month,
      half_tax_month: example.tax.half_tax_month,
      holiday_pay_rule: example.tax.holiday_pay_rule,
    });
  });
});
