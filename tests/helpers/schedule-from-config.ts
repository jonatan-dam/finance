// Shared helpers for the tests of resolveLoanRate and loanScheduleFromConfig
// (src/loans/schedule-from-config.*.test.ts, T034): the synthetic facts index FX and loans F and Q of
// src/loans/SPEC.md § Synthetic examples (Schedule from config), and a reference composition that follows
// the Composition rules table step by step (amended by T035, criterion K16: the T035 composition). The reference is a test oracle, not the implementation.
// Every value is invented.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IsoDate, LoanConfig, LoanRate } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { Money, MoneyResult, Rate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { isMoney } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import type { FactIndex } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import { parseFacts } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type {
  LoanSchedule,
  LoanScheduleError,
  SchedulePlan,
  ScheduleRow,
} from "../../src/loans/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import {
  plannedAmortisationSchedule,
  plannedScheduleFromPayment,
  amortisationScheduleWithRateChanges,
  resolveLoanRate,
  scheduleFromPaymentWithRateChanges,
  scheduleInputFromConfig,
} from "../../src/loans/index.js";
import { valueOf } from "./facts.js";
import { clone, type Json, type JsonObject, readJson } from "./json.js";
import { m, pct } from "./loans.js";
import { changesOf, referenceRowRates, stepsOf } from "./rate-changes.js";
import { paymentDaysOf, referenceDatedPlan, rowBound } from "./dated-plan-reference.js";

/** The synthetic index FX (SPEC § Synthetic examples, Schedule from config). */
export const FX_FILE = "fixtures/loans/facts-fx.json";

/** A fresh, mutable copy of the FX document. */
export function fxDoc(): JsonObject {
  return clone(readJson(FX_FILE) as JsonObject);
}

/** A FactIndex holding `facts`, validated by src/facts; fails the test when facts rejects them. */
export function indexOf(facts: Json[]): FactIndex {
  return valueOf(parseFacts({ _synthetic: true, facts }, "/synthetic/facts.json"));
}

/** Index FX, loaded through parseFacts. */
export function fxIndex(): FactIndex {
  return valueOf(parseFacts(fxDoc(), FX_FILE));
}

/** Index FX without the fact `id`. */
export function fxIndexWithout(id: string): FactIndex {
  const facts = fxDoc().facts as JsonObject[];
  return indexOf(facts.filter((f) => f.id !== id));
}

/** An index with no facts. */
export function emptyIndex(): FactIndex {
  return indexOf([]);
}

/**
 * Loan F: serial, principal 1 200 000, 12 months from 2030-01-01, payment day 20, no fee, default
 * options, rate from the fact series `example.loan_rate`.
 */
export const LOAN_F = {
  id: "loan-f",
  nickname: "example f",
  kind: "other",
  amortisation: "serial",
  rate: { source: "fact", fact_prefix: "example.loan_rate" },
  principal_ore: m(1_200_000),
  term_months: 12,
  start_date: "2030-01-01",
  fees_per_payment_ore: m(0),
  payment_day: 20,
  interest_rounding: "half-away-from-zero",
  max_schedule_rows: 1200,
  after_extra_payment: "keep-term",
  after_payment_holiday: "extend",
  extra_payments: [],
  payment_holidays: [],
  detection: { from_account: "acc-001", payee_name_contains: "EXAMPLE LENDER" },
  balance_entry: "monthly_manual",
  balance_tolerance_ore: m(0),
  own_interest_percent: null,
} as const satisfies LoanConfig;

/** Loan Q: annuity with a fixed payment 250 000, fee 5 000, payment day 15, default options, config rate 0 %. */
export const LOAN_Q = {
  id: "loan-q",
  nickname: "example q",
  kind: "student",
  amortisation: "annuity",
  rate: { source: "config", value: pct("0") },
  monthly_payment_ore: m(250_000),
  fees_per_payment_ore: m(5_000),
  payment_day: 15,
  interest_rounding: "half-away-from-zero",
  max_schedule_rows: 1200,
  after_extra_payment: "keep-term",
  after_payment_holiday: "extend",
  extra_payments: [],
  payment_holidays: [],
  detection: { from_account: "acc-001", payee_account: "SYNTHETIC-PAYEE" },
  balance_entry: "monthly_manual",
  balance_tolerance_ore: m(0),
  own_interest_percent: null,
} as const satisfies LoanConfig;

/** "Loan F with prefix X": Loan F with `fact_prefix` X. */
export function loanFWithPrefix(prefix: string): LoanConfig {
  return { ...LOAN_F, rate: { source: "fact", fact_prefix: prefix } };
}

/** A loan with a config rate of `value`. */
export function withConfigRate(loan: LoanConfig, value: Rate): LoanConfig {
  return { ...loan, rate: { source: "config", value } };
}

/** The fact rate of series `prefix`. */
export function factRate(prefix: string): LoanRate {
  return { source: "fact", fact_prefix: prefix };
}

/** The invalid `asOf` strings of criterion M10 (also used by N4). */
export const INVALID_AS_OF: readonly string[] = [
  "",
  "2026-02-30",
  "2027-02-29",
  "2026-13-01",
  "2026-00-10",
  "2026-1-5",
  "2026-01-05T00:00:00Z",
  " 2026-01-05",
];

/**
 * The Composition rules of SPEC § Schedule from config, step by step, as amended by T040 (§ Dated plan
 * in the schedule from config, Composition rules T040): balance check, resolveLoanRate,
 * scheduleInputFromConfig, then the rate of every row (one factOn call per row's rate date), the changes
 * of step 4, the plan of step 5 with the extras and holidays of the Date rules (payment days listed one
 * by one, tests/helpers/dated-plan-reference.ts), the planned function that `kind` names, and
 * `rateSteps` of the rows built. The row bound covers the rows that holidays add. The first failure is
 * returned unchanged.
 */
export function composeReference(
  loan: LoanConfig,
  balance: Money,
  asOf: IsoDate,
  facts: FactIndex,
): MoneyResult<LoanSchedule, LoanScheduleError> {
  if (!isMoney(balance) || balance < 0)
    return { ok: false, error: { kind: "invalid-input", field: "balance" } };
  const rate = resolveLoanRate(loan.rate, asOf, facts);
  if (!rate.ok) return rate;
  const input = scheduleInputFromConfig(loan, balance, rate.value.annualRate, asOf);
  if (!input.ok) return input;
  const i = input.value;
  const bound = rowBound(loan, i, asOf);
  const rowRates = referenceRowRates(loan, i, asOf, facts, rate.value, bound);
  const { extras, holidays } = referenceDatedPlan(loan, paymentDaysOf(loan, i, asOf, bound), asOf);
  const plan: SchedulePlan = {
    changes: changesOf(rowRates),
    extras,
    holidays,
    afterExtra: loan.after_extra_payment,
    afterHoliday: loan.after_payment_holiday,
  };
  const rows =
    i.kind === "term"
      ? plannedAmortisationSchedule(i.terms, plan, i.conventions)
      : plannedScheduleFromPayment(
          i.balance,
          i.annualRate,
          i.payment,
          i.feePerPayment,
          plan,
          i.conventions,
        );
  if (!rows.ok) return rows;
  const rateSteps = stepsOf(rowRates, rows.value.length);
  return { ok: true, value: { rate: rate.value, input: i, rateSteps, rows: rows.value } };
}

/** The result before T040: a LoanSchedule whose rows have no extra, capitalised or holiday. */
type T035Schedule = Omit<LoanSchedule, "rows"> & { readonly rows: readonly ScheduleRow[] };

/**
 * (T035, kept for T040 criterion D1) The composition before T040: the T035 rate-change function with the
 * changes of step 4, rows bounded by termMonths (term) or maxRows (payment), and no dated entries.
 */
export function composeT035Reference(
  loan: LoanConfig,
  balance: Money,
  asOf: IsoDate,
  facts: FactIndex,
): MoneyResult<T035Schedule, LoanScheduleError> {
  if (!isMoney(balance) || balance < 0)
    return { ok: false, error: { kind: "invalid-input", field: "balance" } };
  const rate = resolveLoanRate(loan.rate, asOf, facts);
  if (!rate.ok) return rate;
  const input = scheduleInputFromConfig(loan, balance, rate.value.annualRate, asOf);
  if (!input.ok) return input;
  const i = input.value;
  // Rows never exceed termMonths (term) or maxRows (payment); rates beyond the last row built have no effect.
  const bound = i.kind === "term" ? i.terms.termMonths : i.conventions.maxRows;
  const rowRates = referenceRowRates(loan, i, asOf, facts, rate.value, bound);
  const changes = changesOf(rowRates);
  const rows =
    i.kind === "term"
      ? amortisationScheduleWithRateChanges(i.terms, changes, i.conventions)
      : scheduleFromPaymentWithRateChanges(
          i.balance,
          i.annualRate,
          i.payment,
          i.feePerPayment,
          changes,
          i.conventions,
        );
  if (!rows.ok) return rows;
  const rateSteps = stepsOf(rowRates, rows.value.length);
  return { ok: true, value: { rate: rate.value, input: i, rateSteps, rows: rows.value } };
}
