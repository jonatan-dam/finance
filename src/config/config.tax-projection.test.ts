// T207 config: the amounts for the tax projection and the own share of loan interest (src/config/SPEC.md §
// Acceptance criteria › Tax projection, TJ2–TJ10; TJ1 is about four approved files, TJ11 is in
// config.tax-projection-types.test.ts and TJ12 in config.tax-projection.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json: its `tax` has no `projection`, and neither of its two
// loans has `own_interest_percent`. Every value is synthetic.
//
// A rejection test first checks that the same fields load with valid values. Without that control, a
// schema that does not know the keys at all would also give one issue at some of the expected paths.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  getAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { unwrap } from "../../tests/helpers/money.js";
import { parsePercent, rateEquals } from "../core/index.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const PROJECTION = "tax.projection";
const SHARE = "own_interest_percent";
const FIRST = `loans[0].${SHARE}`;
const SECOND = `loans[1].${SHARE}`;

/** `J` of the criteria. */
const J = {
  as_of: "2030-01-15",
  monthly_wages_ore: 4000000,
  holiday_month_wages_ore: 1000000,
  holiday_pay_base_ore: 48000000,
} as const satisfies JsonObject;
const AMOUNTS = ["monthly_wages_ore", "holiday_month_wages_ore", "holiday_pay_base_ore"] as const;
const FIELDS = ["as_of", ...AMOUNTS] as const;

/** `J` without the key `field`. */
const jWithout = (field: string): JsonObject =>
  Object.fromEntries(Object.entries(J).filter(([key]) => key !== field));

/** Parses the fixture with each [path, value] set. */
function parseWith(
  ...edits: (readonly [path: string, value: Json])[]
): ConfigResult<InstanceConfig> {
  const c = validConfig();
  for (const [path, value] of edits) setAt(c, path, structuredClone(value));
  return parseConfig(c, FILE);
}

/** The returned share of a loan is `parsePercent(expected)`, or null. */
function expectShare(config: InstanceConfig, index: 0 | 1, expected: string | null): void {
  const share = config.loans[index]?.own_interest_percent;
  if (expected === null) {
    expect(share).toBeNull();
    return;
  }
  if (share === null || share === undefined)
    throw new Error(`expected a share on loans[${String(index)}], got ${String(share)}`);
  expect(rateEquals(share, unwrap(parsePercent(expected)))).toBe(true);
}

/** `config` with the returned projection replaced by null. */
const withNullProjection = (config: InstanceConfig): InstanceConfig => ({
  ...config,
  tax: { ...config.tax, projection: null },
});

/** `config` with the returned share of one loan replaced by null. */
const withNullShare = (config: InstanceConfig, index: number): InstanceConfig => ({
  ...config,
  loans: config.loans.map((loan, i) =>
    i === index ? { ...loan, own_interest_percent: null } : loan,
  ),
});

/** "Exactly" these issues: one at each path and no others, all `invalid-schema`. */
function expectExactlyAt(result: ConfigResult<InstanceConfig>, ...paths: string[]): void {
  const found = issuesOf(result).map(({ kind, path }) => `${kind} ${path}`);
  expect(found.sort()).toEqual(paths.map((path) => `invalid-schema ${path}`).sort());
}

/** The control of the rejection tests: `J` and a share on both loans load. */
function expectValidValuesLoad(): void {
  const config = valueOf(parseWith([PROJECTION, J], [FIRST, "50"], [SECOND, "50"]));
  expect(config.tax.projection).toStrictEqual(J);
  expectShare(config, 0, "50");
  expectShare(config, 1, "50");
}

/** JSON text of a value; JSON.stringify alone would write -0 as 0. */
const label = (value: Json) => (Object.is(value, -0) ? "-0" : JSON.stringify(value));

describe("TJ2: config/example.json carries the fields and loads with them", () => {
  it('in the example, tax.projection is J with as_of "2026-01-15", loans[1] has the share "50" and loans[0] has none', () => {
    const raw = readJson("config/example.json") as JsonObject;
    expect(raw._synthetic).toBe(true);
    expect(getAt(raw, "tax")).toHaveProperty("projection");
    expect(getAt(raw, PROJECTION)).toStrictEqual({ ...J, as_of: "2026-01-15" });
    expect(getAt(raw, "loans[1]")).toHaveProperty(SHARE, "50");
    expect(getAt(raw, "loans[0]")).not.toHaveProperty(SHARE);
  });

  it('the example loads with its own projection, parsePercent("50") for loans[1] and null for loans[0]', () => {
    const config = valueOf(loadConfig(repoPath("config/example.json")));
    expect(config.tax.projection).toStrictEqual({ ...J, as_of: "2026-01-15" });
    expectShare(config, 0, null);
    expectShare(config, 1, "50");
  });
});

describe("TJ3: absent and null give null", () => {
  it("the fixture has none of the three fields; the returned tax and loans have the keys with the value null", () => {
    const input = validConfig();
    expect(getAt(input, "tax")).not.toHaveProperty("projection");
    expect(getAt(input, "loans[0]")).not.toHaveProperty(SHARE);
    expect(getAt(input, "loans[1]")).not.toHaveProperty(SHARE);
    const { loans, tax } = valueOf(parseConfig(input, FILE));
    expect("projection" in tax).toBe(true);
    expect(tax.projection).toBeNull();
    expect(loans).toHaveLength(2);
    for (const loan of loans) {
      expect(SHARE in loan).toBe(true);
      expect(loan.own_interest_percent).toBeNull();
    }
  });

  it("with null in the input for all three, the whole returned config deep-equals the one without them", () => {
    const withNulls = valueOf(parseWith([PROJECTION, null], [FIRST, null], [SECOND, null]));
    expect(withNulls).toStrictEqual(valueOf(parseWith()));
  });
});

describe("TJ4: a present field is returned and changes nothing else", () => {
  it("with J, the returned projection deep-equals J, and the rest is the same as without it", () => {
    const config = valueOf(parseWith([PROJECTION, J]));
    expect(config.tax.projection).toStrictEqual(J);
    expect(withNullProjection(config)).toStrictEqual(valueOf(parseWith()));
  });

  for (const index of [0, 1] as const) {
    it(`with "50" on loans[${String(index)}] only, that loan returns parsePercent("50"), and the rest is the same as without it`, () => {
      const config = valueOf(parseWith([`loans[${String(index)}].${SHARE}`, "50"]));
      expectShare(config, index, "50");
      expect(withNullShare(config, index)).toStrictEqual(valueOf(parseWith()));
    });
  }
});

describe("TJ5: as_of is a valid calendar date YYYY-MM-DD", () => {
  const AS_OF = `${PROJECTION}.as_of`;

  for (const value of ["2030-01-15", "2028-02-29", "1999-12-31", "2101-01-01"]) {
    it(`accepts ${label(value)} and returns it unchanged`, () => {
      const config = valueOf(parseWith([PROJECTION, { ...J, as_of: value }]));
      expect(config.tax.projection).toStrictEqual({ ...J, as_of: value });
    });
  }

  for (const value of [
    "2030-02-29",
    "2030-13-01",
    "2030-1-15",
    "15.01.2030",
    "2030-01-15T00:00:00Z",
    " 2030-01-15",
    "2030-01-15\n",
    "",
    20300115,
    null,
    true,
    [],
    {},
  ] satisfies Json[]) {
    it(`rejects ${label(value)} at ${AS_OF}`, () => {
      expectValidValuesLoad();
      expectExactlyAt(parseWith([PROJECTION, { ...J, as_of: value }]), AS_OF);
    });
  }
});

describe("TJ6: each amount is null or a safe integer in øre that is not negative", () => {
  for (const field of AMOUNTS) {
    for (const value of [null, 0, 1, 4000000, 9007199254740991]) {
      it(`${field} accepts ${label(value)} and returns it unchanged`, () => {
        const config = valueOf(parseWith([PROJECTION, { ...J, [field]: value }]));
        expect(config.tax.projection).toStrictEqual({ ...J, [field]: value });
      });
    }

    for (const value of [
      -1,
      -0,
      0.5,
      2500.5,
      9007199254740992,
      "4000000",
      "",
      true,
      false,
      [],
      [4000000],
      {},
    ] satisfies Json[]) {
      it(`${field} rejects ${label(value)} at ${PROJECTION}.${field}`, () => {
        expectValidValuesLoad();
        expectExactlyAt(
          parseWith([PROJECTION, { ...J, [field]: value }]),
          `${PROJECTION}.${field}`,
        );
      });
    }
  }
});

describe("TJ7: own_interest_percent is a decimal string in percent from 0 to 100", () => {
  for (const index of [0, 1] as const) {
    for (const value of ["0", "0.01", "33.33", "50", "99.99", "100", "100.00"]) {
      it(`accepts ${label(value)} on loans[${String(index)}] and returns parsePercent of it`, () => {
        const config = valueOf(parseWith([`loans[${String(index)}].${SHARE}`, value]));
        expectShare(config, index, value);
      });
    }
  }

  for (const value of [
    "100.01",
    "150",
    "-1",
    "-0",
    "+50",
    "1e1",
    "50%",
    "50,5",
    " 50",
    ".5",
    "50.",
    "",
    "abc",
    `0.${"1".repeat(19)}`,
    50,
    0.5,
    true,
    false,
    [],
    ["50"],
    {},
  ] satisfies Json[]) {
    it(`rejects ${label(value)} at ${FIRST}`, () => {
      expectValidValuesLoad();
      expectExactlyAt(parseWith([FIRST, value]), FIRST);
    });
  }

  it(`rejects "100.01" on loans[1] at ${SECOND}`, () => {
    expectValidValuesLoad();
    expectExactlyAt(parseWith([SECOND, "100.01"]), SECOND);
  });
});

describe("TJ8: keys and kind of the object", () => {
  for (const field of FIELDS) {
    it(`J without ${field} is rejected at ${PROJECTION}.${field}`, () => {
      expectValidValuesLoad();
      expectExactlyAt(parseWith([PROJECTION, jWithout(field)]), `${PROJECTION}.${field}`);
    });
  }

  it("{} gives exactly four issues, one at each field", () => {
    expectValidValuesLoad();
    expectExactlyAt(
      parseWith([PROJECTION, {}]),
      "tax.projection.as_of",
      "tax.projection.monthly_wages_ore",
      "tax.projection.holiday_month_wages_ore",
      "tax.projection.holiday_pay_base_ore",
    );
  });

  for (const value of [[], [J], "2030-01-15", "", 4000000, 0, true, false] satisfies Json[]) {
    it(`${label(value)} is rejected at ${PROJECTION}`, () => {
      expectValidValuesLoad();
      expectExactlyAt(parseWith([PROJECTION, value]), PROJECTION);
    });
  }

  for (const key of ["note", "_comment"]) {
    it(`J with one more key ${key} is rejected at ${PROJECTION}.${key}`, () => {
      expectValidValuesLoad();
      expectExactlyAt(
        parseWith([PROJECTION, { ...J, [key]: "synthetic" }]),
        `${PROJECTION}.${key}`,
      );
    });
  }

  it("J with monthly_wage_ore in place of monthly_wages_ore gives exactly two issues, at these two keys", () => {
    expectValidValuesLoad();
    expectExactlyAt(
      parseWith([PROJECTION, { ...jWithout("monthly_wages_ore"), monthly_wage_ore: 4000000 }]),
      "tax.projection.monthly_wage_ore",
      "tax.projection.monthly_wages_ore",
    );
  });

  for (const [what, path, value] of [
    ["J", "tax.projections", J],
    ["J at the top level", "projection", J],
    ['"50"', "loans[0].own_interest", "50"],
  ] as const) {
    it(`${what} as ${path} is rejected at that key`, () => {
      expectValidValuesLoad();
      expectExactlyAt(parseWith([path, value]), path);
    });
  }
});

describe("TJ9: no cross-field check", () => {
  for (const year of [2000, 2029, 2100]) {
    it(`J loads with tax.income_year ${String(year)}`, () => {
      const { tax } = valueOf(parseWith([PROJECTION, J], ["tax.income_year", year]));
      expect(tax.projection).toStrictEqual(J);
      expect(tax.income_year).toBe(year);
    });
  }

  it("J loads with holiday_month_wages_ore 5000000, which is above monthly_wages_ore", () => {
    const projection = { ...J, holiday_month_wages_ore: 5000000 };
    const config = valueOf(parseWith([PROJECTION, projection]));
    expect(config.tax.projection).toStrictEqual(projection);
  });

  it("J loads with all three amounts null", () => {
    const projection = {
      as_of: "2030-01-15",
      monthly_wages_ore: null,
      holiday_month_wages_ore: null,
      holiday_pay_base_ore: null,
    };
    const config = valueOf(parseWith([PROJECTION, projection]));
    expect(config.tax.projection).toStrictEqual(projection);
  });

  for (const interest of [null, 15000000]) {
    it(`J loads with tax.expected_interest_ore ${String(interest)}`, () => {
      const { tax } = valueOf(parseWith([PROJECTION, J], ["tax.expected_interest_ore", interest]));
      expect(tax.projection).toStrictEqual(J);
      expect(tax.expected_interest_ore).toBe(interest);
    });
  }

  it('"100" loads on both loans', () => {
    const config = valueOf(parseWith([FIRST, "100"], [SECOND, "100"]));
    expectShare(config, 0, "100");
    expectShare(config, 1, "100");
  });

  it('"50" loads on loans[0] only, without J', () => {
    const config = valueOf(parseWith([FIRST, "50"]));
    expectShare(config, 0, "50");
    expectShare(config, 1, null);
    expect(config.tax.projection).toBeNull();
  });

  it('"50" loads on loans[0] only, with J', () => {
    const config = valueOf(parseWith([FIRST, "50"], [PROJECTION, J]));
    expectShare(config, 0, "50");
    expectShare(config, 1, null);
    expect(config.tax.projection).toStrictEqual(J);
  });
});

describe("TJ10: all problems are reported together, and no message contains a value", () => {
  const parseBad = () =>
    parseWith(
      ["version", 2],
      [
        PROJECTION,
        {
          as_of: "zz-distinct-day-zz",
          monthly_wages_ore: 987654.5,
          holiday_month_wages_ore: "zz-distinct-wages-zz",
          holiday_pay_base_ore: -7654321,
        },
      ],
      [FIRST, "zz-distinct-share-zz"],
      [SECOND, "765.4321"],
    );
  const PATHS = [
    "version",
    "tax.projection.as_of",
    "tax.projection.monthly_wages_ore",
    "tax.projection.holiday_month_wages_ore",
    "tax.projection.holiday_pay_base_ore",
    FIRST,
    SECOND,
  ];

  it("version 2 with four bad fields in the object and a bad share on each loan gives exactly seven issues", () => {
    expectValidValuesLoad();
    expectExactlyAt(parseBad(), ...PATHS);
  });

  it("no issue message and no formatConfigIssues line contains one of the values", () => {
    expectValidValuesLoad();
    const issues = issuesOf(parseBad());
    // Every value must have reached its own rule; otherwise this test would show nothing.
    expect(issues.map(({ path }) => path)).toEqual(expect.arrayContaining(PATHS));
    const texts = [
      ...issues.map(({ message }) => message),
      ...formatConfigIssues({ issues }).split("\n"),
    ];
    for (const text of texts)
      for (const value of ["zz-distinct", "987654.5", "7654321", "765.4321"])
        expect(text).not.toContain(value);
  });
});
