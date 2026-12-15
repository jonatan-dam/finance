// Plan, baseline and options validation (SPEC § Rules › Plan validation, Options validation; plan D3, D4).
// Each rule is one pass over the whole plan, so the first problem follows the order of the rules.

import { isNegative, isPositive, isZero, type Money, rateSign } from "../core/index.js";
import { isCardPercent, isId, isLabel, isPositiveInteger } from "./rules.js";
import type { Plan, PlannerError, PlannerOptions } from "./types.js";

const COLLECTIONS = ["incomes", "debts", "fixedCosts", "categories", "borrowers"] as const;

/** One rule: its first problem in the plan, or null. */
type Check = (plan: Plan) => PlannerError | null;

const invalid = (path: string, rule: string): PlannerError => ({
  kind: "invalid-plan",
  path,
  rule,
});

/** The path of an item, e.g. `debts[1]`. */
const at = (collection: keyof Plan, index: number): string => `${collection}[${String(index)}]`;

const idsAndLabels: Check = (plan) => {
  for (const key of COLLECTIONS)
    for (const [i, item] of plan[key].entries()) {
      if (!isId(item.id)) return invalid(`${at(key, i)}.id`, "id");
      if ("label" in item && !isLabel(item.label)) return invalid(`${at(key, i)}.label`, "label");
    }
  return null;
};

const uniqueIds: Check = (plan) => {
  for (const collection of COLLECTIONS) {
    const seen = new Set<string>();
    for (const { id } of plan[collection]) {
      if (seen.has(id)) return { kind: "duplicate-id", collection, id };
      seen.add(id);
    }
  }
  return null;
};

/** Every Money field of the plan with its path, in plan order; null fields are left out. */
function* moneyFields(plan: Plan): Generator<readonly [path: string, amount: Money]> {
  for (const [i, income] of plan.incomes.entries())
    yield [`${at("incomes", i)}.amount.monthly`, income.amount.monthly];
  for (const [i, debt] of plan.debts.entries()) {
    const path = at("debts", i);
    yield [`${path}.balance`, debt.balance];
    if (debt.term.kind === "payment") yield [`${path}.term.payment`, debt.term.payment];
    yield [`${path}.feePerPayment`, debt.feePerPayment];
    if (debt.creditLimit !== null) yield [`${path}.creditLimit`, debt.creditLimit];
    if (debt.propertyValue !== null) yield [`${path}.propertyValue`, debt.propertyValue];
    yield [`${path}.otherSecuredDebt`, debt.otherSecuredDebt];
  }
  for (const [i, cost] of plan.fixedCosts.entries())
    yield [`${at("fixedCosts", i)}.monthly`, cost.monthly];
  for (const [i, category] of plan.categories.entries())
    for (const [month, amount] of category.pastMonthly.entries())
      yield [`${at("categories", i)}.pastMonthly[${String(month)}]`, amount];
  for (const [i, borrower] of plan.borrowers.entries()) {
    yield [`${at("borrowers", i)}.grossYearlyIncome`, borrower.grossYearlyIncome];
    yield [`${at("borrowers", i)}.otherDebt`, borrower.otherDebt];
  }
}

const nonNegative: Check = (plan) => {
  for (const [path, amount] of moneyFields(plan))
    if (isNegative(amount)) return invalid(path, "non-negative");
  return null;
};

/** Its own pass: a negative amount anywhere in the plan comes before a card percent out of range. */
const cardPercents: Check = (plan) => {
  const i = plan.incomes.findIndex(
    ({ amount }) =>
      amount.kind === "gross" &&
      amount.card.method === "percent" &&
      !isCardPercent(amount.card.percent),
  );
  return i < 0 ? null : invalid(`${at("incomes", i)}.amount.card.percent`, "card-percent-range");
};

const terms: Check = (plan) => {
  for (const [i, { term, amortisation }] of plan.debts.entries()) {
    const path = at("debts", i);
    if (term.kind === "months") {
      if (!isPositiveInteger(term.months)) return invalid(`${path}.term.months`, "term-months");
      continue;
    }
    if (amortisation !== "annuity") return invalid(`${path}.amortisation`, "payment-term-annuity");
    if (!isPositive(term.payment)) return invalid(`${path}.term.payment`, "positive-payment");
  }
  return null;
};

const creditLimits: Check = (plan) => {
  const i = plan.debts.findIndex((d) => d.creditLimit !== null && d.term.kind !== "months");
  return i < 0 ? null : invalid(`${at("debts", i)}.creditLimit`, "credit-limit-months-term");
};

const historyLengths: Check = (plan) => {
  const expected = plan.categories[0]?.pastMonthly.length;
  const i = plan.categories.findIndex((c) => c.pastMonthly.length !== expected);
  return i < 0 ? null : invalid(`${at("categories", i)}.pastMonthly`, "same-history-length");
};

const noAddedLoanFields: Check = (plan) => {
  for (const [i, debt] of plan.debts.entries()) {
    const path = at("debts", i);
    if (debt.propertyValue !== null)
      return invalid(`${path}.propertyValue`, "baseline-property-value");
    if (!isZero(debt.otherSecuredDebt))
      return invalid(`${path}.otherSecuredDebt`, "baseline-other-secured-debt");
  }
  return null;
};

/** Rules 1 to 6, in order. */
const PLAN_CHECKS: readonly Check[] = [
  idsAndLabels,
  uniqueIds,
  nonNegative,
  cardPercents,
  terms,
  creditLimits,
  historyLengths,
];

/** The first broken plan rule (1 to 6), or null. */
export function validatePlan(plan: Plan): PlannerError | null {
  for (const check of PLAN_CHECKS) {
    const problem = check(plan);
    if (problem !== null) return problem;
  }
  return null;
}

/** The first broken rule of a baseline (1 to 7), or null. */
export function validateBaseline(plan: Plan): PlannerError | null {
  return validatePlan(plan) ?? noAddedLoanFields(plan);
}

/** The first invalid option, or null. */
export function validateOptions({ pastMonths, savings }: PlannerOptions): PlannerError | null {
  if (!isPositiveInteger(pastMonths)) return { kind: "invalid-options", field: "pastMonths" };
  const negative =
    savings.kind === "amount" ? isNegative(savings.monthly) : rateSign(savings.percent) < 0;
  return negative ? { kind: "invalid-options", field: "savings" } : null;
}
