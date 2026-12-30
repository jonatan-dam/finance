// T165 loans: wrong arguments and privacy of checkLoanYear (src/loans/SPEC.md § Thrown errors of the year-end
// check and § Privacy of the year-end check; acceptance criterion YC11), and arguments that are frozen and
// not changed (the first half of YC12). Every value is synthetic.
import { describe, expect, it } from "vitest";
import { allFacts } from "../facts/index.js";
import type { LoanDays, LoanPaymentRecord, LoanYearFigures, LoanYearInput } from "./index.js";
import { checkLoanYear, divideLoanPayments, findLoanPayments } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { extra, holiday, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fyIndex } from "../../tests/helpers/index-fy.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, deepFreeze, expectTypeError } from "../../tests/helpers/monthly-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { detected, record } from "../../tests/helpers/payment-detection.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  check,
  figures,
  FY,
  inputC,
  inputY,
  LOAN_Y,
  unclearRecord,
  withUnknownPayments,
  Y_BALANCES,
  Y_DAYS,
  Y_PAYMENTS,
  yearInput,
} from "../../tests/helpers/year-end-check.js";

/** Values of the arguments that no message may hold. */
const VALUES = [
  "loan-",
  "acc-",
  "record-",
  "2030",
  "2031",
  "1200000",
  "124000",
  "987654",
  "secret",
];

/** A pair that is accepted, and one of which both figures are refused. */
const PAIRS: readonly LoanYearFigures[] = [figures(1_200_000, 222_000), figures(-1, -1)];

/** `loans` gives a TypeError in both cases: the checks come before those of the figures. */
function expectRefused(loans: unknown, year = 2030, ...values: readonly string[]): void {
  for (const pair of PAIRS)
    expectTypeError(
      () => checkLoanYear(year, loans as readonly LoanYearInput[], pair, FY),
      ...VALUES,
      ...values,
    );
}

/** `wrong` as the only loan, and before and after another loan. */
function expectRefusedEverywhere(wrong: LoanYearInput, ...values: readonly string[]): void {
  for (const loans of [[wrong], [wrong, inputC()], [inputC(), wrong]])
    expectRefused(loans, 2030, ...values);
}

/** Loan Y with other `payments`, which can be wrong. */
const withPayments = (changes: Record<string, unknown>): LoanYearInput => {
  const input = inputY();
  return { ...input, payments: { ...input.payments, ...changes } };
};

const NO_LISTS: readonly unknown[] = [null, undefined, {}, "secret-text", 987_654];
const NO_DATES = ["", "2030-02-30", "2030-13-01", "2030-1-31", " 2030-01-31", "2030-01-31\n"];

describe("YC11 wrong arguments are a TypeError, also with figures that would be refused", () => {
  it("the year is an integer from 1 to 9999", () => {
    const wrong: unknown[] = [0, -1, 10_000, 2030.5, Number.NaN, Number.POSITIVE_INFINITY, "2030"];
    for (const year of wrong) expectRefused([inputY()], year as number, "10000", "NaN", "Infinity");
    for (const year of [1, 9999])
      expect(checkLoanYear(year, [inputY()], figures(null, null), FY).ok).toBe(true);
  });

  it("loans is an array that is not empty", () => {
    for (const loans of [...NO_LISTS, []]) expectRefused(loans);
  });

  it("two loans do not have the same id", () => {
    expectRefused([inputY(), inputY()]);
    expectRefused([inputY(), inputC(), withUnknownPayments(inputY(), "not-imported")]);
  });

  it("balances is a list with valid days that rise strictly, of this loan only", () => {
    const [first, second] = [
      bal("2030-01-31", 1_200_000, LOAN_Y),
      bal("2030-02-28", 1_100_000, LOAN_Y),
    ];
    const lists: unknown[] = [
      ...NO_LISTS,
      ...NO_DATES.map((day) => [{ ...first, day }]),
      ...NO_DATES.map((day) => [first, { ...second, day }]),
      [second, first],
      [first, { ...first, balance: m(5) }],
      [{ ...first, loanId: "loan-x" }],
      [first, { ...second, loanId: "loan-x" }],
    ];
    for (const balances of lists) {
      const wrong = { ...inputY(), balances } as LoanYearInput;
      expectRefusedEverywhere(wrong);
      // The balances are checked also when nothing is known about the payments.
      expectRefusedEverywhere(withUnknownPayments(wrong, "not-imported"));
    }
  });

  it("divisions and unclear are arrays", () => {
    for (const list of NO_LISTS) {
      expectRefusedEverywhere(withPayments({ divisions: list }));
      expectRefusedEverywhere(withPayments({ unclear: list }));
    }
  });

  it("days has valid dates, and from is not after to; one day alone is a range", () => {
    for (const day of NO_DATES) {
      expectRefusedEverywhere(withPayments({ days: { ...Y_DAYS, from: day } }));
      expectRefusedEverywhere(withPayments({ days: { ...Y_DAYS, to: day } }));
    }
    expectRefusedEverywhere(withPayments({ days: { from: "2030-01-21", to: "2030-01-20" } }));
    const oneDay: LoanDays = { from: "2030-01-20", to: "2030-01-20" };
    expect(check([inputY({ days: oneDay })]).interest.complete).toBe(false);
  });
});

describe("YC11 privacy: no text of a record, no nickname and no rule of a loan is in a result or a message", () => {
  const MARKERS = [
    ...["markerrecord", "markeraccount", "markernickname", "markerpayee", "markerkid"],
    ...["markername", "markertext"],
  ];
  const fields = {
    creditor_account: "markerpayee",
    creditor_name: "markername",
    debtor_account: "markerpayee",
    debtor_name: "markername",
  };
  const marked = (n: number, bookingDate: string, changes: Partial<LoanPaymentRecord> = {}) =>
    record({
      accountId: "markeraccount",
      id: `markerrecord-${String(n)}`,
      bookingDate,
      description: "markertext markerkid",
      fields,
      ...changes,
    });
  const base = detected("loan-a", {
    payee_account: "MARKERPAYEE",
    kid: "MARKERKID",
    payee_name_contains: "MARKERNAME",
  });
  const loan = {
    ...base,
    nickname: "MARKERNICKNAME",
    detection: { ...base.detection, from_account: "markeraccount" },
  };
  const { payments, unclear } = findLoanPayments(
    [loan],
    [
      marked(1, "2030-01-20"),
      marked(2, "2030-02-20", { description: "markertext" }),
      marked(3, "2030-03-20", { amount: m(500) }),
      marked(4, "2030-04-20"),
    ],
  );
  const balances = [bal("2030-01-10", 1_200_000, loan)];
  const divisions = divideLoanPayments(loan, balances, payments, FY);
  const input: LoanYearInput = {
    loan,
    balances,
    payments: { kind: "read", divisions, unclear, days: { from: "2030-01-02", to: "2031-01-04" } },
  };

  it("a result with every kind of gap, a debt of every kind, and refused figures", () => {
    const all = check([input]);
    const gaps = all.interest.loans.flatMap((x) => ("gaps" in x ? x.gaps.map((g) => g.kind) : []));
    expect(gaps).toEqual(["not-covered", "missing", "unclear", "undivided", "returned"]);
    expect(all.debt.loans[0]).toMatchObject({ reason: "payment-after" });
    const entered = check([{ ...input, balances: [bal("2030-12-31", 1, loan)] }]);
    expect(entered.debt.loans[0]).toMatchObject({ kind: "entered" });
    const noBalance = check([{ ...withUnknownPayments(input, "not-readable"), balances: [] }]);
    expect(noBalance.debt.loans[0]).toMatchObject({ reason: "no-balance" });
    const refused = checkLoanYear(2030, [input], figures(-1, 0), FY);
    expect(refused.ok).toBe(false);
    // A Rate holds a bigint, which JSON has no form for.
    const text = JSON.stringify([all, entered, noBalance, refused], (_, x: unknown) =>
      typeof x === "bigint" ? String(x) : x,
    ).toLowerCase();
    for (const marker of MARKERS) expect(text).not.toContain(marker);
  });

  it("the messages of the errors", () => {
    const read = input.payments;
    const wrong: unknown[] = [
      "markertext",
      [input, input],
      [{ ...input, balances: "markertext" }],
      [{ ...input, balances: [bal("markertext", 1, loan)] }],
      [{ ...input, balances: [{ ...bal("2030-01-10", 1, loan), loanId: "markertext" }] }],
      [{ ...input, payments: { ...read, divisions: "markertext" } }],
      [{ ...input, payments: { ...read, unclear: "markertext" } }],
      [{ ...input, payments: { ...read, days: { from: "markertext", to: "2030-12-31" } } }],
    ];
    const upper = MARKERS.map((marker) => marker.toUpperCase());
    for (const loans of wrong) expectRefused(loans, 2030, ...MARKERS, ...upper);
    expectRefused([input], 0, ...MARKERS, ...upper);
  });
});

describe("YC12 the function changes no argument, and accepts frozen ones", () => {
  it("two loans with extras, a holiday, a return, an unclear record and a gap", () => {
    const loan = withDated(LOAN_Y, {
      extras: [extra("2030-02-25", 1_000)],
      holidays: [holiday("2030-04-01", "2030-04-30", "full")],
    });
    const loans = deepFreeze([
      yearInput(loan, {
        balances: Y_BALANCES,
        payments: Y_PAYMENTS,
        returns: [["2030-12-28", 500]],
        unclear: [unclearRecord("2030-06-20")],
      }),
      inputC(),
    ]);
    const pair = deepFreeze(figures(1_203_000, 300_000));
    const facts = fyIndex();
    // A structured clone has no Rate, so it is compared by toEqual, which skips the class.
    const before = structuredClone({ loans, pair, facts: allFacts(facts) });
    const result = checkLoanYear(2030, loans, pair, facts);
    expect(result).toMatchObject({ ok: true, value: { debt: { difference: 0 } } });
    expect({ loans, pair, facts: allFacts(facts) }).toEqual(before);
    expect(checkLoanYear(2030, loans, pair, facts)).toStrictEqual(result);
  });
});
