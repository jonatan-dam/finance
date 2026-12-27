// T026 planner Scenarios: the version-1 scenario document (src/planner/SPEC.md § Scenario document;
// acceptance criteria P2, P3, P4, from T027 P28 and P30, and the round-trip invariant).
// Issue paths follow the convention of src/config and src/facts: `changes[0].principal_ore`; a
// missing key and an unknown key are reported at the key's own path.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  getAt,
  type Json,
  type JsonObject,
  leafPaths,
  objectPaths,
  readJson,
  setAt,
} from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  caseArb,
  changeA,
  deepFreeze,
  errorOf,
  m,
  nok,
  pct,
  scenarioOf,
  unwrap,
} from "../../tests/helpers/planner.js";
import {
  type Change,
  parseScenario,
  type Scenario,
  type ScenarioIssue,
  serialiseScenario,
} from "./index.js";

/** A fresh copy of the SPEC's example document. */
const example = (): JsonObject => readJson("fixtures/planner/scenario-example.json") as JsonObject;

/** The example with the added income on a table card. */
const exampleWithTableCard = (): JsonObject =>
  setAt(example(), "changes[3].card", { method: "table", table_number: "9001" });

const issuesOf = (doc: unknown): readonly ScenarioIssue[] => errorOf(parseScenario(doc));
const pathsOf = (doc: unknown): string[] => issuesOf(doc).map((i) => i.path);

/** Asserts that `doc` has exactly one issue, at `path`, with a message. */
function expectOnlyIssue(doc: unknown, path: string): void {
  const issues = issuesOf(doc);
  expect(issues.map((i) => i.path)).toEqual([path]);
  expect(issues[0]?.message).toMatch(/\S/);
}

/** The Scenario that the SPEC's example document describes. */
const EXAMPLE_SCENARIO: Scenario = {
  id: "scn-001",
  name: "Example scenario",
  changes: [
    changeA(),
    { kind: "set-rate", debtId: "debt-001", annualRate: pct("6") },
    { kind: "remove-debt", debtId: "debt-002" },
    {
      kind: "add-income",
      id: "inc-new",
      label: "new job",
      grossMonthly: nok(50_000),
      card: { method: "percent", percent: pct("30") },
    },
    { kind: "remove-income", incomeId: "inc-001" },
    { kind: "add-fixed-cost", id: "fc-new", label: "new cost", monthly: nok(1_000) },
    { kind: "set-fixed-cost", fixedCostId: "fc-housing", monthly: nok(12_000) },
    { kind: "remove-fixed-cost", fixedCostId: "fc-insurance" },
    { kind: "set-borrower", id: "b2", grossYearlyIncome: nok(400_000), otherDebt: m(0) },
    { kind: "remove-borrower", borrowerId: "b3" },
  ],
  edits: { savings: nok(6_000), categories: { "cat-food": nok(10_000) } },
};

describe("P2 the example document and the round trip", () => {
  it("the example document parses to the matching Scenario", () => {
    expect(parseScenario(example())).toEqual({ ok: true, value: EXAMPLE_SCENARIO });
  });

  it("a table card parses to its table number", () => {
    const scenario = unwrap(parseScenario(exampleWithTableCard()));
    expect(scenario.changes[3]).toMatchObject({ card: { method: "table", tableNumber: "9001" } });
  });

  it("_synthetic is optional", () => {
    expect(parseScenario(deleteAt(example(), "_synthetic"))).toEqual({
      ok: true,
      value: EXAMPLE_SCENARIO,
    });
  });

  it("no changes and empty edits are valid", () => {
    const doc = { version: 1, id: "scn-empty", name: "Empty", changes: [], edits: {} };
    expect(parseScenario(doc)).toEqual({
      ok: true,
      value: { id: "scn-empty", name: "Empty", changes: [], edits: {} },
    });
  });

  it("each key of edits is optional on its own", () => {
    expect(unwrap(parseScenario(deleteAt(example(), "edits.savings_ore"))).edits).toEqual({
      categories: { "cat-food": nok(10_000) },
    });
    expect(unwrap(parseScenario(deleteAt(example(), "edits.categories"))).edits).toEqual({
      savings: nok(6_000),
    });
  });

  it("serialiseScenario writes the same document without _synthetic", () => {
    expect(serialiseScenario(EXAMPLE_SCENARIO)).toEqual(deleteAt(example(), "_synthetic"));
  });

  it("serialiseScenario writes rates as the shortest percent string and a null property value as null", () => {
    const scenario = scenarioOf([changeA({ annualRate: pct("5.250"), propertyValue: null })]);
    expect(serialiseScenario(scenario)).toMatchObject({
      version: 1,
      changes: [{ rate: "5.25", property_value_ore: null }],
    });
  });

  it("property: parseScenario(serialiseScenario(s)) deep-equals s, also through JSON text", () => {
    fc.assert(
      fc.property(caseArb, ({ changes, edits }) => {
        const scenario = deepFreeze(scenarioOf(changes, edits));
        const doc = serialiseScenario(scenario);
        expect(parseScenario(doc)).toEqual({ ok: true, value: scenario });
        expect(parseScenario(JSON.parse(JSON.stringify(doc)))).toEqual({
          ok: true,
          value: scenario,
        });
      }),
    );
  });
});

describe("P3 a missing required key gives one issue at the key's path", () => {
  const requiredKeys = (doc: JsonObject): string[] =>
    objectPaths(doc)
      .filter((p) => !p.startsWith("edits"))
      .flatMap((p) =>
        Object.keys(getAt(doc, p) as JsonObject).map((key) => (p === "" ? key : `${p}.${key}`)),
      )
      .filter((p) => p !== "_synthetic");

  for (const path of requiredKeys(example()))
    it(`missing ${path}`, () => {
      expectOnlyIssue(deleteAt(example(), path), path);
    });

  it("missing table_number in a table card", () => {
    const path = "changes[3].card.table_number";
    expectOnlyIssue(deleteAt(exampleWithTableCard(), path), path);
  });
});

describe("P3 an unknown key gives one issue at the key's path", () => {
  it.each([
    ["at the top level", "extra"],
    ["in a change", "changes[0].extra"],
    ["in a change of another kind", "changes[7].extra"],
    ["in card", "changes[3].card.extra"],
    ["in edits", "edits.extra"],
  ])("%s", (_, path) => {
    expectOnlyIssue(setAt(example(), path, 1), path);
  });

  it("a key of another change kind is unknown: rate in remove-debt", () => {
    expectOnlyIssue(setAt(example(), "changes[2].rate", "6"), "changes[2].rate");
  });

  it("a key of the other card method is unknown: percent in a table card", () => {
    const path = "changes[3].card.percent";
    expectOnlyIssue(setAt(exampleWithTableCard(), path, "30"), path);
  });
});

describe("P3 an invalid value gives one issue at its path", () => {
  const ORE_PATHS = leafPaths(example()).filter(
    (p) => p.endsWith("_ore") || p.startsWith("edits.categories."),
  );
  const ID_PATHS = [
    "id",
    "changes[0].id",
    "changes[1].debt_id",
    "changes[2].debt_id",
    "changes[3].id",
    "changes[4].income_id",
    "changes[5].id",
    "changes[6].fixed_cost_id",
    "changes[7].fixed_cost_id",
    "changes[8].id",
    "changes[9].borrower_id",
  ];
  const LABEL_PATHS = ["changes[0].label", "changes[3].label", "changes[5].label"];
  const RATE_PATHS = ["changes[0].rate", "changes[1].rate", "changes[3].card.percent"];

  it("the example has eleven money fields, all checked below", () => {
    expect(ORE_PATHS).toHaveLength(11);
  });

  const cases: [string, readonly string[], readonly Json[]][] = [
    ["version other than 1", ["version"], [0, 2, "1", null]],
    ["unknown kind", ["changes[0].kind", "changes[9].kind"], ["add-debt", "", null, 1]],
    ["unknown card method", ["changes[3].card.method"], ["flat", null]],
    ["unknown amortisation", ["changes[0].amortisation"], ["bullet", null]],
    [
      "negative, fractional, unsafe or non-number amount",
      ORE_PATHS,
      [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, "100"],
    ],
    ["null other_secured_debt_ore", ["changes[0].other_secured_debt_ore"], [null]],
    ["term_months below 1 or not an integer", ["changes[0].term_months"], [0, -1, 1.5, "300"]],
    ["bad id", ID_PATHS, ["", "-a", "Debt", "a b", "a_b", "a.b", "å", "a".repeat(65), 1, null]],
    ["empty or too-long label", LABEL_PATHS, ["", "x".repeat(101), 1, null]],
    [
      "rate string parsePercent rejects",
      RATE_PATHS,
      ["", "abc", "6,5", " 6", "+6", "1e2", "6%", 6, null],
    ],
    ["_synthetic other than true", ["_synthetic"], [false, "true", null]],
    ["name that is not text", ["name"], [1, null]],
    ["changes that is not a list", ["changes"], [{}, null, "x"]],
    ["a change that is not an object", ["changes[1]"], [null, "x", []]],
    ["edits that is not an object", ["edits"], [null, [], "x"]],
    ["categories that is not an object", ["edits.categories"], [null, [], "x"]],
  ];
  for (const [name, paths, values] of cases)
    for (const path of paths)
      it(`${name}: ${path}`, () => {
        for (const value of values) expectOnlyIssue(setAt(example(), path, value), path);
      });

  it("a category id in edits that breaks the id rule gives an issue in edits.categories", () => {
    const paths = pathsOf(setAt(example(), "edits.categories", { "Bad Id": 100 }));
    expect(paths).toHaveLength(1);
    expect(paths[0]).toMatch(/^edits\.categories/);
  });

  it("an input that is not an object gives an issue at the root", () => {
    for (const input of [null, undefined, [], "x", 1, true]) expect(pathsOf(input)).toEqual([""]);
  });

  it("boundaries that are accepted: amount 0 and the largest safe integer, 1 month, long ids and labels, null property value", () => {
    const accepted: [string, Json][] = [
      ["changes[0].principal_ore", 0],
      ["changes[0].principal_ore", Number.MAX_SAFE_INTEGER],
      ["changes[0].property_value_ore", null],
      ["changes[0].term_months", 1],
      ["changes[0].id", "a".repeat(64)],
      ["changes[0].id", "0"],
      ["changes[0].label", "x".repeat(100)],
      ["changes[0].rate", "5.25"],
    ];
    for (const [path, value] of accepted)
      expect(
        parseScenario(setAt(example(), path, value)).ok,
        `${path} = ${JSON.stringify(value)}`,
      ).toBe(true);
  });

  it("three problems give three issues", () => {
    const doc = example();
    setAt(doc, "version", 2);
    setAt(doc, "changes[0].principal_ore", -1);
    setAt(doc, "edits.savings_ore", 0.5);
    expect(pathsOf(doc).sort()).toEqual([
      "changes[0].principal_ore",
      "edits.savings_ore",
      "version",
    ]);
  });

  it("three problems in one change give three issues", () => {
    const doc = example();
    setAt(doc, "changes[0].label", "");
    setAt(doc, "changes[0].rate", "x");
    deleteAt(doc, "changes[0].term_months");
    expect(pathsOf(doc).sort()).toEqual([
      "changes[0].label",
      "changes[0].rate",
      "changes[0].term_months",
    ]);
  });

  it("property: any JSON value gives a result, never an exception", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (input) => {
        const result = parseScenario(input);
        if (!result.ok) expect(result.error.length).toBeGreaterThan(0);
      }),
    );
  });
});

describe("P28 a card percent is from 0 to 100", () => {
  const PERCENT = "changes[3].card.percent";
  const REJECTED = ["-0.01", "100.01", "100.000000000000000001"];
  const ACCEPTED = ["0", "-0", "100", "100.00"];
  const addIncome = (percent: string, id = "inc-new"): Change => ({
    kind: "add-income",
    id,
    label: "new job",
    grossMonthly: nok(50_000),
    card: { method: "percent", percent: pct(percent) },
  });

  it.each(REJECTED)("%s gives one issue at the card's percent, without the value", (percent) => {
    const doc = setAt(example(), PERCENT, percent);
    expectOnlyIssue(doc, PERCENT);
    expect(issuesOf(doc)[0]?.message).not.toContain(percent.replace("-", ""));
  });

  it.each(ACCEPTED)("%s parses", (percent) => {
    const scenario = unwrap(parseScenario(setAt(example(), PERCENT, percent)));
    expect(scenario.changes[3]).toEqual(addIncome(percent));
  });

  it("a loan rate has no such range: 100.01 is accepted in add-loan and set-rate", () => {
    for (const i of [0, 1]) {
      const doc = setAt(example(), `changes[${String(i)}].rate`, "100.01");
      expect(unwrap(parseScenario(doc)).changes[i]).toMatchObject({ annualRate: pct("100.01") });
    }
  });

  it("serialiseScenario does not validate: parseScenario rejects the document it writes", () => {
    const doc = serialiseScenario(scenarioOf([addIncome("100.01")]));
    expect(doc).toMatchObject({ changes: [{ card: { method: "percent", percent: "100.01" } }] });
    expectOnlyIssue(doc, "changes[0].card.percent");
  });

  it("the ends of the range survive the round trip", () => {
    const scenario = scenarioOf([addIncome("0", "inc-a"), addIncome("100", "inc-b")]);
    expect(parseScenario(serialiseScenario(scenario))).toEqual({ ok: true, value: scenario });
  });
});

describe("P30 the scenario name follows the label rule", () => {
  it("a name of 1 and of 100 characters parses unchanged, and is not trimmed", () => {
    for (const name of ["x", "x".repeat(100), " ", ` ${"x".repeat(98)} `])
      expect(unwrap(parseScenario(setAt(example(), "name", name))).name).toBe(name);
  });

  it("an empty name and one of 101 characters each give one issue, at name", () => {
    for (const name of ["", "x".repeat(101), `${"x".repeat(100)} `])
      expectOnlyIssue(setAt(example(), "name", name), "name");
  });

  it("serialiseScenario does not validate: parseScenario rejects the document it writes", () => {
    expectOnlyIssue(serialiseScenario({ ...EXAMPLE_SCENARIO, name: "" }), "name");
  });
});

describe("P4 no issue message contains a string or number from the input", () => {
  // Invalid in every field: a fractional number, and an object holding a distinctive string.
  const NUMBER = 73_918_264.5;
  const TEXT = "Qx7 Marker!";
  const leaks = (issues: readonly ScenarioIssue[]): string[] =>
    issues.map((i) => i.message).filter((msg) => /73[ _.,]?918|Qx7|Marker/i.test(msg));

  for (const [name, make] of [
    ["the example", example],
    ["the example with a table card", exampleWithTableCard],
  ] as const)
    it(`a distinctive value in every field of ${name}`, () => {
      for (const path of leafPaths(make())) {
        for (const invalid of [NUMBER, { [TEXT]: TEXT }]) {
          const issues = issuesOf(setAt(make(), path, invalid));
          expect(issues.length, path).toBeGreaterThan(0);
          expect(leaks(issues), path).toEqual([]);
        }
        // A string is valid in free-text fields, so only the messages are checked.
        const result = parseScenario(setAt(make(), path, TEXT));
        if (!result.ok) expect(leaks(result.error), path).toEqual([]);
      }
    });

  it("a distinctive unknown key, and a distinctive value under it, in every object", () => {
    for (const path of objectPaths(example())) {
      const doc = example();
      (getAt(doc, path) as JsonObject)[TEXT] = TEXT;
      const issues = issuesOf(doc);
      expect(issues.length, path).toBeGreaterThan(0);
      expect(leaks(issues), path).toEqual([]);
    }
  });
});
