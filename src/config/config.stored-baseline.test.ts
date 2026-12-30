// T172 config: the option that lets the planner page use a baseline from stored data
// (src/config/SPEC.md § Acceptance criteria › Stored baseline option, OB2–OB11 and the freezing of OB12; the
// type of OB12 is in config.stored-baseline-types.test.ts and its properties in
// config.stored-baseline.properties.test.ts).
//
// Every case starts from the base: fixtures/config/valid.json with `reconcile` and the section
// `planner_baseline` `P` (tests/helpers/baseline-rules.ts). Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Edits,
  expectIssuesAt,
  parseWith,
  SECTION,
  sectionP,
} from "../../tests/helpers/baseline-rules.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { getAt, type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
/** "The option" and "the age" of the criteria. */
const OPTION = "planner_web.stored_baseline";
const AGE = `${OPTION}.old_after_days`;
const DEFAULT_OPTION = { old_after_days: 45 };

const parseBase = () => parseWith(sectionP());
/** Parses the base with the option, after the other edits. */
const parseOption = (option: Json, { remove = [], set = {} }: Edits = {}) =>
  parseWith(sectionP(), { remove, set: { ...set, [OPTION]: option } });

/** The returned option; the config must load. */
const returnedOption = (result: ConfigResult<InstanceConfig>) =>
  valueOf(result).planner_web?.stored_baseline;

/** A value in a test name; JSON has no other text for -0 than "0". */
const show = (value: Json) => (Object.is(value, -0) ? "-0" : JSON.stringify(value));

describe("OB2: absent, the option is not filled in", () => {
  for (const [name, parse] of [
    ["the base", parseBase],
    ["the fixture as it is", () => parseConfig(validConfig(), FILE)],
  ] as const) {
    it(`${name} loads, and the returned planner_web has no stored_baseline key`, () => {
      const plannerWeb = valueOf(parse()).planner_web;
      expect(plannerWeb).toBeDefined();
      expect("stored_baseline" in (plannerWeb ?? {})).toBe(false);
    });
  }
});

describe("OB3: present, the age has the default 45", () => {
  it("{} is returned as an age of 45, and the rest of the config is the same as for the base", () => {
    const base = valueOf(parseBase());
    const config = valueOf(parseOption({}));
    expect(config.planner_web?.stored_baseline).toStrictEqual(DEFAULT_OPTION);
    expect(config).toStrictEqual({
      ...base,
      planner_web: { ...base.planner_web, stored_baseline: DEFAULT_OPTION },
    });
  });

  it("an age of 45 gives the same returned config as {}", () => {
    expect(valueOf(parseOption({ old_after_days: 45 }))).toStrictEqual(valueOf(parseOption({})));
  });
});

describe("OB4: accepted ages", () => {
  for (const age of [1, 2, 45, 60, 3649, 3650]) {
    it(`the age ${String(age)} loads and is returned unchanged`, () => {
      expect(returnedOption(parseOption({ old_after_days: age }))).toStrictEqual({
        old_after_days: age,
      });
    });
  }
});

describe("OB5: refused ages", () => {
  for (const age of [
    0,
    -0,
    -1,
    3651,
    0.5,
    45.5,
    3650.5,
    9007199254740992, // 2^53, the first integer that is not safe
    "45",
    "",
    null,
    true,
    false,
    [],
    [45],
    {},
  ] satisfies Json[]) {
    it(`the age ${show(age)} is rejected at the age`, () => {
      expectIssuesAt(parseOption({ old_after_days: age }), [AGE]);
    });
  }
});

describe("OB6: the option must be an object", () => {
  for (const option of [null, [], [{}], "x", "", 3, 0, true, false] satisfies Json[]) {
    it(`the option ${show(option)} is rejected at the option`, () => {
      expectIssuesAt(parseOption(option), [OPTION]);
    });
  }
});

describe("OB7: keys", () => {
  for (const [key, value] of [
    ["note", 1],
    ["_comment", "x"],
    ["old_after_day", 30],
  ] as const) {
    it(`the option with the unknown key ${key} is rejected at that key`, () => {
      expectIssuesAt(parseOption({ [key]: value }), [`${OPTION}.${key}`]);
    });
  }

  it("the misspelled planner_web.stored_baselines is rejected there in the base", () => {
    const path = "planner_web.stored_baselines";
    expectIssuesAt(parseWith(sectionP(), { set: { [path]: {} } }), [path]);
  });

  it("the misspelled planner_web.stored_baselines is rejected there in the fixture, and planner_baseline is not asked for", () => {
    const path = "planner_web.stored_baselines";
    const input = setAt(validConfig(), path, {});
    expect(SECTION in input).toBe(false);
    expectIssuesAt(parseConfig(input, FILE), [path]);
  });

  it("stored_baseline at the top level is rejected there", () => {
    const result = parseWith(sectionP(), { set: { stored_baseline: {} } });
    expectIssuesAt(result, ["stored_baseline"]);
  });

  it("the option without planner_web.baseline_path_ref is rejected at planner_web.baseline_path_ref", () => {
    const path = "planner_web.baseline_path_ref";
    expectIssuesAt(parseOption({}, { remove: [path] }), [path]);
  });
});

describe("OB8: the option needs the section planner_baseline", () => {
  for (const [where, remove] of [
    ["with reconcile", [SECTION]],
    ["without reconcile", [SECTION, "reconcile"]],
  ] as const) {
    describe(where, () => {
      for (const option of [{}, { old_after_days: 60 }] satisfies Json[]) {
        it(`the option ${show(option)} is rejected at planner_baseline`, () => {
          expectIssuesAt(parseOption(option, { remove }), [SECTION]);
        });
      }

      for (const option of [null, [], "x", 3, false] satisfies Json[]) {
        it(`the option ${show(option)} gives exactly two issues, at the option and planner_baseline`, () => {
          expectIssuesAt(parseOption(option, { remove }), [OPTION, SECTION]);
        });
      }

      it("the age 0 gives exactly two issues, at the age and planner_baseline", () => {
        expectIssuesAt(parseOption({ old_after_days: 0 }, { remove }), [AGE, SECTION]);
      });

      it("the option {} without planner gives exactly two issues, at planner and planner_baseline", () => {
        const result = parseOption({}, { remove: [...remove, "planner"] });
        expectIssuesAt(result, ["planner", SECTION]);
      });
    });
  }

  for (const plannerWeb of [null, "x"] satisfies Json[]) {
    it(`planner_web ${show(plannerWeb)} has no such key: rejected at planner_web only`, () => {
      const result = parseWith(sectionP(), {
        remove: [SECTION],
        set: { planner_web: plannerWeb },
      });
      expectIssuesAt(result, ["planner_web"]);
    });
  }
});

describe("OB9: with the option {}, a problem of a section it needs gives the issue of that section only", () => {
  for (const [name, edits, path] of [
    ["planner_baseline null", { set: { [SECTION]: null } }, SECTION],
    ["planner_baseline {}", { set: { [SECTION]: {} } }, `${SECTION}.from`],
    ["no reconcile", { remove: ["reconcile"] }, "reconcile"],
    ["no planner", { remove: ["planner"] }, "planner"],
  ] satisfies [string, Edits, string][]) {
    it(`${name}: rejected at ${path}`, () => {
      expectIssuesAt(parseOption({}, edits), [path]);
    });
  }
});

describe("OB10: no other rule", () => {
  const minimalPlannerWeb: JsonObject = {
    baseline_path_ref: getAt(validConfig(), "planner_web.baseline_path_ref"),
  };
  for (const [name, age, set] of [
    ...["2026-01-01", "2999-12-31"].flatMap((from) =>
      [1, 3650].map((age): [string, number, JsonObject] => [
        `planner_baseline with only from ${from}`,
        age,
        { [SECTION]: { from } },
      ]),
    ),
    [
      "100000 past spending months and an import age of 3650",
      1,
      { "planner.past_spending_months": 100000, "alerts.import_max_age_days": 3650 },
    ],
    ["access_link_file", 60, { "planner_web.access_link_file": "/run/example-app/access-link" }],
    ["a planner_web with only baseline_path_ref", 60, { planner_web: minimalPlannerWeb }],
  ] satisfies [string, number, JsonObject][]) {
    it(`the age ${String(age)} with ${name} loads, and the option is returned unchanged`, () => {
      const result = parseOption({ old_after_days: age }, { set });
      expect(returnedOption(result)).toStrictEqual({ old_after_days: age });
    });
  }
});

describe("OB11: all problems are reported together, and no message contains a value", () => {
  for (const [name, option, path] of [
    ["the age 987654.5", { old_after_days: 987654.5 }, AGE],
    ["a text as the age", { old_after_days: "zz-distinct-age-zz" }, AGE],
    ["a text as the option", "zz-distinct-option-zz", OPTION],
  ] satisfies [string, Json, string][]) {
    it(`version 2, ${name} and no planner_baseline give exactly three issues, and no text shows the value`, () => {
      const result = parseOption(option, { remove: [SECTION], set: { version: 2 } });
      expectIssuesAt(result, ["version", path, SECTION]);
      const issues = issuesOf(result);
      const texts = [
        ...issues.map(({ message }) => message),
        ...formatConfigIssues({ issues }).split("\n"),
      ];
      for (const text of texts) {
        expect(text).not.toContain("987654.5");
        expect(text).not.toContain("zz-distinct");
      }
    });
  }
});

describe("OB12: freezing", () => {
  for (const option of [{}, { old_after_days: 60 }] satisfies Json[]) {
    it(`the option returned for ${show(option)} is frozen`, () => {
      const returned = returnedOption(parseOption(option));
      expect(returned).toBeDefined();
      expect(Object.isFrozen(returned)).toBe(true);
    });
  }
});
