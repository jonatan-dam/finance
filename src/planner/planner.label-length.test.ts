// T029 planner Scenarios: the length of a label and of a scenario name is counted in UTF-16 code units
// (src/planner/SPEC.md § Rules › Plan validation rule 1, § Scenario document, § Name and label length;
// acceptance criteria P34, P35, P36 and the length invariant; E31 and E32 are in
// planner.examples.test.ts). T029 changes no behaviour, so these tests pass on the existing code.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, readJson, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  baselineB,
  changeA,
  EMOJI,
  EMOJI_100,
  EMOJI_101,
  errorOf,
  nok,
  pct,
  syntheticRules,
  tryEvaluate,
  unwrap,
} from "../../tests/helpers/planner.js";
import { applyChanges, type Change, type Plan, type PlannerError, parseScenario } from "./index.js";

const LABELLED = ["incomes", "debts", "fixedCosts", "categories"] as const;
type Labelled = (typeof LABELLED)[number];

/** Baseline B with `label` on the first item of one collection. */
function withLabel(key: Labelled, label: string): Plan {
  const plan = baselineB();
  return { ...plan, [key]: plan[key].map((item, i) => (i === 0 ? { ...item, label } : item)) };
}

const labelError = (key: Labelled, index = 0): PlannerError => ({
  kind: "invalid-plan",
  path: `${key}[${String(index)}].label`,
  rule: "label",
});

/** evaluateScenario accepts the plan, and applyChanges returns it unchanged. */
function expectValidPlan(plan: Plan): void {
  expect(tryEvaluate([], { plan }).ok).toBe(true);
  expect(applyChanges(plan, [])).toEqual({ ok: true, value: plan });
}

/** evaluateScenario and applyChanges both reject the plan with this error. */
function expectInvalidPlan(plan: Plan, error: PlannerError): void {
  expect(errorOf(tryEvaluate([], { plan }))).toEqual(error);
  expect(errorOf(applyChanges(plan, []))).toEqual(error);
}

/** The changes of the SPEC's example document that have a label, with their index. */
const DOCUMENT_LABELS = [
  ["add-loan", 0],
  ["add-income", 3],
  ["add-fixed-cost", 5],
] as const;
const labelPath = (index: number): string => `changes[${String(index)}].label`;

/** The SPEC's example document with the text at `path` replaced. */
const exampleWith = (path: string, text: string): JsonObject =>
  setAt(readJson("fixtures/planner/scenario-example.json") as JsonObject, path, text);

/** The document with `text` at `path` has exactly one issue, at `path`. */
function expectOnlyIssue(path: string, text: string): void {
  expect(errorOf(parseScenario(exampleWith(path, text))).map((i) => i.path)).toEqual([path]);
}

/** The document parses, and the label of change `index` is `text`, unchanged. */
function expectLabelKept(index: number, text: string): void {
  const scenario = unwrap(parseScenario(exampleWith(labelPath(index), text)));
  expect(scenario.changes[index]).toMatchObject({ label: text });
}

/** The document parses, and its name is `text`, unchanged. */
function expectNameKept(text: string): void {
  expect(unwrap(parseScenario(exampleWith("name", text))).name).toBe(text);
}

describe("P34 and P35: the two texts", () => {
  it("50 × 😀 is 100 code units and 50 code points; with x added, 101 and 51", () => {
    expect([EMOJI_100.length, Array.from(EMOJI_100).length]).toEqual([100, 50]);
    expect([EMOJI_101.length, Array.from(EMOJI_101).length]).toEqual([101, 51]);
  });
});

describe("P34 plan validation counts a label in UTF-16 code units", () => {
  for (const key of LABELLED) {
    it(`${key}: 100 code units are accepted by evaluateScenario and applyChanges`, () => {
      expectValidPlan(withLabel(key, EMOJI_100));
    });

    it(`${key}: 101 code units (51 code points) give invalid-plan, rule label, from both`, () => {
      expectInvalidPlan(withLabel(key, EMOJI_101), labelError(key));
    });
  }

  const added: [string, Labelled, (label: string) => Change][] = [
    ["add-loan", "debts", (label) => changeA({ label })],
    [
      "add-income",
      "incomes",
      (label) => ({
        kind: "add-income",
        id: "inc-new",
        label,
        grossMonthly: nok(50_000),
        card: { method: "percent", percent: pct("30") },
      }),
    ],
    [
      "add-fixed-cost",
      "fixedCosts",
      (label) => ({ kind: "add-fixed-cost", id: "fc-new", label, monthly: nok(1_000) }),
    ],
  ];
  it.each(added)("a label added by %s follows the same rule", (_, key, change) => {
    const index = baselineB()[key].length;
    const rules = syntheticRules(false);

    const accepted = [change(EMOJI_100)];
    expect(unwrap(applyChanges(baselineB(), accepted))[key][index]?.label).toBe(EMOJI_100);
    expect(tryEvaluate(accepted, { rules }).ok).toBe(true);

    const rejected = [change(EMOJI_101)];
    expect(errorOf(applyChanges(baselineB(), rejected))).toEqual(labelError(key, index));
    expect(errorOf(tryEvaluate(rejected, { rules }))).toEqual(labelError(key, index));
  });

  // Rule 1: the text is counted as given: not trimmed, normalised or checked for valid Unicode.
  it.each([
    ["U+00E5 (å) counts as 1", "\u00e5".repeat(100)],
    ["a letter and a combining ring count as 2", "a\u030a".repeat(50)],
    ["spaces at the ends count", ` ${"x".repeat(98)} `],
    ["an unpaired surrogate counts as 1", "\ud83d".repeat(100)],
  ])("%s: 100 code units are accepted, and one more is rejected", (_, text) => {
    expectValidPlan(withLabel("debts", text));
    expectInvalidPlan(withLabel("debts", `${text} `), labelError("debts"));
  });
});

describe("P35 the scenario document counts labels and the name in UTF-16 code units", () => {
  it.each(DOCUMENT_LABELS)("the label of %s: 100 code units parse unchanged", (_, index) => {
    expectLabelKept(index, EMOJI_100);
  });

  it.each(DOCUMENT_LABELS)("the label of %s: 101 code units give one issue", (_, index) => {
    expectOnlyIssue(labelPath(index), EMOJI_101);
  });

  it("the name: 100 code units parse unchanged", () => {
    expectNameKept(EMOJI_100);
  });

  it("the name: 101 code units give one issue", () => {
    expectOnlyIssue("name", EMOJI_101);
  });
});

describe("P36 invariant: a label or name is valid exactly when it has 1 to 100 UTF-16 code units", () => {
  /** A text and the number of code units it was built to have. */
  type Sized = { readonly text: string; readonly units: number };

  const oneUnit = fc.constantFrom("a", "Z", "7", " ", "-", "å", "€", "中");
  const twoUnits = fc.constantFrom(EMOJI, "\u{1f3e0}", "\u{10348}", "\u{20000}");

  /**
   * Texts of exactly `units` code units: 0 to 110, half of them next to a bound. About half of the
   * characters take two units, so texts a little over 100 units mostly have under 100 code points.
   */
  const sizedArb: fc.Arbitrary<Sized> = fc
    .oneof(fc.constantFrom(0, 1, 2, 99, 100, 101, 102), fc.integer({ min: 0, max: 110 }))
    .chain((units) =>
      fc
        .array(fc.tuple(fc.boolean(), oneUnit, twoUnits), { minLength: units, maxLength: units })
        .map((choices) => {
          let text = "";
          let left = units;
          for (const [wide, one, two] of choices) {
            if (left === 0) break;
            const takesTwo = wide && left >= 2;
            text += takesTwo ? two : one;
            left -= takesTwo ? 2 : 1;
          }
          return { text, units };
        }),
    );
  const isValid = ({ units }: Sized): boolean => units >= 1 && units <= 100;

  it("property: a plan label", () => {
    fc.assert(
      fc.property(fc.constantFrom(...LABELLED), sizedArb, (key, sized) => {
        const plan = withLabel(key, sized.text);
        if (isValid(sized)) expectValidPlan(plan);
        else expectInvalidPlan(plan, labelError(key));
      }),
    );
  });

  it("property: a document label", () => {
    fc.assert(
      fc.property(fc.constantFrom(...DOCUMENT_LABELS), sizedArb, ([, index], sized) => {
        if (isValid(sized)) expectLabelKept(index, sized.text);
        else expectOnlyIssue(labelPath(index), sized.text);
      }),
    );
  });

  it("property: the scenario name", () => {
    fc.assert(
      fc.property(sizedArb, (sized) => {
        if (isValid(sized)) expectNameKept(sized.text);
        else expectOnlyIssue("name", sized.text);
      }),
    );
  });
});
