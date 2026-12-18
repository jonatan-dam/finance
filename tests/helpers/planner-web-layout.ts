// Shared helpers for the planner-web layout tests (src/planner-web/SPEC.md § Scenario page, Layout; T044).
// Test code only: readers for the summary band, the edits form's suggestions and the collapsible sections
// of the compare page, and the band that § Layout asks for, written out independently of the module.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { rateToPercentString } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner
import type { Evaluation, Plan, Scenario, ScenarioEvaluation } from "../../src/planner/index.js";
import { elements, type HtmlElement, textContent } from "./html.js";
import { baselineB, unwrap } from "./planner.js";
import {
  at,
  evaluated,
  type Harness,
  type HarnessOver,
  page,
  SCN,
  type Session,
  seed,
  signedIn,
  wholeKr,
  wholeKrDifference,
} from "./planner-web.js";

// ---- A compare page with an evaluation ----

/** A plan as a version-1 baseline document. */
export function baselineDocument(plan: Plan): unknown {
  return {
    _synthetic: true,
    version: 1,
    incomes: plan.incomes.map(({ id, label, amount }) => {
      if (amount.kind === "net") return { id, label, net_monthly_ore: amount.monthly };
      const { card, monthly } = amount;
      return {
        id,
        label,
        gross_monthly_ore: monthly,
        card:
          card.method === "table"
            ? { method: card.method, table_number: card.tableNumber }
            : { method: card.method, percent: rateToPercentString(card.percent) },
      };
    }),
    debts: plan.debts.map((d) => ({
      id: d.id,
      label: d.label,
      balance_ore: d.balance,
      rate: rateToPercentString(d.annualRate),
      amortisation: d.amortisation,
      term:
        d.term.kind === "months"
          ? { kind: d.term.kind, months: d.term.months }
          : { kind: d.term.kind, payment_ore: d.term.payment },
      fee_per_payment_ore: d.feePerPayment,
      ...(d.creditLimit === null ? {} : { credit_limit_ore: d.creditLimit }),
    })),
    fixed_costs: plan.fixedCosts.map(({ id, label, monthly }) => ({
      id,
      label,
      monthly_ore: monthly,
    })),
    categories: plan.categories.map(({ id, label, pastMonthly }) => ({
      id,
      label,
      past_monthly_ore: pastMonthly,
    })),
    borrowers: plan.borrowers.map((b) => ({
      id: b.id,
      gross_yearly_ore: b.grossYearlyIncome,
      other_debt_ore: b.otherDebt,
    })),
  };
}

export type Shown = {
  readonly h: Harness;
  readonly s: Session;
  readonly root: HtmlElement;
  /** The planner's own result for the same input. */
  readonly ev: ScenarioEvaluation;
};

/** The compare page of a stored scenario on `plan` (baseline B when left out), next to the planner's result. */
export async function shownPage(
  over: Partial<Pick<Scenario, "changes" | "edits">> = {},
  plan: Plan = baselineB(),
  harness: Omit<HarnessOver, "baseline"> = {},
): Promise<Shown> {
  const { h, s } = await signedIn({ ...harness, baseline: baselineDocument(plan) });
  const ev = unwrap(evaluated(h, seed(h, over), plan));
  return { h, s, root: await page(h, at(SCN), s), ev };
}

// ---- Finding elements ----

export const hasClass = (element: HtmlElement, name: string): boolean =>
  (element.attrs.get("class") ?? "").split(/\s+/).includes(name);

export const byClass = (root: HtmlElement, name: string): HtmlElement[] =>
  elements(root).filter((e) => hasClass(e, name));

/** Every heading element h1 to h6, in document order. */
export const headings = (root: HtmlElement): HtmlElement[] =>
  elements(root).filter((e) => /^h[1-6]$/.test(e.tag));

export const trimmed = (element: HtmlElement): string => textContent(element).trim();

/** The elements around `element`, the closest first. */
export function ancestors(element: HtmlElement): HtmlElement[] {
  const found: HtmlElement[] = [];
  for (let e = element.parent; e !== null; e = e.parent) found.push(e);
  return found;
}

/** The one element of `found`; throws when there is not exactly one. */
export function only(found: readonly HtmlElement[], what: string): HtmlElement {
  const [first] = found;
  if (first === undefined || found.length > 1)
    throw new Error(`expected one ${what}, found ${String(found.length)}`);
  return first;
}

/** The child elements of `element`, without its texts. */
export const childElements = (element: HtmlElement): HtmlElement[] =>
  element.children.filter((c) => typeof c !== "string");

// ---- The summary band ----

export const summaryElements = (root: HtmlElement): HtmlElement[] =>
  elements(root).filter((e) => e.attrs.has("data-summary"));

/** One figure of the band: its texts, and the planner paths of its two amounts. */
export type Figure = {
  readonly heading: string;
  readonly amount: readonly [path: string, text: string];
  readonly caption: string;
  readonly difference: readonly [path: string, text: string];
};

/** The one `<section class="summary">`. */
export const bandOf = (root: HtmlElement): HtmlElement =>
  only(
    elements(root, "section").filter((e) => hasClass(e, "summary")),
    'section with class "summary"',
  );

/** The non-empty pieces of text below `element`, without those inside an element of `except`. */
export function texts(element: HtmlElement, except: readonly HtmlElement[]): string[] {
  return element.children.flatMap((c) => {
    if (typeof c === "string") return c.trim() === "" ? [] : [c.trim()];
    return except.includes(c) ? [] : texts(c, except);
  });
}

/** The band's figures: for each pair of amounts, the largest element around only those two. */
function figureElements(band: HtmlElement): HtmlElement[] {
  return summaryElements(band).flatMap((first, i) => {
    if (i % 2 === 1) return [];
    const around = ancestors(first).filter(
      (e) => ancestors(e).includes(band) && summaryElements(e).length === 2,
    );
    const box = around.at(-1);
    if (box === undefined) throw new Error("a figure of the band has no element of its own");
    return [box];
  });
}

/** The figures of the band in order. Each has its heading first, and no text but the stated parts. */
export function figuresOf(root: HtmlElement): Figure[] {
  return figureElements(bandOf(root)).map((box) => {
    const [amount, difference] = summaryElements(box);
    const [heading, caption, ...more] = texts(box, summaryElements(box));
    if (amount === undefined || difference === undefined) throw new Error("a figure lacks amounts");
    if (heading === undefined || caption === undefined || more.length > 0)
      throw new Error(`a figure needs exactly a heading and a caption: ${textContent(box)}`);
    if (!trimmed(box).startsWith(heading))
      throw new Error(`the heading ${heading} does not come first in its figure`);
    const read = (e: HtmlElement) => [e.attrs.get("data-summary") ?? "", textContent(e)] as const;
    return { heading, amount: read(amount), caption, difference: read(difference) };
  });
}

/** The band's texts outside its figures. */
export function bandTexts(root: HtmlElement): string[] {
  const band = bandOf(root);
  return texts(band, figureElements(band));
}

/** The band's elements with their attributes, without any text and without the values of `data-summary`. */
export function bandMarkup(root: HtmlElement): string {
  const markup = (element: HtmlElement): string => {
    const attrs = [...element.attrs].map(([k, v]) => (k === "data-summary" ? k : `${k}="${v}"`));
    const inside = childElements(element).map(markup).join("");
    return `<${[element.tag, ...attrs].join(" ")}>${inside}</${element.tag}>`;
  };
  return markup(bandOf(root));
}

type Total = "netIncome" | "fixedCostsTotal" | "debtCostsTotal";
type Left = "available" | "unallocated" | "shortfall";

const DIFFERENCE = "Difference";
const CHANGE_IN_AVAILABLE = "Change in available money";

const expectedFigure = (
  heading: string,
  [path, amount]: readonly [path: string, amount: number],
  caption: string,
  [of, difference]: readonly [path: string, amount: number],
): Figure => ({
  heading,
  amount: [`scenario.${path}`, wholeKr(amount)],
  caption,
  difference: [`difference.${of}`, wholeKrDifference(difference)],
});

/** The row, from 1 to 6, of § Layout's table for the second figure that holds for `ev`. */
export function secondFigureRow({ baseline, scenario }: ScenarioEvaluation): number {
  const left = (e: Evaluation): boolean => e.budget.unallocated > 0;
  const short = (e: Evaluation): boolean => e.budget.shortfall > 0;
  if (short(scenario)) return left(baseline) ? 2 : 1;
  if (left(scenario)) return short(baseline) ? 4 : 3;
  return short(baseline) ? 5 : 6;
}

/** The five figures that § Layout asks for, from the planner's exact values. */
export function expectedFigures(ev: ScenarioEvaluation): Figure[] {
  const { scenario, difference } = ev;
  const total = (heading: string, field: Total): Figure =>
    expectedFigure(heading, [field, scenario[field]], DIFFERENCE, [field, difference[field]]);
  const left = (heading: string, field: Left, caption: string, of: Left): Figure =>
    expectedFigure(heading, [`budget.${field}`, scenario.budget[field]], caption, [
      of,
      difference[of],
    ]);
  const second = [
    left("Shortfall", "shortfall", DIFFERENCE, "shortfall"),
    left("Shortfall", "shortfall", CHANGE_IN_AVAILABLE, "available"),
    left("Not allocated", "unallocated", DIFFERENCE, "unallocated"),
    left("Not allocated", "unallocated", CHANGE_IN_AVAILABLE, "available"),
    left("Shortfall", "shortfall", DIFFERENCE, "shortfall"),
    left("Not allocated", "unallocated", DIFFERENCE, "unallocated"),
  ][secondFigureRow(ev) - 1];
  if (second === undefined) throw new Error("no such row");
  return [
    left("Available", "available", DIFFERENCE, "available"),
    second,
    total("Income after tax", "netIncome"),
    total("Fixed costs", "fixedCostsTotal"),
    total("Debt costs", "debtCostsTotal"),
  ];
}

// ---- The edits form ----

/** What one input of the edits form holds; `placeholder` is null when it has none. */
export type EditsLine = { readonly value: string; readonly placeholder: string | null };

/** The text inputs of the one edits form, by name. */
export function editsLines(root: HtmlElement): Record<string, EditsLine> {
  const form = only(
    elements(root, "form").filter((f) => f.attrs.get("action") === at(SCN, "/edits")),
    "edits form",
  );
  const inputs = elements(form, "input").filter((e) => e.attrs.get("type") === "text");
  return Object.fromEntries(
    inputs.map((e) => [
      e.attrs.get("name") ?? "",
      { value: e.attrs.get("value") ?? "", placeholder: e.attrs.get("placeholder") ?? null },
    ]),
  );
}

/** The placeholder of every text input of the edits form, by name. */
export const placeholders = (root: HtmlElement): Record<string, string | null> =>
  Object.fromEntries(Object.entries(editsLines(root)).map(([k, v]) => [k, v.placeholder]));

/** The placeholder that § Layout asks for, by input name: the line's amount unless the line is edited. */
export function expectedPlaceholders(ev: ScenarioEvaluation): Record<string, string | null> {
  const { savings, categories } = ev.scenario.budget;
  const lines = [
    ["savings", savings] as const,
    ...categories.map((c) => [`category.${c.id}`, c] as const),
  ];
  return Object.fromEntries(
    lines.map(([name, { amount, edited }]) => [name, edited ? null : wholeKr(amount)]),
  );
}

// ---- The collapsible sections ----

export const FULL_TABLES = ["Budget a month", "Incomes a month", "Debts"] as const;

/** The text of an element without its `aria-hidden` elements, with each run of white space as one space. */
export function exposedText(element: HtmlElement): string {
  const read = (e: HtmlElement): string =>
    e.children
      .map((c) => {
        if (typeof c === "string") return c;
        return c.attrs.get("aria-hidden") === "true" ? "" : read(c);
      })
      .join("");
  return read(element).replace(/\s+/g, " ").trim();
}

/** A `details` element's `summary`, which must be its first child element. */
export function summaryOf(details: HtmlElement): HtmlElement {
  const [first] = childElements(details);
  if (first?.tag !== "summary") throw new Error("a details without a summary as its first element");
  return first;
}

/** The text of a `details` element's `summary`; since T045 without the symbols of the badges. */
export const summaryText = (details: HtmlElement): string => exposedText(summaryOf(details));

/** The `summary` texts of every `details` on the page, in order. */
export const summaryTexts = (root: HtmlElement): string[] =>
  elements(root, "details").map(summaryText);

type LendingCheck = Evaluation["lending"][number];

/** The word the page shows for each of the planner's statuses (§ Bars and badges; T045). */
export const STATUS_WORDS: Readonly<Record<LendingCheck["status"], string>> = {
  pass: "Pass",
  fail: "Fail",
  unknown: "Unknown",
  "not-applicable": "Not applicable",
};

/** One lending check of § Layout: its summary text and its two sides. */
export type ExpectedCheck = {
  readonly summary: string;
  readonly baseline: LendingCheck | undefined;
  readonly scenario: LendingCheck | undefined;
};

/** Every lending check of both sides: the baseline's in order, then those only the scenario has. */
export function expectedChecks(ev: ScenarioEvaluation): ExpectedCheck[] {
  const nameOf = (c: LendingCheck): string =>
    c.subject === null ? c.rule : `${c.rule}: ${c.subject}`;
  const [before, after] = [ev.baseline.lending, ev.scenario.lending];
  return [...new Set([...before, ...after].map(nameOf))].map((name) => {
    const baseline = before.find((c) => nameOf(c) === name);
    const scenario = after.find((c) => nameOf(c) === name);
    const summary = [
      `${name}.`,
      ...(baseline === undefined ? [] : [`Baseline: ${STATUS_WORDS[baseline.status]}.`]),
      ...(scenario === undefined ? [] : [`Scenario: ${STATUS_WORDS[scenario.status]}.`]),
    ].join(" ");
    return { summary, baseline, scenario };
  });
}
