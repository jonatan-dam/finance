// Shared helpers for the tests of the bars and badges on the compare page (src/planner-web/SPEC.md §
// Scenario page, Bars and badges; T045). Test code only: readers for what the page shows, and what the
// SPEC asks for, written out independently of the module from the planner's own result.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner
import type { Evaluation, ScenarioEvaluation } from "../../src/planner/index.js";
import { elements, type HtmlElement, textContent } from "./html.js";
import {
  ancestors,
  byClass,
  childElements,
  expectedChecks,
  hasClass,
  only,
  summaryText,
  texts,
  trimmed,
} from "./planner-web-layout.js";
import { wholeKr } from "./planner-web.js";

type LendingCheck = Evaluation["lending"][number];
export type Side = "baseline" | "scenario";
export const SIDES: readonly Side[] = ["baseline", "scenario"];
const SIDE_TEXT: Readonly<Record<Side, string>> = { baseline: "Baseline", scenario: "Scenario" };

// ---- Reading the page ----

/** Every element with `data-bar`, in document order. */
export const barElements = (root: HtmlElement): HtmlElement[] =>
  elements(root).filter((e) => e.attrs.has("data-bar"));

export const barPath = (element: HtmlElement): string => element.attrs.get("data-bar") ?? "";

/** Path and text of a `data-bar` element. */
export type BarText = readonly [path: string, text: string];
export const barText = (e: HtmlElement): BarText => [barPath(e), trimmed(e)];

/** The positions of one bar as the page gives them, for example `37.7%`; `limit` is null without a line. */
export type Drawing = {
  readonly x: string;
  readonly width: string;
  readonly axis: string;
  readonly limit: string | null;
};

/** The one position of a vertical line. */
function lineAt(line: HtmlElement): string {
  const [x1, x2] = [line.attrs.get("x1"), line.attrs.get("x2")];
  if (x1 === undefined || x1 !== x2) throw new Error("a line whose x1 and x2 are not equal");
  return x1;
}

/** What a `data-bar` element draws, or null when it has no `svg`. */
export function drawingOf(element: HtmlElement): Drawing | null {
  const svgs = elements(element, "svg");
  if (svgs.length === 0) return null;
  const svg = only(svgs, `svg in ${barPath(element)}`);
  const rect = only(elements(svg, "rect"), "rect");
  const limits = byClass(svg, "limit");
  return {
    x: rect.attrs.get("x") ?? "",
    width: rect.attrs.get("width") ?? "",
    axis: lineAt(only(byClass(svg, "axis"), "axis line")),
    limit: limits.length === 0 ? null : lineAt(only(limits, "limit line")),
  };
}

/** Every bar on the page by its path, null for one without an `svg`. */
export const drawings = (root: HtmlElement): Record<string, Drawing | null> =>
  Object.fromEntries(barElements(root).map((e) => [barPath(e), drawingOf(e)]));

/** The one `<section class="comparison">`. */
export const comparisonOf = (root: HtmlElement): HtmlElement =>
  only(
    elements(root, "section").filter((e) => hasClass(e, "comparison")),
    'section with class "comparison"',
  );

/** One row of the section: its `h3`, and the `data-bar` elements up to the next `h3`. */
export type Row = { readonly heading: string; readonly bars: readonly HtmlElement[] };

export function rowsOf(root: HtmlElement): Row[] {
  const rows: { heading: string; bars: HtmlElement[] }[] = [];
  for (const e of elements(comparisonOf(root))) {
    if (e.tag === "h3") rows.push({ heading: trimmed(e), bars: [] });
    if (!e.attrs.has("data-bar")) continue;
    const row = rows.at(-1);
    if (row === undefined) throw new Error("a bar before the first heading of a row");
    row.bars.push(e);
  }
  return rows;
}

/** The section's texts outside its rows: its heading and its note. */
export function comparisonTexts(root: HtmlElement): string[] {
  const section = comparisonOf(root);
  return texts(section, [...elements(section, "h3"), ...barElements(section)]);
}

/** One lending check on the page: its `details`, and the `data-bar` elements between it and the next check. */
export type ShownCheck = {
  readonly summary: string;
  readonly details: HtmlElement;
  readonly bars: readonly HtmlElement[];
};

/** The lending checks in document order. Throws for a bar that is before the first check or in a `details`. */
export function checksOf(root: HtmlElement): ShownCheck[] {
  const isLending = (e: HtmlElement): boolean => /^[a-z-]+[.:] /.test(summaryText(e));
  const checks: { summary: string; details: HtmlElement; bars: HtmlElement[] }[] = [];
  for (const e of elements(root)) {
    if (e.tag === "details" && isLending(e))
      checks.push({ summary: summaryText(e), details: e, bars: [] });
    if (!/^[a-z]+\.lending\./.test(e.attrs.get("data-bar") ?? "")) continue;
    const check = checks.at(-1);
    if (check === undefined) throw new Error("a lending bar before the first check");
    if (ancestors(e).some((a) => a.tag === "details"))
      throw new Error(`${barPath(e)} is inside a details`);
    check.bars.push(e);
  }
  return checks;
}

/** A badge: its tag, its class, the symbol in its one hidden `span`, and the text after that. */
export type Badge = readonly [tag: string, className: string, symbol: string, word: string];

export function badgeOf(element: HtmlElement): Badge {
  const hidden = only(childElements(element), "element in a badge");
  const before = element.children.slice(0, element.children.indexOf(hidden));
  if (hidden.tag !== "span" || hidden.attrs.get("aria-hidden") !== "true")
    throw new Error("a badge whose symbol is not in a span with aria-hidden");
  if (before.some((c) => typeof c === "string" && c.trim() !== ""))
    throw new Error("a badge whose symbol does not come first");
  const symbol = textContent(hidden).trim();
  const word = element.children.filter((c) => typeof c === "string").join("");
  return [element.tag, element.attrs.get("class") ?? "", symbol, word.trim()];
}

// ---- What the SPEC asks for ----

/** The scale of § Charts over `values`, in 1 000 units; the position of a value in per cent. */
function scale(values: readonly number[]): (value: number) => number {
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  return (v) => (hi === lo ? 0 : Math.round(((v - lo) / (hi - lo)) * 1000));
}

const percent = (units: number): string => `${String(units / 10)}%`;

function expectedDrawing(
  x: (value: number) => number,
  value: number,
  limit: number | null,
): Drawing {
  const [zero, end] = [x(0), x(value)];
  return {
    x: percent(Math.min(zero, end)),
    width: percent(Math.abs(end - zero)),
    axis: percent(zero),
    limit: limit === null ? null : percent(x(limit)),
  };
}

/** A side of a row or a check: its path, its text, the planner's amount and what is drawn. */
export type ExpectedBar = {
  readonly path: string;
  readonly text: string;
  readonly amount: number | null;
  readonly drawing: Drawing | null;
};
export type ExpectedRow = { readonly heading: string; readonly bars: readonly ExpectedBar[] };

/** The rows of § Bars and badges' first table, from the planner's exact amounts. */
export function expectedRows(ev: ScenarioEvaluation): ExpectedRow[] {
  type Amount = (e: Evaluation) => number | undefined;
  const row = (heading: string, path: string, amount: Amount) => ({ heading, path, amount });
  const { categories } = ev.baseline.budget;
  const added = ev.scenario.budget.categories.filter((c) => !categories.some((b) => b.id === c.id));
  const left = row("Not allocated", "budget.unallocated", (e) => e.budget.unallocated);
  const short = row("Shortfall", "budget.shortfall", (e) => e.budget.shortfall);
  const shown = [
    row("Fixed costs", "fixedCostsTotal", (e) => e.fixedCostsTotal),
    row("Debt costs", "debtCostsTotal", (e) => e.debtCostsTotal),
    row("Savings", "budget.savings.amount", (e) => e.budget.savings.amount),
    ...[...categories, ...added].map(({ id, label }) =>
      row(
        label,
        `budget.categories.${id}.amount`,
        (e) => e.budget.categories.find((c) => c.id === id)?.amount,
      ),
    ),
    ...[left, short].filter(({ amount }) => SIDES.some((side) => amount(ev[side]) !== 0)),
  ].map(({ heading, path, amount }) => ({
    heading,
    sides: SIDES.flatMap((side) => {
      const value = amount(ev[side]);
      return value === undefined ? [] : [{ side, path: `${side}.${path}`, value }];
    }),
  }));
  const x = scale(shown.flatMap(({ sides }) => sides.map(({ value }) => value)));
  return shown.map(({ heading, sides }) => ({
    heading,
    bars: sides.map(({ side, path, value }) => ({
      path,
      text: `${SIDE_TEXT[side]}: ${wholeKr(value)}`,
      amount: value,
      drawing: expectedDrawing(x, value, null),
    })),
  }));
}

/** The text of the lending table for one side of a check, after `Baseline: ` or `Scenario: `. */
function lendingText({ rule, status, reason, limit, actual }: LendingCheck): string {
  if (status === "unknown")
    return reason === "other-debt"
      ? "no amounts, the monthly cost of other debt is unknown"
      : "no amounts, a value from the lending rules is unknown";
  if (status === "not-applicable")
    return rule === "debt-to-income"
      ? "no amounts, no borrower is entered"
      : "no amounts, no property value is entered";
  const [of, than] = [wholeKr(actual ?? NaN), wholeKr(limit ?? NaN)];
  return rule === "stress-test"
    ? `${of} left, limit: at least ${than}`
    : `${of}, limit: at most ${than}`;
}

export type ExpectedCheckBars = {
  readonly summary: string;
  readonly bars: readonly ExpectedBar[];
};

/** The lending bars of § Bars and badges, for every check in the page's order. */
export function expectedLending(ev: ScenarioEvaluation): ExpectedCheckBars[] {
  return expectedChecks(ev).map((check) => {
    const sides = SIDES.flatMap((side) => {
      const c = check[side];
      return c === undefined ? [] : [{ side, c }];
    });
    const x = scale(sides.flatMap(({ c }) => [c.actual ?? 0, c.limit ?? 0]));
    return {
      summary: check.summary,
      bars: sides.map(({ side, c }) => ({
        path: `${side}.lending.${c.subject === null ? c.rule : `${c.rule}.${c.subject}`}`,
        text: `${SIDE_TEXT[side]}: ${lendingText(c)}`,
        amount: c.actual,
        drawing:
          c.status === "pass" || c.status === "fail"
            ? expectedDrawing(x, c.actual ?? NaN, c.limit)
            : null,
      })),
    };
  });
}

/** Every expected bar of the page, in document order. */
export const expectedBars = (ev: ScenarioEvaluation): ExpectedBar[] =>
  [...expectedRows(ev), ...expectedLending(ev)].flatMap(({ bars }) => bars);
