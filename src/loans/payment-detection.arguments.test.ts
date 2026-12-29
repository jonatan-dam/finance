// T147 loans: wrong arguments and privacy of the payment detection (src/loans/SPEC.md § Thrown errors of
// payment detection and § Privacy of payment detection; acceptance criterion LP11), and arguments that are
// frozen and not changed (the first half of LP12). Every value is synthetic.
import { describe, expect, it } from "vitest";
import { allFacts } from "../facts/index.js";
import type { LoanBalance, LoanDays, LoanPaymentRecord } from "./index.js";
import {
  divideLoanPayments,
  findLoanPayments,
  missingLoanPayments,
  totalLoanPayments,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { extra, holiday, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fyIndex } from "../../tests/helpers/index-fy.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bal, deepFreeze, expectTypeError, LOAN_C } from "../../tests/helpers/monthly-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  detected,
  divisionExample,
  LOAN_LA,
  LOAN_LB,
  PS1,
  PS15,
  record,
} from "../../tests/helpers/payment-detection.js";

const FY = fyIndex();
const YEAR_2030: LoanDays = { from: "2030-01-01", to: "2030-12-31" };
const { balances: BALANCES, payments: PAYMENTS, divisions: DIVISIONS } = divisionExample(PS1);

/** Texts that are not a valid calendar date `YYYY-MM-DD`. */
const NO_DATES: readonly string[] = [
  "",
  "2030-02-30",
  "2029-02-29",
  "2030-13-01",
  "2030-1-31",
  "2030-01-31T00:00:00Z",
  " 2030-01-31",
  "2030-01-31\n",
];

/** Values that are not a list. */
const NO_LISTS: readonly unknown[] = [null, undefined, {}, "secret-text", 987_654];

/** Values of the arguments that no message may hold. */
const VALUES = ["loan-", "acc-", "r1", "2030-", "112000", "1200000", "000111", "0000001"];

describe("LP11 a list that is not an array is a TypeError", () => {
  const lists: [string, (list: never) => unknown][] = [
    ["loans of findLoanPayments", (list) => findLoanPayments(list, [])],
    ["records of findLoanPayments", (list) => findLoanPayments([], list)],
    ["balances of divideLoanPayments", (list) => divideLoanPayments(LOAN_C, list, [], FY)],
    ["payments of divideLoanPayments", (list) => divideLoanPayments(LOAN_C, [], list, FY)],
    ["balances of missingLoanPayments", (list) => missingLoanPayments(LOAN_C, list, [], YEAR_2030)],
    ["payments of missingLoanPayments", (list) => missingLoanPayments(LOAN_C, [], list, YEAR_2030)],
    ["divisions of totalLoanPayments", (list) => totalLoanPayments(LOAN_C, list, [], YEAR_2030)],
    ["unclear of totalLoanPayments", (list) => totalLoanPayments(LOAN_C, [], list, YEAR_2030)],
  ];
  for (const [name, call] of lists)
    it(name, () => {
      for (const list of NO_LISTS)
        expectTypeError(() => call(list as never), "secret-text", "987654", ...VALUES);
    });
});

describe("LP11 the records of findLoanPayments", () => {
  const LOANS = [LOAN_LA, LOAN_LB];

  it("two records with the same accountId and id, whether they are read or not", () => {
    const later = record({ id: "r2", bookingDate: "2030-02-20" });
    const notRead: Partial<LoanPaymentRecord>[] = [
      {},
      { status: "pending", bookingDate: null },
      { status: "vanished" },
      { amount: m(0) },
      { accountId: "acc-002" },
    ];
    for (const changes of notRead) {
      const twice = [record(changes), later, record(changes)];
      expectTypeError(() => findLoanPayments(LOANS, twice), ...VALUES);
      expectTypeError(() => findLoanPayments([], twice), ...VALUES);
    }
    const oneRead = [record(), later, record({ status: "vanished", description: "" })];
    expectTypeError(() => findLoanPayments(LOANS, oneRead), ...VALUES);
  });

  it("the same id in two accounts is two records, also when the two texts together are the same", () => {
    const loans = [{ ...LOAN_LA, detection: { ...LOAN_LA.detection, from_account: "acc-001-a" } }];
    for (const [accountId, id] of [
      ["acc-001", "r1"],
      ["acc-001", "a-r1"],
      ["acc-001-", "ar1"],
      ["acc-001", "-ar1"],
    ] as const) {
      const records = [record({ accountId: "acc-001-a", id: "r1" }), record({ accountId, id })];
      expect(findLoanPayments(loans, records).payments).toHaveLength(1);
    }
  });

  it("a record that is read has no valid booking date, also when it fits no loan", () => {
    const good = record({ id: "r2" });
    for (const bookingDate of [null, ...NO_DATES])
      for (const changes of [{}, { description: "GROCERY 1", fields: {} }, { amount: m(5) }]) {
        const wrong = record({ ...changes, bookingDate });
        for (const list of [[wrong], [good, wrong], [wrong, good]])
          expectTypeError(() => findLoanPayments(LOANS, list), bookingDate ?? "", ...VALUES);
      }
  });

  it("the booking date of a record that is not read is not checked", () => {
    for (const bookingDate of [null, ...NO_DATES])
      for (const changes of [
        { status: "pending" },
        { status: "vanished" },
        { amount: m(0) },
        { accountId: "acc-002" },
      ] as const) {
        const list = [record({ ...changes, bookingDate }), record({ id: "r2" })];
        const ids = findLoanPayments(LOANS, list).payments.map((p) => p.recordId);
        expect(ids).toEqual(["r2"]);
      }
  });
});

describe("LP11 a wrong element of balances is a TypeError for the whole list, also without payments", () => {
  const JAN = bal("2030-01-31", 1_200_000);
  const FEB = bal("2030-02-28", 1_100_000);
  const MAR = bal("2030-03-31", 1_000_000);
  const functions: [string, (balances: readonly LoanBalance[]) => unknown][] = [
    ["divideLoanPayments", (balances) => divideLoanPayments(LOAN_C, balances, PAYMENTS, FY)],
    [
      "divideLoanPayments without payments",
      (balances) => divideLoanPayments(LOAN_C, balances, [], FY),
    ],
    [
      "missingLoanPayments",
      (balances) => missingLoanPayments(LOAN_C, balances, PAYMENTS, YEAR_2030),
    ],
    [
      "missingLoanPayments without a planned payment day",
      (balances) =>
        missingLoanPayments({ ...LOAN_C, start_date: "9999-12-25" }, balances, [], YEAR_2030),
    ],
  ];
  for (const [name, call] of functions) {
    it(`${name}: a day that is not a valid calendar date`, () => {
      for (const day of NO_DATES) {
        const wrong = { ...JAN, day };
        for (const list of [[wrong], [wrong, FEB, MAR], [JAN, wrong, MAR], [JAN, FEB, wrong]])
          expectTypeError(() => call(list), day, ...VALUES);
      }
    });

    it(`${name}: days that do not rise strictly`, () => {
      const again = { ...FEB, balance: m(5) };
      for (const list of [
        [FEB, again],
        [FEB, JAN],
        [JAN, MAR, FEB],
        [JAN, FEB, again],
      ])
        expectTypeError(() => call(list), ...VALUES);
    });

    it(`${name}: a balance of another loan`, () => {
      const other = (b: LoanBalance): LoanBalance => ({ ...b, loanId: "loan-x" });
      for (const list of [[other(JAN)], [other(JAN), FEB, MAR], [JAN, FEB, other(MAR)]])
        expectTypeError(() => call(list), ...VALUES);
    });
  }
});

describe("LP11 the days of missingLoanPayments and totalLoanPayments", () => {
  const functions: [string, (days: LoanDays) => unknown][] = [
    ["missingLoanPayments", (days) => missingLoanPayments(LOAN_C, BALANCES, PAYMENTS, days)],
    ["missingLoanPayments with empty lists", (days) => missingLoanPayments(LOAN_C, [], [], days)],
    ["totalLoanPayments", (days) => totalLoanPayments(LOAN_C, DIVISIONS, [], days)],
    ["totalLoanPayments with empty lists", (days) => totalLoanPayments(LOAN_C, [], [], days)],
  ];
  for (const [name, call] of functions) {
    it(`${name}: from or to is not a valid calendar date`, () => {
      for (const day of NO_DATES) {
        expectTypeError(() => call({ from: day, to: "2030-12-31" }), day, ...VALUES);
        expectTypeError(() => call({ from: "2030-01-01", to: day }), day, ...VALUES);
      }
    });

    it(`${name}: from is after to; one day alone is a range`, () => {
      expectTypeError(() => call({ from: "2030-01-21", to: "2030-01-20" }), ...VALUES);
      expect(() => call({ from: "2030-01-20", to: "2030-01-20" })).not.toThrow();
    });
  }
});

describe("LP11 what core throws propagates", () => {
  it("a balance that grows out of the safe range in a full holiday is a RangeError", () => {
    const loan = withDated(LOAN_C, { holidays: [holiday("2030-02-01", "2030-02-28", "full")] });
    const { payments } = divisionExample({
      loan,
      balances: [],
      rows: [["2030-03-20", 100, "no-balance"]],
    });
    const run = (balance: number) => () =>
      divideLoanPayments(loan, [bal("2030-01-31", balance)], payments, FY);
    expect(run(Number.MAX_SAFE_INTEGER)).toThrow(RangeError);
    expect(run(1_000_000_000_000)).not.toThrow();
  });
});

describe("LP11 privacy: no text of a record and no rule of a loan is in a result or a message", () => {
  const MARKERS = ["markerdescription", "markerfield", "markeraccount", "markerkid", "markername"];
  const loan = (id: string) =>
    detected(id, {
      payee_account: "MARKERACCOUNT",
      kid: "MARKERKID",
      payee_name_contains: "MARKERNAME",
    });
  const fields = {
    creditor_account: "markeraccount",
    creditor_name: "markername",
    debtor_account: "markerfield-1",
    debtor_name: "markerfield-2",
    remittance: "markerfield-3",
  };
  const marked = (changes: Partial<LoanPaymentRecord> = {}) =>
    record({ description: "markerdescription markerkid", fields, ...changes });
  const noAccount = { ...fields, creditor_account: null };
  const noMarker = (text: string) => {
    for (const marker of MARKERS) expect(text.toLowerCase()).not.toContain(marker);
  };

  it("a payment, a return, unclear records of both kinds, and what is computed from them", () => {
    const back = { ...fields, debtor_account: "markeraccount", debtor_name: "markername" };
    const records = [
      marked(),
      marked({ id: "r2", bookingDate: "2030-02-01", amount: m(5), fields: back }),
      marked({ id: "r3", bookingDate: "2030-02-20", fields: noAccount }),
      marked({ id: "r4", bookingDate: "2030-02-21", description: "markerdescription" }),
    ];
    const a = loan("loan-a");
    const matches = findLoanPayments([a], records);
    expect(matches.payments.map((p) => p.kind)).toEqual(["payment", "return"]);
    expect(matches.unclear.map((u) => u.candidates[0]?.notFound)).toEqual([
      ["payee_account"],
      ["kid"],
    ]);
    const twoLoans = findLoanPayments([a, loan("loan-b")], records);
    expect(twoLoans.unclear).toHaveLength(4);
    const balances = [bal("2030-01-10", 1_200_000, a)];
    const divisions = divideLoanPayments(a, balances, matches.payments, FY);
    expect(divisions.map((d) => d.kind)).toEqual(["estimated", "return"]);
    const missing = missingLoanPayments(a, balances, matches.payments, YEAR_2030);
    const totals = totalLoanPayments(a, divisions, matches.unclear, YEAR_2030);
    noMarker(JSON.stringify([matches, twoLoans, divisions, missing, totals]));
  });

  it("the messages of the errors that a record or a balance can cause", () => {
    const a = loan("loan-a");
    const other = bal("2030-01-10", 1, loan("loan-b"));
    const noRecords = "markerdescription" as unknown as readonly LoanPaymentRecord[];
    const calls: (() => unknown)[] = [
      () => findLoanPayments([a], [marked(), marked()]),
      () => findLoanPayments([a], [marked({ bookingDate: null })]),
      () => findLoanPayments([a], [marked({ bookingDate: "markerfield" })]),
      () => findLoanPayments([a], noRecords),
      () => divideLoanPayments(a, [other], [], FY),
      () => missingLoanPayments(a, [other], [], YEAR_2030),
      () => totalLoanPayments(a, [], [], { from: "markerfield", to: "2030-12-31" }),
    ];
    for (const call of calls) expectTypeError(call, ...MARKERS, "MARKER", "loan-");
  });
});

describe("LP12 no function changes an argument, and all accept frozen ones", () => {
  // A structured clone has no Rate, so a loan is compared with its clone by toEqual, which skips the class.
  const loan = () =>
    deepFreeze(
      withDated(LOAN_LA, {
        extras: [extra("2030-02-25", 1_000)],
        holidays: [holiday("2030-04-01", "2030-04-30", "full")],
      }),
    );

  it("findLoanPayments: loans and records out of order stay as they are", () => {
    const loans = deepFreeze([LOAN_LB, loan()]);
    const records = deepFreeze([
      record({ id: "r3", bookingDate: "2030-03-20" }),
      record({ id: "r2", description: "" }),
      record(),
    ]);
    const before = structuredClone({ loans, records });
    const result = findLoanPayments(loans, records);
    expect(result.payments.map((p) => p.recordId)).toEqual(["r1", "r3"]);
    expect(result.unclear.map((u) => u.recordId)).toEqual(["r2"]);
    expect({ loans, records }).toEqual(before);
  });

  it("divideLoanPayments, missingLoanPayments and totalLoanPayments, also the facts index", () => {
    const frozen = loan();
    const { balances, payments, divisions } = deepFreeze(
      divisionExample({ ...PS15, loan: frozen }),
    );
    const { unclear } = deepFreeze(findLoanPayments([frozen], [record({ description: "" })]));
    const days = deepFreeze({ ...YEAR_2030 });
    const facts = fyIndex();
    const values = { frozen, balances, payments, divisions, unclear, days };
    const before = structuredClone({ ...values, facts: allFacts(facts) });
    expect(divideLoanPayments(frozen, balances, payments, facts)).toStrictEqual(divisions);
    // April has the full holiday, and December is not over.
    expect(missingLoanPayments(frozen, balances, payments, days)).toEqual(
      ["05", "06", "07", "08", "09", "10", "11"].map((month) => `2030-${month}-20`),
    );
    expect(totalLoanPayments(frozen, divisions, unclear, days).unclear).toBe(1);
    expect({ ...values, facts: allFacts(facts) }).toEqual(before);
  });
});
