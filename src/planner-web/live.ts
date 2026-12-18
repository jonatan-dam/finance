// What a budget edit can change on the compare page, as data (SPEC § Scenario page, Live updates; T046). The
// page is drawn from these texts and `preview-edits` sends them, so each of them has one rule.

import type { Money } from "../core/index.js";
import type { BudgetEdits, BudgetLine, Plan, ScenarioEvaluation } from "../planner/index.js";
import { budgetBarRows } from "./bars.js";
import { baselineFingerprint } from "./fingerprint.js";
import { formatKroner, formatMoney, formatMoneyDifference } from "./format.js";
import { leftOrShort } from "./summary.js";
import type { WireCell, WireLine, WireLive } from "./wire.js";

/**
 * Whether saving `typed` would leave the `stored` edits as they are: the same locked lines, each with exactly
 * the same øre. A missing amount is not 0, and the order of the categories does not count.
 */
export function sameEdits(stored: BudgetEdits, typed: BudgetEdits): boolean {
  const before = new Map(Object.entries(stored.categories ?? {}));
  const after = Object.entries(typed.categories ?? {});
  return (
    stored.savings === typed.savings &&
    before.size === after.length &&
    after.every(([id, amount]) => before.get(id) === amount)
  );
}

/** The live parts of the compare page for this evaluation; `saved` is what `sameEdits` gives. */
export const wireLive = (plan: Plan, evaluation: ScenarioEvaluation, saved: boolean): WireLive => ({
  baseline: baselineFingerprint(plan),
  saved,
  figure: leftOrShort(evaluation),
  bars: budgetBarRows(evaluation),
  lines: editLines(evaluation),
  table: budgetCells(evaluation),
});

/** The lines of the edits form: savings, then each category. */
export function editLines({ scenario }: ScenarioEvaluation): readonly WireLine[] {
  const line = (name: string, { amount, edited }: BudgetLine): WireLine => ({
    name,
    text: formatKroner(amount),
    edited,
  });
  const { savings, categories } = scenario.budget;
  return [line("savings", savings), ...categories.map((c) => line(`category.${c.id}`, c))];
}

/** The cells of "Budget a month" that an edit can change, in the order of the page. */
export function budgetCells({ scenario, difference }: ScenarioEvaluation): readonly WireCell[] {
  const amountCell = (path: string, amount: Money, edited = false): WireCell => ({
    path: `scenario.budget.${path}`,
    text: formatMoney(amount),
    edited,
  });
  const differenceCell = (path: string, amount: Money): WireCell => ({
    path: `difference.${path}`,
    text: formatMoneyDifference(amount),
    edited: false,
  });
  const { savings, categories, unallocated, shortfall } = scenario.budget;
  const changes = new Map(difference.categories.map(({ id, amount }) => [id, amount]));
  return [
    amountCell("savings.amount", savings.amount, savings.edited),
    differenceCell("savings", difference.savings),
    ...categories.flatMap(({ id, amount, edited }) => {
      const path = `categories.${id}.amount`;
      const change = changes.get(id);
      const cell = amountCell(path, amount, edited);
      return change === undefined ? [cell] : [cell, differenceCell(path, change)];
    }),
    amountCell("unallocated", unallocated),
    differenceCell("unallocated", difference.unallocated),
    amountCell("shortfall", shortfall),
    differenceCell("shortfall", difference.shortfall),
  ];
}
