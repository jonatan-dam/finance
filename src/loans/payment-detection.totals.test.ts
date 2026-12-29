// T147 loans: totalLoanPayments (src/loans/SPEC.md § Totals; acceptance criterion LP10, examples PT1 to PT6),
// and a sum outside the safe range. The divisions are those that the SPEC states for PS1, PS7 and PS15.
// Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { IsoDate } from "../config/index.js";
import type {
  LoanDays,
  LoanPaymentDivision,
  LoanPaymentKind,
  LoanPaymentTotals,
  UnclearLoanRecord,
} from "./index.js";
import { totalLoanPayments } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { LOAN_C } from "../../tests/helpers/monthly-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  divisionExample,
  LOAN_Q12,
  paid,
  PS1,
  PS15,
  PS7,
} from "../../tests/helpers/payment-detection.js";

const YEAR_2030: LoanDays = { from: "2030-01-01", to: "2030-12-31" };
const DIVISIONS_1 = divisionExample(PS1).divisions;

/** The totals with every amount and `unclear` 0, except what is stated. */
function totals(stated: { readonly [K in keyof LoanPaymentTotals]?: number }): LoanPaymentTotals {
  return {
    paid: m(stated.paid ?? 0),
    fee: m(stated.fee ?? 0),
    interest: m(stated.interest ?? 0),
    principal: m(stated.principal ?? 0),
    undivided: m(stated.undivided ?? 0),
    returned: m(stated.returned ?? 0),
    unclear: stated.unclear ?? 0,
  };
}

function unclearRecord(
  day: IsoDate,
  loanIds: readonly string[],
  kind: LoanPaymentKind = "payment",
): UnclearLoanRecord {
  return {
    accountId: "acc-001",
    recordId: `unclear-${day}`,
    kind,
    day,
    amount: m(70_000),
    candidates: loanIds.map((loanId) => ({ loanId, notFound: ["kid"] })),
  };
}

describe("LP10 totals", () => {
  it("PT1 a year with a return and a payment that is not divided", () => {
    const { divisions } = divisionExample(PS15);
    expect(totalLoanPayments(LOAN_C, divisions, [], YEAR_2030)).toStrictEqual(
      totals({
        paid: 333_880,
        interest: 22_880,
        principal: 200_000,
        undivided: 111_000,
        returned: 112_000,
      }),
    );
  });

  it("PT2 the days between two balances, with a fee", () => {
    const days = { from: "2030-06-01", to: "2030-07-15" };
    expect(totalLoanPayments(LOAN_Q12, divisionExample(PS7).divisions, [], days)).toStrictEqual(
      totals({ paid: 510_000, fee: 10_000, interest: 17_600, principal: 482_400 }),
    );
  });

  it("PT3 both ends of days are included, and nothing outside them", () => {
    const run = (from: IsoDate, to: IsoDate) =>
      totalLoanPayments(LOAN_C, DIVISIONS_1, [], { from, to });
    const january = totals({ paid: 112_000, interest: 12_000, principal: 100_000 });
    const february = totals({ paid: 111_000, interest: 11_000, principal: 100_000 });
    expect(run("2030-01-20", "2030-02-19")).toStrictEqual(january);
    expect(run("2030-01-21", "2030-02-20")).toStrictEqual(february);
    expect(run("2030-01-20", "2030-01-20")).toStrictEqual(january);
    expect(run("2030-01-21", "2030-02-19")).toStrictEqual(totals({}));
  });

  it("PT4 unclear counts the records of the year with this loan among the candidates", () => {
    const unclear = [
      unclearRecord("2030-05-05", ["loan-b", "loan-c"]),
      unclearRecord("2030-06-06", ["loan-b"]),
      unclearRecord("2031-01-01", ["loan-c"]),
    ];
    expect(totalLoanPayments(LOAN_C, DIVISIONS_1, unclear, YEAR_2030)).toStrictEqual(
      totals({ paid: 223_000, interest: 23_000, principal: 200_000, unclear: 1 }),
    );
  });

  it("unclear counts records on both ends of days, and money that came back too", () => {
    const unclear = [
      unclearRecord("2029-12-31", ["loan-c"]),
      unclearRecord("2030-01-01", ["loan-c"]),
      unclearRecord("2030-12-31", ["loan-c"], "return"),
    ];
    const result = totalLoanPayments(LOAN_C, [], unclear, YEAR_2030);
    expect(result).toStrictEqual(totals({ unclear: 2 }));
  });

  it("PT5 nothing gives 0 everywhere", () => {
    expect(totalLoanPayments(LOAN_C, [], [], YEAR_2030)).toStrictEqual(totals({}));
  });

  it("PT6 divisions of another loan's payments are ignored", () => {
    const loanId = "loan-b";
    const others = DIVISIONS_1.map((d): LoanPaymentDivision => {
      if (d.kind !== "estimated") throw new Error("PS1 has estimates only");
      return { ...d, payment: { ...d.payment, loanId }, from: { ...d.from, loanId } };
    });
    const back: LoanPaymentDivision = {
      kind: "return",
      payment: { ...paid(LOAN_C, "2030-03-01", 1, "return"), loanId },
    };
    const all = [...DIVISIONS_1, ...others, back];
    expect(totalLoanPayments(LOAN_C, all, [], YEAR_2030)).toStrictEqual(
      totals({ paid: 223_000, interest: 23_000, principal: 200_000 }),
    );
  });

  it("the day of the payment counts, not its due day", () => {
    // Due on 2029-12-20 and on 2031-01-20, for the loan with payments since 2029.
    const loan = { ...LOAN_C, start_date: "2029-01-01" };
    const divisions = [
      ["2030-01-02", 1_000],
      ["2030-12-31", 2_000],
      ["2031-01-02", 4_000],
    ].map(
      ([day, amount]): LoanPaymentDivision => ({
        kind: "not-divided",
        payment: paid(loan, String(day), Number(amount)),
        reason: "no-balance",
      }),
    );
    expect(divisions.map((d) => d.payment.dueDay)).toEqual([
      "2029-12-20",
      "2030-12-20",
      "2030-12-20",
    ]);
    expect(totalLoanPayments(loan, divisions, [], YEAR_2030)).toStrictEqual(
      totals({ paid: 3_000, undivided: 3_000 }),
    );
  });

  it("a sum outside the safe range throws a RangeError, and the largest safe one does not", () => {
    const divisions = (amount: number): LoanPaymentDivision[] =>
      [["2030-01-20", amount] as const, ["2030-02-20", 1] as const].map(([day, value]) => ({
        kind: "not-divided",
        payment: paid(LOAN_C, day, value),
        reason: "no-balance",
      }));
    const run = (amount: number) => totalLoanPayments(LOAN_C, divisions(amount), [], YEAR_2030);
    const max = Number.MAX_SAFE_INTEGER;
    expect(run(max - 1)).toStrictEqual(totals({ paid: max, undivided: max }));
    expect(() => run(max)).toThrow(RangeError);
  });
});
