// The bars of the compare page, drawn by the server (SPEC § Scenario page, Bars and badges; T045). Every
// text is an amount of the planner in whole kroner. Numbers from the scale are geometry only: they go into
// attributes of the `svg` and are never shown as text. The shares of the investment overview use the same
// drawing, with their texts and widths from investment-figures.ts (§ Investments, Shares and bars; T214).

import { type Money, ZERO } from "../core/index.js";
import type {
  CheckStatus,
  Evaluation,
  LendingCheck,
  ScenarioEvaluation,
} from "../planner/index.js";
import { formatKroner } from "./format.js";
import { type Html, html, NOTHING } from "./html.js";
import { LIVE_MARK } from "./pages.js";
import { type Pair, pairs } from "./sides.js";
import type { WireBar, WireLive } from "./wire.js";

type Side = WireBar["side"];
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
const verticalLine = (name: "axis" | "limit", at: string): Html =>
  html`<line class="${name}" x1="${at}" x2="${at}" y1="0%" y2="100%"/>`;

/** Where a bar from 0 to an amount stands, as texts for the attributes. */
type Position = Pick<WireBar, "axis" | "x" | "width">;

function position(x: Scale, amount: Money): Position {
  const zero = x(ZERO);
  const end = x(amount);
  return {
    axis: percent(zero),
    x: percent(Math.min(zero, end)),
    width: percent(Math.abs(end - zero)),
  };
}

/**
 * A bar at its position, with a line at `limit` on top if there is one. The client draws the budget bars
 * again with the same markup (client/live.ts). The class `name` gives the bar its colour.
 */
function drawing(name: Side | "share", { axis, x, width }: Position, limit: string | null): Html {
  // The bar is lower than the lines, so that a line at its end can be seen.
  const bar = html`<rect class="bar ${name}" x="${x}" width="${width}" y="15%" height="70%"/>`;
  const limitLine = limit === null ? NOTHING : verticalLine("limit", limit);
  return html`<svg aria-hidden="true">${verticalLine("axis", axis)}${bar}${limitLine}</svg>`;
}

/** The `data-bar` value and the whole text of one side of a row or a check. */
type SideTexts = Pick<WireBar, "path" | "text">;

const sideTexts = (side: Side, path: string, text: string): SideTexts => ({
  path: `${side}.${path}`,
  text: `${SIDE_TEXT[side]}: ${text}`,
});

/** One side of a row or a check: its text, and its drawing if there is one. */
const sideBar = ({ path, text }: SideTexts, drawn: Html): Html =>
  html`<div data-bar="${path}">${text}${drawn}</div>`;

/** A share with its text. `width` is the share itself, such as `85.53%`; null, so no bar, when it is not known. */
export function shareBar(path: string, text: string, width: string | null): Html {
  const drawn = width === null ? NOTHING : drawing("share", { axis: "0%", x: "0%", width }, null);
  return sideBar({ path, text }, drawn);
}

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

// ---- Lending bars ----

const NO_AMOUNTS = "no amounts";

/** Why a check does not apply. The planner never gives that status for the stress test, so it has no reason. */
const NOT_APPLICABLE: Readonly<Record<LendingCheck["rule"], string>> = {
  "stress-test": NO_AMOUNTS,
  "debt-to-income": `${NO_AMOUNTS}, no borrower is entered`,
  "loan-to-value": `${NO_AMOUNTS}, no property value is entered`,
};
const UNKNOWN: Readonly<Record<NonNullable<LendingCheck["reason"]>, string>> = {
  "unknown-fact": `${NO_AMOUNTS}, a value from the lending rules is unknown`,
  "other-debt": `${NO_AMOUNTS}, the monthly cost of other debt is unknown`,
};

/** The text of a side without amounts. */
function withoutAmounts({ rule, status, reason }: LendingCheck): string {
  if (status === "not-applicable") return NOT_APPLICABLE[rule];
  return reason === null ? NO_AMOUNTS : UNKNOWN[reason];
}

/** The text of a side with amounts. The stress test's limit is the lowest allowed, the others' the highest. */
function withAmounts(rule: LendingCheck["rule"], actual: Money, limit: Money): string {
  return rule === "stress-test"
    ? `${formatKroner(actual)} left, limit: at least ${formatKroner(limit)}`
    : `${formatKroner(actual)}, limit: at most ${formatKroner(limit)}`;
}

/** The bars of one check, on its own scale. Whether it passed is the planner's status, never decided here. */
export function lendingBars(pair: Pair<LendingCheck>): readonly Html[] {
  // 0 is always on the scale, so an amount that is not there changes nothing as ZERO.
  const x = scale(SIDES.flatMap((side) => [pair[side]?.actual ?? ZERO, pair[side]?.limit ?? ZERO]));
  return SIDES.map((side) => {
    const check = pair[side];
    if (check === undefined) return NOTHING;
    const { rule, actual, limit } = check;
    const path = `lending.${pair.key}`;
    return actual === null || limit === null
      ? sideBar(sideTexts(side, path, withoutAmounts(check)), NOTHING)
      : sideBar(
          sideTexts(side, path, withAmounts(rule, actual, limit)),
          drawing(side, position(x, actual), percent(x(limit))),
        );
  });
}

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

/** The rows with the texts and the position of each side's bar, all on one scale. */
export function budgetBarRows(evaluation: ScenarioEvaluation): WireLive["bars"] {
  const rows = budgetRows(evaluation);
  const x = scale(rows.flatMap((row) => SIDES.flatMap((side) => row[side] ?? [])));
  return rows.map((row) => ({
    heading: row.heading,
    sides: SIDES.flatMap((side): readonly WireBar[] => {
      const amount = row[side];
      if (amount === undefined) return [];
      return [{ side, ...sideTexts(side, row.path, formatKroner(amount)), ...position(x, amount) }];
    }),
  }));
}

/** The section "Baseline and scenario": a bar for each side of each row. */
export function budgetBars(evaluation: ScenarioEvaluation): Html {
  const rows = budgetBarRows(evaluation).map(
    ({ heading, sides }) =>
      html`<h3>${heading}</h3>${sides.map((bar) => sideBar(bar, drawing(bar.side, bar, null)))}`,
  );
  return html`<section class="comparison"><h2>Baseline and scenario${LIVE_MARK}</h2><p class="note">Amounts a month. All bars have the same scale.</p><div data-live="bars">${rows}</div></section>`;
}
