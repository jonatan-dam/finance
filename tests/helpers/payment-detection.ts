// Shared helpers for the tests of the payment detection (src/loans/payment-detection.*.test.ts, T147): the
// synthetic loans and record R of src/loans/SPEC.md § Synthetic examples (Payment detection), short builders
// for payments and divisions, and reference functions for the planned payment days (§ Due day). The
// reference lists the payment days and counts calendar days; it is a test oracle, not the implementation.
// Every value is invented, and the check digits of the account numbers are wrong.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IsoDate, LoanConfig, LoanDetection } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type {
  LoanBalance,
  LoanPayment,
  LoanPaymentDivision,
  LoanPaymentRecord,
} from "../../src/loans/index.js";
import { m, pct } from "./loans.js";
import { bal, LOAN_C } from "./monthly-balances.js";
import { LOAN_Q, withConfigRate } from "./schedule-from-config.js";
import { plannedPayment } from "./schedule-input.js";

// ---- Synthetic loans and record ----

/** Loan C with another id and other rules. */
export function detected(id: string, rules: Omit<LoanDetection, "from_account">): LoanConfig {
  return { ...LOAN_C, id, detection: { from_account: "acc-001", ...rules } };
}

export const LOAN_LA = detected("loan-a", { payee_account: "0000.00.00001", kid: "000 111" });
export const LOAN_LB = detected("loan-b", { payee_account: "0000.00.00001", kid: "000222" });
export const LOAN_LN = detected("loan-n", { payee_name_contains: "Example  Lender" });

/** Loan Q12: Loan Q with the config rate 12 % and its fee of 5 000. */
export const LOAN_Q12: LoanConfig = withConfigRate(LOAN_Q, pct("12"));

/** The fields of record R. */
export const FIELDS_R = {
  creditor_account: "NO0000000000001",
  creditor_name: null,
  debtor_account: null,
  debtor_name: null,
} as const;

/** Record R, with the changes that an example names. */
export function record(changes: Partial<LoanPaymentRecord> = {}): LoanPaymentRecord {
  return {
    accountId: "acc-001",
    id: "r1",
    status: "booked",
    bookingDate: "2030-01-20",
    amount: m(-112_000),
    description: "KID 000111",
    fields: FIELDS_R,
    ...changes,
  };
}

// ---- Reference: planned payment days ----

const DAY_MS = 86_400_000;
const LAST_ISO_DAY = "9999-12-31";

/** Calendar days between two dates, whichever is first. */
export function daysApart(a: IsoDate, b: IsoDate): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;
}

/** The first planned payment day of a loan in the `term` form; null for the `payment` form, which has none. */
export function firstPlannedDay(loan: LoanConfig): IsoDate | null {
  if (loan.amortisation === "annuity" && loan.monthly_payment_ore !== undefined) return null;
  if (loan.start_date === undefined) throw new Error("test helper: a term loan has a start_date");
  return plannedPayment(loan.start_date, loan.payment_day, 0);
}

/** The planned payment days from two months before `day` to two months after it, and the first one of a `term` loan. */
export function plannedDaysNear(loan: LoanConfig, day: IsoDate): IsoDate[] {
  const first = firstPlannedDay(loan);
  const near = [-2, -1, 0, 1, 2].map((n) =>
    plannedPayment(`${day.slice(0, 7)}-01`, loan.payment_day, n),
  );
  const all = first === null ? near : [first, ...near.filter((d) => d > first)];
  // A day after 9999-12-31 is written with a sign and more digits: IsoDate cannot hold it.
  return all.filter((d) => /^\d{4}-/.test(d) && d <= LAST_ISO_DAY);
}

/** § Due day: the planned payment day with the fewest calendar days to `day`, the earlier of two. */
export function referenceDueDay(loan: LoanConfig, day: IsoDate): IsoDate {
  const [nearest] = plannedDaysNear(loan, day).sort(
    (a, b) => daysApart(a, day) - daysApart(b, day) || (a < b ? -1 : 1),
  );
  if (nearest === undefined) throw new Error("test helper: the loan has no planned payment day");
  return nearest;
}

// ---- Payments and divisions ----

/** A payment or return on `loan`, as `findLoanPayments` gives it. */
export function paid(
  loan: LoanConfig,
  day: IsoDate,
  amount: number,
  kind: LoanPayment["kind"] = "payment",
): LoanPayment {
  return {
    loanId: loan.id,
    accountId: "acc-001",
    recordId: `record-${day}`,
    kind,
    day,
    dueDay: referenceDueDay(loan, day),
    amount: m(amount),
  };
}

/** `fee / interest / principal → balanceAfter`, as the SPEC writes an estimate. */
export type Parts = readonly [
  fee: number,
  interest: number,
  principal: number,
  balanceAfter: number,
];

/** What the SPEC states for one payment: its parts, why it is not divided, or that it is a return. */
export type Outcome =
  Parts | Extract<LoanPaymentDivision, { kind: "not-divided" }>["reason"] | "return";

/** One example of `divideLoanPayments`: balances written `day: balance`, payments `day: amount` with the outcome. */
export type DivisionExample = {
  readonly loan: LoanConfig;
  readonly balances: readonly (readonly [day: IsoDate, balance: number])[];
  readonly rows: readonly (readonly [day: IsoDate, amount: number, outcome: Outcome])[];
};

/** The arguments and the stated result of an example. `from` is the newest balance dated before the payment. */
export function divisionExample({ loan, balances, rows }: DivisionExample): {
  readonly balances: readonly LoanBalance[];
  readonly payments: readonly LoanPayment[];
  readonly divisions: readonly LoanPaymentDivision[];
} {
  const entered = balances.map(([day, balance]) => bal(day, balance, loan));
  const divisions = rows.map(([day, amount, outcome]): LoanPaymentDivision => {
    if (outcome === "return") return { kind: "return", payment: paid(loan, day, amount, "return") };
    const payment = paid(loan, day, amount);
    if (typeof outcome === "string") return { kind: "not-divided", payment, reason: outcome };
    const from = entered.findLast((b) => b.day < day);
    if (from === undefined) throw new Error("test helper: an estimate needs an earlier balance");
    const [fee, interest, principal, balanceAfter] = outcome;
    return {
      kind: "estimated",
      payment,
      from,
      fee: m(fee),
      interest: m(interest),
      principal: m(principal),
      balanceAfter: m(balanceAfter),
    };
  });
  return { balances: entered, payments: divisions.map((d) => d.payment), divisions };
}

// ---- Examples that the totals (PT) use again ----

export const PS1: DivisionExample = {
  loan: LOAN_C,
  balances: [["2030-01-10", 1_200_000]],
  rows: [
    ["2030-01-20", 112_000, [0, 12_000, 100_000, 1_100_000]],
    ["2030-02-20", 111_000, [0, 11_000, 100_000, 1_000_000]],
  ],
};

export const PS7: DivisionExample = {
  loan: LOAN_Q12,
  balances: [["2030-05-31", 1_000_000]],
  rows: [
    ["2030-06-15", 255_000, [5_000, 10_000, 240_000, 760_000]],
    ["2030-07-15", 255_000, [5_000, 7_600, 242_400, 517_600]],
  ],
};

export const PS15: DivisionExample = {
  loan: LOAN_C,
  balances: [
    ["2030-01-10", 1_200_000],
    ["2030-02-28", 1_088_000],
  ],
  rows: [
    ["2030-01-20", 112_000, [0, 12_000, 100_000, 1_100_000]],
    ["2030-01-25", 112_000, "return"],
    ["2030-02-20", 111_000, "after-return"],
    ["2030-03-20", 110_880, [0, 10_880, 100_000, 988_000]],
  ],
};
