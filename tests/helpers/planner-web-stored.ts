// Shared helpers for the planner page with a baseline from stored data (src/planner-web/SPEC.md § Baseline from stored
// data, T132, T174). Test code only: "view V" of § Synthetic examples, changes to it, a fake `stored`, and a reader of
// the source block. Every value is invented.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { InstanceConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner
import type { Plan } from "../../src/planner/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner-baseline
import type { StoredBaseline } from "../../src/planner-baseline/index.js";
// eslint-disable-next-line no-restricted-imports -- index.ts does not export the types of the stored baseline
import type {
  BaselineItem,
  RouteName,
  StoredBaselineProblem,
  StoredBaselineSource,
  StoredBaselineView,
  WebResponse,
} from "../../src/planner-web/types.js";
import { elements, type HtmlElement, textContent } from "./html.js";
import { at, type Fields, get, type Harness, post, SCN, type Session } from "./planner-web.js";
import { build, type ChangeE2, inputE2 } from "./stored-baseline.js";

// ---- View V ----

/** The age of view V: today is 2026-05-10. */
export const AGE_V: StoredBaselineView["age"] = { days: 45, oldBefore: "2026-03-26" };

/** The label of a rule or the nickname of a loan, by its id in the config. */
function labelIn(config: InstanceConfig, id: string): string {
  const rules = config.planner_baseline;
  const named = [
    ...config.loans.map((loan) => ({ id: loan.id, label: loan.nickname })),
    ...(rules?.incomes ?? []),
    ...(rules?.fixed_costs ?? []),
    ...(rules?.categories ?? []),
  ].find((entry) => entry.id === id);
  if (named === undefined) throw new Error(`test setup: no rule or loan ${id}`);
  return named.label;
}

/** What `stored` gives for a built baseline: the same, with the labels of the absent items and the age. */
export const viewOf = (
  result: StoredBaseline,
  config: InstanceConfig,
  age = AGE_V,
): StoredBaselineView => ({
  ...result,
  absent: result.absent.map((item) => ({ ...item, label: labelIn(config, item.id) })),
  age,
  cards: [],
});

/** View V, or the view of E2 with a change of E3. */
export function viewV(change: ChangeE2 = {}): StoredBaselineView {
  const input = inputE2(change);
  return viewOf(build(input), input.config);
}

const keyOf = ({ list, id }: Pick<BaselineItem, "list" | "id">): string => `${list}.${id}`;

/** `view` with some fields of one item replaced; `key` is its `data-item`. The plan stays as it is. */
export function withItem(
  view: StoredBaselineView,
  key: string,
  change: Partial<Pick<BaselineItem, "origin" | "notes">>,
): StoredBaselineView {
  if (!view.items.some((item) => keyOf(item) === key)) throw new Error(`test setup: no ${key}`);
  const items = view.items.map((item) => (keyOf(item) === key ? { ...item, ...change } : item));
  return { ...view, items };
}

/** S6: nothing has been imported, so V has no item from records, and every rule is absent. */
export function viewNotImported(): StoredBaselineView {
  const view = viewV();
  const gone = new Set(view.items.filter((i) => i.origin.kind === "records").map(keyOf));
  const kept = <L extends BaselineItem["list"]>(list: L): Plan[L] =>
    (view.plan[list] as readonly { readonly id: string }[]).filter(
      ({ id }) => !gone.has(keyOf({ list, id })),
    ) as unknown as Plan[L];
  return {
    ...view,
    plan: {
      incomes: kept("incomes"),
      debts: kept("debts"),
      fixedCosts: kept("fixedCosts"),
      categories: kept("categories"),
      borrowers: kept("borrowers"),
    },
    months: { kind: "none", reason: "not-imported" },
    items: view.items.filter((item) => !gone.has(keyOf(item))),
    absent: [
      { list: "incomes", id: "inc-pay", label: "pay", reason: "no-months" },
      { list: "fixedCosts", id: "fc-rent", label: "rent", reason: "no-months" },
      { list: "categories", id: "cat-food", label: "food", reason: "no-months" },
    ],
    historyMonths: null,
    rest: null,
  };
}

/** A view whose plan is `plan`, with every item entered by hand and nothing old, missing or in doubt. */
export function viewOfPlan(plan: Plan): StoredBaselineView {
  const lists = ["incomes", "debts", "fixedCosts", "categories", "borrowers"] as const;
  return {
    plan,
    months: { kind: "counted", months: ["2026-02", "2026-03", "2026-04"], wanted: 3 },
    items: lists.flatMap((list) =>
      plan[list].map(
        ({ id }): BaselineItem => ({
          list,
          id,
          origin: { kind: "manual", stored: null },
          notes: [],
        }),
      ),
    ),
    absent: [],
    historyMonths: 3,
    rest: null,
    age: AGE_V,
    cards: [],
  };
}

// ---- Problems of `stored` ----

/** Each problem of § Errors and log with its line, those with a part once per part. */
export const PROBLEM_LINES: readonly (readonly [StoredBaselineProblem, string])[] = [
  ...(
    [
      ["imported-day", "imported day"],
      ["records", "records"],
      ["loan-balances", "loan balances"],
      ["card-balance", "card balance"],
    ] as const
  ).flatMap(([part, text]): (readonly [StoredBaselineProblem, string])[] => [
    [
      { kind: "storage", part, id: "acc-001" },
      `Stored data could not be read (${text} of acc-001). Reload the page to try again.`,
    ],
    [
      { kind: "stored-invalid", part, id: "acc-001" },
      `Stored data is not valid (${text} of acc-001)`,
    ],
  ]),
  [{ kind: "reserved-id" }, "Baseline file: the category id unsorted is reserved"],
  [
    { kind: "manual-history-empty", id: "cat-own" },
    "Baseline file: the category cat-own has no past months",
  ],
  [{ kind: "amount-out-of-range" }, "Amounts are too large to calculate"],
];

// ---- Routes that need the baseline ----

const NEW_COST = {
  kind: "add-fixed-cost",
  label: "new cost",
  monthly: "300",
  revision: "1",
} as const;
const SAVINGS = { savings: "6 000", revision: "1" } as const;

export type BaselineRoute = readonly [
  name: RouteName,
  method: "GET" | "POST",
  target: string,
  fields: Fields,
];

/** Every route that needs the baseline, on a stored scenario `SCN` at revision 1. */
export const BASELINE_ROUTES: readonly BaselineRoute[] = [
  ["list", "GET", "/", {}],
  ["show", "GET", at(SCN), {}],
  ["change-form", "GET", at(SCN, "/changes/new?kind=add-fixed-cost"), {}],
  ["edits", "POST", at(SCN, "/edits"), SAVINGS],
  ["change-add", "POST", at(SCN, "/changes"), NEW_COST],
  ["evaluation", "GET", at(SCN, "/evaluation"), {}],
  ["preview-edits", "POST", at(SCN, "/preview/edits"), SAVINGS],
  ["preview-change", "POST", at(SCN, "/preview/changes"), NEW_COST],
];

/** Those of `BASELINE_ROUTES` with these names, in the order of `names`. */
export const routesNamed = (...names: readonly RouteName[]): BaselineRoute[] =>
  names.map((name) => {
    const found = BASELINE_ROUTES.find((route) => route[0] === name);
    if (found === undefined) throw new Error(`test setup: no route ${name}`);
    return found;
  });

/** Sends the request of one of `BASELINE_ROUTES`. */
export const visit = (
  h: Harness,
  s: Session,
  [, method, target, fields]: BaselineRoute,
): Promise<WebResponse> => {
  const token = { "x-csrf-token": s.csrf };
  return method === "GET" ? get(h, target, s, token) : post(h, target, fields, s, token);
};

// ---- A fake `stored` ----

export type FakeStored = {
  readonly source: StoredBaselineSource;
  /** The plan of every call, oldest first. */
  readonly calls: Plan[];
  /** What the next calls give; an Error rejects. */
  answer: StoredBaselineView | StoredBaselineProblem | Error;
};

export function fakeStored(answer: FakeStored["answer"] = viewV()): FakeStored {
  const fake: FakeStored = {
    calls: [],
    answer,
    source: (manual) => {
      // Kept as it is: a copy with structuredClone would lose what makes a Rate a Rate.
      fake.calls.push(manual);
      const now = fake.answer;
      if (now instanceof Error) return Promise.reject(now);
      return Promise.resolve("kind" in now ? { ok: false, error: now } : { ok: true, value: now });
    },
  };
  return fake;
}

// ---- Reading the source block ----

/** `data-item`, then the text of each cell: Item, Amount, Source, Day or months, Notes. */
export type SourceRow = readonly string[];

export type SourceBlock = {
  readonly element: HtmlElement;
  /** The first paragraph. */
  readonly months: string;
  /** The column names. */
  readonly columns: readonly string[];
  readonly rows: readonly SourceRow[];
  /** The lines of "Not in the baseline" and then those of the stored money that is in no item. */
  readonly lines: readonly string[];
  /** The paragraphs after the first, without that of the card balances. */
  readonly after: readonly string[];
  /** The text of each `data-card` (T175). */
  readonly cards: readonly string[];
};

export const withAttribute = (root: HtmlElement, name: string): HtmlElement[] =>
  elements(root).filter((e) => e.attrs.has(name));

const texts = (found: readonly HtmlElement[]): string[] => found.map((e) => textContent(e).trim());

/** The one source block of a page. */
export function sourceBlock(root: HtmlElement): SourceBlock {
  const [element, ...more] = withAttribute(root, "data-baseline-sources");
  if (element === undefined || more.length > 0)
    throw new Error(`${element === undefined ? "no" : "more than one"} source block on the page`);
  const ofCards = new Set(
    withAttribute(element, "data-baseline-cards").flatMap((part) => elements(part)),
  );
  const outsideCards = (tag: string) => elements(element, tag).filter((e) => !ofCards.has(e));
  const [months = "", ...after] = texts(outsideCards("p"));
  const cellsOf = (row: HtmlElement) =>
    elements(row).filter(({ tag }) => tag === "td" || tag === "th");
  const [header] = elements(element, "tr");
  return {
    element,
    months,
    columns: header === undefined ? [] : texts(cellsOf(header)),
    rows: withAttribute(element, "data-item").map((row) => [
      row.attrs.get("data-item") ?? "",
      ...texts(cellsOf(row)),
    ]),
    lines: texts(outsideCards("li")),
    after,
    cards: texts(withAttribute(element, "data-card")),
  };
}

/** The row with this `data-item`. */
export function sourceRow(block: SourceBlock, key: string): SourceRow {
  const [row, ...more] = block.rows.filter(([item]) => item === key);
  if (row === undefined || more.length > 0) throw new Error(`not one row ${key}`);
  return row;
}
