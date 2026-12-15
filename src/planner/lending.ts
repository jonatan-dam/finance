// Lending checks and the facts they need (SPEC § Rules › Lending checks; plan D10).
// A check with an unknown fact is `unknown`, never pass or fail. Labels are passed through unchanged.

import {
  add,
  isNegative,
  type Money,
  multiply,
  type Rate,
  subtract,
  sum,
  ZERO,
} from "../core/index.js";
import {
  asDecimal,
  asRate,
  asText,
  type Fact,
  type FactIndex,
  type FactsResult,
  type FactValueError,
  getFact,
} from "../facts/index.js";
import { lendingAmount, type StressRates } from "./debts.js";
import type { Borrower, Debt, LendingCheck, Source } from "./types.js";

const IN_FORCE = "lending.regulation.in_force";
const RATE_ADDITION = "lending.stress_test.rate_addition";
const MINIMUM_RATE = "lending.stress_test.minimum_rate";
const STRESS_SCOPE = "lending.stress_test.scope";
const MAX_FACTOR = "lending.debt_to_income.max_factor";
const DEBT_SCOPE = "lending.debt_to_income.debt_scope";
const MAX_SHARE = "lending.loan_to_value.max_share";

/** What one rule needs: its values, null when any needed fact is unknown, and every needed fact. */
type Needed<T> = { readonly values: T | null; readonly sources: readonly Source[] };

export type LendingFacts = {
  readonly stress: Needed<StressRates>;
  readonly maxFactor: Needed<Rate>;
  readonly maxShare: Needed<Rate>;
};

type ReadFact<T> = { readonly value: T | null; readonly source: Source };

/** A fact's value, null when unknown. Another unit throws: wrong data must not look like an unknown fact. */
function readFact<T>(
  index: FactIndex,
  id: string,
  accessor: (fact: Fact) => FactsResult<T, FactValueError>,
): ReadFact<T> {
  const fact = getFact(index, id);
  const result = accessor(fact);
  if (!result.ok && result.error.kind === "unit-mismatch")
    throw new TypeError(`lending fact has another unit than the SPEC states: ${id}`);
  return {
    value: result.ok && fact.label !== "?" ? result.value : null,
    source: { ref: id, label: fact.label },
  };
}

/** The sources of the facts, sorted by `ref` with a plain string comparison. */
function sourcesOf(facts: readonly ReadFact<unknown>[]): readonly Source[] {
  return facts.map((f) => f.source).sort((a, b) => (a.ref === b.ref ? 0 : a.ref < b.ref ? -1 : 1));
}

/** Reads every fact the lending checks need. Throws UnknownFactError for an id missing from the data. */
export function readLendingFacts(index: FactIndex): LendingFacts {
  // The text facts are not parsed: the rules below rely on them being known (SPEC).
  const inForce = readFact(index, IN_FORCE, asText);
  const stressScope = readFact(index, STRESS_SCOPE, asText);
  const debtScope = readFact(index, DEBT_SCOPE, asText);
  const addition = readFact(index, RATE_ADDITION, asRate);
  const minimum = readFact(index, MINIMUM_RATE, asRate);
  const factor = readFact(index, MAX_FACTOR, asDecimal);
  const share = readFact(index, MAX_SHARE, asRate);

  const stressKnown =
    inForce.value !== null &&
    stressScope.value !== null &&
    addition.value !== null &&
    minimum.value !== null;
  return {
    stress: {
      values: stressKnown ? { addition: addition.value, minimum: minimum.value } : null,
      sources: sourcesOf([inForce, stressScope, addition, minimum]),
    },
    maxFactor: {
      values: inForce.value !== null && debtScope.value !== null ? factor.value : null,
      sources: sourcesOf([inForce, debtScope, factor]),
    },
    maxShare: {
      values: inForce.value !== null ? share.value : null,
      sources: sourcesOf([inForce, share]),
    },
  };
}

type Outcome = Pick<LendingCheck, "status" | "reason" | "limit" | "actual">;

const UNKNOWN_FACT: Outcome = {
  status: "unknown",
  reason: "unknown-fact",
  limit: null,
  actual: null,
};
const OTHER_DEBT: Outcome = {
  status: "unknown",
  reason: "other-debt",
  limit: null,
  actual: null,
};
const NOT_APPLICABLE: Outcome = {
  status: "not-applicable",
  reason: null,
  limit: null,
  actual: null,
};

const decided = (pass: boolean, limit: Money, actual: Money): Outcome => ({
  status: pass ? "pass" : "fail",
  reason: null,
  limit,
  actual,
});

/** Everything the checks read from one evaluated plan. */
export type LendingInput = {
  readonly debts: readonly Debt[];
  readonly borrowers: readonly Borrower[];
  /** Ids of the debts added by the scenario; each one gets a loan-to-value check. */
  readonly addedLoans: ReadonlySet<string>;
  readonly netIncome: Money;
  readonly fixedCostsTotal: Money;
  /** One per debt; null when a stress-test fact is unknown. */
  readonly stressedCosts: readonly (Money | null)[];
  /** The past average of every category. */
  readonly pastAverages: readonly Money[];
};

const otherDebtOf = (borrowers: readonly Borrower[]): Money =>
  sum(borrowers.map((b) => b.otherDebt));

function stressTest(facts: LendingFacts, input: LendingInput): Outcome {
  const stressed = input.stressedCosts.filter((cost) => cost !== null);
  if (facts.stress.values === null || stressed.length < input.stressedCosts.length)
    return UNKNOWN_FACT;
  const surplus = [input.fixedCostsTotal, sum(stressed), sum(input.pastAverages)].reduce(
    subtract,
    input.netIncome,
  );
  // Other debt could only lower the surplus, so a negative one fails whatever the other debt costs.
  if (isNegative(surplus)) return decided(false, ZERO, surplus);
  return otherDebtOf(input.borrowers) > 0 ? OTHER_DEBT : decided(true, ZERO, surplus);
}

function debtToIncome(facts: LendingFacts, { debts, borrowers }: LendingInput): Outcome {
  const factor = facts.maxFactor.values;
  if (factor === null) return UNKNOWN_FACT;
  if (borrowers.length === 0) return NOT_APPLICABLE;
  const actual = add(sum(debts.map(lendingAmount)), otherDebtOf(borrowers));
  const limit = multiply(sum(borrowers.map((b) => b.grossYearlyIncome)), factor, "floor");
  return decided(actual <= limit, limit, actual);
}

function loanToValue(facts: LendingFacts, loan: Debt): Outcome {
  const share = facts.maxShare.values;
  if (share === null) return UNKNOWN_FACT;
  if (loan.propertyValue === null) return NOT_APPLICABLE;
  const actual = add(loan.balance, loan.otherSecuredDebt);
  const limit = multiply(loan.propertyValue, share, "floor");
  return decided(actual <= limit, limit, actual);
}

/** Stress test, debt to income, then one loan-to-value check per added loan in plan order. */
export function lendingChecks(facts: LendingFacts, input: LendingInput): readonly LendingCheck[] {
  return [
    {
      rule: "stress-test",
      subject: null,
      ...stressTest(facts, input),
      sources: facts.stress.sources,
    },
    {
      rule: "debt-to-income",
      subject: null,
      ...debtToIncome(facts, input),
      sources: facts.maxFactor.sources,
    },
    ...input.debts
      .filter((d) => input.addedLoans.has(d.id))
      .map(
        (loan): LendingCheck => ({
          rule: "loan-to-value",
          subject: loan.id,
          ...loanToValue(facts, loan),
          sources: facts.maxShare.sources,
        }),
      ),
  ];
}
