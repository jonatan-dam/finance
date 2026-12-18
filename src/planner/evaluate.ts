// Evaluation of a baseline and a scenario (SPEC § Rules › Incomes, Interest deduction, Evaluation
// order; plan D11). The first error is returned, in the SPEC's order.

import {
  type Money,
  type MoneyResult,
  multiply,
  roundTo,
  subtract,
  sum,
  ZERO,
} from "../core/index.js";
import { type FactsData, getFact, known, taxYear } from "../facts/index.js";
import { periodWithholding, type WithholdingCard, type WithholdingRules } from "../tax/index.js";
import { pastAverage, suggestBudget } from "./budget.js";
import { applyChanges } from "./changes.js";
import { debtCost } from "./debts.js";
import { type LendingFacts, lendingChecks, readLendingFacts } from "./lending.js";
import { validateBaseline, validateOptions } from "./plan.js";
import { fail, mapAll, ok, ORE_PER_KRONE } from "./rules.js";
import type {
  BudgetEdits,
  DeductionEstimate,
  Difference,
  Evaluation,
  Income,
  IncomeCard,
  IncomeLine,
  Plan,
  PlannerContext,
  PlannerError,
  PlannerOptions,
  Scenario,
  ScenarioEvaluation,
  Source,
} from "./types.js";

const DEDUCTION_SCOPE = "tax.interest_deduction.scope";

// ---- Incomes ----

/** A full tax card. The month fields are required but unused: a period lookup applies no month rule. */
function withholdingCard(card: IncomeCard): WithholdingCard {
  const monthFields = {
    holidayPayMonth: 6,
    halfTaxMonth: 12,
    holidayPayRule: "holiday-pay-exempt",
  } as const;
  return card.method === "table"
    ? { method: card.method, tableNumber: card.tableNumber, ...monthFields }
    : { method: card.method, percent: card.percent, ...monthFields };
}

function incomeLine(
  { id, label, amount }: Income,
  rules: WithholdingRules | null,
): MoneyResult<IncomeLine, PlannerError> {
  const { monthly } = amount;
  if (amount.kind === "net") return ok({ id, label, gross: null, withholding: null, net: monthly });
  if (rules === null) return fail({ kind: "no-withholding-rules", incomeId: id });
  const result = periodWithholding(rules, withholdingCard(amount.card), "month", monthly);
  if (!result.ok) return fail({ kind: "withholding", incomeId: id, error: result.error });
  const withholding = result.value.amount;
  return ok({ id, label, gross: monthly, withholding, net: subtract(monthly, withholding) });
}

// ---- One plan ----

const NO_LOANS: ReadonlySet<string> = new Set();
const NO_EDITS: BudgetEdits = {};

type Settings = {
  readonly rules: WithholdingRules | null;
  readonly facts: LendingFacts;
  readonly options: PlannerOptions;
};

/** Incomes, debts, budget and lending checks of one validated plan. */
function evaluatePlan(
  plan: Plan,
  addedLoans: ReadonlySet<string>,
  edits: BudgetEdits,
  { rules, facts, options }: Settings,
): MoneyResult<Evaluation, PlannerError> {
  const incomes = mapAll(plan.incomes, (income) => incomeLine(income, rules));
  if (!incomes.ok) return incomes;
  const debts = mapAll(plan.debts, (debt) =>
    debtCost(debt, addedLoans.has(debt.id) ? "scenario" : "baseline", facts.stress.values),
  );
  if (!debts.ok) return debts;

  const netIncome = sum(incomes.value.map((line) => line.net));
  const fixedCostsTotal = sum(plan.fixedCosts.map((cost) => cost.monthly));
  const debtCostsTotal = sum(debts.value.map((debt) => debt.monthlyCost));
  const { categories } = plan;
  const budget = suggestBudget(
    { netIncome, fixedCostsTotal, debtCostsTotal, categories },
    options,
    edits,
  );
  if (!budget.ok) return budget;

  return ok({
    incomes: incomes.value,
    netIncome,
    fixedCostsTotal,
    debts: debts.value,
    debtCostsTotal,
    firstYearInterestTotal: sum(debts.value.map((debt) => debt.firstYearInterest)),
    budget: budget.value,
    lending: lendingChecks(facts, {
      debts: plan.debts,
      borrowers: plan.borrowers,
      addedLoans,
      netIncome,
      fixedCostsTotal,
      stressedCosts: debts.value.map((debt) => debt.stressedMonthlyCost),
      pastAverages: categories.map((category) => pastAverage(category, options.pastMonths)),
    }),
  });
}

// ---- Scenario against baseline ----

/** Scenario minus baseline. No change adds or removes a category, so both have the same ones. */
function differenceOf(baseline: Evaluation, scenario: Evaluation): Difference {
  const change = (amount: (evaluation: Evaluation) => Money): Money =>
    subtract(amount(scenario), amount(baseline));
  return {
    netIncome: change((e) => e.netIncome),
    fixedCostsTotal: change((e) => e.fixedCostsTotal),
    debtCostsTotal: change((e) => e.debtCostsTotal),
    firstYearInterestTotal: change((e) => e.firstYearInterestTotal),
    available: change((e) => e.budget.available),
    savings: change((e) => e.budget.savings.amount),
    categories: scenario.budget.categories.map(({ id }, i) => ({
      id,
      amount: change((e) => e.budget.categories[i]?.amount ?? ZERO),
    })),
    unallocated: change((e) => e.budget.unallocated),
    shortfall: change((e) => e.budget.shortfall),
  };
}

/** The yearly change in tax from a change in first-year interest, truncated to whole krone. */
function interestDeduction(
  data: FactsData,
  { incomeYear, finnmarkZone }: PlannerOptions,
  interestChange: Money,
): DeductionEstimate {
  const key = finnmarkZone ? "rate_finnmark_nord_troms" : "rate";
  const year = taxYear(data, incomeYear);
  const leaf = year.ok ? year.value.ordinary_income[key] : null;
  const scope = getFact(data.facts, DEDUCTION_SCOPE);
  const sources: readonly Source[] = [
    {
      ref: `data/tax/${String(incomeYear)}.json#ordinary_income.${key}`,
      label: leaf?.label ?? "?",
    },
    { ref: DEDUCTION_SCOPE, label: scope.label },
  ];
  const rate = leaf === null ? null : known(leaf);
  if (rate?.ok !== true || scope.label === "?") return { status: "unknown", sources };
  // Truncating to øre and then to krone equals truncating once.
  const exact = multiply(interestChange, rate.value, "toward-zero");
  return { status: "estimate", yearly: roundTo(exact, ORE_PER_KRONE, "toward-zero"), sources };
}

/** Evaluates baseline and scenario (edits apply to the scenario only), their difference and the deduction estimate. */
export function evaluateScenario(
  context: PlannerContext,
  baseline: Plan,
  scenario: Scenario,
  options: PlannerOptions,
): MoneyResult<ScenarioEvaluation, PlannerError> {
  const problem = validateOptions(options) ?? validateBaseline(baseline);
  if (problem !== null) return fail(problem);
  const changed = applyChanges(baseline, scenario.changes);
  if (!changed.ok) return changed;

  const settings: Settings = {
    rules: context.withholdingRules,
    facts: readLendingFacts(context.data.facts),
    options,
  };
  const before = evaluatePlan(baseline, NO_LOANS, NO_EDITS, settings);
  if (!before.ok) return before;
  const addedLoans = new Set(
    scenario.changes.flatMap((change) => (change.kind === "add-loan" ? [change.id] : [])),
  );
  const after = evaluatePlan(changed.value, addedLoans, scenario.edits, settings);
  if (!after.ok) return after;

  const difference = differenceOf(before.value, after.value);
  return ok({
    scenarioId: scenario.id,
    baseline: before.value,
    scenario: after.value,
    difference,
    interestDeduction: interestDeduction(context.data, options, difference.firstYearInterestTotal),
  });
}
