// T131 config: the rules by which stored records become the baseline
// (src/config/SPEC.md § Acceptance criteria › Baseline rules, BL1–BL11 and the freezing of BL12; the types
// of BL12 are in config.baseline-rules-types.test.ts and its properties in
// config.baseline-rules.properties.test.ts).
//
// Every case starts from the base: fixtures/config/valid.json with `reconcile` and the section `P`
// (tests/helpers/baseline-rules.ts). In the fixture `acc-001` is on budget and `acc-002` is not. Every
// value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  baseWithoutSection,
  type Edits,
  expectIssuesAt,
  foundIssues,
  LISTS,
  type ListName,
  parseWith,
  SECTION,
  sectionP,
  sectionR,
} from "../../tests/helpers/baseline-rules.js";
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
/** `M` of the criteria, inside the section. */
const M = "categories[0].match[0]";
const NBSP = "\u00a0";
const EMOJI = "😀"; // two UTF-16 code units

/** A path from the root of the config, for a path inside the section. */
const inSection = (path: string) => `${SECTION}.${path}`;
/** `P` with the value at `path` (inside the section) replaced or added. */
const pWith = (path: string, value: Json) => setAt(sectionP(), path, value);
/** Parses the base with one value of the section replaced or added. */
const parseAt = (path: string, value: Json) => parseWith(pWith(path, value));

/** "Rejected at" of the criteria, for a path inside the section: exactly one `invalid-schema` issue there. */
const expectRejectedAt = (result: ConfigResult<InstanceConfig>, path: string) => {
  expectIssuesAt(result, [inSection(path)]);
};
const expectInvalidReferenceAt = (result: ConfigResult<InstanceConfig>, path: string) => {
  expect(foundIssues(result)).toEqual([`invalid-reference at ${inSection(path)}`]);
};

/** The value at `path` inside the returned section; the config must load. */
const returnedAt = (result: ConfigResult<InstanceConfig>, path: string): Json => {
  const section = valueOf(result).planner_baseline;
  expect(section).toBeDefined();
  return getAt(section as unknown as Json, path);
};

/** A value in a test name: long repeats are shortened, and characters outside ASCII are escaped. */
function show(value: Json): string {
  if (typeof value === "string" && value.length > 20) {
    const [first = ""] = value;
    if (value === first.repeat(value.length / first.length))
      return `${String(value.length / first.length)} × ${show(first)}`;
  }
  return JSON.stringify(value).replace(
    /[^ -~]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** A rule that is valid in each of the three lists. */
const rule = (changes: JsonObject = {}): JsonObject => ({
  id: "rule-a",
  label: "example",
  match: [{ party_name_contains: "EXAMPLE NAME" }],
  ...changes,
});
const rulesWithIds = (...ids: readonly Json[]) => ids.map((id) => rule({ id }));

describe("BL1: config/example.json carries the section and loads with it", () => {
  it("the example has planner_baseline equal to P", () => {
    const raw = readJson("config/example.json") as JsonObject;
    expect(raw._synthetic).toBe(true);
    expect(raw.planner_baseline).toStrictEqual(sectionP());
  });

  it("the example loads with ok: true, and the returned section deep-equals R", () => {
    const config = valueOf(loadConfig(repoPath("config/example.json")));
    expect(config.planner_baseline).toStrictEqual(sectionR());
  });
});

describe("BL2: the section is optional, and its defaults are filled in", () => {
  it("the fixture has neither planner_baseline nor reconcile and loads; the returned config has no planner_baseline key", () => {
    const input = validConfig();
    expect(SECTION in input).toBe(false);
    expect("reconcile" in input).toBe(false);
    expect(SECTION in valueOf(parseConfig(input, FILE))).toBe(false);
  });

  it("the base loads, the returned section deep-equals R, and every other key is the same as without the section", () => {
    const without = valueOf(parseConfig(baseWithoutSection(), FILE));
    expect(SECTION in without).toBe(false);
    const config = valueOf(parseWith(sectionP()));
    expect(config.planner_baseline).toStrictEqual(sectionR());
    expect(config).toStrictEqual({ ...without, planner_baseline: sectionR() });
  });

  it("a section with only from is returned with that from and three empty lists", () => {
    const from = "2026-01-01";
    expect(valueOf(parseWith({ from })).planner_baseline).toStrictEqual({
      from,
      incomes: [],
      fixed_costs: [],
      categories: [],
    });
  });
});

describe("BL3: the section, from and the lists", () => {
  for (const value of [null, [], "x", 3, true] satisfies Json[]) {
    it(`${show(value)} as the section is rejected at ${SECTION}`, () => {
      expectIssuesAt(parseWith(value), [SECTION]);
    });
  }

  it("{} as the section is rejected at from", () => {
    expectRejectedAt(parseWith({}), "from");
  });

  for (const from of [
    "2026-02-30",
    "2026-1-1",
    "01.01.2026",
    "",
    20260101,
    null,
    true,
  ] satisfies Json[]) {
    it(`from ${show(from)} is rejected at from`, () => {
      expectRejectedAt(parseAt("from", from), "from");
    });
  }

  for (const list of LISTS) {
    for (const value of [null, {}, "x", 3] satisfies Json[]) {
      it(`${show(value)} as ${list} is rejected at the list`, () => {
        expectRejectedAt(parseAt(list, value), list);
      });
    }

    for (const value of [[null], ["x"], [[]]] satisfies Json[]) {
      it(`${show(value)} as ${list} is rejected at the entry [0]`, () => {
        expectRejectedAt(parseAt(list, value), `${list}[0]`);
      });
    }

    it(`a rule {} in ${list} gives exactly three issues, at id, label and match`, () => {
      const paths = ["id", "label", "match"].map((field) => inSection(`${list}[0].${field}`));
      expectIssuesAt(parseAt(list, [{}]), paths);
    });
  }
});

describe("BL4: ids", () => {
  for (const list of LISTS) {
    describe(list, () => {
      const idPath = (i: number) => `${list}[${String(i)}].id`;

      for (const id of ["a", "2-x", "a".repeat(64)]) {
        it(`the id ${show(id)} loads`, () => {
          expect(returnedAt(parseAt(list, rulesWithIds(id)), idPath(0))).toBe(id);
        });
      }

      for (const id of [
        "",
        "Cat",
        "-a",
        "a_b",
        "a b",
        "a".repeat(65),
        "A".repeat(65), // breaks both parts of the rule, and still gives one issue
        1,
        null,
      ] satisfies Json[]) {
        it(`the id ${show(id)} is rejected at the id`, () => {
          expectRejectedAt(parseAt(list, rulesWithIds(id)), idPath(0));
        });
      }

      it("two rules with the id same are rejected at the id of the second", () => {
        expectRejectedAt(parseAt(list, rulesWithIds("same", "same")), idPath(1));
      });

      it("three rules with the id same give exactly two issues, at the second and the third", () => {
        const result = parseAt(list, rulesWithIds("same", "same", "same"));
        expectIssuesAt(result, [inSection(idPath(1)), inSection(idPath(2))]);
      });

      it("two rules with the wrong id Cat give exactly two issues, one for each", () => {
        const result = parseAt(list, rulesWithIds("Cat", "Cat"));
        expectIssuesAt(result, [inSection(idPath(0)), inSection(idPath(1))]);
      });
    });
  }

  it("unsorted is rejected in categories", () => {
    expectRejectedAt(parseAt("categories", rulesWithIds("unsorted")), "categories[0].id");
  });

  it("unsorted twice in categories gives exactly two issues, one at each use", () => {
    const result = parseAt("categories", rulesWithIds("unsorted", "unsorted"));
    expectIssuesAt(result, [inSection("categories[0].id"), inSection("categories[1].id")]);
  });

  for (const list of ["incomes", "fixed_costs"] as const) {
    it(`unsorted loads in ${list}`, () => {
      const result = parseAt(list, rulesWithIds("unsorted"));
      expect(returnedAt(result, `${list}[0].id`)).toBe("unsorted");
    });
  }
});

describe("BL5: labels and choices", () => {
  for (const list of LISTS) {
    const path = `${list}[0].label`;

    for (const label of ["x", "x".repeat(100), EMOJI.repeat(50), " "]) {
      it(`the label ${show(label)} in ${list} loads unchanged`, () => {
        expect(returnedAt(parseAt(path, label), path)).toBe(label);
      });
    }

    for (const [name, label] of [
      ['""', ""],
      ['101 × "x"', "x".repeat(101)],
      ['50 × an emoji plus "x"', `${EMOJI.repeat(50)}x`],
      ["1", 1],
      ["null", null],
    ] as const) {
      it(`the label ${name} in ${list} is rejected at the label`, () => {
        expectRejectedAt(parseAt(path, label), path);
      });
    }
  }

  for (const [path, accepted] of [
    ["incomes[0].monthly", ["average", "newest"]],
    ["fixed_costs[0].monthly", ["average", "newest"]],
    ["incomes[0].special_months", ["leave-out", "count"]],
  ] as const) {
    for (const value of accepted) {
      it(`${path} ${show(value)} loads unchanged`, () => {
        expect(returnedAt(parseAt(path, value), path)).toBe(value);
      });
    }

    for (const value of ["Average", "", null, true, 3] satisfies Json[]) {
      it(`${path} ${show(value)} is rejected at its own path`, () => {
        expectRejectedAt(parseAt(path, value), path);
      });
    }
  }
});

describe("BL6: unknown keys", () => {
  for (const [path, value] of [
    ["categories[0].monthly", "average"],
    ["categories[0].special_months", "leave-out"],
    ["fixed_costs[0].special_months", "leave-out"],
    ["incomes[0].note", "synthetic"],
    ["fixed_costs[0].note", "synthetic"],
    ["categories[0].note", "synthetic"],
    [`${M}.note`, "synthetic"],
    ["note", "synthetic"],
  ] as const) {
    it(`${path} is rejected at the unknown key`, () => {
      expectRejectedAt(parseAt(path, value), path);
    });
  }

  it("fixed_cost instead of fixed_costs is rejected at fixed_cost", () => {
    const section = pWith("fixed_cost", getAt(sectionP(), "fixed_costs"));
    expectRejectedAt(parseWith(deleteAt(section, "fixed_costs")), "fixed_cost");
  });

  for (const list of LISTS) {
    it(`lable instead of label in ${list} gives exactly two issues, at lable and label`, () => {
      const section = deleteAt(pWith(`${list}[0].lable`, "example"), `${list}[0].label`);
      const paths = [inSection(`${list}[0].lable`), inSection(`${list}[0].label`)];
      expectIssuesAt(parseWith(section), paths);
    });
  }
});

describe("BL7: match and its matchers", () => {
  for (const list of LISTS) {
    const path = `${list}[0].match`;

    for (const match of [[], {}, "x", null] satisfies Json[]) {
      it(`match ${show(match)} in ${list} is rejected at match`, () => {
        expectRejectedAt(parseAt(path, match), path);
      });
    }

    for (const entry of [null, "x", [], 3, {}, { account: "acc-001" }] satisfies Json[]) {
      it(`the matcher ${show(entry)} in ${list} is rejected at match[0]`, () => {
        expectRejectedAt(parseAt(path, [entry]), `${path}[0]`);
      });
    }
  }

  it('{"party_name": "EXAMPLE"} gives exactly two issues, at M.party_name and M', () => {
    const result = parseAt(M, { party_name: "EXAMPLE" });
    expectIssuesAt(result, [inSection(`${M}.party_name`), inSection(M)]);
  });

  for (const matcher of [
    { party_account: "SYNTHETIC-ACCOUNT" },
    { party_name_contains: "EXAMPLE NAME" },
    { description_contains: "EXAMPLE TEXT" },
    { party_account: "SYNTHETIC-ACCOUNT", party_name_contains: "EXAMPLE NAME" },
    { party_account: "SYNTHETIC-ACCOUNT", description_contains: "EXAMPLE TEXT" },
    { party_name_contains: "EXAMPLE NAME", description_contains: "EXAMPLE TEXT" },
    {
      account: "acc-001",
      party_account: "SYNTHETIC-ACCOUNT",
      party_name_contains: "EXAMPLE NAME",
      description_contains: "EXAMPLE TEXT",
    },
  ] satisfies Json[]) {
    it(`a matcher with ${Object.keys(matcher).join(", ")} loads and is returned unchanged`, () => {
      expect(returnedAt(parseAt(M, matcher), M)).toStrictEqual(matcher);
    });
  }
});

describe("BL8: the three texts of a matcher", () => {
  const common: readonly Json[] = ["", " ", "\t\n", NBSP, 1, null];
  for (const [field, accepted, rejected] of [
    ["party_account", ["SYNTHETIC-RENT-ACCOUNT", " x ", "-.1"], [...common, "- . -"]],
    ["party_name_contains", ["EXAMPLE GROCER", " x ", "-", "."], common],
    ["description_contains", ["EXAMPLE GROCER", " x ", "-", "."], common],
  ] as const) {
    for (const text of accepted) {
      it(`${field} ${show(text)} loads and is returned as written`, () => {
        expect(returnedAt(parseAt(M, { [field]: text }), M)).toStrictEqual({ [field]: text });
      });
    }

    for (const text of rejected) {
      it(`${field} ${show(text)} as the only text gives one issue, at the text`, () => {
        expectRejectedAt(parseAt(M, { [field]: text }), `${M}.${field}`);
      });
    }
  }
});

describe("BL9: the account of a matcher", () => {
  const path = `${M}.account`;
  const INCOME_ACCOUNT = "incomes[0].match[0].account";

  it("acc-001, which is on budget, loads", () => {
    expect(getAt(validConfig(), "accounts[0].id")).toBe("acc-001");
    expect(getAt(validConfig(), "accounts[0].on_budget")).toBe(true);
    expect(returnedAt(parseAt(path, "acc-001"), path)).toBe("acc-001");
  });

  it("acc-999, which no account has, is rejected with invalid-reference at M.account", () => {
    expectInvalidReferenceAt(parseAt(path, "acc-999"), path);
  });

  it("acc-002, which is off budget, is rejected with invalid-reference at M.account", () => {
    expect(getAt(validConfig(), "accounts[1].id")).toBe("acc-002");
    expect(getAt(validConfig(), "accounts[1].on_budget")).toBe(false);
    expectInvalidReferenceAt(parseAt(path, "acc-002"), path);
  });

  for (const account of ["Acc 001", "", 1, null] satisfies Json[]) {
    it(`${show(account)} is rejected with invalid-schema at M.account`, () => {
      expectRejectedAt(parseAt(path, account), path);
    });
  }

  it("with accounts[0].on_budget false the base is rejected with invalid-reference at the income's account", () => {
    const result = parseWith(sectionP(), { set: { "accounts[0].on_budget": false } });
    expectInvalidReferenceAt(result, INCOME_ACCOUNT);
  });

  it('with accounts[0].on_budget "yes" the base is rejected with invalid-schema at accounts[0].on_budget only', () => {
    const result = parseWith(sectionP(), { set: { "accounts[0].on_budget": "yes" } });
    expectIssuesAt(result, ["accounts[0].on_budget"]);
  });

  it("without accounts[0].on_budget the base is rejected with invalid-schema at accounts[0].on_budget only", () => {
    const result = parseWith(sectionP(), { remove: ["accounts[0].on_budget"] });
    expectIssuesAt(result, ["accounts[0].on_budget"]);
  });
});

describe("BL10: the section needs planner and reconcile", () => {
  for (const [name, section, edits, paths] of [
    ["the base without reconcile", sectionP(), { remove: ["reconcile"] }, ["reconcile"]],
    [
      "the base without planner, with planner_web",
      sectionP(),
      { remove: ["planner"] },
      ["planner"],
    ],
    [
      "the base without planner and planner_web",
      sectionP(),
      { remove: ["planner", "planner_web"] },
      ["planner"],
    ],
    [
      "the base without planner, planner_web and reconcile",
      sectionP(),
      { remove: ["planner", "planner_web", "reconcile"] },
      ["planner", "reconcile"],
    ],
    [
      "the base with reconcile {}",
      sectionP(),
      { set: { reconcile: {} } },
      ["reconcile.transfer_match_days"],
    ],
    ["the base with reconcile null", sectionP(), { set: { reconcile: null } }, ["reconcile"]],
    ["the base with planner null", sectionP(), { set: { planner: null } }, ["planner"]],
    [
      "planner_baseline null and no reconcile",
      null,
      { remove: ["reconcile"] },
      [SECTION, "reconcile"],
    ],
  ] satisfies [string, Json, Edits, string[]][]) {
    it(`${name}: rejected at ${paths.join(" and ")}, and nowhere else`, () => {
      expectIssuesAt(parseWith(section, edits), paths);
    });
  }

  it("the base without planner_web loads", () => {
    const config = valueOf(parseWith(sectionP(), { remove: ["planner_web"] }));
    expect("planner_web" in config).toBe(false);
    expect(config.planner_baseline).toStrictEqual(sectionR());
  });
});

describe("BL11: no other rule", () => {
  it("one id in all three lists loads", () => {
    const section = sectionP();
    for (const list of LISTS) setAt(section, list, rulesWithIds("same"));
    const result = parseWith(section);
    for (const list of LISTS) expect(returnedAt(result, `${list}[0].id`)).toBe("same");
  });

  for (const [id, usedBy] of [
    ["loan-x", "loans[0].id"],
    ["acc-001", "accounts[0].id"],
    ["bank-a", "banks[0].id"],
  ] as const) {
    for (const list of LISTS) {
      it(`the id ${id} in ${list}, which ${usedBy} has too, loads`, () => {
        expect(getAt(validConfig(), usedBy)).toBe(id);
        expect(returnedAt(parseAt(list, rulesWithIds(id)), `${list}[0].id`)).toBe(id);
      });
    }
  }

  it("two categories with the same label and the same match load", () => {
    const categories = rulesWithIds("cat-a", "cat-b");
    expect(returnedAt(parseAt("categories", categories), "categories")).toStrictEqual(categories);
  });

  it("one matcher twice in a rule loads", () => {
    const matcher = { party_name_contains: "EXAMPLE NAME", account: "acc-001" };
    const match = [matcher, { ...matcher }];
    const path = "categories[0].match";
    expect(returnedAt(parseAt(path, match), path)).toStrictEqual(match);
  });

  for (const from of ["1900-01-01", "2999-12-31"]) {
    it(`from ${from} loads`, () => {
      expect(returnedAt(parseAt("from", from), "from")).toBe(from);
    });
  }

  it("a category with the party_account that loans[1].detection has too loads", () => {
    const matcher = { party_account: "SYNTHETIC-PAYEE" };
    expect(getAt(validConfig(), "loans[1].detection.payee_account")).toBe(matcher.party_account);
    expect(returnedAt(parseAt(M, matcher), M)).toStrictEqual(matcher);
  });
});

describe("BL11: all problems are reported together, and no message contains a value", () => {
  const MARK = "zz-distinct";
  const badIncome: JsonObject = {
    id: "zz-distinct_id",
    label: MARK.repeat(10),
    monthly: "zz-distinct-monthly",
    special_months: "zz-distinct-special",
    match: [{ party_name_contains: "zz-distinct-name", account: "zz-distinct-account" }],
  };
  const parseBadValues = () =>
    parseWith(setAt(pWith("from", "zz-distinct-from"), "incomes[0]", badIncome), {
      set: { version: 2 },
    });
  const parseRepeatedId = () =>
    parseAt("categories", rulesWithIds("zz-distinct-twice", "zz-distinct-twice"));

  it("version 2 with six bad values gives exactly seven issues, at version and at the six fields", () => {
    expect(foundIssues(parseBadValues())).toEqual(
      [
        "invalid-schema at version",
        ...["from", "incomes[0].id", "incomes[0].label"].map(
          (path) => `invalid-schema at ${inSection(path)}`,
        ),
        ...["incomes[0].monthly", "incomes[0].special_months"].map(
          (path) => `invalid-schema at ${inSection(path)}`,
        ),
        `invalid-reference at ${inSection("incomes[0].match[0].account")}`,
      ].sort(),
    );
  });

  for (const [name, parse, path] of [
    ["the six bad values", parseBadValues, "incomes[0].match[0].account"],
    ["the id that two categories have", parseRepeatedId, "categories[1].id"],
  ] as const) {
    it(`no issue message and no formatConfigIssues line shows ${name}`, () => {
      const issues = issuesOf(parse());
      // The values must have reached their own rules; otherwise this test would show nothing.
      expect(issues.map((issue) => issue.path)).toContain(inSection(path));
      const texts = [
        ...issues.map(({ message }) => message),
        ...formatConfigIssues({ issues }).split("\n"),
      ];
      for (const text of texts) expect(text).not.toContain(MARK);
    });
  }
});

describe("BL12: freezing", () => {
  /** The frozen state of the section, its lists, rules, match lists and matchers, by path. */
  function frozenByPath(value: unknown, path: string): [string, boolean][] {
    if (typeof value !== "object" || value === null) return [];
    const inner = Object.entries(value).flatMap(([key, v]) => frozenByPath(v, `${path}/${key}`));
    return [[path, Object.isFrozen(value)], ...inner];
  }
  const notFrozen = (states: readonly [string, boolean][]) =>
    states.filter(([, frozen]) => !frozen).map(([path]) => path);

  it("in the loaded base the section, its lists, rules, match lists and matchers are frozen", () => {
    const states = frozenByPath(valueOf(parseWith(sectionP())).planner_baseline, SECTION);
    // The section, 3 lists, 4 rules, 4 match lists and 5 matchers.
    expect(states).toHaveLength(17);
    expect(notFrozen(states)).toEqual([]);
  });

  it("lists that a default filled in are frozen", () => {
    const section = valueOf(parseWith({ from: "2026-01-01" })).planner_baseline;
    const states = LISTS.map((list: ListName): [string, boolean] => {
      expect(section?.[list]).toStrictEqual([]);
      return [list, Object.isFrozen(section?.[list])];
    });
    expect(notFrozen(states)).toEqual([]);
  });
});
