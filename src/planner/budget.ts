// The suggested budget: fixed rules with locked edits (SPEC § Rules › Budget; plan D8).

import {
  allocate,
  allocateByWeights,
  isNegative,
  max,
  min,
  type Money,
  type MoneyResult,
  multiply,
  negate,
  subtract,
  sum,
  ZERO,
} from "../core/index.js";
import { validateOptions } from "./plan.js";
import { fail, ok } from "./rules.js";
import type {
  Budget,
  BudgetEdits,
  BudgetLine,
  Category,
  PlannerError,
  PlannerOptions,
} from "./types.js";

const SAVINGS_ID = "savings";
const SAVINGS_LABEL = "Savings";

/** The average of the last `pastMonths` months (fewer if the history is shorter), rounded up to whole øre. */
export function pastAverage({ pastMonthly }: Category, pastMonths: number): Money {
  const count = Math.min(pastMonths, pastMonthly.length);
  if (count === 0) return ZERO;
  // The first part of an even split is the largest one: the quotient rounded up.
  return allocate(sum(pastMonthly.slice(-count)), count)[0] ?? ZERO;
}

/** The first edit that is negative or names no category, or null. */
function invalidEdit(categories: readonly Category[], edits: BudgetEdits): PlannerError | null {
  if (edits.savings !== undefined && isNegative(edits.savings))
    return { kind: "invalid-edit", id: SAVINGS_ID };
  const ids = new Set(categories.map((c) => c.id));
  for (const [id, amount] of Object.entries(edits.categories ?? {}))
    if (!ids.has(id) || isNegative(amount)) return { kind: "invalid-edit", id };
  return null;
}

/** `rest` (≥ 0) split by the weights, or evenly when every weight is 0; one part per weight. */
function split(rest: Money, weights: readonly Money[]): readonly Money[] {
  if (weights.length === 0) return [];
  return weights.some((w) => w > 0)
    ? allocateByWeights(rest, weights)
    : allocate(rest, weights.length);
}

/** Suggests a budget for one month from totals, categories, options and locked edits. */
export function suggestBudget(
  input: {
    readonly netIncome: Money;
    readonly fixedCostsTotal: Money;
    readonly debtCostsTotal: Money;
    readonly categories: readonly Category[];
  },
  options: PlannerOptions,
  edits: BudgetEdits,
): MoneyResult<Budget, PlannerError> {
  const { netIncome, fixedCostsTotal, debtCostsTotal, categories } = input;
  const problem = validateOptions(options) ?? invalidEdit(categories, edits);
  if (problem !== null) return fail(problem);

  const available = subtract(subtract(netIncome, fixedCostsTotal), debtCostsTotal);
  const target =
    options.savings.kind === "amount"
      ? options.savings.monthly
      : multiply(netIncome, options.savings.percent, "floor");
  // Unedited savings are cut first when money is short. A percent of a negative net income gives a
  // negative target, so the target is held at 0 as well: no budget line is below 0.
  const savings = edits.savings ?? min(max(target, ZERO), max(available, ZERO));

  const editedAmounts = edits.categories ?? {};
  const lines = categories.map((category) => ({
    category,
    // An own key only: a category may be named like a property of every object.
    edit: Object.hasOwn(editedAmounts, category.id) ? editedAmounts[category.id] : undefined,
    average: pastAverage(category, options.pastMonths),
  }));
  const locked = sum(lines.map((line) => line.edit ?? ZERO));
  const unlocked = lines.filter((line) => line.edit === undefined);
  const rest = subtract(subtract(available, savings), locked);
  const parts = split(
    max(rest, ZERO),
    unlocked.map((line) => line.average),
  );
  const suggested = new Map(unlocked.map((line, i) => [line.category.id, parts[i] ?? ZERO]));

  return ok({
    available,
    savings: {
      id: SAVINGS_ID,
      label: SAVINGS_LABEL,
      amount: savings,
      edited: edits.savings !== undefined,
      pastAverage: null,
    },
    categories: lines.map(
      ({ category: { id, label }, edit, average }): BudgetLine => ({
        id,
        label,
        amount: edit ?? suggested.get(id) ?? ZERO,
        edited: edit !== undefined,
        pastAverage: average,
      }),
    ),
    unallocated: unlocked.length === 0 ? max(rest, ZERO) : ZERO,
    shortfall: isNegative(rest) ? negate(rest) : ZERO,
  });
}
