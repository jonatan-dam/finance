// The summary band of the compare page (SPEC § Scenario page, Layout; T044). Every amount and difference is
// the planner's own field, in whole kroner. Only the text of a difference depends on its sign.

import { type Money, ZERO } from "../core/index.js";
import type { ScenarioEvaluation } from "../planner/index.js";
import { formatKroner, formatKronerDifference } from "./format.js";
import { type Html, html, NOTHING } from "./html.js";
import { LIVE_MARK } from "./pages.js";
import type { WireLive } from "./wire.js";

/** An amount of the planner's result with its path, for `data-summary`. */
type Field = readonly [path: string, amount: Money];

/** A figure's texts and paths: the page draws them, and the live updates send those of the second figure. */
type Figure = WireLive["figure"];

const figure = (
  heading: string,
  amount: Field,
  difference: Field,
  caption = "Difference",
): Figure => ({
  heading,
  amountPath: `scenario.${amount[0]}`,
  amount: formatKroner(amount[1]),
  caption,
  differencePath: `difference.${difference[0]}`,
  difference: formatKronerDifference(difference[1]),
});

/** One figure. The client draws the live one again with the same markup (client/live.ts). */
const drawn = (shown: Figure, live = false): Html =>
  html`<div${live ? html` data-live="figure"` : NOTHING}><h3>${shown.heading}</h3><p class="figure-amount" data-summary="${shown.amountPath}">${shown.amount}</p><p>${shown.caption} <span data-summary="${shown.differencePath}">${shown.difference}</span></p></div>`;

/**
 * The second figure: money not allocated, or a shortfall. The exact øre decide which, never the rounded
 * text. When one side has money left and the other a shortfall, neither field's own difference tells the
 * whole change, so the figure shows the change in available money.
 */
export function leftOrShort({ baseline, scenario, difference }: ScenarioEvaluation): Figure {
  const { unallocated, shortfall } = scenario.budget;
  const short = shortfall !== ZERO;
  const left = unallocated !== ZERO;
  const wasShort = baseline.budget.shortfall !== ZERO;
  const wasLeft = baseline.budget.unallocated !== ZERO;

  // A shortfall that went away is still shown as one, at 0 kr, so that the improvement is visible.
  const showShortfall = short || (wasShort && !left);
  const heading = showShortfall ? "Shortfall" : "Not allocated";
  const amount: Field = showShortfall
    ? ["budget.shortfall", shortfall]
    : ["budget.unallocated", unallocated];
  if ((short && wasLeft) || (left && wasShort))
    return figure(
      heading,
      amount,
      ["available", difference.available],
      "Change in available money",
    );
  return figure(
    heading,
    amount,
    showShortfall ? ["shortfall", difference.shortfall] : ["unallocated", difference.unallocated],
  );
}

/** The five main figures of a scenario, each with its difference from the baseline. */
export function summaryBand(evaluation: ScenarioEvaluation): Html {
  const { scenario, difference } = evaluation;
  const total = (
    heading: string,
    field: "netIncome" | "fixedCostsTotal" | "debtCostsTotal",
  ): Html => drawn(figure(heading, [field, scenario[field]], [field, difference[field]]));
  const figures = [
    drawn(
      figure(
        "Available",
        ["budget.available", scenario.budget.available],
        ["available", difference.available],
      ),
    ),
    drawn(leftOrShort(evaluation), true),
    total("Income after tax", "netIncome"),
    total("Fixed costs", "fixedCostsTotal"),
    total("Debt costs", "debtCostsTotal"),
  ];
  return html`<section class="summary"><h2>Summary${LIVE_MARK}</h2><p class="note">Amounts a month in the scenario. Differences are from the baseline.</p><div class="figures">${figures}</div></section>`;
}
