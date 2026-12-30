// T165 loans: the debt of checkLoanYear (src/loans/SPEC.md § The debt; acceptance criterion YC5, examples YE8 to
// YE11), and more cases of the same rules. The divisions are made again from the changed balances. Every
// value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { extra, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  check,
  type Dated,
  debtOf,
  figures,
  inputC,
  inputY,
  LOAN_Y,
  unclearRecord,
  withUnknownPayments,
  Y_BALANCES,
  Y_PAYMENTS,
  yearInput,
  yPaymentsWithout,
} from "../../tests/helpers/year-end-check.js";

/** The balances of Loan Y with another last one. */
const lastBalance = (day: string, balance: number): Dated => [
  ...Y_BALANCES.slice(0, -1),
  [day, balance],
];

const entered = (day: string, balance: number, recordsAfter: number | null) => ({
  kind: "entered",
  loanId: "loan-y",
  balance: { loanId: "loan-y", day, balance },
  recordsAfter,
});
const paymentAfter = (day: string, balance: number) => ({
  kind: "unknown",
  loanId: "loan-y",
  reason: "payment-after",
  newest: { loanId: "loan-y", day, balance },
});
const NO_BALANCE = { kind: "unknown", loanId: "loan-y", reason: "no-balance" };

describe("YC5 debt", () => {
  it("YE8 no balance, or only one in January after the year: no-balance, never 0", () => {
    for (const balances of [[], [["2031-01-02", 1_200_000]]] as const) {
      const { debt } = check([inputY({ balances })], figures(1_200_000, null));
      expect(debt).toStrictEqual({
        loans: [NO_BALANCE],
        total: null,
        figure: 1_200_000,
        difference: null,
      });
    }
  });

  it("YE9 a planned payment after the newest balance: payment-after with that balance", () => {
    const input = inputY({ balances: lastBalance("2030-12-19", 1_300_000) });
    expect(debtOf(input)).toStrictEqual(paymentAfter("2030-12-19", 1_300_000));
  });

  it("YE10 the balance is from before a late payment: it counts, with one record after it", () => {
    const input = inputY({
      balances: lastBalance("2030-12-20", 1_200_000),
      payments: [...yPaymentsWithout("12"), ["2030-12-22", 113_000]],
    });
    expect(debtOf(input)).toStrictEqual(entered("2030-12-20", 1_200_000, 1));
  });

  it("YE11 a return and an unclear record after the balance count, one after the year does not", () => {
    const input = inputY({
      balances: lastBalance("2030-12-20", 1_200_000),
      returns: [["2030-12-28", 5_000]],
      unclear: [unclearRecord("2030-12-31"), unclearRecord("2031-01-01")],
    });
    expect(debtOf(input)).toStrictEqual(entered("2030-12-20", 1_200_000, 2));
  });

  it("records on the day of the balance are in it; the day after it and 31 December are after it", () => {
    const input = inputY({
      balances: lastBalance("2030-12-20", 1_200_000),
      payments: [...Y_PAYMENTS, ["2030-12-21", 1], ["2030-12-31", 1], ["2031-01-01", 1]],
      unclear: [unclearRecord("2030-12-20"), unclearRecord("2030-12-21")],
    });
    expect(debtOf(input)).toStrictEqual(entered("2030-12-20", 1_200_000, 3));
  });

  it("records of another loan are not counted", () => {
    const balances = lastBalance("2030-12-20", 1_200_000);
    const mine = inputY({ balances, unclear: [unclearRecord("2030-12-31", ["loan-c", "loan-y"])] });
    const other = inputC({ payments: [["2030-12-22", 101_000]], returns: [["2030-12-23", 1]] });
    if (mine.payments.kind !== "read" || other.payments.kind !== "read")
      throw new Error("the helper makes payments that are read");
    const input = {
      ...mine,
      payments: {
        ...mine.payments,
        divisions: [...mine.payments.divisions, ...other.payments.divisions],
        unclear: [...mine.payments.unclear, unclearRecord("2030-12-30", ["loan-c"])],
      },
    };
    expect(debtOf(input)).toStrictEqual(entered("2030-12-20", 1_200_000, 1));
  });

  it("a balance after the year is not used, also when the debt of the year is unknown", () => {
    const later: Dated = [["2031-01-02", 1_100_000]];
    expect(debtOf(inputY({ balances: [...Y_BALANCES, ...later] }))).toStrictEqual(
      entered("2030-12-31", 1_200_000, 0),
    );
    const balances = [...lastBalance("2030-12-19", 1_300_000), ...later];
    expect(debtOf(inputY({ balances }))).toStrictEqual(paymentAfter("2030-12-19", 1_300_000));
  });

  it("an extra payment after the newest balance is a payment after it", () => {
    const loan = withDated(LOAN_Y, { extras: [extra("2030-12-24", 50_000)] });
    const run = (day: string) =>
      debtOf(yearInput(loan, { balances: lastBalance(day, 1_200_000), payments: Y_PAYMENTS }));
    expect(run("2030-12-23")).toStrictEqual(paymentAfter("2030-12-23", 1_200_000));
    expect(run("2030-12-24")).toStrictEqual(entered("2030-12-24", 1_200_000, 0));
  });

  it("a balance of 0 counts for the rest of the year and for later years, with total 0", () => {
    const input = inputY({ balances: [["2030-03-31", 0]], payments: [] });
    for (const year of [2030, 2031]) {
      expect(debtOf(input, year)).toStrictEqual(entered("2030-03-31", 0, 0));
      expect(check([input], figures(0, null), year).debt).toMatchObject({
        total: 0,
        difference: 0,
      });
    }
  });

  it("the debt does not need the payments: recordsAfter is null when they are unknown", () => {
    const input = inputY({ balances: lastBalance("2030-12-20", 1_200_000) });
    expect(debtOf(withUnknownPayments(input, "not-imported"))).toStrictEqual(
      entered("2030-12-20", 1_200_000, null),
    );
  });
});
