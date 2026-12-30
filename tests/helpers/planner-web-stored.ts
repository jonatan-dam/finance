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
  StoredBaselineProblem,
  StoredBaselineSource,
  StoredBaselineView,
} from "../../src/planner-web/types.js";
import { elements, type HtmlElement, textContent } from "./html.js";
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
  /** The paragraphs after the first. */
  readonly after: readonly string[];
};

export const withAttribute = (root: HtmlElement, name: string): HtmlElement[] =>
  elements(root).filter((e) => e.attrs.has(name));

const texts = (found: readonly HtmlElement[]): string[] => found.map((e) => textContent(e).trim());

/** The one source block of a page. */
export function sourceBlock(root: HtmlElement): SourceBlock {
  const [element, ...more] = withAttribute(root, "data-baseline-sources");
  if (element === undefined || more.length > 0)
    throw new Error(`${element === undefined ? "no" : "more than one"} source block on the page`);
  const [months = "", ...after] = texts(elements(element, "p"));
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
    lines: texts(elements(element, "li")),
    after,
  };
}

/** The row with this `data-item`. */
export function sourceRow(block: SourceBlock, key: string): SourceRow {
  const [row, ...more] = block.rows.filter(([item]) => item === key);
  if (row === undefined || more.length > 0) throw new Error(`not one row ${key}`);
  return row;
}
