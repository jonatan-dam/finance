// T147 loans: missingLoanPayments (src/loans/SPEC.md § Missing payments; acceptance criterion LP9, examples
// PM1 to PM9), and more cases of the same rules. Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { LoanBalance, LoanDays, LoanPayment } from "./index.js";
import { missingLoanPayments } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { holiday, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, LOAN_C } from "../../tests/helpers/monthly-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { paid } from "../../tests/helpers/payment-detection.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { LOAN_Q } from "../../tests/helpers/schedule-from-config.js";

const JAN_20 = paid(LOAN_C, "2030-01-20", 112_000);
const MAR_22 = paid(LOAN_C, "2030-03-22", 110_000);

/** What an example changes: Loan C, payments on 2030-01-20 and 2030-03-22, no balances, 2030-01-01 to 2030-04-30. */
type Change = {
  readonly loan?: LoanConfig;
  readonly balances?: readonly LoanBalance[];
  readonly payments?: readonly LoanPayment[];
  readonly from?: IsoDate;
  readonly to?: IsoDate;
};

function missing(change: Change = {}): readonly IsoDate[] {
  const { loan = LOAN_C, balances = [], payments = [JAN_20, MAR_22] } = change;
  const days: LoanDays = { from: change.from ?? "2030-01-01", to: change.to ?? "2030-04-30" };
  return missingLoanPayments(loan, balances, payments, days);
}

const withHoliday = (from: IsoDate, to: IsoDate, kind: "full" | "principal") =>
  withDated(LOAN_C, { holidays: [holiday(from, to, kind)] });

const FEB: readonly IsoDate[] = ["2030-02-20"];

const rows: [name: string, change: Change, expected: readonly IsoDate[]][] = [
  ["PM1 one day without a payment; April is not over yet", {}, FEB],
  ["PM2 days.to 2030-03-05: a late payment could still come", { to: "2030-03-05" }, []],
  ["PM2 days.to 2030-03-06, the last day of the due day", { to: "2030-03-06" }, FEB],
  ["PM3 days.from 2030-02-06: an early payment could have been missed", { from: "2030-02-06" }, []],
  ["PM3 days.from 2030-02-05, the first day of the due day", { from: "2030-02-05" }, FEB],
  ["PM4 a full holiday", { loan: withHoliday("2030-02-01", "2030-02-28", "full") }, []],
  ["PM4 a principal holiday", { loan: withHoliday("2030-02-01", "2030-02-28", "principal") }, FEB],
  [
    "PM5 a loan that is paid off",
    { payments: [], balances: [bal("2030-02-10", 0)] },
    ["2030-01-20"],
  ],
  [
    "PM6 a return does not count as a payment",
    { payments: [JAN_20, paid(LOAN_C, "2030-02-20", 111_000, "return"), MAR_22] },
    FEB,
  ],
  [
    "PM7 no payments, days.to the last day of the due day in April",
    { payments: [], to: "2030-05-05" },
    ["2030-01-20", "2030-02-20", "2030-03-20", "2030-04-20"],
  ],
  [
    "PM8 the first payment of the loan: the days before it do not count",
    { payments: [], from: "2030-01-20", to: "2030-02-04" },
    ["2030-01-20"],
  ],
  [
    "PM8 days.from the day after the first payment",
    { payments: [], from: "2030-01-21", to: "2030-02-04" },
    [],
  ],
  [
    "PM9 a payment more than half a month late counts for the next day",
    { payments: [paid(LOAN_C, "2030-02-10", 112_000), MAR_22] },
    ["2030-01-20"],
  ],

  // More cases of the same rules.
  [
    "the days of the first payment end like those of any other",
    { payments: [], from: "2030-01-20", to: "2030-02-03" },
    [],
  ],
  [
    "a full holiday of one day, the payment day",
    { loan: withHoliday("2030-02-20", "2030-02-20", "full") },
    [],
  ],
  [
    "a full holiday that ends the day before the payment day",
    { loan: withHoliday("2030-02-01", "2030-02-19", "full") },
    FEB,
  ],
  [
    "a full holiday that starts the day after the payment day",
    { loan: withHoliday("2030-02-21", "2030-03-10", "full") },
    FEB,
  ],
  ["a balance of 0 on the payment day itself", { balances: [bal("2030-02-20", 0)] }, []],
  ["a balance of 0 the day after the payment day", { balances: [bal("2030-02-21", 0)] }, FEB],
  ["a balance of 1 øre", { balances: [bal("2030-02-10", 1)] }, FEB],
  [
    "the newest balance on or before the payment day decides",
    { balances: [bal("2030-01-31", 0), bal("2030-02-10", 5_000), bal("2030-03-10", 0)] },
    FEB,
  ],
  [
    "payments on another loan do not count",
    { payments: [JAN_20, paid({ ...LOAN_C, id: "loan-b" }, "2030-02-20", 111_000), MAR_22] },
    FEB,
  ],
  ["no planned day in the range", { payments: [], from: "2030-02-21", to: "2030-02-21" }, []],
  [
    "days before the first payment only",
    { payments: [], from: "2029-06-01", to: "2030-01-19" },
    [],
  ],
  [
    "the planned days go on after term_months",
    { payments: [], from: "2031-05-01", to: "2031-07-06" },
    ["2031-05-20", "2031-06-20"],
  ],
  // Loan Q has a payment day in every month: June 2030 has the days 2030-05-31 to 2030-06-30.
  [
    "Loan Q, from the first day of the due day in June",
    { loan: LOAN_Q, payments: [], from: "2030-05-31", to: "2030-07-30" },
    ["2030-06-15", "2030-07-15"],
  ],
  [
    "Loan Q, from the day after it",
    { loan: LOAN_Q, payments: [], from: "2030-06-01", to: "2030-07-30" },
    ["2030-07-15"],
  ],
  [
    "a loan whose first payment would be after 9999-12-31 misses none",
    {
      loan: { ...LOAN_C, start_date: "9999-12-25" },
      payments: [],
      from: "9999-01-01",
      to: "9999-12-31",
    },
    [],
  ],
];

describe("LP9 missing payments", () => {
  for (const [name, change, expected] of rows)
    it(name, () => {
      expect(missing(change)).toStrictEqual(expected);
    });
});
