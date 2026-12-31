// Shared helpers for the tests of the year-end check (src/loans/year-end-check.*.test.ts, T165): Loan Y and
// Loan C of src/loans/SPEC.md § Synthetic examples (Year-end check), and builders for the arguments of
// `checkLoanYear`. The divisions always come from `divideLoanPayments`. Every value is invented.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IsoDate, LoanConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import type { FactIndex } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type {
  LoanBalance,
  LoanDays,
  LoanPayment,
  LoanYearCheck,
  LoanYearDebt,
  LoanYearFigures,
  LoanYearInput,
  LoanYearInterest,
  UnclearLoanRecord,
} from "../../src/loans/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import { checkLoanYear, divideLoanPayments } from "../../src/loans/index.js";
import { fyIndex } from "./index-fy.js";
import { m, unwrap } from "./loans.js";
import { bal, LOAN_C } from "./monthly-balances.js";
import { paid } from "./payment-detection.js";

export const FY: FactIndex = fyIndex();

// ---- Loan Y and Loan C ----

/** Loan Y: Loan C (12 %, payment day 20) over 24 months, so each planned payment has 100 000 principal. */
export const LOAN_Y: LoanConfig = {
  ...LOAN_C,
  id: "loan-y",
  principal_ore: m(2_400_000),
  term_months: 24,
};

/** A list written `day: amount`, for balances, payments or returns. */
export type Dated = readonly (readonly [day: IsoDate, amount: number])[];

/** The twelve payments on the 20th of each month of 2030: `first`, then 1 000 less each month. */
function monthlyPayments(first: number): Dated {
  return Array.from({ length: 12 }, (_, i) => [
    `2030-${String(i + 1).padStart(2, "0")}-20`,
    first - i * 1_000,
  ]);
}

export const Y_BALANCES: Dated = [
  ["2030-01-10", 2_400_000],
  ["2030-07-31", 1_700_000],
  ["2030-12-31", 1_200_000],
];
/** 124 000 in January down to 113 000 in December. */
export const Y_PAYMENTS: Dated = monthlyPayments(124_000);
/** The payments of Loan Y without the one in `month`, written `01` to `12`. */
export const yPaymentsWithout = (month: string): Dated =>
  Y_PAYMENTS.filter(([day]) => day !== `2030-${month}-20`);
/** The covered days of the examples: 2031-01-04 is the last day whose due day is 2030-12-20. */
export const Y_DAYS: LoanDays = { from: "2030-01-01", to: "2031-01-04" };

const C_BALANCES: Dated = [
  ["2030-01-10", 1_200_000],
  ["2030-12-31", 3_000],
];

// ---- Arguments ----

/** What the records of one loan hold; what is left out is empty. */
export type LoanRecords = {
  readonly balances?: Dated;
  readonly payments?: Dated;
  readonly returns?: Dated;
  readonly unclear?: readonly UnclearLoanRecord[];
  readonly days?: LoanDays | null;
  readonly facts?: FactIndex;
};

export const balancesOf = (loan: LoanConfig, balances: Dated): readonly LoanBalance[] =>
  balances.map(([day, amount]) => bal(day, amount, loan));

/** The payments and returns as `findLoanPayments` sorts them: by day, then `payment` before `return`. */
export function paymentsOf(loan: LoanConfig, payments: Dated, returns: Dated): LoanPayment[] {
  return [
    ...payments.map(([day, amount]) => paid(loan, day, amount)),
    ...returns.map(([day, amount]) => paid(loan, day, amount, "return")),
  ].sort((a, b) => (a.day < b.day || (a.day === b.day && a.kind < b.kind) ? -1 : 1));
}

/** The input of one loan, with the divisions that `divideLoanPayments` makes of its payments. */
export function yearInput(loan: LoanConfig, records: LoanRecords): LoanYearInput {
  const { balances = [], payments = [], returns = [], unclear = [], days = Y_DAYS } = records;
  const entered = balancesOf(loan, balances);
  const divisions = divideLoanPayments(
    loan,
    entered,
    paymentsOf(loan, payments, returns),
    records.facts ?? FY,
  );
  return { loan, balances: entered, payments: { kind: "read", divisions, unclear, days } };
}

/** Loan Y with its balances, payments and days, and the changes that an example names. */
export function inputY(changes: LoanRecords = {}): LoanYearInput {
  return yearInput(LOAN_Y, { balances: Y_BALANCES, payments: Y_PAYMENTS, ...changes });
}

/** Loan C of the examples: payments of 112 000 down to 101 000. */
export function inputC(changes: LoanRecords = {}): LoanYearInput {
  const payments = monthlyPayments(112_000);
  return yearInput(LOAN_C, { balances: C_BALANCES, payments, ...changes });
}

/** `input` with payments that are unknown. */
export function withUnknownPayments(
  input: LoanYearInput,
  reason: "not-imported" | "not-readable",
): LoanYearInput {
  return { ...input, payments: { kind: "unknown", reason } };
}

/** An unclear record on `day` with these loans as candidates. */
export function unclearRecord(
  day: IsoDate,
  loanIds: readonly string[] = ["loan-y"],
): UnclearLoanRecord {
  return {
    accountId: "acc-001",
    recordId: `unclear-${day}`,
    kind: "payment",
    day,
    amount: m(70_000),
    candidates: loanIds.map((loanId) => ({ loanId, notFound: ["kid"] })),
  };
}

/** A pair of figures; null for one that the user does not have. */
export const figures = (debt: number | null, interest: number | null): LoanYearFigures => ({
  debt: debt === null ? null : m(debt),
  interest: interest === null ? null : m(interest),
});

export const NO_FIGURES: LoanYearFigures = figures(null, null);

// ---- Results ----

/** The value of an `ok` check. */
export function check(
  loans: readonly LoanYearInput[],
  pair: LoanYearFigures = NO_FIGURES,
  year = 2030,
  facts: FactIndex = FY,
): LoanYearCheck {
  return unwrap(checkLoanYear(year, loans, pair, facts));
}

/** The debt of a group of one loan. */
export function debtOf(input: LoanYearInput, year = 2030): LoanYearDebt | undefined {
  return check([input], NO_FIGURES, year).debt.loans[0];
}

/** The interest of a group of one loan. */
export function interestOf(
  input: LoanYearInput,
  year = 2030,
  facts: FactIndex = FY,
): LoanYearInterest | undefined {
  return check([input], NO_FIGURES, year, facts).interest.loans[0];
}
