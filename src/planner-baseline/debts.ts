// The debts from the configured loans (SPEC.md § Debts from the loans and § Wrong use, T173). Pure: no clock and no
// store. The rate and `term-ended` are decided on `today`; the remaining months are those on the day of the balance.
import type { LoanConfig } from "../config/index.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import { isMoney, isZero, rateSign, ZERO } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { LoanBalance, ResolvedRate, ScheduleInput } from "../loans/index.js";
import {
  amortisationSchedule,
  latestLoanBalance,
  resolveLoanRate,
  scheduleFromPayment,
  scheduleInputFromConfig,
} from "../loans/index.js";
import type { Debt } from "../planner/index.js";
import { isValidDay } from "./months.js";
import type { BaselineData, LoanDebt, LoanDebts, NoDebtReason } from "./types.js";

// ---- Arguments ----

/** The entered balances of one loan. Fixed messages: no id, day or amount. */
function checkEntries(loanId: string, entries: readonly LoanBalance[]): void {
  let previous: IsoDate | null = null;
  for (const entry of entries) {
    if (entry.loanId !== loanId) throw new TypeError("balances: a balance is of another loan");
    if (!isMoney(entry.balance) || entry.balance < 0)
      throw new TypeError("balances: an amount is not a whole number of øre of at least 0");
    if (!isValidDay(entry.day)) throw new TypeError("balances: a day is not a valid calendar date");
    // Valid days have one shape, so they compare as text.
    if (previous !== null && entry.day <= previous)
      throw new TypeError("balances: the days do not rise strictly");
    previous = entry.day;
  }
}

function checkArguments(
  loans: readonly LoanConfig[],
  balances: BaselineData["loans"],
  today: IsoDate,
): void {
  if (!isValidDay(today)) throw new TypeError("today: not a valid calendar date");
  if (balances.length !== loans.length || loans.some(({ id }, i) => balances[i]?.loanId !== id))
    throw new TypeError("balances: not exactly the given loans, in their order");
  for (const { loanId, balances: entries } of balances) checkEntries(loanId, entries);
}

// ---- One loan ----

/** The schedule input on `asOf`, or null when the term has ended. */
function inputOn(
  loan: LoanConfig,
  balance: Money,
  { annualRate }: ResolvedRate,
  asOf: IsoDate,
): ScheduleInput | null {
  const input = scheduleInputFromConfig(loan, balance, annualRate, asOf);
  if (input.ok) return input.value;
  if (input.error.kind === "term-ended") return null;
  // The balance, the rate and the day are checked before. As a reason, this would hide a fault.
  throw new Error("the schedule input was refused after its checks");
}

/**
 * Whether the planner can build the schedule of the debt. The same calls, without conventions, as `currentSchedule` in
 * `src/planner/debts.ts`, which its index does not export: when that one changes, this one must follow.
 */
function hasSchedule(debt: Debt): boolean {
  const { balance, annualRate, amortisation, term, feePerPayment } = debt;
  try {
    const schedule: MoneyResult<unknown, unknown> =
      term.kind === "payment"
        ? scheduleFromPayment(balance, annualRate, term.payment, feePerPayment)
        : amortisationSchedule({
            principal: balance,
            annualRate,
            termMonths: term.months,
            amortisation,
            feePerPayment,
          });
    return schedule.ok;
  } catch (error) {
    // An amount left the safe range. Any other exception is a fault.
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/** The lines of the table in § Debts from the loans, in their order. */
function debtOf(
  loan: LoanConfig,
  balances: readonly LoanBalance[],
  facts: FactIndex,
  today: IsoDate,
): LoanDebt | NoDebtReason {
  const latest = latestLoanBalance(balances, today);
  if (latest === null) return "no-balance";
  const { balance, day: balanceDay } = latest;
  if (isZero(balance)) return "paid-off";

  const resolved = resolveLoanRate(loan.rate, today, facts);
  if (!resolved.ok || rateSign(resolved.value.annualRate) < 0) return "no-rate";
  const rate = resolved.value;

  if (inputOn(loan, balance, rate, today) === null) return "term-ended";
  // On the earlier day at least as many months remain, so the term has not ended there either.
  const input = inputOn(loan, balance, rate, balanceDay);
  if (input === null) throw new Error("the term ended on the day of the balance but not later");

  const debt: Debt = {
    id: loan.id,
    label: loan.nickname,
    balance,
    annualRate: rate.annualRate,
    amortisation: loan.amortisation,
    term:
      input.kind === "payment"
        ? { kind: "payment", payment: input.payment }
        : { kind: "months", months: input.terms.termMonths },
    feePerPayment: loan.fees_per_payment_ore,
    creditLimit: null,
    propertyValue: null,
    otherSecuredDebt: ZERO,
  };
  return hasSchedule(debt) ? { debt, balanceDay, rate } : "no-schedule";
}

// ---- Public function ----

/** One debt, or the reason for none, per loan; both lists in the order of `loans`. */
export function baselineDebts(
  loans: readonly LoanConfig[],
  balances: BaselineData["loans"],
  facts: FactIndex,
  today: IsoDate,
): LoanDebts {
  checkArguments(loans, balances, today);
  const debts: LoanDebt[] = [];
  const absent: LoanDebts["absent"][number][] = [];
  for (const [i, loan] of loans.entries()) {
    const result = debtOf(loan, balances[i]?.balances ?? [], facts, today);
    if (typeof result === "string") absent.push({ loanId: loan.id, reason: result });
    else debts.push(result);
  }
  return { debts, absent };
}
