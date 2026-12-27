// T043 planner-web: whole kroner and signed differences on the compare page and in the preview panel
// (src/planner-web/SPEC.md § Scenario page; criteria W66 to W69 and W71, and the invariant that display
// rounding never changes a stored amount). The formatting functions (W63 to W65) are tested in
// planner-web.formatting.test.ts, the preview routes (W70) in planner-web.preview-routes.test.ts, and the
// examples X31 and X32 in planner-web.examples.test.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  control,
  elements,
  type Form,
  formTo,
  type HtmlElement,
  readableText,
  textContent,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineDocumentB,
  CHANGE_POSTS,
  cellElements,
  cells,
  type ChangeKind,
  differenceCells,
  evaluated,
  expectedCells,
  type Fields,
  kr,
  krDifference,
  lockedFood,
  NBSP,
  page,
  post,
  SCN,
  seed,
  signedIn,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  amount,
  BUDGET_LABEL,
  bars,
  chart,
  expectOnlyAllowedTexts,
  LENDING_LABEL,
  limitLines,
  type ResultResponse,
  result,
  shown,
  tableRows,
  type WireAmount,
} from "../../tests/helpers/planner-web-client.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addFixedCost,
  baselineB,
  changeA,
  changeO,
  m,
  nok,
  setRate,
  unwrap,
} from "../../tests/helpers/planner.js";
import type { BudgetEdits, Change } from "../planner/index.js";

const LOAN = changeA({ id: "new-loan-1" });

/** Baseline B where the past amounts have øre too. */
const oreBaseline = (): unknown =>
  setAt(
    setAt(
      baselineDocumentB() as JsonObject,
      "categories[0].past_monthly_ore",
      [600_050, 600_050, 600_050, 600_050],
    ),
    "categories[2].past_monthly_ore",
    [200_049, 200_049, 200_049, 200_049],
  );

// ---- Reading a table by its column headings ----

/** The closest element around `element` with this tag. */
function ancestor(element: HtmlElement, tag: string): HtmlElement {
  for (let e = element.parent; e !== null; e = e.parent) if (e.tag === tag) return e;
  throw new Error(`no <${tag}> around <${element.tag}>`);
}

const rowCells = (tr: HtmlElement): HtmlElement[] =>
  tr.children.filter((c) => typeof c !== "string").filter((c) => c.tag === "td" || c.tag === "th");

/** The cell of the row around `element` in the column with the heading `heading`. */
function cellInColumn(element: HtmlElement, heading: string): HtmlElement {
  const [headings] = elements(ancestor(element, "table"), "tr");
  const index = (headings === undefined ? [] : rowCells(headings)).findIndex(
    (c) => textContent(c).trim() === heading,
  );
  const cell = index < 0 ? undefined : rowCells(ancestor(element, "tr"))[index];
  if (cell === undefined) throw new Error(`no cell in a column ${heading}`);
  return cell;
}

/** The heading of the row around `element`: the text of its first cell. */
const rowHeading = (element: HtmlElement): string => {
  const [first] = rowCells(ancestor(element, "tr"));
  return first === undefined ? "" : textContent(first).trim();
};

/** The `data-value` element with this path; throws when there is not exactly one. */
function valueElement(root: HtmlElement, path: string): HtmlElement {
  const found = cellElements(root).filter(([p]) => p === path);
  const [only] = found;
  if (only === undefined || found.length > 1)
    throw new Error(`expected one ${path}, found ${String(found.length)}`);
  return only[1];
}

// ---- W66 ----

describe("W66 the compare page's tables show øre, and each difference its sign", () => {
  it("a difference of 30 øre shows +0,30 kr, not Under 1 kr", async () => {
    const { h, s } = await signedIn();
    seed(h, { edits: lockedFood(1_380_030) });
    const root = await page(h, at(SCN), s);
    expect(cells(root)).toMatchObject({
      "baseline.budget.categories.cat-food.amount": `13${NBSP}800,00${NBSP}kr`,
      "scenario.budget.categories.cat-food.amount": `13${NBSP}800,30${NBSP}kr`,
      "difference.categories.cat-food.amount": `+0,30${NBSP}kr`,
    });
    expect(readableText(root)).not.toContain("Under 1");
  });

  it("a scenario with a rise, a fall and no change: every element has the exact text of its side", async () => {
    const { h, s } = await signedIn({ baseline: oreBaseline() });
    const value = seed(h, {
      changes: [
        changeA({ id: "new-loan-1", principal: m(60_000_049) }),
        setRate("debt-001", "6"),
        addFixedCost(m(123_456), "new-cost-1"),
      ],
      edits: { savings: m(612_345), ...lockedFood(1_000_050) },
    });
    const { categories } = baselineB();
    const plan = baselineB({
      categories: categories.map((c, i) =>
        i === 1
          ? c
          : { ...c, pastMonthly: c.pastMonthly.map(() => m(i === 0 ? 600_050 : 200_049)) },
      ),
    });
    const ev = unwrap(evaluated(h, value, plan));
    const signs = differenceCells(ev).map(([, amount]) => Math.sign(amount));
    expect([...new Set(signs)].sort(), "test setup").toEqual([-1, 0, 1]);
    expect(cells(await page(h, at(SCN), s))).toEqual(expectedCells(ev));
  });
});

// ---- W67 ----

describe("W67 the rows Available and Not allocated have a difference, and other rows as before", () => {
  it("baseline B, change A: both elements are in their rows, under Difference", async () => {
    const { h, s } = await signedIn();
    // Every category is locked low, so that some money is not allocated.
    const low = { "cat-food": m(500_050), "cat-transport": m(0), "cat-other": m(0) };
    const ev = unwrap(evaluated(h, seed(h, { changes: [LOAN], edits: { categories: low } })));
    const exact = Object.fromEntries(differenceCells(ev));
    expect(exact["difference.unallocated"], "test setup").not.toBe(0);
    const root = await page(h, at(SCN), s);
    for (const [path, heading] of [
      ["difference.available", "Available"],
      ["difference.unallocated", "Not allocated"],
    ] as const) {
      const element = valueElement(root, path);
      expect(rowHeading(element)).toBe(heading);
      expect(textContent(element), path).toBe(krDifference(exact[path] ?? NaN));
      expect(textContent(cellInColumn(element, "Difference")).trim(), path).toBe(
        textContent(element),
      );
    }
  });

  it("a baseline without categories (planner E33): both fall by 2 000,00 kr", async () => {
    const baseline = setAt(baselineDocumentB() as JsonObject, "categories", []);
    const { h, s } = await signedIn({ baseline });
    seed(h, { changes: [LOAN] });
    expect(cells(await page(h, at(SCN), s))).toMatchObject({
      "baseline.budget.unallocated": `23${NBSP}000,00${NBSP}kr`,
      "scenario.budget.unallocated": `21${NBSP}000,00${NBSP}kr`,
      "difference.available": `-2${NBSP}000,00${NBSP}kr`,
      "difference.unallocated": `-2${NBSP}000,00${NBSP}kr`,
      "difference.savings": "No change",
      "difference.shortfall": "No change",
    });
  });

  it("single incomes and debts, past averages, limits and actuals have an empty difference cell", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [LOAN, setRate("debt-001", "6"), CHANGE_POSTS["add-income"].change] });
    const root = await page(h, at(SCN), s);
    const WITHOUT: readonly RegExp[] = [
      /^(?:baseline|scenario)\.incomes\./,
      /^(?:baseline|scenario)\.debts\./,
      /^(?:baseline|scenario)\.budget\..*\.pastAverage$/,
      /^(?:baseline|scenario)\.lending\..*\.limit$/,
      /^(?:baseline|scenario)\.lending\..*\.actual$/,
    ];
    for (const kind of WITHOUT) {
      const found = cellElements(root).filter(([path]) => kind.test(path));
      expect(found.length, `test setup: ${String(kind)}`).toBeGreaterThan(0);
      for (const [path, element] of found) {
        const cell = cellInColumn(element, "Difference");
        expect(textContent(cell).trim(), path).toBe("");
        expect(elements(cell), path).toEqual([]);
      }
    }
  });
});

// ---- W68 ----

/** What a browser posts when the user changes nothing: every named control with its filled-in value. */
const filledIn = (form: Form): Fields =>
  Object.fromEntries(form.controls.map(({ name, value }) => [name, value]));

describe("W68 the edits form: whole kroner in the overview, øre in the inputs", () => {
  it("In the scenario and Past average are in whole kroner beside an input with the locked øre", async () => {
    const { h, s } = await signedIn({ baseline: oreBaseline() });
    seed(h, {
      edits: {
        savings: m(612_345),
        categories: { "cat-food": m(1_000_050), "cat-other": m(49) },
      },
    });
    const form = formTo(await page(h, at(SCN), s), at(SCN, "/edits"));
    const line = (name: string): readonly [string, string, string] => {
      const input = elements(form.element, "input").find((e) => e.attrs.get("name") === name);
      if (input === undefined) throw new Error(`no input ${name}`);
      const text = (heading: string) => textContent(cellInColumn(input, heading)).trim();
      return [control(form, name).value, text("In the scenario"), text("Past average")];
    };
    expect(line("category.cat-food")).toEqual([
      `10${NBSP}000,50`,
      `10${NBSP}001${NBSP}kr`,
      `6${NBSP}001${NBSP}kr`,
    ]);
    expect(line("category.cat-other")).toEqual(["0,49", `0${NBSP}kr`, `2${NBSP}000${NBSP}kr`]);
    expect(line("savings").slice(0, 2)).toEqual([`6${NBSP}123,45`, `6${NBSP}123${NBSP}kr`]);
    // An open field stays empty: the rounded amount beside it is never an input value.
    expect(line("category.cat-transport")[0]).toBe("");
  });

  /** Posts the edits form as the page filled it in, and gives the stored documents before and after. */
  async function postedUnchanged(edits: BudgetEdits): Promise<{ before: unknown; after: unknown }> {
    const { h, s } = await signedIn();
    seed(h, { changes: [LOAN], edits });
    const before = h.repo.stored(SCN).document;
    const form = formTo(await page(h, at(SCN), s), at(SCN, "/edits"));
    expect((await post(h, form.action, filledIn(form), s)).status).toBe(303);
    return { before, after: h.repo.stored(SCN).document };
  }

  it("posting the form as the page filled it in leaves the stored edits unchanged", async () => {
    const { before, after } = await postedUnchanged({
      savings: m(612_345),
      categories: { "cat-food": m(1_000_050), "cat-other": m(49) },
    });
    expect(after).toEqual(before);
    expect(JSON.stringify(after), "the stored food amount in øre").toContain("1000050");
  });

  it("property: no amount of øre is rounded by showing and posting the form", async () => {
    const locked = fc.option(
      fc.oneof(fc.constantFrom(0, 1, 49, 50, 99, 100_050), fc.nat(100_000_000)).map(m),
      { nil: undefined },
    );
    await fc.assert(
      fc.asyncProperty(locked, locked, locked, async (savings, food, other) => {
        const categories = {
          ...(food === undefined ? {} : { "cat-food": food }),
          ...(other === undefined ? {} : { "cat-other": other }),
        };
        const { before, after } = await postedUnchanged({
          ...(savings === undefined ? {} : { savings }),
          ...(Object.keys(categories).length === 0 ? {} : { categories }),
        });
        expect(after).toEqual(before);
      }),
      { numRuns: 60 },
    );
  });
});

// ---- W69 ----

describe("W69 the descriptions of the changes show the typed amounts with øre", () => {
  /** The typed amounts of each change kind that has one, and their texts in the description. */
  const TYPED: readonly (readonly [ChangeKind, Fields, readonly string[]])[] = [
    [
      "add-loan",
      {
        principal: "600 000,49",
        fee: "45,50",
        property_value: "750 000,99",
        other_secured_debt: "1 000,01",
      },
      ["600 000,49", "45,50", "750 000,99", "1 000,01"],
    ],
    ["add-income", { gross_monthly: "50 000,50" }, ["50 000,50"]],
    ["add-fixed-cost", { monthly: "1 234,56" }, ["1 234,56"]],
    ["set-fixed-cost", { monthly: "12 000,30" }, ["12 000,30"]],
    [
      "set-borrower",
      { gross_yearly: "450 000,75", other_debt: "100 000,05" },
      ["450 000,75", "100 000,05"],
    ],
  ];

  it.each(TYPED)("%s", async (kind, typed, amounts) => {
    const { h, s } = await signedIn();
    seed(h);
    const fields = { ...CHANGE_POSTS[kind].fields, ...typed, kind, revision: "1" };
    expect((await post(h, at(SCN, "/changes"), fields, s)).status).toBe(303);
    const root = await page(h, at(SCN), s);
    // The only change: its description is in the smallest element around its delete form with an amount.
    let item: HtmlElement | null = formTo(root, at(SCN, "/changes/0/delete")).element;
    while (item !== null && !readableText(item).includes(`${NBSP}kr`)) item = item.parent;
    const text = item === null ? "" : readableText(item);
    expect(text, "test setup: only the list of changes").not.toContain("Results");
    for (const typedAmount of amounts)
      expect(text).toContain(`${typedAmount.replaceAll(" ", NBSP)}${NBSP}kr`);
  });

  it("the amount in a planner error is shown with øre too (§ Scenario page, the table of forms)", async () => {
    const tooHigh: Change = {
      kind: "add-income",
      id: "new-income-1",
      label: "new job",
      grossMonthly: nok(10_000_000),
      card: { method: "table", tableNumber: "9001" },
    };
    const { h, s } = await signedIn();
    const answer = evaluated(h, seed(h, { changes: [tooHigh] }));
    if (
      answer.ok ||
      answer.error.kind !== "withholding" ||
      answer.error.error.kind !== "above-table"
    )
      throw new Error("test setup: expected an above-table error");
    const text = readableText(await page(h, at(SCN), s));
    expect(text).toContain("above-table");
    expect(text).toContain(kr(answer.error.error.highestBasis));
  });
});

// ---- W71 ----

describe("W71 the preview panel shows the server's texts unchanged and draws the bars from the exact øre", () => {
  const exact = (ore: number, text: string): WireAmount => ({ ore, text: `${text}${NBSP}kr` });
  const NO_CHANGE: WireAmount = { ore: 0, text: "No change" };

  /** Amounts of at most 1 krone, so that a bar drawn from a rounded text would have another width. */
  const SMALL: ResultResponse = result({
    rows: [
      {
        key: "fixedCostsTotal",
        heading: "Fixed costs",
        baseline: exact(30, "0"),
        scenario: exact(100, "1"),
        difference: exact(70, "+1"),
        edited: false,
        inBudgetChart: true,
      },
      {
        key: "debtCostsTotal",
        heading: "Debt costs",
        baseline: exact(60, "1"),
        scenario: exact(60, "1"),
        difference: NO_CHANGE,
        edited: false,
        inBudgetChart: true,
      },
      {
        key: "budget.savings.amount",
        heading: "Savings",
        baseline: exact(10, "0"),
        scenario: exact(40, "0"),
        difference: exact(30, "Under 1"),
        edited: true,
        inBudgetChart: true,
      },
    ],
    lending: {
      baseline: [],
      scenario: [
        {
          key: "stress-test",
          heading: "stress-test",
          status: "fail",
          reason: null,
          limit: exact(80, "1"),
          actual: exact(60, "1"),
        },
      ],
    },
    deduction: amount(0),
  });

  it("the table shows each text as it came, No change and Under 1 kr included", async () => {
    const c = await shown(SMALL);
    expect(tableRows(c).map((tr) => tr.texts().filter((t) => t.trim() !== ""))).toEqual([
      ["Fixed costs", `0${NBSP}kr`, `1${NBSP}kr`, `+1${NBSP}kr`],
      ["Debt costs", `1${NBSP}kr`, `1${NBSP}kr`, "No change"],
      ["Savings", "edited", `0${NBSP}kr`, `0${NBSP}kr`, `Under 1${NBSP}kr`],
    ]);
    expectOnlyAllowedTexts(c, SMALL);
  });

  it("the budget chart: titles with the texts, widths from the øre", async () => {
    const c = await shown(SMALL);
    expect(bars(chart(c, BUDGET_LABEL)).map((b) => [b.title, b.x, b.width])).toEqual([
      [`Fixed costs, Baseline: 0${NBSP}kr`, 0, 300],
      [`Fixed costs, Scenario: 1${NBSP}kr`, 0, 1000],
      [`Debt costs, Baseline: 1${NBSP}kr`, 0, 600],
      [`Debt costs, Scenario: 1${NBSP}kr`, 0, 600],
      [`Savings, Baseline: 0${NBSP}kr`, 0, 100],
      [`Savings, Scenario: 0${NBSP}kr`, 0, 400],
    ]);
  });

  it("the lending chart: a failed check whose actual and limit show the same krone still has them apart", async () => {
    const c = await shown(SMALL);
    const svg = chart(c, LENDING_LABEL);
    expect(bars(svg).map((b) => [b.title, b.x, b.width])).toEqual([
      [`stress-test, Scenario: 1${NBSP}kr (limit 1${NBSP}kr)`, 0, 750],
    ]);
    expect(limitLines(svg).map((l) => l.getAttribute("x1"))).toEqual(["1000"]);
  });

  it("the server's own answer: food locked 30 øre above the suggestion (Z18), with other debt", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [LOAN, changeO()] });
    const fields = {
      savings: "",
      "category.cat-food": "13800,30",
      "category.cat-transport": "",
      "category.cat-other": "",
      revision: "1",
    };
    const response = await post(h, at(SCN, "/preview/edits"), fields, s, {
      "x-csrf-token": s.csrf,
    });
    const answer = JSON.parse(response.body) as ResultResponse;
    expect(answer.kind).toBe("result");
    const c = await shown(answer);
    const rows = new Map(
      tableRows(c).map((tr) => {
        const [heading = "", ...texts] = tr.texts().filter((t) => t.trim() !== "");
        return [heading, texts.filter((t) => t !== "edited")];
      }),
    );
    const food = `13${NBSP}800${NBSP}kr`;
    expect(rows.get("category cat-food")).toEqual([food, food, `Under 1${NBSP}kr`]);
    expect(rows.get("Debt costs")?.at(-1)).toBe(`+2${NBSP}000${NBSP}kr`);
    expect(rows.get("Available")?.at(-1)).toBe(`-2${NBSP}000${NBSP}kr`);
    expect(rows.get("Net income")?.at(-1)).toBe("No change");
    expect(bars(chart(c, BUDGET_LABEL)).map((b) => b.title)).toContain(
      `category cat-food, Scenario: ${food}`,
    );
    expectOnlyAllowedTexts(c, answer);
  });
});
