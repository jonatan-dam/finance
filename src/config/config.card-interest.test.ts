// T099 config: the interest that the tax card counts on (src/config/SPEC.md § Acceptance criteria › Tax card
// interest, TI2–TI8; TI1 is about src/tax/withholding.card.test.ts, TI9 is in config.card-interest-types.test.ts
// and TI10 in config.card-interest.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json, whose `tax` has no `card_interest_ore` and whose
// `expected_interest_ore` is null. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  getAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const CARD = "tax.card_interest_ore";
const EXPECTED = "tax.expected_interest_ore";

/** Parses the fixture after `edit`. */
function parseEdited(edit: (c: JsonObject) => void): ConfigResult<InstanceConfig> {
  const c = validConfig();
  edit(c);
  return parseConfig(c, FILE);
}

/** Parses the fixture with `tax.card_interest_ore` set to `value`. */
const parseWithCard = (value: Json) => parseEdited((c) => setAt(c, CARD, value));

/** Kind and path of every issue, sorted by path. */
const kindsAndPaths = (result: ConfigResult<InstanceConfig>) =>
  issuesOf(result)
    .map(({ kind, path }) => ({ kind, path }))
    .sort((a, b) => a.path.localeCompare(b.path));

/** "Rejected at" of the criteria: exactly one issue, `invalid-schema`, at `path`. */
function expectRejectedAt(result: ConfigResult<InstanceConfig>, path: string): void {
  expect(kindsAndPaths(result)).toEqual([{ kind: "invalid-schema", path }]);
}

/** JSON text of a value; JSON.stringify alone would write -0 as 0. */
const label = (value: Json) => (Object.is(value, -0) ? "-0" : JSON.stringify(value));

describe("TI2: config/example.json carries the field and loads with it", () => {
  it("the example has card_interest_ore 10000000 and expected_interest_ore null", () => {
    const raw = readJson("config/example.json") as JsonObject;
    expect(raw._synthetic).toBe(true);
    expect(raw.tax).toMatchObject({ card_interest_ore: 10000000, expected_interest_ore: null });
  });

  it("the example loads with ok: true, and the returned tax has the same two values", () => {
    const { tax } = valueOf(loadConfig(repoPath("config/example.json")));
    expect(tax.card_interest_ore).toBe(10000000);
    expect(tax.expected_interest_ore).toBeNull();
  });
});

describe("TI3: an absent field and null both give null", () => {
  it("the fixture has no card_interest_ore and loads; the returned tax has the key with the value null", () => {
    const input = validConfig();
    expect("card_interest_ore" in (input.tax as JsonObject)).toBe(false);
    expect(getAt(input, EXPECTED)).toBeNull();
    const { tax } = valueOf(parseConfig(input, FILE));
    expect("card_interest_ore" in tax).toBe(true);
    expect(tax.card_interest_ore).toBeNull();
  });

  it("with null in the input, the whole returned config deep-equals the one without the field", () => {
    const absent = valueOf(parseConfig(validConfig(), FILE));
    expect(valueOf(parseWithCard(null))).toStrictEqual(absent);
  });
});

describe("TI4: the field accepts every amount from 0 to the largest safe integer", () => {
  for (const value of [0, 1, 10000000, 9007199254740991]) {
    it(`accepts ${label(value)}, returns it unchanged and changes nothing else`, () => {
      const without = valueOf(parseConfig(validConfig(), FILE));
      const config = valueOf(parseWithCard(value));
      expect(config.tax.card_interest_ore).toBe(value);
      expect(config).toStrictEqual({
        ...without,
        tax: { ...without.tax, card_interest_ore: value },
      });
    });
  }
});

describe("TI5: the field rejects everything else", () => {
  for (const value of [
    -1,
    -0,
    0.5,
    2500.5,
    9007199254740992,
    "10000000",
    "",
    true,
    false,
    [],
    [10000000],
    {},
  ] satisfies Json[]) {
    it(`rejects ${label(value)} at ${CARD}`, () => {
      expectRejectedAt(parseWithCard(value), CARD);
    });
  }
});

describe("TI6: keys", () => {
  it("the misspelled key tax.card_interest is rejected, at that key only", () => {
    expectRejectedAt(
      parseEdited((c) => setAt(c, "tax.card_interest", 10000000)),
      "tax.card_interest",
    );
  });

  it(`with card_interest_ore set, ${EXPECTED} stays required`, () => {
    const result = parseEdited((c) => {
      setAt(c, CARD, 10000000);
      deleteAt(c, EXPECTED);
    });
    expectRejectedAt(result, EXPECTED);
  });
});

describe("TI7: no cross-field check", () => {
  for (const [card, expected] of [
    [10000000, null],
    [10000000, 0],
    [10000000, 5000000],
    [10000000, 10000000],
    [10000000, 15000000],
    [null, 15000000],
  ] as const) {
    it(`card_interest_ore ${label(card)} loads with expected_interest_ore ${label(expected)}`, () => {
      const { tax } = valueOf(
        parseEdited((c) => {
          setAt(c, CARD, card);
          setAt(c, EXPECTED, expected);
        }),
      );
      expect(tax.card_interest_ore).toBe(card);
      expect(tax.expected_interest_ore).toBe(expected);
    });
  }

  it('card_interest_ore 10000000 loads with withholding "percent"', () => {
    const { tax } = valueOf(
      parseEdited((c) => {
        setAt(c, CARD, 10000000);
        setAt(c, "tax.withholding", "percent");
        setAt(c, "tax.withholding_percent", "30");
        deleteAt(c, "tax.table_number");
      }),
    );
    expect(tax.withholding).toBe("percent");
    expect(tax.card_interest_ore).toBe(10000000);
    expect(tax.expected_interest_ore).toBeNull();
  });

  it("card_interest_ore 10000000 loads with finnmark_zone true", () => {
    const { tax } = valueOf(
      parseEdited((c) => {
        setAt(c, CARD, 10000000);
        setAt(c, "tax.finnmark_zone", true);
      }),
    );
    expect(tax.finnmark_zone).toBe(true);
    expect(tax.card_interest_ore).toBe(10000000);
    expect(tax.expected_interest_ore).toBeNull();
  });
});

describe("TI8: all problems are reported together, and no message contains a value", () => {
  for (const value of [987654.5, "zz-distinct-interest-zz"]) {
    const parseBad = () =>
      parseEdited((c) => {
        setAt(c, "version", 2);
        setAt(c, CARD, value);
      });

    it(`version 2 with ${label(value)} gives exactly two issues, at version and at ${CARD}`, () => {
      expect(kindsAndPaths(parseBad())).toEqual([
        { kind: "invalid-schema", path: CARD },
        { kind: "invalid-schema", path: "version" },
      ]);
    });

    it(`no issue message and no formatConfigIssues line contains ${label(value)}`, () => {
      const issues = issuesOf(parseBad());
      // The value must have reached its own rule; otherwise this test would show nothing.
      expect(issues.map(({ path }) => path)).toContain(CARD);
      const texts = [
        ...issues.map(({ message }) => message),
        ...formatConfigIssues({ issues }).split("\n"),
      ];
      for (const text of texts) expect(text).not.toContain(String(value));
    });
  }
});
