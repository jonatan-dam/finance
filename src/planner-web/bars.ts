// The bars of the compare page, drawn by the server (SPEC § Scenario page, Bars and badges; T045). Every
// text is an amount of the planner in whole kroner. Numbers from the scale are geometry only: they go into
// attributes of the `svg` and are never shown as text.

import { type Money, ZERO } from "../core/index.js";
import type { CheckStatus, Evaluation, ScenarioEvaluation } from "../planner/index.js";
import { formatKroner } from "./format.js";
import { type Html, html, NOTHING } from "./html.js";
import { pairs } from "./sides.js";

type Side = "baseline" | "scenario";
const SIDES: readonly Side[] = ["baseline", "scenario"];
const SIDE_TEXT: Readonly<Record<Side, string>> = { baseline: "Baseline", scenario: "Scenario" };

// ---- Drawing ----

/** Width of a bar's area in units; one unit is a tenth of a per cent. */
const SCALE_UNITS = 1000;
const UNITS_PER_PERCENT = SCALE_UNITS / 100;

/** The position of an amount in whole units. */
type Scale = (amount: Money) => number;

/** The scale of SPEC § Charts over the amounts and 0; every position is 0 when all amounts are 0. */
function scale(amounts: readonly Money[]): Scale {
  const lo = Math.min(ZERO, ...amounts);
  const hi = Math.max(ZERO, ...amounts);
  if (hi === lo) return () => 0;
  return (amount) => Math.round(((amount - lo) / (hi - lo)) * SCALE_UNITS);
}

/** Whole units as per cent of the width, so with at most one decimal. */
const percent = (units: number): string => `${String(units / UNITS_PER_PERCENT)}%`;

/** A line over the full height of the drawing. */
function verticalLine(name: "axis" | "limit", units: number): Html {
  const at = percent(units);
  return html`<line class="${name}" x1="${at}" x2="${at}" y1="0%" y2="100%"/>`;
}

/** A bar from 0 to `amount`, with a line at `limit` on top if there is one. */
function drawing(side: Side, x: Scale, amount: Money, limit: Money | null): Html {
  const zero = x(ZERO);
  const end = x(amount);
  // The bar is lower than the lines, so that a line at its end can be seen.
  const bar = html`<rect class="bar ${side}" x="${percent(Math.min(zero, end))}" width="${percent(Math.abs(end - zero))}" y="15%" height="70%"/>`;
  const limitLine = limit === null ? NOTHING : verticalLine("limit", x(limit));
  return html`<svg aria-hidden="true">${verticalLine("axis", zero)}${bar}${limitLine}</svg>`;
}

/** One side of a row or a check: its text, and its drawing if there is one. */
const sideBar = (side: Side, path: string, text: string, drawn: Html): Html =>
  html`<div data-bar="${side}.${path}">${SIDE_TEXT[side]}: ${text}${drawn}</div>`;

// ---- Lending badges ----

/** Every status has its own symbol and word, so `unknown` can never look like another one. */
const STATUS: Readonly<Record<CheckStatus, { readonly symbol: string; readonly word: string }>> = {
  pass: { symbol: "✓", word: "Pass" },
  fail: { symbol: "✗", word: "Fail" },
  unknown: { symbol: "?", word: "Unknown" },
  "not-applicable": { symbol: "–", word: "Not applicable" },
};

/** The word the compare page shows for the planner's status. */
export const statusWord = (status: CheckStatus): string => STATUS[status].word;

/** A status as a badge: the word, with a symbol that screen readers skip. */
export const badge = (status: CheckStatus): Html =>
  html`<span class="badge badge-${status}"><span aria-hidden="true">${STATUS[status].symbol}</span> ${statusWord(status)}</span>`;

// ---- Budget bars ----

/** A row of the section; a side that does not have the row is undefined. */
type BudgetRow = {
  readonly heading: string;
  readonly path: string;
  readonly baseline: Money | undefined;
  readonly scenario: Money | undefined;
};

/** The rows to show, in the SPEC's order. The exact øre decide on the last two, never the rounded text. */
function budgetRows({ baseline, scenario }: ScenarioEvaluation): readonly BudgetRow[] {
  const row = (
    heading: string,
    path: string,
    amount: (evaluation: Evaluation) => Money,
  ): BudgetRow => ({ heading, path, baseline: amount(baseline), scenario: amount(scenario) });
  const categories = pairs(
    baseline.budget.categories,
    scenario.budget.categories,
    ({ id }) => id,
  ).map(
    (pair): BudgetRow => ({
      heading: (pair.scenario ?? pair.baseline)?.label ?? pair.key,
      path: `budget.categories.${pair.key}.amount`,
      baseline: pair.baseline?.amount,
      scenario: pair.scenario?.amount,
    }),
  );
  const leftOrShort = [
    row("Not allocated", "budget.unallocated", ({ budget }) => budget.unallocated),
    row("Shortfall", "budget.shortfall", ({ budget }) => budget.shortfall),
  ].filter((shown) => SIDES.some((side) => shown[side] !== ZERO));
  return [
    row("Fixed costs", "fixedCostsTotal", (evaluation) => evaluation.fixedCostsTotal),
    row("Debt costs", "debtCostsTotal", (evaluation) => evaluation.debtCostsTotal),
    row("Savings", "budget.savings.amount", ({ budget }) => budget.savings.amount),
    ...categories,
    ...leftOrShort,
  ];
}

/** The section "Baseline and scenario": a bar for each side of each row, all on one scale. */
export function budgetBars(evaluation: ScenarioEvaluation): Html {
  const rows = budgetRows(evaluation);
  const x = scale(rows.flatMap((row) => SIDES.flatMap((side) => row[side] ?? [])));
  const shown = rows.map((row) => {
    const bars = SIDES.map((side) => {
      const amount = row[side];
      return amount === undefined
        ? NOTHING
        : sideBar(side, row.path, formatKroner(amount), drawing(side, x, amount, null));
    });
    return html`<h3>${row.heading}</h3>${bars}`;
  });
  return html`<section class="comparison"><h2>Baseline and scenario</h2><p class="note">Amounts a month. All bars have the same scale.</p>${shown}</section>`;
}
