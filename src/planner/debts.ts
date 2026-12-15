// Debt costs from the loans schedules (SPEC § Rules › Debts, Stress test; plan D9).
// No amortisation arithmetic here: every figure is a schedule row or a sum of rows.

import {
  add,
  addRates,
  max,
  maxRate,
  type Money,
  type MoneyResult,
  type Rate,
  sum,
  ZERO,
} from "../core/index.js";
import {
  amortisationSchedule,
  type LoanTermsError,
  type ScheduleRow,
  scheduleFromPayment,
} from "../loans/index.js";
import { fail, MONTHS_PER_YEAR, ok } from "./rules.js";
import type { Debt, DebtCost, PlannerError } from "./types.js";

/** The stress test's rates, read from the facts. */
export type StressRates = { readonly addition: Rate; readonly minimum: Rate };

type Schedule = MoneyResult<readonly ScheduleRow[], LoanTermsError>;

/** The balance, or the larger of balance and limit for a credit line. */
export function lendingAmount({ balance, creditLimit }: Debt): Money {
  return creditLimit === null ? balance : max(balance, creditLimit);
}

/** The schedule of the debt as it stands now. */
function currentSchedule(debt: Debt): Schedule {
  const { balance, annualRate, amortisation, term, feePerPayment } = debt;
  return term.kind === "payment"
    ? scheduleFromPayment(balance, annualRate, term.payment, feePerPayment)
    : amortisationSchedule({
        principal: balance,
        annualRate,
        termMonths: term.months,
        amortisation,
        feePerPayment,
      });
}

/** Payment + fee of a row; 0 without a row. */
const costOf = (row: ScheduleRow | undefined): Money =>
  row === undefined ? ZERO : add(row.payment, row.fee);

/** The next payment's cost at the stressed rate on the lending amount, over `termMonths`. */
function stressedCost(
  debt: Debt,
  termMonths: number,
  { addition, minimum }: StressRates,
): MoneyResult<Money, LoanTermsError> {
  const principal = lendingAmount(debt);
  // Before loans is called: a payment-term debt with a zero balance has a term of 0 months.
  if (principal === 0) return ok(ZERO);
  const schedule = amortisationSchedule({
    principal,
    annualRate: maxRate(addRates(debt.annualRate, addition), minimum),
    termMonths,
    amortisation: debt.amortisation,
    feePerPayment: debt.feePerPayment,
  });
  return schedule.ok ? ok(costOf(schedule.value[0])) : schedule;
}

/** One debt's next payment, first-year totals and stressed cost (null without stress rates). */
export function debtCost(
  debt: Debt,
  origin: DebtCost["origin"],
  stress: StressRates | null,
): MoneyResult<DebtCost, PlannerError> {
  const { id, label, balance, term } = debt;
  const schedule = currentSchedule(debt);
  if (!schedule.ok) return fail({ kind: "loan", debtId: id, error: schedule.error });
  const rows = schedule.value;
  const stressed =
    stress === null
      ? ok(null)
      : stressedCost(debt, term.kind === "months" ? term.months : rows.length, stress);
  if (!stressed.ok) return fail({ kind: "loan", debtId: id, error: stressed.error });

  const next = rows[0];
  const firstYear = rows.slice(0, MONTHS_PER_YEAR);
  return ok({
    id,
    label,
    origin,
    balance,
    monthlyInterest: next?.interest ?? ZERO,
    monthlyPrincipal: next?.principal ?? ZERO,
    monthlyFee: next?.fee ?? ZERO,
    monthlyCost: costOf(next),
    firstYearInterest: sum(firstYear.map((row) => row.interest)),
    firstYearPrincipal: sum(firstYear.map((row) => row.principal)),
    firstYearFees: sum(firstYear.map((row) => row.fee)),
    stressedMonthlyCost: stressed.value,
  });
}
