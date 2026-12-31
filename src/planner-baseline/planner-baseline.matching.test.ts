// T170 planner baseline: how a rule compares with a record (src/planner-baseline/SPEC.md § How a rule compares, and
// § How a matcher compares of src/loans/SPEC.md, which it names; acceptance criterion PB3). Every value is synthetic;
// the account numbers have wrong check digits.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A1,
  A2,
  baselineOf,
  categoryRule,
  costRule,
  incomeRule,
  rec,
  type RecordOver,
  storedOf,
} from "../../tests/helpers/stored-baseline.js";
import type { RecordMatcherConfig } from "../config/index.js";

type Match = RecordMatcherConfig | readonly RecordMatcherConfig[];

const DAY = "2026-03-10";
const DIRECTIONS = [
  ["money out", -500],
  ["money in", 500],
] as const;

/** True when a category rule with `match` takes the one record. A category takes money out and money in. */
function fits(match: Match, amount: number, over: RecordOver): boolean {
  const result = baselineOf({ categories: [categoryRule("cat-x", match)] }, [
    rec(DAY, amount, over),
  ]);
  return storedOf(result, "categories", "cat-x").records === 1;
}

/** `fits` for money out and for money in; the two must agree. */
function fitsBoth(match: Match, over: RecordOver): boolean {
  const [out, into] = DIRECTIONS.map(([, amount]) => fits(match, amount, over));
  expect(into, "money in compares as money out").toBe(out);
  return out === true;
}

/** Characters outside ASCII are escaped in a test name. */
const show = (text: string): string =>
  JSON.stringify(text).replace(
    /[^ -~]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

describe("PB3 which field of the record a matcher reads", () => {
  /** The creditor and the debtor of one record, each with its own account and name. */
  const fields = {
    creditor_account: "SYNTHETIC-CREDITOR",
    creditor_name: "EXAMPLE CREDITOR",
    debtor_account: "SYNTHETIC-DEBTOR",
    debtor_name: "EXAMPLE DEBTOR",
  };

  it("party_account is the creditor's account for money out and the debtor's for money in", () => {
    expect(fits({ party_account: "SYNTHETIC-CREDITOR" }, -500, { fields })).toBe(true);
    expect(fits({ party_account: "SYNTHETIC-CREDITOR" }, 500, { fields })).toBe(false);
    expect(fits({ party_account: "SYNTHETIC-DEBTOR" }, -500, { fields })).toBe(false);
    expect(fits({ party_account: "SYNTHETIC-DEBTOR" }, 500, { fields })).toBe(true);
  });

  it("party_name_contains is the creditor's name for money out and the debtor's for money in", () => {
    expect(fits({ party_name_contains: "CREDITOR" }, -500, { fields })).toBe(true);
    expect(fits({ party_name_contains: "CREDITOR" }, 500, { fields })).toBe(false);
    expect(fits({ party_name_contains: "DEBTOR" }, -500, { fields })).toBe(false);
    expect(fits({ party_name_contains: "DEBTOR" }, 500, { fields })).toBe(true);
  });

  it("description_contains reads the description only, never the name", () => {
    const over = { name: "EXAMPLE SHOP", description: "SYNTHETIC CARD" };
    expect(fitsBoth({ description_contains: "SYNTHETIC CARD" }, over)).toBe(true);
    expect(fitsBoth({ description_contains: "EXAMPLE SHOP" }, over)).toBe(false);
  });

  it("account is the record's account, equal and not only a part of it", () => {
    const match = { account: A1, description_contains: "CARD" };
    expect(fitsBoth(match, { accountId: A1, description: "CARD" })).toBe(true);
    expect(fitsBoth(match, { accountId: A2, description: "CARD" })).toBe(false);
    expect(fits({ ...match, account: "acc-00" }, -500, { description: "CARD" })).toBe(false);
  });
});

describe("PB3 party_account: equal without white space, '.', '-' and case, and with a Norwegian IBAN as its last 11 digits", () => {
  it.each<[rule: string, value: string, fits: boolean]>([
    ["SYNTHETIC-1", "SYNTHETIC-1", true],
    ["SYNTHETIC-1", "synthetic 1", true],
    ["syn.the-tic 1", "SYNTHETIC1", true],
    ["SYNTHETIC-1", "SYNTHETIC-12", false],
    ["SYNTHETIC-12", "SYNTHETIC-1", false],
    ["SYNTHETIC-1", "SYNTHETIC/1", false],
    ["0000.00.00001", "00000000001", true],
    ["0000.00.00001", "NO0000000000001", true],
    ["no00 0000 0000 001", "0000.00.00001", true],
    ["0000.00.00001", "0000.00.00002", false],
    ["0000.00.00001", "NO0000000000002", false],
    // Not `NO` and 13 digits: 12 digits, 14 digits, and another country.
    ["0000.00.00001", "NO000000000001", false],
    ["0000.00.00001", "NO00000000000001", false],
    ["0000.00.00001", "SE0000000000001", false],
  ])("rule %s, record %s: %s", (rule, value, expected) => {
    expect(fitsBoth({ party_account: rule }, { account: value })).toBe(expected);
  });
});

describe("PB3 party_name_contains and description_contains: NFC, lower case and single spaces, anywhere in the text", () => {
  const CASES: readonly [rule: string, text: string, fits: boolean][] = [
    ["EXAMPLE GROCER", "EXAMPLE GROCER", true],
    ["grocer", "EXAMPLE GROCER 12", true],
    ["Example Grocer", "THE EXAMPLE GROCERY", true],
    ["  EXAMPLE \t GROCER ", "EXAMPLE GROCER", true],
    ["EXAMPLE GROCER", "\n EXAMPLE   GROCER", true],
    ["EXAMPLE GROCER", "EXAMPLEGROCER", false],
    ["EXAMPLE GROCER", "EXAMPLE GROCE", false],
    ["EXAMPLE GROCER", "GROCER EXAMPLE", false],
    // One character and a letter with a combining ring are the same text.
    ["bl\u00e5", "EXAMPLE BLA\u030a SHOP", true],
    ["BLA\u030a", "example bl\u00e5 shop", true],
    ["bla", "EXAMPLE BL\u00c5", false],
  ];
  const named = CASES.map(
    ([rule, text, expected]) => [show(rule), show(text), rule, text, expected] as const,
  );

  it.each(named)("rule %s, name %s", (_rule, _text, rule, text, expected) => {
    expect(fitsBoth({ party_name_contains: rule }, { name: text })).toBe(expected);
  });

  it.each(named)("rule %s, description %s", (_rule, _text, rule, text, expected) => {
    expect(fitsBoth({ description_contains: rule }, { description: text })).toBe(expected);
  });
});

describe("PB3 white space is what \\s matches", () => {
  const code = (c: string) => `U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
  const characters = (text: string) => Array.from(text, (c) => [code(c), c] as const);
  const SPACES = characters(
    "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a" +
      "\u2028\u2029\u202f\u205f\u3000\ufeff",
  );
  const OTHERS = characters("\u0085\u180e\u200b\u2060");

  it.each(SPACES)("%s is white space in the rule and in the record", (_code, c) => {
    const spaced = `${c}EXAMPLE${c}${c}SHOP${c}`;
    for (const [rule, text] of [
      ["EXAMPLE SHOP", spaced],
      [spaced, "EXAMPLE SHOP"],
    ] as const) {
      expect(fits({ party_name_contains: rule }, -500, { name: text })).toBe(true);
      expect(fits({ description_contains: rule }, -500, { description: text })).toBe(true);
      expect(fits({ party_account: rule }, -500, { account: text })).toBe(true);
    }
  });

  it.each(OTHERS)("%s is not white space", (_code, c) => {
    const text = `EXAMPLE${c}SHOP`;
    expect(fits({ party_name_contains: "EXAMPLE SHOP" }, -500, { name: text })).toBe(false);
    expect(fits({ description_contains: "EXAMPLE SHOP" }, -500, { description: text })).toBe(false);
    expect(fits({ party_account: "EXAMPLESHOP" }, -500, { account: text })).toBe(false);
  });
});

describe("PB3 a field without a value", () => {
  /** The value under both names that a direction can read. */
  const both = (part: "account" | "name", value: string | null) => ({
    [`creditor_${part}`]: value,
    [`debtor_${part}`]: value,
  });
  /** A record without the field, for every way in which it can have no value. */
  const without = (part: "account" | "name", empty: string, inherited: string) => [
    ["null", both(part, null)] as const,
    ["empty", both(part, "")] as const,
    ["empty after the rewriting", both(part, empty)] as const,
    ["no such key", {}] as const,
    [
      "a key that is not its own",
      Object.create(both(part, inherited)) as Record<string, string | null>,
    ] as const,
  ];

  it.each(without("account", " .-\u00a0", "SYNTHETIC-1"))(
    "party_account does not fit: %s",
    (_case, fields) => {
      const over = { fields, description: "SYNTHETIC-1" };
      expect(fitsBoth({ party_account: "SYNTHETIC-1" }, over)).toBe(false);
    },
  );

  it.each(without("name", " \t\u00a0", "EXAMPLE SHOP"))(
    "party_name_contains uses the description: %s",
    (_case, fields) => {
      const match = { party_name_contains: "EXAMPLE SHOP" };
      expect(fitsBoth(match, { fields, description: "CARD Example  Shop 1" })).toBe(true);
      expect(fitsBoth(match, { fields, description: "CARD 1" })).toBe(false);
    },
  );

  it("a name with a value is used alone: a description that holds the text does not fit", () => {
    const over = { name: "EXAMPLE CAFE", description: "EXAMPLE SHOP" };
    expect(fitsBoth({ party_name_contains: "EXAMPLE SHOP" }, over)).toBe(false);
  });

  it("an empty description does not fit", () => {
    expect(fitsBoth({ description_contains: "EXAMPLE" }, { description: "" })).toBe(false);
    expect(fitsBoth({ party_name_contains: "EXAMPLE" }, { description: "" })).toBe(false);
  });
});

describe("PB3 all fields of a matcher must fit, and one matcher of a rule is enough", () => {
  const ALL = {
    account: A1,
    party_account: "SYNTHETIC-1",
    party_name_contains: "EXAMPLE SHOP",
    description_contains: "CARD",
  };
  const RECORD = {
    accountId: A1,
    account: "SYNTHETIC-1",
    name: "EXAMPLE SHOP",
    description: "CARD 1",
  };

  it("a matcher with all four fields fits a record that has them all", () => {
    expect(fitsBoth(ALL, RECORD)).toBe(true);
  });

  it.each<[string, RecordOver]>([
    ["account", { accountId: A2 }],
    ["party_account", { account: "SYNTHETIC-2" }],
    ["party_name_contains", { name: "EXAMPLE CAFE" }],
    ["description_contains", { description: "CASH 1" }],
  ])("it does not fit when only %s differs", (_field, over) => {
    expect(fitsBoth(ALL, { ...RECORD, ...over })).toBe(false);
  });

  it("a rule fits by its first or by its last matcher, and not when parts of two matchers fit", () => {
    const match = [
      { party_name_contains: "EXAMPLE SHOP", description_contains: "CARD" },
      { party_name_contains: "EXAMPLE CAFE", description_contains: "CASH" },
    ];
    expect(fitsBoth(match, { name: "EXAMPLE SHOP", description: "CARD" })).toBe(true);
    expect(fitsBoth(match, { name: "EXAMPLE CAFE", description: "CASH" })).toBe(true);
    expect(fitsBoth(match, { name: "EXAMPLE SHOP", description: "CASH" })).toBe(false);
  });

  it("an income and a fixed cost compare in the same way as a category", () => {
    const match = [{ party_account: "0000.00.00001" }, { party_name_contains: "example  shop" }];
    const config = {
      incomes: [incomeRule("inc-x", match)],
      fixedCosts: [costRule("fc-x", match)],
    };
    const others = [{ account: "NO0000000000001" }, { name: "THE EXAMPLE SHOP" }];
    const result = baselineOf(config, [
      ...others.flatMap((over) => [rec(DAY, 500, over), rec(DAY, -300, over)]),
      rec(DAY, 700, { account: "SYNTHETIC-1", name: "EXAMPLE CAFE" }),
      rec(DAY, -900, { account: "SYNTHETIC-1", name: "EXAMPLE CAFE" }),
    ]);
    expect(storedOf(result, "incomes", "inc-x")).toMatchObject({
      totals: [0, 1000, 0],
      records: 2,
    });
    expect(storedOf(result, "fixedCosts", "fc-x")).toMatchObject({
      totals: [0, 600, 0],
      records: 2,
    });
  });
});
