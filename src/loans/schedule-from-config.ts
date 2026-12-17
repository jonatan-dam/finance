// Schedule from config (SPEC.md § Schedule from config, T034): resolve a configured loan's yearly
// rate on the balance date, map the loan (T033) and build its schedule (T012, T017). Pure: no clock,
// no file read; the caller passes a loaded facts index.
import type { LoanConfig, LoanRate } from "../config/index.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import { isMoney } from "../core/index.js";
import type { Fact, FactIndex, FactsResult, FactLookupError } from "../facts/index.js";
import { asRate, factOn, UnknownFactError } from "../facts/index.js";
import { amortisationSchedule, scheduleFromPayment } from "./amortisation.js";
import { parseDay, scheduleInputFromConfig } from "./schedule-input.js";
import type {
  LoanRateError,
  LoanSchedule,
  LoanScheduleError,
  LoanTermsError,
  ResolvedRate,
  ScheduleRow,
} from "./types.js";

/** The only fact unit that counts as a yearly loan rate (Rate rules). */
const YEARLY_RATE_UNIT = "percent_per_year";

/** The loan's yearly rate on `asOf`: `rate.value`, or the fact of series `rate.fact_prefix` that covers `asOf`. */
export function resolveLoanRate(
  rate: LoanRate,
  asOf: IsoDate,
  facts: FactIndex,
): MoneyResult<ResolvedRate, LoanRateError> {
  if (parseDay(asOf) === null)
    return { ok: false, error: { kind: "invalid-input", field: "asOf" } };
  if (rate.source === "config") {
    return { ok: true, value: { source: "config", annualRate: rate.value } };
  }
  const prefix = rate.fact_prefix;
  let found: FactsResult<Fact, FactLookupError>;
  try {
    found = factOn(facts, prefix, asOf);
  } catch (e) {
    // factOn throws UnknownFactError only when no dated fact has the prefix; anything else is a bug.
    if (e instanceof UnknownFactError) {
      return { ok: false, error: { kind: "rate-unavailable", reason: "unknown-series", prefix } };
    }
    throw e;
  }
  if (!found.ok) {
    return { ok: false, error: { kind: "rate-unavailable", reason: "no-period", prefix } };
  }
  const fact = found.value;
  // asRate reports an unknown value before a wrong unit, which is the SPEC's order.
  const value = asRate(fact);
  if (!value.ok) {
    return {
      ok: false,
      error: { kind: "rate-unavailable", reason: value.error.kind, prefix, factId: fact.id },
    };
  }
  if (fact.unit !== YEARLY_RATE_UNIT) {
    return {
      ok: false,
      error: { kind: "rate-unavailable", reason: "unit-mismatch", prefix, factId: fact.id },
    };
  }
  return {
    ok: true,
    value: { source: "fact", annualRate: value.value, factId: fact.id, label: fact.label },
  };
}

/** Resolve the rate, map the loan and build its schedule from `balance` on `asOf`. */
export function loanScheduleFromConfig(
  loan: LoanConfig,
  balance: Money,
  asOf: IsoDate,
  facts: FactIndex,
): MoneyResult<LoanSchedule, LoanScheduleError> {
  if (!isMoney(balance) || balance < 0) {
    return { ok: false, error: { kind: "invalid-input", field: "balance" } };
  }
  const rate = resolveLoanRate(loan.rate, asOf, facts);
  if (!rate.ok) return rate;
  const mapped = scheduleInputFromConfig(loan, balance, rate.value.annualRate, asOf);
  if (!mapped.ok) return mapped;
  const input = mapped.value;
  const rows: MoneyResult<readonly ScheduleRow[], LoanTermsError> =
    input.kind === "term"
      ? amortisationSchedule(input.terms, input.conventions)
      : scheduleFromPayment(
          input.balance,
          input.annualRate,
          input.payment,
          input.feePerPayment,
          input.conventions,
        );
  if (!rows.ok) return rows;
  return { ok: true, value: { rate: rate.value, input, rows: rows.value } };
}
