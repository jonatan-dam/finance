// Applying a scenario's changes to a plan (SPEC § Rules › Changes; plan D5).

import type { MoneyResult } from "../core/index.js";
import { validatePlan } from "./plan.js";
import { fail, ok } from "./rules.js";
import type { Change, Debt, Plan, PlannerError } from "./types.js";

type PlanResult = MoneyResult<Plan, PlannerError>;
type Identified = { readonly id: string };

const has = (items: readonly Identified[], id: string): boolean => items.some((x) => x.id === id);

const without = <T extends Identified>(items: readonly T[], id: string): readonly T[] =>
  items.filter((x) => x.id !== id);

const update = <T extends Identified>(
  items: readonly T[],
  id: string,
  over: Partial<T>,
): readonly T[] => items.map((x) => (x.id === id ? { ...x, ...over } : x));

/** The debt an `add-loan` change appends: always an instalment loan with a months term. */
function addedLoan(change: Extract<Change, { kind: "add-loan" }>): Debt {
  return {
    id: change.id,
    label: change.label,
    balance: change.principal,
    annualRate: change.annualRate,
    amortisation: change.amortisation,
    term: { kind: "months", months: change.termMonths },
    feePerPayment: change.feePerPayment,
    creditLimit: null,
    propertyValue: change.propertyValue,
    otherSecuredDebt: change.otherSecuredDebt,
  };
}

/** `plan` after one change; untouched items keep their object reference. */
function applyChange(plan: Plan, change: Change, index: number): PlanResult {
  const { incomes, debts, fixedCosts, borrowers } = plan;
  const missing = (id: string): PlanResult =>
    fail({ kind: "unknown-reference", change: index, id });
  const duplicate = (collection: "incomes" | "debts" | "fixedCosts", id: string): PlanResult =>
    fail({ kind: "duplicate-id", collection, id });
  switch (change.kind) {
    case "add-loan":
      if (has(debts, change.id)) return duplicate("debts", change.id);
      return ok({ ...plan, debts: [...debts, addedLoan(change)] });
    case "set-rate": {
      const { debtId, annualRate } = change;
      if (!has(debts, debtId)) return missing(debtId);
      return ok({ ...plan, debts: update(debts, debtId, { annualRate }) });
    }
    case "remove-debt":
      if (!has(debts, change.debtId)) return missing(change.debtId);
      return ok({ ...plan, debts: without(debts, change.debtId) });
    case "add-income": {
      const { id, label, grossMonthly, card } = change;
      if (has(incomes, id)) return duplicate("incomes", id);
      const amount = { kind: "gross", monthly: grossMonthly, card } as const;
      return ok({ ...plan, incomes: [...incomes, { id, label, amount }] });
    }
    case "remove-income":
      if (!has(incomes, change.incomeId)) return missing(change.incomeId);
      return ok({ ...plan, incomes: without(incomes, change.incomeId) });
    case "add-fixed-cost": {
      const { id, label, monthly } = change;
      if (has(fixedCosts, id)) return duplicate("fixedCosts", id);
      return ok({ ...plan, fixedCosts: [...fixedCosts, { id, label, monthly }] });
    }
    case "set-fixed-cost": {
      const { fixedCostId, monthly } = change;
      if (!has(fixedCosts, fixedCostId)) return missing(fixedCostId);
      return ok({ ...plan, fixedCosts: update(fixedCosts, fixedCostId, { monthly }) });
    }
    case "remove-fixed-cost":
      if (!has(fixedCosts, change.fixedCostId)) return missing(change.fixedCostId);
      return ok({ ...plan, fixedCosts: without(fixedCosts, change.fixedCostId) });
    case "set-borrower": {
      const { id, grossYearlyIncome, otherDebt } = change;
      const borrower = { id, grossYearlyIncome, otherDebt };
      return ok({
        ...plan,
        borrowers: has(borrowers, id) ? update(borrowers, id, borrower) : [...borrowers, borrower],
      });
    }
    case "remove-borrower":
      if (!has(borrowers, change.borrowerId)) return missing(change.borrowerId);
      return ok({ ...plan, borrowers: without(borrowers, change.borrowerId) });
  }
}

/** Applies the changes in order to a validated plan; never mutates its input. */
export function applyChanges(plan: Plan, changes: readonly Change[]): PlanResult {
  let current = plan;
  for (const [index, change] of changes.entries()) {
    const next = applyChange(current, change, index);
    if (!next.ok) return next;
    current = next.value;
  }
  const problem = validatePlan(current);
  return problem === null ? ok(current) : fail(problem);
}
