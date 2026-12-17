// T033 config: the loan schedule options `interest_rounding` and `max_schedule_rows`, and the term set
// that a serial loan needs (src/config/SPEC.md § Acceptance criteria › Loan schedule options, LO1–LO7
// and LO9; LO8 is in config.loan-options-types.test.ts).
//
// Every case starts from fixtures/config/valid.json: loans[0] is serial with the full term set, loans[1]
// is an annuity with only monthly_payment_ore. Every value is synthetic.
//
// A rejection test first checks that the same config with valid options loads. Without that control, a
// schema that does not know the two keys at all would also give an issue at the expected path.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type { ConfigResult, InstanceConfig, LoanConfig } from "./index.js";
import { loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const DEFAULTS = { interest_rounding: "half-away-from-zero", max_schedule_rows: 1200 };

/** Parses the valid fixture with each [path, value] set; `undefined` deletes the key. */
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

/** The loan at `i` of a config that must have loaded. */
function loanAt(result: ConfigResult<InstanceConfig>, i: number): LoanConfig {
  const loan = valueOf(result).loans[i];
  if (loan === undefined) throw new Error(`expected a loan at loans[${String(i)}]`);
  return loan;
}

const kindsAndPaths = (result: ConfigResult<InstanceConfig>) =>
  issuesOf(result).map(({ kind, path }) => ({ kind, path }));

/** The control of the rejection tests: both options with valid values load on loans[0]. */
function expectValidOptionsLoad(): void {
  const result = parseWith(
    ["loans[0].interest_rounding", "floor"],
    ["loans[0].max_schedule_rows", 600],
  );
  expect(loanAt(result, 0)).toMatchObject({ interest_rounding: "floor", max_schedule_rows: 600 });
}

describe("LO1: a loan without the two options gets the defaults", () => {
  it('every loan of the fixture is returned with "half-away-from-zero" and 1200', () => {
    const { loans } = valueOf(parseWith());
    expect(loans).toHaveLength(2);
    for (const loan of loans) expect(loan).toMatchObject(DEFAULTS);
  });

  it("options on one loan leave the defaults of the other loan as they are", () => {
    const result = parseWith(
      ["loans[0].interest_rounding", "floor"],
      ["loans[0].max_schedule_rows", 600],
    );
    expect(loanAt(result, 0)).toMatchObject({ interest_rounding: "floor", max_schedule_rows: 600 });
    expect(loanAt(result, 1)).toMatchObject(DEFAULTS);
  });

  it("with only one of the options, the other one gets its default", () => {
    expect(loanAt(parseWith(["loans[0].interest_rounding", "ceil"]), 0)).toMatchObject({
      interest_rounding: "ceil",
      max_schedule_rows: 1200,
    });
    expect(loanAt(parseWith(["loans[0].max_schedule_rows", 600]), 0)).toMatchObject({
      interest_rounding: "half-away-from-zero",
      max_schedule_rows: 600,
    });
  });
});

describe("LO2: interest_rounding is one of core's five rounding modes", () => {
  for (const mode of ["half-away-from-zero", "half-even", "floor", "ceil", "toward-zero"]) {
    it(`"${mode}" is accepted and returned unchanged`, () => {
      const result = parseWith(["loans[0].interest_rounding", mode]);
      expect(loanAt(result, 0).interest_rounding).toBe(mode);
    });
  }

  for (const value of ["round", "Floor", "", 1, null]) {
    it(`${JSON.stringify(value)} → invalid-schema at loans[0].interest_rounding`, () => {
      expectValidOptionsLoad();
      expectIssueAt(
        parseWith(["loans[0].interest_rounding", value]),
        "invalid-schema",
        "loans[0].interest_rounding",
      );
    });
  }
});

describe("LO3: max_schedule_rows is a safe integer ≥ 1 without an upper bound of its own", () => {
  for (const rows of [1, 600, 1200, 1_000_000]) {
    it(`${String(rows)} is accepted and returned unchanged`, () => {
      const result = parseWith(["loans[0].max_schedule_rows", rows]);
      expect(loanAt(result, 0).max_schedule_rows).toBe(rows);
    });
  }

  for (const value of [0, -1, 2.5, "600", null, 2 ** 53]) {
    it(`${JSON.stringify(value)} → invalid-schema at loans[0].max_schedule_rows`, () => {
      expectValidOptionsLoad();
      expectIssueAt(
        parseWith(["loans[0].max_schedule_rows", value]),
        "invalid-schema",
        "loans[0].max_schedule_rows",
      );
    });
  }
});

describe("LO4: a serial loan needs principal_ore, term_months and start_date", () => {
  const missingSets = [
    ["principal_ore"],
    ["term_months"],
    ["start_date"],
    ["principal_ore", "term_months", "start_date"],
  ];
  for (const missing of missingSets) {
    it(`serial with monthly_payment_ore, without ${missing.join(", ")} → exactly one issue, at loans[0]`, () => {
      const result = parseWith(
        ["loans[0].monthly_payment_ore", 250_000],
        ...missing.map((key) => [`loans[0].${key}`, undefined] as const),
      );
      expect(kindsAndPaths(result)).toEqual([{ kind: "invalid-schema", path: "loans[0]" }]);
    });
  }

  it('SPEC example: loans[1] changed to "serial", with only monthly_payment_ore → invalid-schema at loans[1]', () => {
    const result = parseWith(["loans[1].amortisation", "serial"]);
    expectIssueAt(result, "invalid-schema", "loans[1]");
  });

  it("serial with all three loads without monthly_payment_ore", () => {
    const loan = loanAt(parseWith(), 0);
    expect(loan).toMatchObject({ amortisation: "serial", term_months: 120, ...DEFAULTS });
    expect(loan).not.toHaveProperty("monthly_payment_ore");
  });

  it("serial with all three loads with monthly_payment_ore", () => {
    const result = parseWith(["loans[0].monthly_payment_ore", 250_000]);
    expect(loanAt(result, 0)).toMatchObject({
      amortisation: "serial",
      principal_ore: 10_000_000,
      term_months: 120,
      start_date: "2026-01-01",
      monthly_payment_ore: 250_000,
      ...DEFAULTS,
    });
  });

  it("an annuity with only monthly_payment_ore still loads", () => {
    const loan = loanAt(parseWith(), 1);
    expect(loan).toMatchObject({
      amortisation: "annuity",
      monthly_payment_ore: 250_000,
      ...DEFAULTS,
    });
    for (const key of ["principal_ore", "term_months", "start_date"])
      expect(loan).not.toHaveProperty(key);
  });
});

describe("LO5: no rule links term_months and max_schedule_rows", () => {
  it("term_months 1300 without max_schedule_rows loads, with the default cap 1200", () => {
    const result = parseWith(["loans[0].term_months", 1300]);
    expect(loanAt(result, 0)).toMatchObject({ term_months: 1300, max_schedule_rows: 1200 });
  });

  it("term_months 120 with max_schedule_rows 1 loads", () => {
    const result = parseWith(["loans[0].term_months", 120], ["loans[0].max_schedule_rows", 1]);
    expect(loanAt(result, 0)).toMatchObject({ term_months: 120, max_schedule_rows: 1 });
  });
});

describe("LO6: unknown keys are rejected, and new problems are reported together", () => {
  it("loans[0].interest_rounding_mode next to the two options → invalid-schema at that path", () => {
    expectValidOptionsLoad();
    const result = parseWith(
      ["loans[0].interest_rounding", "floor"],
      ["loans[0].max_schedule_rows", 600],
      ["loans[0].interest_rounding_mode", "floor"],
    );
    expectIssueAt(result, "invalid-schema", "loans[0].interest_rounding_mode");
  });

  it('interest_rounding "round" and max_schedule_rows 0 on one loan give both issues', () => {
    expectValidOptionsLoad();
    const result = parseWith(
      ["loans[0].interest_rounding", "round"],
      ["loans[0].max_schedule_rows", 0],
    );
    expectIssueAt(result, "invalid-schema", "loans[0].interest_rounding");
    expectIssueAt(result, "invalid-schema", "loans[0].max_schedule_rows");
  });
});

describe("LO7: no issue message contains a value from the new fields", () => {
  it('interest_rounding "zz-distinct-mode-zz" and max_schedule_rows 987654.5 are not echoed', () => {
    expectValidOptionsLoad();
    const result = parseWith(
      ["loans[0].interest_rounding", "zz-distinct-mode-zz"],
      ["loans[0].max_schedule_rows", 987654.5],
    );
    expectIssueAt(result, "invalid-schema", "loans[0].interest_rounding");
    expectIssueAt(result, "invalid-schema", "loans[0].max_schedule_rows");
    for (const { message } of issuesOf(result)) {
      expect(message).not.toContain("zz-distinct-mode-zz");
      expect(message).not.toContain("987654");
    }
  });
});

describe("LO9: config/example.json shows both options on one loan and neither on another", () => {
  it("loads with ok: true; one loan returns its own values and the other the defaults", () => {
    const { loans } = readJson("config/example.json") as { loans: JsonObject[] };
    const optionsOn = (loan: JsonObject) =>
      Object.keys(DEFAULTS).filter((key) => Object.hasOwn(loan, key)).length;
    const both = loans.findIndex((loan) => optionsOn(loan) === 2);
    const neither = loans.findIndex((loan) => optionsOn(loan) === 0);
    expect(both, "a loan in the example carries both options").toBeGreaterThanOrEqual(0);
    expect(neither, "a loan in the example carries neither option").toBeGreaterThanOrEqual(0);

    const result = loadConfig(repoPath("config/example.json"));
    expect(loanAt(result, both).interest_rounding).toBe(loans[both]?.interest_rounding);
    expect(loanAt(result, both).max_schedule_rows).toBe(loans[both]?.max_schedule_rows);
    expect(loanAt(result, neither)).toMatchObject(DEFAULTS);
  });
});
