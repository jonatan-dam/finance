// The fingerprint of the baseline plan (SPEC § Scenario page, Live updates; T046). The baseline file is read
// for every request, so the client compares fingerprints to see whether an answer fits its page. Never log it.

import { createHash } from "node:crypto";
import { type Rate, rateToPercentString } from "../core/index.js";
import type {
  Borrower,
  Category,
  Debt,
  DebtTerm,
  FixedCost,
  Income,
  IncomeCard,
  Plan,
} from "../planner/index.js";

type Written = string | number | null | readonly Written[] | { readonly [field: string]: Written };

/** Every field of `T`, written out: a field added to the type later is a type error here. */
type Fields<T> = Readonly<Record<keyof T, Written>>;

/** A rate holds bigints, which JSON cannot write; its percent text is exact. */
const writeRate = (rate: Rate): string => rateToPercentString(rate);

function writeCard(card: IncomeCard): Written {
  switch (card.method) {
    case "table": {
      const { method, tableNumber } = card;
      return { method, tableNumber } satisfies Fields<typeof card>;
    }
    case "percent": {
      const { method, percent } = card;
      return { method, percent: writeRate(percent) } satisfies Fields<typeof card>;
    }
  }
}

function writeIncomeAmount(amount: Income["amount"]): Written {
  switch (amount.kind) {
    case "net": {
      const { kind, monthly } = amount;
      return { kind, monthly } satisfies Fields<typeof amount>;
    }
    case "gross": {
      const { kind, monthly, card } = amount;
      return { kind, monthly, card: writeCard(card) } satisfies Fields<typeof amount>;
    }
  }
}

function writeTerm(term: DebtTerm): Written {
  switch (term.kind) {
    case "months": {
      const { kind, months } = term;
      return { kind, months } satisfies Fields<typeof term>;
    }
    case "payment": {
      const { kind, payment } = term;
      return { kind, payment } satisfies Fields<typeof term>;
    }
  }
}

const writeIncome = ({ id, label, amount }: Income): Fields<Income> => ({
  id,
  label,
  amount: writeIncomeAmount(amount),
});

const writeDebt = (debt: Debt): Fields<Debt> => ({
  id: debt.id,
  label: debt.label,
  balance: debt.balance,
  annualRate: writeRate(debt.annualRate),
  amortisation: debt.amortisation,
  term: writeTerm(debt.term),
  feePerPayment: debt.feePerPayment,
  creditLimit: debt.creditLimit,
  propertyValue: debt.propertyValue,
  otherSecuredDebt: debt.otherSecuredDebt,
});

const writeFixedCost = ({ id, label, monthly }: FixedCost): Fields<FixedCost> => ({
  id,
  label,
  monthly,
});

const writeCategory = ({ id, label, pastMonthly }: Category): Fields<Category> => ({
  id,
  label,
  pastMonthly,
});

const writeBorrower = ({ id, grossYearlyIncome, otherDebt }: Borrower): Fields<Borrower> => ({
  id,
  grossYearlyIncome,
  otherDebt,
});

/** SHA-256 in lower-case hex of the plan as JSON, with the fields of each type in the fixed order above. */
export function baselineFingerprint(plan: Plan): string {
  const written: Fields<Plan> = {
    incomes: plan.incomes.map(writeIncome),
    debts: plan.debts.map(writeDebt),
    fixedCosts: plan.fixedCosts.map(writeFixedCost),
    categories: plan.categories.map(writeCategory),
    borrowers: plan.borrowers.map(writeBorrower),
  };
  return createHash("sha256").update(JSON.stringify(written)).digest("hex");
}
