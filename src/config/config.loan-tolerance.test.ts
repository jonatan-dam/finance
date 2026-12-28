// T142 config: the tolerance for a loan's balance against its forecast (src/config/SPEC.md § Acceptance
// criteria › Loan balance tolerance, BT2–BT8; BT1 is about two approved helpers, BT9 is in
// config.loan-tolerance-types.test.ts and BT10 in config.loan-tolerance.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json: neither of its two loans has `balance_tolerance_ore`,
// and its `alerts.balance_mismatch_tolerance_ore` is 0. Every value is synthetic.
//
// A rejection test first checks that the same loan loads with a valid amount. Without that control, a
// schema that does not know the key at all would also give one issue at the expected path.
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
const FIELD = "balance_tolerance_ore";
const FIRST = `loans[0].${FIELD}`;
const SECOND = `loans[1].${FIELD}`;
const ACCOUNT_TOLERANCE = "alerts.balance_mismatch_tolerance_ore";

/** Parses the fixture with each [path, value] set; `undefined` deletes the key. */
function parseWith(
  ...edits: (readonly [path: string, value: Json | undefined])[]
): ConfigResult<InstanceConfig> {
  const c = validConfig();
  for (const [path, value] of edits) {
    if (value === undefined) deleteAt(c, path);
    else setAt(c, path, value);
  }
  return parseConfig(c, FILE);
}

/** `balance_tolerance_ore` of every returned loan, in order. */
const tolerancesOf = (config: InstanceConfig) =>
  config.loans.map((loan) => loan.balance_tolerance_ore);

/** Kind and path of every issue, sorted by path. */
const kindsAndPaths = (result: ConfigResult<InstanceConfig>) =>
  issuesOf(result)
    .map(({ kind, path }) => ({ kind, path }))
    .sort((a, b) => a.path.localeCompare(b.path));

/** "Rejected at" of the criteria: exactly one issue, `invalid-schema`, at `path`. */
function expectRejectedAt(result: ConfigResult<InstanceConfig>, path: string): void {
  expect(kindsAndPaths(result)).toEqual([{ kind: "invalid-schema", path }]);
}

/** The control of the rejection tests: both loans load with a valid amount. */
function expectValidAmountsLoad(): void {
  expect(tolerancesOf(valueOf(parseWith([FIRST, 20000], [SECOND, 20000])))).toEqual([20000, 20000]);
}

/** JSON text of a value; JSON.stringify alone would write -0 as 0. */
const label = (value: Json) => (Object.is(value, -0) ? "-0" : JSON.stringify(value));

describe("BT2: config/example.json carries the field on one loan and loads with it", () => {
  it("in the example, loans[1] has balance_tolerance_ore 20000 and loans[0] does not have the field", () => {
    const raw = readJson("config/example.json") as JsonObject;
    expect(raw._synthetic).toBe(true);
    expect(getAt(raw, "loans[0]")).not.toHaveProperty(FIELD);
    expect(getAt(raw, "loans[1]")).toHaveProperty(FIELD, 20000);
  });

  it("the example loads with ok: true, and the returned values are 0 for loans[0] and 20000 for loans[1]", () => {
    const config = valueOf(loadConfig(repoPath("config/example.json")));
    expect(tolerancesOf(config)).toEqual([0, 20000]);
  });
});

describe("BT3: an absent field gives 0", () => {
  it("neither loan of the fixture has the field; both returned loans have the key with the value 0", () => {
    const input = validConfig();
    expect(getAt(input, "loans[0]")).not.toHaveProperty(FIELD);
    expect(getAt(input, "loans[1]")).not.toHaveProperty(FIELD);
    const { loans } = valueOf(parseConfig(input, FILE));
    expect(loans).toHaveLength(2);
    for (const loan of loans) {
      expect(FIELD in loan).toBe(true);
      expect(loan.balance_tolerance_ore).toBe(0);
    }
  });

  it("with 0 on both loans in the input, the whole returned config deep-equals the one without the field", () => {
    const absent = valueOf(parseWith());
    expect(valueOf(parseWith([FIRST, 0], [SECOND, 0]))).toStrictEqual(absent);
  });
});

describe("BT4: the field accepts every amount from 0 to the largest safe integer, on each loan", () => {
  for (const index of [0, 1]) {
    for (const value of [0, 1, 20000, 9007199254740991]) {
      it(`accepts ${label(value)} on loans[${String(index)}], returns it unchanged and changes nothing else`, () => {
        const without = valueOf(parseWith());
        const config = valueOf(parseWith([`loans[${String(index)}].${FIELD}`, value]));
        expect(config.loans[index]?.balance_tolerance_ore).toBe(value);
        expect(config).toStrictEqual({
          ...without,
          loans: without.loans.map((loan, i) =>
            i === index ? { ...loan, balance_tolerance_ore: value } : loan,
          ),
        });
      });
    }
  }
});

describe("BT5: the field rejects everything else", () => {
  for (const value of [
    -1,
    -0,
    0.5,
    2500.5,
    9007199254740992,
    "20000",
    "",
    null,
    true,
    false,
    [],
    [20000],
    {},
  ] satisfies Json[]) {
    it(`rejects ${label(value)} at ${FIRST}`, () => {
      expectValidAmountsLoad();
      expectRejectedAt(parseWith([FIRST, value]), FIRST);
    });
  }

  it(`rejects -1 on loans[1] at ${SECOND}`, () => {
    expectValidAmountsLoad();
    expectRejectedAt(parseWith([SECOND, -1]), SECOND);
  });
});

describe("BT6: keys", () => {
  it("the misspelled key loans[0].balance_tolerance is rejected, at that key only", () => {
    expectValidAmountsLoad();
    expectRejectedAt(
      parseWith(["loans[0].balance_tolerance", 20000]),
      "loans[0].balance_tolerance",
    );
  });

  it("with balance_tolerance_ore set, loans[0].balance_entry stays required", () => {
    expectRejectedAt(
      parseWith([FIRST, 20000], ["loans[0].balance_entry", undefined]),
      "loans[0].balance_entry",
    );
  });
});

describe("BT7: no cross-field check", () => {
  it("different amounts on the two loans load: 1 and 20000", () => {
    const config = valueOf(parseWith([FIRST, 1], [SECOND, 20000]));
    expect(tolerancesOf(config)).toEqual([1, 20000]);
  });

  it("10000001 loads on loans[0], whose principal_ore is 10000000", () => {
    const config = valueOf(parseWith([FIRST, 10000001]));
    expect(config.loans[0]).toMatchObject({
      principal_ore: 10000000,
      balance_tolerance_ore: 10000001,
    });
  });

  it("250001 loads on loans[1], whose monthly_payment_ore is 250000", () => {
    const config = valueOf(parseWith([SECOND, 250001]));
    expect(config.loans[1]).toMatchObject({
      monthly_payment_ore: 250000,
      balance_tolerance_ore: 250001,
    });
  });

  for (const accountTolerance of [0, 20000, 50000]) {
    it(`20000 on loans[0] loads with ${ACCOUNT_TOLERANCE} ${String(accountTolerance)}`, () => {
      const config = valueOf(parseWith([FIRST, 20000], [ACCOUNT_TOLERANCE, accountTolerance]));
      expect(tolerancesOf(config)).toEqual([20000, 0]);
      expect(config.alerts.balance_mismatch_tolerance_ore).toBe(accountTolerance);
    });
  }
});

describe("BT8: all problems are reported together, and no message contains a value", () => {
  const FRACTION = 987654.5;
  const TEXT = "zz-distinct-tolerance-zz";
  const parseBad = () => parseWith(["version", 2], [FIRST, FRACTION], [SECOND, TEXT]);

  it(`version 2 with a bad amount on each loan gives exactly three issues, at version, ${FIRST} and ${SECOND}`, () => {
    expectValidAmountsLoad();
    expect(kindsAndPaths(parseBad())).toEqual([
      { kind: "invalid-schema", path: FIRST },
      { kind: "invalid-schema", path: SECOND },
      { kind: "invalid-schema", path: "version" },
    ]);
  });

  it("no issue message and no formatConfigIssues line contains one of the two values", () => {
    expectValidAmountsLoad();
    const issues = issuesOf(parseBad());
    // Both values must have reached their own rule; otherwise this test would show nothing.
    const paths = issues.map(({ path }) => path);
    expect(paths).toContain(FIRST);
    expect(paths).toContain(SECOND);
    const texts = [
      ...issues.map(({ message }) => message),
      ...formatConfigIssues({ issues }).split("\n"),
    ];
    for (const text of texts) {
      expect(text).not.toContain(String(FRACTION));
      expect(text).not.toContain(TEXT);
    }
  });
});
