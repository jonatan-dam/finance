// A `result` of the preview routes from the planner's evaluation (SPEC § Interactive pages, Routes, Rows;
// T039, T043). Every `ore` is the planner's own exact value. The texts are in whole kroner, while the
// compare page's tables show the same values with øre (§ Scenario page).

import type { Money } from "../core/index.js";
import type { LendingCheck, ScenarioEvaluation } from "../planner/index.js";
import { kronerText } from "./compare.js";
import { formatKronerDifference } from "./format.js";
import { lendingKey, pairs } from "./sides.js";
import type { PreviewResponse, WireAmount, WireCheck, WireRow } from "./wire.js";

const amount = (value: Money | null): WireAmount => ({ ore: value, text: kronerText(value) });

/** One of the planner's differences, with its sign. */
const signedAmount = (value: Money): WireAmount => ({
  ore: value,
  text: formatKronerDifference(value),
});

/** A cell that the side may not have; null where the compare page leaves the cell empty. */
const maybe = (value: Money | null | undefined): WireAmount | null =>
  value === undefined ? null : amount(value);

type Cells = {
  readonly baseline: Money | null | undefined;
  readonly scenario: Money | null | undefined;
  readonly difference: Money | undefined;
};

function wireRow(
  key: string,
  heading: string,
  { baseline, scenario, difference }: Cells,
  inBudgetChart: boolean,
  edited = false,
): WireRow {
  return {
    key,
    heading,
    baseline: maybe(baseline),
    scenario: maybe(scenario),
    difference: difference === undefined ? null : signedAmount(difference),
    edited,
    inBudgetChart,
  };
}

/** The rows in the SPEC's order (§ Interactive pages, Rows). */
function rows(evaluation: ScenarioEvaluation): readonly WireRow[] {
  const { baseline, scenario, difference } = evaluation;
  const total = (
    field: "netIncome" | "fixedCostsTotal" | "debtCostsTotal" | "firstYearInterestTotal",
    heading: string,
    inBudgetChart: boolean,
  ): WireRow =>
    wireRow(
      field,
      heading,
      { baseline: baseline[field], scenario: scenario[field], difference: difference[field] },
      inBudgetChart,
    );
  const budget = (
    field: "available" | "unallocated" | "shortfall",
    heading: string,
    inBudgetChart: boolean,
  ): WireRow =>
    wireRow(
      `budget.${field}`,
      heading,
      {
        baseline: baseline.budget[field],
        scenario: scenario.budget[field],
        difference: difference[field],
      },
      inBudgetChart,
    );
  const changes = new Map(difference.categories.map(({ id, amount }) => [id, amount]));
  const categories = pairs(
    baseline.budget.categories,
    scenario.budget.categories,
    ({ id }) => id,
  ).map((pair) =>
    wireRow(
      `budget.categories.${pair.key}.amount`,
      (pair.scenario ?? pair.baseline)?.label ?? pair.key,
      {
        baseline: pair.baseline?.amount,
        scenario: pair.scenario?.amount,
        difference: changes.get(pair.key),
      },
      true,
      pair.scenario?.edited ?? false,
    ),
  );
  return [
    total("netIncome", "Net income", false),
    total("fixedCostsTotal", "Fixed costs", true),
    total("debtCostsTotal", "Debt costs", true),
    total("firstYearInterestTotal", "Interest the first year", false),
    budget("available", "Available", false),
    wireRow(
      "budget.savings.amount",
      "Savings",
      {
        baseline: baseline.budget.savings.amount,
        scenario: scenario.budget.savings.amount,
        difference: difference.savings,
      },
      true,
      scenario.budget.savings.edited,
    ),
    ...categories,
    budget("unallocated", "Unallocated", false),
    budget("shortfall", "Shortfall", true),
  ];
}

function wireCheck(check: LendingCheck): WireCheck {
  const { rule, subject, status, reason, limit, actual } = check;
  return {
    key: lendingKey(check),
    heading: subject === null ? rule : `${rule}: ${subject}`,
    status,
    reason,
    limit: amount(limit),
    actual: amount(actual),
  };
}

/** The `result` answer for an evaluation computed from the stored `revision`. */
export function resultResponse(
  revision: number,
  evaluation: ScenarioEvaluation,
): Extract<PreviewResponse, { kind: "result" }> {
  const { baseline, scenario, interestDeduction } = evaluation;
  return {
    kind: "result",
    revision,
    rows: rows(evaluation),
    lending: {
      baseline: baseline.lending.map(wireCheck),
      scenario: scenario.lending.map(wireCheck),
    },
    deduction: interestDeduction.status === "estimate" ? amount(interestDeduction.yearly) : null,
  };
}
