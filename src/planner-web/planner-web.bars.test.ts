// T045 planner-web: the bars and badges of the compare page (src/planner-web/SPEC.md § Scenario page, Bars
// and badges; criteria W83 to W89 and W91). The stylesheet (W90) is tested in
// planner-web.stylesheet.test.ts, and the examples U1 to U10 in planner-web.bars-examples.test.ts. Expected
// amounts are the planner's own results in the SPEC's display form.
// The parts of W86 and W91 that are about what was there before are in older tests: the "Status" row and the
// forms, the script element, the preview panel and the CSP (W79, W82) and the `data-value` and
// `data-summary` elements (W72, W73) in planner-web.layout.test.ts, `CLIENT_FILES` in
// planner-web.client-files.test.ts, and the exports in planner-web.exports.test.ts.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { elements, type HtmlElement, parsePage, textContent } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineFails,
  get,
  type Harness,
  lockedFood,
  NBSP,
  page,
  post,
  SCN,
  seed,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Badge,
  badgeOf,
  barElements,
  barPath,
  type BarText,
  barText,
  checksOf,
  comparisonOf,
  comparisonTexts,
  drawingOf,
  drawings,
  expectedBars,
  expectedLending,
  expectedRows,
  rowsOf,
  SIDES,
} from "../../tests/helpers/planner-web-bars.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { ResultResponse } from "../../tests/helpers/planner-web-client.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ancestors,
  bandOf,
  byClass,
  childElements,
  expectedChecks,
  hasClass,
  headings,
  only,
  type Shown,
  shownPage,
  summaryOf,
  trimmed,
} from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addFixedCost,
  baselineB,
  changeA,
  changeO,
  LENDING_FACTS,
  m,
  nok,
  plannerData,
  setRate,
} from "../../tests/helpers/planner.js";
import type { BudgetEdits, Change, Plan } from "../planner/index.js";

const LOAN = changeA({ id: "new-loan-1" });
const LTV = "loan-to-value.new-loan-1";

type Case = {
  readonly changes?: readonly Change[];
  readonly edits?: BudgetEdits;
  readonly plan?: Plan;
  /** Every lending fact is unknown. */
  readonly unknownFacts?: boolean;
};

const show = ({ plan, unknownFacts, ...scenario }: Case): Promise<Shown> => {
  const data = plannerData({ unknown: LENDING_FACTS });
  const harness = unknownFacts === true ? { context: { data, withholdingRules: null } } : {};
  return shownPage(scenario, plan, harness);
};

/** Baseline B with one more fixed cost, `fc-extra`. */
const withExtraCost = (monthly: Plan["fixedCosts"][number]["monthly"], over: Partial<Plan> = {}) =>
  baselineB({
    fixedCosts: [...baselineB().fixedCosts, { id: "fc-extra", label: "extra", monthly }],
    ...over,
  });
const REMOVE_EXTRA: Change = { kind: "remove-fixed-cost", fixedCostId: "fc-extra" };

const borrower = (grossYearlyIncome: Plan["borrowers"][number]["grossYearlyIncome"]) => [
  { id: "b1", grossYearlyIncome, otherDebt: m(0) },
];

/** Baseline B without any amount a month. */
const EMPTY_PLAN = baselineB({ incomes: [], debts: [], fixedCosts: [], categories: [] });

/** Pages with an evaluation that differ in changes, edits, rows, signs and statuses. */
const CASES: readonly (readonly [string, Case])[] = [
  ["no changes and no edits", {}],
  [
    "an added loan and locked lines",
    { changes: [LOAN], edits: { savings: nok(6_000), ...lockedFood(1_000_050) } },
  ],
  [
    "a shortfall and a failed stress test",
    { changes: [LOAN, addFixedCost(nok(30_000), "new-cost-1")] },
  ],
  ["money not allocated", { plan: baselineB({ categories: [] }), changes: [LOAN] }],
  [
    "a failed stress test on both sides",
    { plan: withExtraCost(nok(30_000)), changes: [LOAN, addFixedCost(nok(1), "new-cost-1")] },
  ],
  [
    "other debt and no property value",
    { changes: [changeA({ id: "new-loan-1", propertyValue: null }), changeO()] },
  ],
  ["unknown lending facts", { changes: [LOAN], unknownFacts: true }],
  ["no borrowers", { plan: baselineB({ borrowers: [] }) }],
  ["no amounts at all", { plan: EMPTY_PLAN }],
];

/** The pages of a scenario that the planner does not evaluate, or whose baseline cannot be read. */
const ERRORS: readonly (readonly [string, (h: Harness) => void])[] = [
  [
    "a baseline error",
    (h) => {
      baselineFails(h, "missing");
    },
  ],
  [
    "a planner error",
    (h) => {
      seed(h, { changes: [LOAN, setRate("debt-999", "5")] });
    },
  ],
  [
    "amounts too large",
    (h) => {
      const large = m(Number.MAX_SAFE_INTEGER);
      seed(h, { changes: ["new-cost-1", "new-cost-2"].map((id) => addFixedCost(large, id)) });
    },
  ],
];

const barTexts = (root: HtmlElement): BarText[] => barElements(root).map(barText);

// ---- Budget bars ----

describe('W83 the section "Baseline and scenario"', () => {
  it.each(CASES)("stands right after the summary band and before Changes: %s", async (_name, c) => {
    const { root } = await show(c);
    const all = elements(root);
    const band = bandOf(root);
    const section = comparisonOf(root);
    expect(all.indexOf(section)).toBe(all.indexOf(band) + elements(band).length + 1);
    const changes = only(
      headings(root).filter((e) => trimmed(e) === "Changes"),
      "heading Changes",
    );
    expect(all.indexOf(section)).toBeLessThan(all.indexOf(changes));
    expect(ancestors(changes)).not.toContain(section);
  });

  it("has its heading and its note, and no other text outside the rows", async () => {
    const { root } = await show({ changes: [LOAN] });
    expect(comparisonTexts(root)).toEqual([
      "Baseline and scenario",
      "Amounts a month. All bars have the same scale.",
    ]);
    expect(headings(comparisonOf(root)).map(trimmed)[0]).toBe("Baseline and scenario");
  });

  it.each(ERRORS)("%s: no section and no data-bar on the page", async (_name, breakIt) => {
    const { h, s, root } = await show({ changes: [LOAN] });
    expect(barElements(root).length, "the same page without the error").toBeGreaterThan(0);
    breakIt(h);
    const broken = await page(h, at(SCN), s);
    expect(byClass(broken, "errors"), "test setup").toHaveLength(1);
    expect(barElements(broken)).toEqual([]);
    expect(byClass(broken, "comparison")).toEqual([]);
  });

  it.each([
    ["edits", "/edits", { savings: "x", "category.cat-food": "1" }],
    ["a rename", "/rename", { name: "" }],
  ] as const)(
    "after refused %s (422), the bars are those of the stored scenario",
    async (_name, rest, fields) => {
      const { h, s, root, ev } = await show({ changes: [LOAN], edits: lockedFood(1_000_000) });
      const response = await post(h, at(SCN, rest), { revision: "1", ...fields }, s);
      expect(response.status).toBe(422);
      const refused = parsePage(response.body);
      expect(barTexts(refused)).toEqual(expectedBars(ev).map(({ path, text }) => [path, text]));
      expect(drawings(refused)).toEqual(drawings(root));
    },
  );
});

describe("W84 the rows of the budget bars", () => {
  it.each(CASES)(
    "each has its heading, and for each side the planner's exact value in whole kroner: %s",
    async (_name, c) => {
      const { root, ev } = await show(c);
      expect(
        rowsOf(root).map(({ heading, bars }) => ({ heading, bars: bars.map(barText) })),
      ).toEqual(
        expectedRows(ev).map(({ heading, bars }) => ({
          heading,
          bars: bars.map(({ path, text }) => [path, text]),
        })),
      );
    },
  );

  it("the headings and paths in the stated order, written out", async () => {
    const { root } = await show({ changes: [addFixedCost(nok(30_000), "new-cost-1")] });
    // Money left in the baseline and a shortfall in the scenario: both rows at the end are there.
    const withLeft = await show({
      plan: baselineB({ categories: [] }),
      changes: [addFixedCost(nok(30_000), "new-cost-1")],
    });
    const shown = ({ heading, bars }: ReturnType<typeof rowsOf>[number]) => [
      heading,
      ...bars.map(barPath),
    ];
    const both = (heading: string, path: string) => [
      heading,
      `baseline.${path}`,
      `scenario.${path}`,
    ];
    const first = [
      both("Fixed costs", "fixedCostsTotal"),
      both("Debt costs", "debtCostsTotal"),
      both("Savings", "budget.savings.amount"),
    ];
    const [left, short] = [
      both("Not allocated", "budget.unallocated"),
      both("Shortfall", "budget.shortfall"),
    ];
    expect(rowsOf(root).map(shown)).toEqual([
      ...first,
      both("category cat-food", "budget.categories.cat-food.amount"),
      both("category cat-transport", "budget.categories.cat-transport.amount"),
      both("category cat-other", "budget.categories.cat-other.amount"),
      short,
    ]);
    expect(rowsOf(withLeft.root).map(shown)).toEqual([...first, left, short]);
  });

  const NONE = baselineB({ categories: [] });
  /** Case, the two amounts in øre, and the texts of the row, or null when it is left out. */
  const EXACT: readonly (readonly [
    string,
    Case,
    "Not allocated" | "Shortfall",
    readonly [number, number],
    readonly string[] | null,
  ])[] = [
    [
      "a shortfall of 1 øre in the scenario",
      { changes: [addFixedCost(m(2_700_001), "new-cost-1")] },
      "Shortfall",
      [0, 1],
      [`Baseline: 0${NBSP}kr`, `Scenario: 0${NBSP}kr`],
    ],
    [
      "a shortfall of 1 øre in the baseline",
      { plan: withExtraCost(m(2_700_001)), changes: [REMOVE_EXTRA] },
      "Shortfall",
      [1, 0],
      [`Baseline: 0${NBSP}kr`, `Scenario: 0${NBSP}kr`],
    ],
    [
      "a shortfall of 50 øre in the scenario",
      { changes: [addFixedCost(m(2_700_050), "new-cost-1")] },
      "Shortfall",
      [0, 50],
      [`Baseline: 0${NBSP}kr`, `Scenario: 1${NBSP}kr`],
    ],
    [
      "no shortfall on either side",
      { changes: [addFixedCost(m(2_700_000), "new-cost-1")] },
      "Shortfall",
      [0, 0],
      null,
    ],
    [
      "1 øre not allocated in the scenario",
      {
        plan: withExtraCost(m(2_300_000), { categories: [] }),
        changes: [REMOVE_EXTRA, addFixedCost(m(2_299_999), "new-cost-1")],
      },
      "Not allocated",
      [0, 1],
      [`Baseline: 0${NBSP}kr`, `Scenario: 0${NBSP}kr`],
    ],
    [
      "1 øre not allocated in the baseline",
      {
        plan: withExtraCost(m(2_299_999), { categories: [] }),
        changes: [addFixedCost(m(1), "new-cost-1")],
      },
      "Not allocated",
      [1, 0],
      [`Baseline: 0${NBSP}kr`, `Scenario: 0${NBSP}kr`],
    ],
    [
      "nothing not allocated on either side",
      { plan: NONE, changes: [addFixedCost(m(2_300_000), "new-cost-1")], edits: {} },
      "Not allocated",
      [2_300_000, 0],
      [`Baseline: 23${NBSP}000${NBSP}kr`, `Scenario: 0${NBSP}kr`],
    ],
    ["every krone allocated on both sides", { changes: [LOAN] }, "Not allocated", [0, 0], null],
  ];

  it.each(EXACT)(
    "the exact øre decide whether the row is there: %s",
    async (_name, c, heading, amounts, expected) => {
      const { root, ev } = await show(c);
      const field = heading === "Shortfall" ? "shortfall" : "unallocated";
      expect(
        SIDES.map((side) => ev[side].budget[field]),
        "test setup",
      ).toEqual(amounts);
      const rows = rowsOf(root).filter((row) => row.heading === heading);
      expect(rows.map(({ bars }) => bars.map(trimmed))).toEqual(
        expected === null ? [] : [expected],
      );
    },
  );
});

describe("W85 the budget bars share one scale", () => {
  it.each(CASES)("x and width over all amounts of the section: %s", async (_name, c) => {
    const { root, ev } = await show(c);
    expect(rowsOf(root).flatMap(({ bars }) => bars.map((e) => [barPath(e), drawingOf(e)]))).toEqual(
      expectedRows(ev).flatMap(({ bars }) => bars.map(({ path, drawing }) => [path, drawing])),
    );
  });

  it("when every amount is 0, each bar is at 0% with width 0%", async () => {
    const { root } = await show({ plan: EMPTY_PLAN });
    const drawn = rowsOf(root).flatMap(({ bars }) => bars.map(drawingOf));
    expect(drawn).toEqual(Array(6).fill({ x: "0%", width: "0%", axis: "0%", limit: null }));
  });

  it("an amount that rounds to 0 units has width 0%, and its text still gives the amount", async () => {
    const { root } = await show({
      plan: baselineB({
        fixedCosts: [{ id: "fc-001", label: "small", monthly: nok(5) }],
        categories: [],
      }),
    });
    const [fixedCosts] = rowsOf(root);
    expect(fixedCosts?.bars.map((e) => [trimmed(e), drawingOf(e)?.width])).toEqual([
      [`Baseline: 5${NBSP}kr`, "0%"],
      [`Scenario: 5${NBSP}kr`, "0%"],
    ]);
  });
});

// ---- Lending badges and bars ----

/** The badge of each status, from the table in § Bars and badges. */
const BADGES = {
  pass: ["span", "badge badge-pass", "\u2713", "Pass"],
  fail: ["span", "badge badge-fail", "\u2717", "Fail"],
  unknown: ["span", "badge badge-unknown", "?", "Unknown"],
  "not-applicable": ["span", "badge badge-not-applicable", "\u2013", "Not applicable"],
} as const satisfies Readonly<Record<string, Badge>>;

describe("W86 each status in a check's summary is a badge", () => {
  it.each(CASES)("one badge for each side that has the check: %s", async (_name, c) => {
    const { root, ev } = await show(c);
    const expected = expectedChecks(ev).map(({ summary, baseline, scenario }) => ({
      summary,
      badges: [baseline, scenario].flatMap((side) =>
        side === undefined ? [] : [BADGES[side.status]],
      ),
    }));
    const shown = checksOf(root).map(({ summary, details }) => ({
      summary,
      badges: byClass(summaryOf(details), "badge").map(badgeOf),
    }));
    expect(shown).toEqual(expected);
    expect(byClass(root, "badge"), "no badge anywhere else").toHaveLength(
      expected.flatMap(({ badges }) => badges).length,
    );
  });

  it("the four statuses, and a check that only the scenario has, written out", async () => {
    const failed = await show({ changes: [LOAN, addFixedCost(nok(20_000), "new-cost-1")] });
    const open = await show({
      changes: [changeA({ id: "new-loan-1", propertyValue: null }), changeO()],
    });
    const badges = ({ root }: Shown) =>
      checksOf(root).map(({ summary, details }) => [
        summary,
        ...byClass(summaryOf(details), "badge").map((e) => badgeOf(e).slice(1)),
      ]);
    expect(badges(failed)).toEqual([
      [
        "stress-test. Baseline: Pass. Scenario: Fail.",
        ["badge badge-pass", "✓", "Pass"],
        ["badge badge-fail", "✗", "Fail"],
      ],
      [
        "debt-to-income. Baseline: Pass. Scenario: Pass.",
        ["badge badge-pass", "✓", "Pass"],
        ["badge badge-pass", "✓", "Pass"],
      ],
      ["loan-to-value: new-loan-1. Scenario: Pass.", ["badge badge-pass", "✓", "Pass"]],
    ]);
    expect(badges(open)).toEqual([
      [
        "stress-test. Baseline: Pass. Scenario: Unknown.",
        ["badge badge-pass", "✓", "Pass"],
        ["badge badge-unknown", "?", "Unknown"],
      ],
      [
        "debt-to-income. Baseline: Pass. Scenario: Pass.",
        ["badge badge-pass", "✓", "Pass"],
        ["badge badge-pass", "✓", "Pass"],
      ],
      [
        "loan-to-value: new-loan-1. Scenario: Not applicable.",
        ["badge badge-not-applicable", "–", "Not applicable"],
      ],
    ]);
  });
});

describe("W87 each side of each check has one data-bar element with its text", () => {
  it.each(CASES)(
    "after the check's details and before the next check, the baseline first: %s",
    async (_name, c) => {
      const { root, ev } = await show(c);
      expect(
        checksOf(root).map(({ summary, bars }) => ({ summary, bars: bars.map(barText) })),
      ).toEqual(
        expectedLending(ev).map(({ summary, bars }) => ({
          summary,
          bars: bars.map(({ path, text }) => [path, text]),
        })),
      );
      // Right after the details: no other element than one around the bar stands in between.
      const all = elements(root);
      for (const { summary, details, bars } of checksOf(root)) {
        const [firstBar] = bars;
        if (firstBar === undefined) throw new Error(`no bar for ${summary}`);
        const between = all.slice(
          all.indexOf(details) + elements(details).length + 1,
          all.indexOf(firstBar),
        );
        expect(
          between.filter((e) => !ancestors(firstBar).includes(e)),
          summary,
        ).toEqual([]);
      }
    },
  );

  const NO_PROPERTY = changeA({ id: "new-loan-1", propertyValue: null });
  /** A case for every row of the text table, and the text with U+0020 for each space. */
  const TEXTS: readonly (readonly [string, Case, string, string])[] = [
    [
      "debt to income, pass",
      { changes: [LOAN] },
      "scenario.lending.debt-to-income",
      "Scenario: 720 000 kr, limit: at most 4 000 000 kr",
    ],
    [
      "debt to income, fail",
      { plan: baselineB({ borrowers: borrower(nok(100_000)) }), changes: [LOAN] },
      "scenario.lending.debt-to-income",
      "Scenario: 720 000 kr, limit: at most 400 000 kr",
    ],
    [
      "loan to value, pass",
      { changes: [LOAN] },
      `scenario.lending.${LTV}`,
      "Scenario: 600 000 kr, limit: at most 600 000 kr",
    ],
    [
      "loan to value, fail by 1 øre, where both show the same whole krone",
      { changes: [changeA({ id: "new-loan-1", otherSecuredDebt: m(1) })] },
      `scenario.lending.${LTV}`,
      "Scenario: 600 000 kr, limit: at most 600 000 kr",
    ],
    [
      "stress test, pass",
      { changes: [LOAN] },
      "baseline.lending.stress-test",
      "Baseline: 16 200 kr left, limit: at least 0 kr",
    ],
    [
      "stress test, fail",
      { changes: [LOAN, addFixedCost(nok(20_000), "new-cost-1")] },
      "scenario.lending.stress-test",
      "Scenario: -9 800 kr left, limit: at least 0 kr",
    ],
    [
      "unknown, a fact",
      { changes: [LOAN], unknownFacts: true },
      "baseline.lending.debt-to-income",
      "Baseline: no amounts, a value from the lending rules is unknown",
    ],
    [
      "unknown, other debt",
      { changes: [changeO()] },
      "scenario.lending.stress-test",
      "Scenario: no amounts, the monthly cost of other debt is unknown",
    ],
    [
      "not applicable, debt to income",
      { plan: baselineB({ borrowers: [] }) },
      "baseline.lending.debt-to-income",
      "Baseline: no amounts, no borrower is entered",
    ],
    [
      "not applicable, loan to value",
      { changes: [NO_PROPERTY] },
      `scenario.lending.${LTV}`,
      "Scenario: no amounts, no property value is entered",
    ],
  ];

  it.each(TEXTS)("the text, written out: %s", async (_name, c, path, text) => {
    const { root } = await show(c);
    const bar = only(
      barElements(root).filter((e) => barPath(e) === path),
      path,
    );
    expect(trimmed(bar).replaceAll(NBSP, " ")).toBe(text);
  });

  it("a check that fails by 1 øre has the badge Fail, though both amounts look the same", async () => {
    const { root } = await show({
      changes: [changeA({ id: "new-loan-1", otherSecuredDebt: m(1) })],
    });
    const summaries = checksOf(root).map(({ summary }) => summary);
    expect(summaries).toContain("loan-to-value: new-loan-1. Scenario: Fail.");
  });
});

describe("W88 a bar and a limit line for exactly the sides with pass or fail", () => {
  it.each(CASES)("on the scale over that check's amounts on both sides: %s", async (_name, c) => {
    const { root, ev } = await show(c);
    expect(
      checksOf(root).map(({ summary, bars }) => [
        summary,
        bars.map((e) => [barPath(e), drawingOf(e)]),
      ]),
    ).toEqual(
      expectedLending(ev).map(({ summary, bars }) => [
        summary,
        bars.map(({ path, drawing }) => [path, drawing]),
      ]),
    );
  });

  it("a negative actual on both sides: the limit 0 and the axis are at 100%", async () => {
    const { root, ev } = await show({
      plan: withExtraCost(nok(26_200)),
      changes: [addFixedCost(nok(10_000), "new-cost-1")],
    });
    const actual = SIDES.map((side) => ev[side].lending[0]?.actual);
    expect(actual, "test setup").toEqual([nok(-10_000), nok(-20_000)]);
    expect(drawings(root)).toMatchObject({
      "baseline.lending.stress-test": { x: "50%", width: "50%", axis: "100%", limit: "100%" },
      "scenario.lending.stress-test": { x: "0%", width: "100%", axis: "100%", limit: "100%" },
    });
  });

  it("actual 0 and limit 0 on both sides: a bar of width 0% with its limit line at 0%", async () => {
    const { root, ev } = await show({ plan: withExtraCost(nok(16_200)) });
    const checks = SIDES.map((side) => ev[side].lending[0]);
    expect(checks, "test setup").toMatchObject(Array(2).fill({ status: "pass", actual: 0 }));
    const zero = { x: "0%", width: "0%", axis: "0%", limit: "0%" };
    expect(drawings(root)).toMatchObject({
      "baseline.lending.stress-test": zero,
      "scenario.lending.stress-test": zero,
    });
  });
});

// ---- Drawing ----

/** 0% to 100% with at most one decimal, without a needless zero. */
const PER_CENT = /^(?:100|[1-9]?\d(?:\.[1-9])?)%$/;
const HORIZONTAL = ["x", "width", "x1", "x2"] as const;

describe("W89 every svg that the server sends", () => {
  it.each(CASES)(
    "stands in a data-bar element, is hidden from screen readers and has no text: %s",
    async (_name, c) => {
      const { root, ev } = await show(c);
      const svgs = elements(root, "svg");
      expect(svgs).toHaveLength(expectedBars(ev).filter(({ drawing }) => drawing !== null).length);
      for (const svg of svgs) {
        const bar = only(
          ancestors(svg).filter((e) => e.attrs.has("data-bar")),
          "data-bar element around an svg",
        );
        expect(svg.attrs.get("aria-hidden"), barPath(bar)).toBe("true");
        expect(textContent(svg).trim(), barPath(bar)).toBe("");
        expect(elements(svg, "title"), barPath(bar)).toEqual([]);
      }
      // The text next to it carries the meaning, so it is hidden from nobody.
      for (const bar of barElements(root))
        for (const e of [bar, ...ancestors(bar)]) {
          expect(e.attrs.has("aria-hidden"), barPath(bar)).toBe(false);
          expect(e.attrs.has("hidden"), barPath(bar)).toBe(false);
        }
    },
  );

  it.each(CASES)("has its parts and classes in the stated order: %s", async (_name, c) => {
    const { root, ev } = await show(c);
    const parts = barElements(root).map((bar) => [
      barPath(bar),
      elements(bar, "svg").map((svg) =>
        childElements(svg).map((e) => [e.tag, e.attrs.get("class"), elements(e).length]),
      ),
    ]);
    expect(parts).toEqual(
      expectedBars(ev).map(({ path, drawing }) => {
        const axis = ["line", "axis", 0];
        const bar = ["rect", path.startsWith("baseline.") ? "bar baseline" : "bar scenario", 0];
        if (drawing === null) return [path, []];
        return [path, [drawing.limit === null ? [axis, bar] : [axis, bar, ["line", "limit", 0]]]];
      }),
    );
  });

  it.each(CASES)(
    "has every horizontal position in per cent, and no element has a style: %s",
    async (_name, c) => {
      const { root } = await show(c);
      const positions = elements(root, "svg").flatMap((svg) =>
        elements(svg).flatMap((e) => HORIZONTAL.flatMap((name) => e.attrs.get(name) ?? [])),
      );
      expect(positions.length).toBeGreaterThan(0);
      expect(positions.filter((value) => !PER_CENT.test(value))).toEqual([]);
      expect(elements(root).filter((e) => e.attrs.has("style"))).toEqual([]);
    },
  );
});

// ---- Unchanged ----

describe("W91 the rest of the page and the preview are as before", () => {
  it.each(CASES)("each data-bar value is on the page once, in page order: %s", async (_name, c) => {
    const { root, ev } = await show(c);
    const paths = barElements(root).map(barPath);
    expect(paths.filter((path, i) => paths.indexOf(path) !== i)).toEqual([]);
    expect(paths).toEqual(expectedBars(ev).map(({ path }) => path));
  });

  it("a bar is no data-value or data-summary element, and holds none", async () => {
    const { root } = await show({ changes: [LOAN] });
    const bars = barElements(root);
    expect(bars.length).toBeGreaterThan(0);
    const inBars = bars.flatMap((bar) => [bar, ...elements(bar)]);
    expect(inBars.filter((e) => e.attrs.has("data-value") || e.attrs.has("data-summary"))).toEqual(
      [],
    );
  });

  it("the preview still gets the planner's own status words", async () => {
    const { h, s, root, ev } = await show({
      changes: [
        changeA({ id: "new-loan-1", propertyValue: null }),
        changeA({ id: "new-loan-2", otherSecuredDebt: nok(1) }),
        changeO(),
      ],
    });
    const response = await get(h, at(SCN, "/evaluation"), s);
    const { lending } = JSON.parse(response.body) as ResultResponse;
    for (const side of SIDES)
      expect(lending[side].map(({ status }) => status)).toEqual(
        ev[side].lending.map(({ status }) => status),
      );
    expect(lending.scenario.map(({ status }) => status)).toEqual([
      "unknown",
      "pass",
      "not-applicable",
      "fail",
    ]);
    const panel = only(
      elements(root, "section").filter((e) => hasClass(e, "preview")),
      "preview panel",
    );
    expect(barElements(panel)).toEqual([]);
    expect(byClass(panel, "badge")).toEqual([]);
  });
});
