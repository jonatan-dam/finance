// T044 planner-web: the layout of the compare page (src/planner-web/SPEC.md § Scenario page, Layout;
// criteria W72 to W75, W78, W79, W82 and the page part of W80). The suggestions (W76, W77) are tested in
// planner-web.suggestions.test.ts, the stylesheet (W80, W81) in planner-web.stylesheet.test.ts, and the
// examples V1 to V3 and V8 to V11 in planner-web.layout-examples.test.ts. Expected amounts are the
// planner's own results in the SPEC's display form, or written out from the SPEC's examples. Amended by T045:
// the budget bars in the order of the parts (W72), and the words for the statuses (W79). The bars and the
// badges themselves are tested in planner-web.bars.test.ts.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  controlNames,
  elements,
  forms,
  type HtmlElement,
  parsePage,
  readableText,
  textLines,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineFails,
  CHANGE_KINDS,
  CHANGE_POSTS,
  cellElements,
  cells,
  expectedCells,
  expectSecurityHeaders,
  get,
  type Harness,
  kr,
  lockedFood,
  NBSP,
  page,
  post,
  SCN,
  type Session,
  seed,
  signedIn,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { DISCLAIMER } from "../../tests/helpers/planner-web-client.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ancestors,
  bandMarkup,
  bandTexts,
  byClass,
  childElements,
  expectedChecks,
  expectedFigures,
  FULL_TABLES,
  figuresOf,
  hasClass,
  headings,
  only,
  STATUS_WORDS,
  secondFigureRow,
  shownPage,
  summaryElements,
  summaryText,
  summaryTexts,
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
  netIncome,
  nok,
  plannerData,
  setRate,
} from "../../tests/helpers/planner.js";
import type { BudgetEdits, Change, Plan, PlannerContext } from "../planner/index.js";

const LOAN = changeA({ id: "new-loan-1" });
const MAX = Number.MAX_SAFE_INTEGER;

/** Baseline B with one more fixed cost, `fc-extra`. */
const withExtraCost = (monthly: Plan["fixedCosts"][number]["monthly"]): Plan => {
  const plan = baselineB();
  return {
    ...plan,
    fixedCosts: [...plan.fixedCosts, { id: "fc-extra", label: "extra", monthly }],
  };
};
const WITHOUT_CATEGORIES = baselineB({ categories: [] });
const REMOVE_EXTRA: Change = { kind: "remove-fixed-cost", fixedCostId: "fc-extra" };

type Case = {
  readonly changes?: readonly Change[];
  readonly edits?: BudgetEdits;
  readonly plan?: Plan;
  readonly context?: PlannerContext;
};

const show = ({ plan, context, ...scenario }: Case) =>
  shownPage(scenario, plan, context === undefined ? {} : { context });

/** Pages with an evaluation that differ in changes, edits, shortfall, categories and lending checks. */
const CASES: readonly (readonly [string, Case])[] = [
  ["no changes and no edits", {}],
  [
    "an added loan and locked lines",
    { changes: [LOAN], edits: { savings: nok(6_000), ...lockedFood(1_000_050) } },
  ],
  ["a shortfall", { changes: [LOAN, addFixedCost(nok(30_000), "new-cost-1")] }],
  ["no categories and no baseline debt", { plan: baselineB({ categories: [], debts: [] }) }],
  [
    "unknown lending facts",
    {
      changes: [LOAN],
      context: { data: plannerData({ unknown: LENDING_FACTS }), withholdingRules: null },
    },
  ],
];

/** The pages of a scenario that the planner does not evaluate, or whose baseline cannot be read. */
const ERRORS: readonly (readonly [string, string, (h: Harness) => void])[] = [
  [
    "a baseline error",
    "Baseline file not found",
    (h) => {
      seed(h, { changes: [LOAN] });
      baselineFails(h, "missing");
    },
  ],
  [
    "a planner error",
    "unknown-reference",
    (h) => {
      seed(h, { changes: [setRate("debt-999", "5")] });
    },
  ],
  [
    "amounts too large",
    "Amounts are too large to calculate",
    (h) => {
      const changes = ["new-cost-1", "new-cost-2"].map((id) => addFixedCost(m(MAX), id));
      seed(h, { changes });
    },
  ],
];

async function errorPage(prepare: (h: Harness) => void): Promise<HtmlElement> {
  const { h, s } = await signedIn();
  prepare(h);
  return page(h, at(SCN), s);
}

/** The page of a refused write. */
async function refusedPage(
  h: Harness,
  s: Session,
  rest: string,
  fields: Readonly<Record<string, string>>,
): Promise<HtmlElement> {
  const response = await post(h, at(SCN, rest), { revision: "1", ...fields }, s);
  expect(response.status).toBe(422);
  return parsePage(response.body);
}

const BAD_EDITS = { savings: "x", "category.cat-food": "1" };

// ---- W72 ----

const isForm =
  (rest: string) =>
  (e: HtmlElement): boolean =>
    e.tag === "form" && e.attrs.get("action") === at(SCN, rest);
const isHeading =
  (text: string) =>
  (e: HtmlElement): boolean =>
    /^h[1-6]$/.test(e.tag) && trimmed(e) === text;
const isLink =
  (start: string) =>
  (e: HtmlElement): boolean =>
    e.tag === "a" && (e.attrs.get("href") ?? "").startsWith(start);

type Part = readonly [name: string, is: (e: HtmlElement) => boolean];
const REFUSED: Part = ["messages of a refused write", (e) => hasClass(e, "errors")];
/** The first element of each part of § Layout, in its order. */
const PARTS: readonly Part[] = [
  ["1 heading with the name", (e) => e.tag === "h1" && trimmed(e) === "Example"],
  ["1 disclaimer", (e) => trimmed(e) === DISCLAIMER],
  ["2 summary band", (e) => hasClass(e, "summary")],
  ["2 budget bars", (e) => hasClass(e, "comparison")],
  ["3 Changes", isHeading("Changes")],
  ["3 links to the change forms", isLink(at(SCN, "/changes/new"))],
  ["4 Edit the budget", isHeading("Edit the budget")],
  ["4 edits form", isForm("/edits")],
  ["4 preview panel", (e) => e.attrs.get("id") === "preview"],
  ["5 Full tables", isHeading("Full tables")],
  ["5 tables", (e) => e.tag === "details" && summaryText(e) === "Budget a month"],
  ["6 Lending checks", isHeading("Lending checks")],
  ["6 checks", (e) => e.tag === "details" && summaryText(e).startsWith("stress-test.")],
  ["7 Interest deduction", isHeading("Interest deduction")],
  ["8 Rename", isHeading("Rename")],
  ["8 rename form", isForm("/rename")],
  ["8 Duplicate", isHeading("Duplicate")],
  ["8 duplicate form", isForm("/duplicate")],
  ["8 delete link", isLink(at(SCN, "/delete"))],
  ["8 link to all scenarios", (e) => e.tag === "a" && e.attrs.get("href") === "/"],
];

/** Every part is on the page, and their first elements come in the order of `parts`. */
function expectOrder(root: HtmlElement, parts: readonly Part[]): void {
  const all = elements(root);
  const found = parts.map(([name, is]) => ({ name, index: all.findIndex(is) }));
  expect(found.filter(({ index }) => index < 0)).toEqual([]);
  const inPageOrder = found.toSorted((a, b) => a.index - b.index).map(({ name }) => name);
  expect(inPageOrder).toEqual(parts.map(([name]) => name));
}

describe("W72 the parts of the compare page come in the order of § Layout", () => {
  it.each(CASES)("with an evaluation: %s", async (_name, c) => {
    expectOrder((await show(c)).root, PARTS);
  });

  it.each([
    ["edits", "/edits", BAD_EDITS],
    ["a rename", "/rename", { name: "" }],
  ] as const)(
    "after refused %s, the messages stand between the disclaimer and the band",
    async (_name, rest, fields) => {
      const { h, s } = await shownPage({ changes: [LOAN] });
      const root = await refusedPage(h, s, rest, fields);
      expectOrder(root, [...PARTS.slice(0, 2), REFUSED, ...PARTS.slice(2)]);
    },
  );

  it.each(CASES)(
    "each data-value path is there once, with the same text as before: %s",
    async (_name, c) => {
      const { root, ev } = await show(c);
      const paths = cellElements(root).map(([path]) => path);
      expect(paths.filter((path, i) => paths.indexOf(path) !== i)).toEqual([]);
      expect(cells(root)).toEqual(expectedCells(ev));
      expect(summaryElements(root).length, "the band is there too").toBe(10);
    },
  );
});

// ---- W73 ----

describe("W73 the summary band", () => {
  it.each(CASES)(
    "five figures with the planner's exact values in whole kroner: %s",
    async (_name, c) => {
      const { root, ev } = await show(c);
      expect(figuresOf(root)).toEqual(expectedFigures(ev));
    },
  );

  it("the headings, captions and data-summary paths, written out", async () => {
    const { root } = await shownPage({ changes: [LOAN] });
    expect(
      figuresOf(root).map((f) => [f.heading, f.amount[0], f.caption, f.difference[0]]),
    ).toEqual([
      ["Available", "scenario.budget.available", "Difference", "difference.available"],
      ["Not allocated", "scenario.budget.unallocated", "Difference", "difference.unallocated"],
      ["Income after tax", "scenario.netIncome", "Difference", "difference.netIncome"],
      ["Fixed costs", "scenario.fixedCostsTotal", "Difference", "difference.fixedCostsTotal"],
      ["Debt costs", "scenario.debtCostsTotal", "Difference", "difference.debtCostsTotal"],
    ]);
  });

  it("its heading and its note, and no other text outside the figures", async () => {
    const { root } = await shownPage({ changes: [LOAN] });
    expect(bandTexts(root)).toEqual([
      "Summary",
      "Amounts a month in the scenario. Differences are from the baseline.",
    ]);
    expect(headings(root).map(trimmed)).toContain("Summary");
  });

  it("a negative available amount has a minus, and amounts with øre are rounded from the exact value", async () => {
    const { root, ev } = await shownPage({
      changes: [LOAN, addFixedCost(m(2_750_050), "new-cost-1")],
    });
    expect(ev.scenario.budget.available, "test setup").toBe(-250_050);
    const [available, second, , fixedCosts] = figuresOf(root);
    expect(available?.amount[1]).toBe(`-2${NBSP}501${NBSP}kr`);
    expect(available?.difference[1]).toBe(`-29${NBSP}501${NBSP}kr`);
    expect(second?.amount[1]).toBe(`2${NBSP}501${NBSP}kr`);
    expect(fixedCosts?.amount[1]).toBe(`39${NBSP}501${NBSP}kr`);
    expect(fixedCosts?.difference[1]).toBe(`+27${NBSP}501${NBSP}kr`);
  });

  it("a scenario with no changes and no edits shows No change five times", async () => {
    const { root } = await shownPage();
    expect(figuresOf(root).map((f) => f.difference[1])).toEqual(Array(5).fill("No change"));
  });
});

// ---- W74 ----

describe("W74 the second figure: not allocated, or a shortfall", () => {
  const COST = addFixedCost(nok(30_000), "new-cost-1");
  const CHANGE_IN_AVAILABLE = "Change in available money";
  const ROWS: readonly (readonly [string, number, Case, readonly string[]])[] = [
    [
      "V3, a shortfall and no money left in the baseline",
      1,
      { changes: [LOAN, COST] },
      ["Shortfall", `5${NBSP}000${NBSP}kr`, "Difference", "shortfall", `+5${NBSP}000${NBSP}kr`],
    ],
    [
      "V5, a shortfall and money left in the baseline",
      2,
      { plan: WITHOUT_CATEGORIES, changes: [LOAN, COST] },
      [
        "Shortfall",
        `5${NBSP}000${NBSP}kr`,
        CHANGE_IN_AVAILABLE,
        "available",
        `-32${NBSP}000${NBSP}kr`,
      ],
    ],
    [
      "V4, money left on both sides",
      3,
      { plan: WITHOUT_CATEGORIES, changes: [LOAN] },
      [
        "Not allocated",
        `21${NBSP}000${NBSP}kr`,
        "Difference",
        "unallocated",
        `-2${NBSP}000${NBSP}kr`,
      ],
    ],
    [
      "V6, money left and a shortfall in the baseline",
      4,
      { plan: { ...withExtraCost(nok(30_000)), categories: [] }, changes: [REMOVE_EXTRA] },
      [
        "Not allocated",
        `23${NBSP}000${NBSP}kr`,
        CHANGE_IN_AVAILABLE,
        "available",
        `+30${NBSP}000${NBSP}kr`,
      ],
    ],
    [
      "V7, a shortfall in the baseline that went away",
      5,
      { plan: withExtraCost(nok(30_000)), changes: [REMOVE_EXTRA] },
      ["Shortfall", `0${NBSP}kr`, "Difference", "shortfall", `-3${NBSP}000${NBSP}kr`],
    ],
    [
      "V1, neither on either side",
      6,
      { changes: [LOAN] },
      ["Not allocated", `0${NBSP}kr`, "Difference", "unallocated", "No change"],
    ],
    // The exact øre decide, not the amount shown: 30 øre is a shortfall that shows as 0 kr.
    [
      "a shortfall of 30 øre",
      1,
      { changes: [addFixedCost(m(2_700_030), "new-cost-1")] },
      ["Shortfall", `0${NBSP}kr`, "Difference", "shortfall", `Under 1${NBSP}kr`],
    ],
    [
      "a shortfall of 30 øre in the baseline that went away",
      5,
      { plan: withExtraCost(m(2_700_030)), changes: [REMOVE_EXTRA] },
      ["Shortfall", `0${NBSP}kr`, "Difference", "shortfall", `Under 1${NBSP}kr`],
    ],
  ];

  it.each(ROWS)("%s (row %i of the table)", async (_name, row, c, expected) => {
    const { root, ev } = await show(c);
    expect(secondFigureRow(ev), "test setup").toBe(row);
    const [, second] = figuresOf(root);
    const [heading, amount, caption, of, difference] = expected;
    const path = heading === "Shortfall" ? "shortfall" : "unallocated";
    expect(second).toEqual({
      heading,
      amount: [`scenario.budget.${path}`, amount],
      caption,
      difference: [`difference.${String(of)}`, difference],
    });
  });
});

// ---- W75 ----

describe("W75 the band looks the same for every sign, and is there only with an evaluation", () => {
  it("a rise, a fall and no change of each figure: the same elements and attributes", async () => {
    const plan = baselineB({
      categories: [],
      incomes: [netIncome("inc-001", nok(40_000)), netIncome("inc-002", nok(5_000))],
    });
    const same = await show({ plan });
    const first = await show({
      plan,
      changes: [
        { kind: "remove-debt", debtId: "debt-001" },
        CHANGE_POSTS["add-income"].change,
        addFixedCost(nok(1_000), "new-cost-1"),
      ],
    });
    const second = await show({
      plan,
      changes: [
        LOAN,
        { kind: "remove-income", incomeId: "inc-002" },
        { kind: "remove-fixed-cost", fixedCostId: "fc-insurance" },
      ],
    });
    const signs = [same, first, second].map(({ ev: { difference: d } }) =>
      [d.available, d.unallocated, d.netIncome, d.fixedCostsTotal, d.debtCostsTotal].map(Math.sign),
    );
    expect(signs, "test setup").toEqual([
      [0, 0, 0, 0, 0],
      [1, 1, 1, 1, -1],
      [-1, -1, -1, -1, 1],
    ]);
    expect(bandMarkup(first.root)).toBe(bandMarkup(same.root));
    expect(bandMarkup(second.root)).toBe(bandMarkup(same.root));
  });

  it("a shortfall that rises, falls and stays: the same elements and attributes", async () => {
    const plan = withExtraCost(nok(30_000));
    const [same, rise, fall] = [
      await show({ plan }),
      await show({ plan, changes: [addFixedCost(nok(1_000), "new-cost-1")] }),
      await show({ plan, changes: [addFixedCost(nok(1_000), "new-cost-1"), REMOVE_EXTRA, LOAN] }),
    ];
    const signs = [same, rise, fall].map(({ ev }) => Math.sign(ev.difference.shortfall));
    expect(signs, "test setup").toEqual([0, 1, -1]);
    expect(bandMarkup(rise.root)).toBe(bandMarkup(same.root));
    expect(figuresOf(fall.root)[1]?.heading).toBe("Shortfall");
    expect(bandMarkup(fall.root)).toBe(bandMarkup(same.root));
  });

  it.each(ERRORS)(
    "%s: no band, and the error stands before Changes",
    async (_name, message, prepare) => {
      const root = await errorPage(prepare);
      expect(summaryElements(root)).toEqual([]);
      expect(byClass(root, "summary")).toEqual([]);
      const error = only(byClass(root, "errors"), "error");
      expect(readableText(error)).toContain(message);
      expectOrder(root, [
        ...PARTS.slice(0, 2),
        ["2 error", (e) => e === error],
        ["3 Changes", isHeading("Changes")],
        ["8 Rename", isHeading("Rename")],
      ]);
      const names = headings(root).map(trimmed);
      for (const name of ["Summary", "Full tables", "Lending checks", "Interest deduction"])
        expect(names).not.toContain(name);
    },
  );

  it("a refused write (422) shows the stored scenario's band", async () => {
    const { h, s, root, ev } = await shownPage({ changes: [LOAN], edits: lockedFood(1_000_000) });
    const added = { kind: "add-fixed-cost", label: "x", monthly: "x" };
    for (const [rest, fields] of [
      ["/edits", { ...BAD_EDITS, "category.cat-other": "9 000" }],
      ["/rename", { name: "" }],
      ["/changes/9/delete", {}],
    ] as const) {
      const refused = await refusedPage(h, s, rest, fields);
      expect(figuresOf(refused), rest).toEqual(expectedFigures(ev));
      expect(bandMarkup(refused), rest).toBe(bandMarkup(root));
    }
    // A refused change is shown again on its own form page, which has no band.
    expect(summaryElements(await refusedPage(h, s, "/changes", added))).toEqual([]);
  });
});

// ---- W78 ----

const tableIn = (details: HtmlElement): HtmlElement =>
  only(elements(details, "table"), "table in a details");

/** Which of the three full tables has the amount with this `data-value` path. */
const tableOf = (path: string): string | null => {
  if (/\.lending\.|^interestDeduction\./.test(path)) return null;
  if (/\.incomes\./.test(path)) return "Incomes a month";
  return /\.debts\.|\.firstYearInterestTotal$/.test(path) ? "Debts" : "Budget a month";
};

describe("W78 the three full tables are collapsible", () => {
  it.each(CASES)("their summary, aria-label and amounts: %s", async (_name, c) => {
    const { root, ev } = await show(c);
    const three = elements(root, "details").slice(0, 3);
    expect(three.map(summaryText)).toEqual(FULL_TABLES);
    const paths = Object.keys(expectedCells(ev));
    for (const details of three) {
      const table = tableIn(details);
      const name = summaryText(details);
      expect(table.attrs.get("aria-label")).toBe(name);
      expect(elements(table, "caption"), name).toEqual([]);
      const shown = cellElements(table).map(([path]) => path);
      expect(shown.sort(), name).toEqual(paths.filter((p) => tableOf(p) === name).sort());
    }
  });

  it("no details is open or holds a form, an input or an error, also after a save and a refused write", async () => {
    const { h, s, root } = await shownPage({ changes: [LOAN, changeO()] });
    const refused = await refusedPage(h, s, "/edits", BAD_EDITS);
    const saved = { savings: "5 000", revision: "1" };
    expect((await post(h, at(SCN, "/edits"), saved, s)).status).toBe(303);
    for (const shown of [root, refused, await page(h, at(SCN), s)]) {
      const all = elements(shown, "details");
      expect(all.length).toBeGreaterThan(3);
      for (const details of all) {
        expect([...details.attrs.keys()], summaryText(details)).not.toContain("open");
        const inside = elements(details);
        expect(inside.filter((e) => ["form", "input"].includes(e.tag))).toEqual([]);
        expect(inside.filter((e) => hasClass(e, "errors"))).toEqual([]);
      }
    }
  });
});

// ---- W79 ----

describe("W79 each lending check is collapsible, with its status in the summary", () => {
  const LENDING_CASES: readonly (readonly [string, Case, readonly string[]])[] = [
    [
      "pass, and a check that only the scenario has",
      { changes: [LOAN] },
      [
        "stress-test. Baseline: Pass. Scenario: Pass.",
        "debt-to-income. Baseline: Pass. Scenario: Pass.",
        "loan-to-value: new-loan-1. Scenario: Pass.",
      ],
    ],
    [
      "fail, on one side",
      { changes: [LOAN, addFixedCost(nok(20_000), "new-cost-1")] },
      [
        "stress-test. Baseline: Pass. Scenario: Fail.",
        "debt-to-income. Baseline: Pass. Scenario: Pass.",
        "loan-to-value: new-loan-1. Scenario: Pass.",
      ],
    ],
    [
      "unknown because of other debt, and not-applicable",
      { changes: [changeA({ id: "new-loan-1", propertyValue: null }), changeO()] },
      [
        "stress-test. Baseline: Pass. Scenario: Unknown.",
        "debt-to-income. Baseline: Pass. Scenario: Pass.",
        "loan-to-value: new-loan-1. Scenario: Not applicable.",
      ],
    ],
    [
      "unknown facts, on both sides",
      {
        changes: [LOAN],
        context: { data: plannerData({ unknown: LENDING_FACTS }), withholdingRules: null },
      },
      [
        "stress-test. Baseline: Unknown. Scenario: Unknown.",
        "debt-to-income. Baseline: Unknown. Scenario: Unknown.",
        "loan-to-value: new-loan-1. Scenario: Unknown.",
      ],
    ],
  ];

  it.each(LENDING_CASES)("the summaries: %s", async (_name, c, summaries) => {
    const { root, ev } = await show(c);
    expect(
      expectedChecks(ev).map((check) => check.summary),
      "test setup",
    ).toEqual(summaries);
    expect(summaryTexts(root)).toEqual([...FULL_TABLES, ...summaries]);
  });

  it.each(LENDING_CASES)(
    "inside are the status, reason, limit, actual and sources as before: %s",
    async (_name, c) => {
      const { root, ev } = await show(c);
      const checks = expectedChecks(ev);
      const shown = elements(root, "details").slice(3);
      expect(shown).toHaveLength(checks.length);
      const amount = (value: number | null): string => (value === null ? "-" : kr(value));
      for (const [i, { summary, baseline, scenario }] of checks.entries()) {
        const rows = elements(tableIn(shown[i] ?? root), "tr").map((tr) =>
          childElements(tr).map(textLines),
        );
        const row = (heading: string, lines: (check: NonNullable<typeof scenario>) => string[]) => [
          [heading],
          ...[baseline, scenario].map((check) => (check === undefined ? [] : lines(check))),
          [],
        ];
        expect(rows, summary).toEqual([
          [[], ["Baseline"], ["Scenario"], ["Difference"]],
          row("Status", (check) => [STATUS_WORDS[check.status]]),
          row("Reason", (check) => (check.reason === null ? [] : [check.reason])),
          row("Limit", (check) => [amount(check.limit)]),
          row("Actual", (check) => [amount(check.actual)]),
          row("Sources", (check) => check.sources.map(({ ref, label }) => `${ref} [${label}]`)),
        ]);
      }
    },
  );
});

// ---- W80, the page ----

describe("W80 every table on the compare page is in its own div.table-scroll", () => {
  /** Each table has a `div.table-scroll` around it, and that element has no other table. */
  function expectScroll(root: HtmlElement, count: number): void {
    const tables = elements(root, "table");
    expect(tables).toHaveLength(count);
    for (const table of tables) {
      const boxes = ancestors(table).filter((e) => hasClass(e, "table-scroll"));
      expect(boxes.map((e) => [e.tag, elements(e, "table").length])).toEqual([["div", 1]]);
    }
  }

  it("the edits form, the full tables and the lending checks, also after a refused write", async () => {
    const { h, s, root } = await shownPage({ changes: [LOAN] });
    expectScroll(root, 1 + 3 + 3);
    expectScroll(await refusedPage(h, s, "/edits", BAD_EDITS), 1 + 3 + 3);
  });

  it("the edits form of a page with a planner error", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [setRate("debt-999", "5")] });
    expectScroll(await page(h, at(SCN), s), 1);
  });
});

// ---- W82 ----

describe("W82 the forms, the script element, the preview panel and the CSP are as before", () => {
  const LOGOUT = ["/logout", ["csrf"]];
  const CHANGES = [
    [at(SCN, "/changes/0/move"), ["csrf", "direction", "revision"]],
    [at(SCN, "/changes/0/delete"), ["csrf", "revision"]],
    [at(SCN, "/changes/1/move"), ["csrf", "direction", "revision"]],
    [at(SCN, "/changes/1/delete"), ["csrf", "revision"]],
  ];
  const CATEGORIES = ["category.cat-food", "category.cat-other", "category.cat-transport"];
  const EDITS = [[at(SCN, "/edits"), [...CATEGORIES, "csrf", "revision", "savings"]]];
  const NAMES = [
    [at(SCN, "/rename"), ["csrf", "name", "revision"]],
    [at(SCN, "/duplicate"), ["csrf", "name"]],
  ];
  const SCRIPT = [
    ["type", "module"],
    ["src", "/client/planner.js"],
  ];
  /** The preview panel: its attributes, its texts and its empty body. */
  const PANEL = [
    [
      ["id", "preview"],
      ["class", "preview"],
      ["data-preview-source", at(SCN, "/evaluation")],
      ["hidden", ""],
    ],
    ["Preview", DISCLAIMER],
    [["data-preview-body"]],
  ];
  const STATES: readonly (readonly [string, readonly Change[], boolean])[] = [
    ["with an evaluation", [LOAN, addFixedCost(nok(30_000), "new-cost-1")], true],
    ["with a planner error", [LOAN, setRate("debt-999", "5")], true],
    ["with a baseline error", [LOAN, setRate("debt-001", "5")], false],
  ];

  it.each(STATES)("%s", async (_name, changes, loaded) => {
    const { h, s } = await signedIn();
    seed(h, { changes });
    if (!loaded) baselineFails(h, "missing");
    const response = await get(h, at(SCN), s);
    expectSecurityHeaders(response);
    const root = parsePage(response.body);

    expect(forms(root).map((f) => [f.action, controlNames(f)])).toEqual([
      LOGOUT,
      ...CHANGES,
      ...(loaded ? EDITS : []),
      ...NAMES,
    ]);
    expect(forms(root).every((f) => f.method === "post")).toBe(true);
    expect(
      elements(root)
        .filter((e) => e.attrs.has("data-preview"))
        .map((e) => [e.attrs.get("action"), e.attrs.get("data-preview")]),
    ).toEqual(loaded ? [[at(SCN, "/edits"), at(SCN, "/preview/edits")]] : []);

    expect(elements(root, "script").map((e) => [...e.attrs])).toEqual(loaded ? [SCRIPT] : []);
    const panels = elements(root, "section").filter((e) => e.attrs.get("id") === "preview");
    const shown = panels.map((panel) => [
      [...panel.attrs],
      textLines(panel),
      elements(panel, "div").map((e) => [...e.attrs.keys()]),
    ]);
    expect(shown).toEqual(loaded ? [PANEL] : []);
  });

  it("the links to the 10 change forms are still there with an evaluation", async () => {
    const { root } = await shownPage({ changes: [LOAN] });
    const hrefs = elements(root, "a").map((a) => a.attrs.get("href") ?? "");
    expect(hrefs.filter((href) => href.includes("/changes/new"))).toEqual(
      CHANGE_KINDS.map((kind) => at(SCN, `/changes/new?kind=${kind}`)),
    );
  });
});
