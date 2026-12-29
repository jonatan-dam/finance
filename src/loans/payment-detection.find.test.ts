// T147 loans: findLoanPayments (src/loans/SPEC.md § Payment detection; acceptance criteria LP2 to LP5,
// examples PF1 to PF12 and PD1 to PD7), and more cases of the same rules. Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig, LoanDetection } from "../config/index.js";
import type { LoanMatcher, LoanPaymentMatches, LoanPaymentRecord } from "./index.js";
import { findLoanPayments } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { LOAN_C, LOAN_C31 } from "../../tests/helpers/monthly-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  detected,
  FIELDS_R,
  LOAN_LA,
  LOAN_LB,
  LOAN_LN,
  record,
} from "../../tests/helpers/payment-detection.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { LOAN_Q } from "../../tests/helpers/schedule-from-config.js";

type Changes = Partial<LoanPaymentRecord>;
type Kind = "payment" | "return";

const NEITHER: LoanPaymentMatches = { payments: [], unclear: [] };

/** "Payment of X" in the SPEC: one element in `payments`, and nothing in `unclear`. */
const paymentOf = (loanId: string, kind: Kind = "payment"): LoanPaymentMatches => ({
  payments: [
    {
      loanId,
      accountId: "acc-001",
      recordId: "r1",
      kind,
      day: "2030-01-20",
      dueDay: "2030-01-20",
      amount: m(112_000),
    },
  ],
  unclear: [],
});

/** One unclear record with these candidates, and no payment. */
const unclearOf = (
  candidates: readonly (readonly [loanId: string, notFound: readonly LoanMatcher[]])[],
  kind: Kind = "payment",
): LoanPaymentMatches => ({
  payments: [],
  unclear: [
    {
      accountId: "acc-001",
      recordId: "r1",
      kind,
      day: "2030-01-20",
      amount: m(112_000),
      candidates: candidates.map(([loanId, notFound]) => ({ loanId, notFound })),
    },
  ],
});

/** The result for record R with `changes`, for loans LA and LB unless stated. */
const find = (changes: Changes, loans: readonly LoanConfig[] = [LOAN_LA, LOAN_LB]) =>
  findLoanPayments(loans, [record(changes)]);

const withFields = (fields: LoanPaymentRecord["fields"], description = ""): Changes => ({
  description,
  fields: { ...FIELDS_R, ...fields },
});

const show = (text: string | null | undefined) => JSON.stringify(text);

/** A loan of which the rules are the only thing that matters. */
const ruled = (rules: Omit<LoanDetection, "from_account">) => detected("loan-x", rules);

describe("LP2 matchers: the payee's account", () => {
  it("PF1 record R is a payment of loan-a, although loan-b fits in part", () => {
    expect(find({})).toStrictEqual(paymentOf("loan-a"));
  });

  for (const creditor_account of ["00000000001", "0000 00 00001", "no00 0000 0000 001"])
    it(`PF2 creditor_account ${show(creditor_account)} is the same account`, () => {
      expect(find(withFields({ creditor_account }, "KID 000111"))).toStrictEqual(
        paymentOf("loan-a"),
      );
    });

  it("PF2 the config can hold the IBAN too", () => {
    const loan = detected("loan-a", { payee_account: "NO00 0000 0000 001", kid: "000 111" });
    expect(find({}, [loan, LOAN_LB])).toStrictEqual(paymentOf("loan-a"));
  });

  it("PF3 another account is neither", () => {
    const changes = withFields({ creditor_account: "0000.00.00002" }, "KID 000111");
    expect(find(changes)).toStrictEqual(NEITHER);
  });

  const accounts: [config: string, field: string, same: boolean, why: string][] = [
    ["0000.00.00001", "0000\u00a000\t00001\n", true, "every white-space character is removed"],
    ["0000-00-00001", "0000.00.00001", true, "- and . are removed"],
    ["synthetic-payee", "SYNTHETIC PAYEE", true, "letters are compared in upper case"],
    ["00000000001", "NO000000000001", false, "NO and 12 digits is not a Norwegian IBAN"],
    ["00000000001", "NO00000000000001", false, "NO and 14 digits is not a Norwegian IBAN"],
    ["00000000001", "XX0000000000001", false, "another country keeps all its characters"],
    ["00000000001", "000000000001", false, "a longer number is another one"],
    ["0000/00/00001", "00000000001", false, "no other character is removed"],
  ];
  for (const [payee_account, creditor_account, same, why] of accounts)
    it(`${show(payee_account)} and ${show(creditor_account)}: ${why}`, () => {
      const result = find(withFields({ creditor_account }), [ruled({ payee_account })]);
      expect(result).toStrictEqual(same ? paymentOf("loan-x") : NEITHER);
    });
});

describe("LP2 matchers: the KID in the description", () => {
  for (const description of ["kid:000111.", "Loan 000111 January", "9000111 000111"])
    it(`PF4 ${show(description)} holds the KID alone at one place at least`, () => {
      expect(find({ description })).toStrictEqual(paymentOf("loan-a"));
    });

  const kids: [kid: string, description: string, fits: boolean, why: string][] = [
    ["000111", "000111", true, "the whole text"],
    ["000111", "x_000111_x", true, "_ is not a letter or a digit"],
    ["000111", "000111-2", true, "- is not a letter or a digit"],
    ["000111", "a000111", false, "a letter before it"],
    ["000111", "000111a", false, "a letter after it"],
    ["000111", "\u00e5000111", false, "a letter outside a to z before it"],
    ["000111", "000111\u00f8", false, "a letter outside a to z after it"],
    ["000111", "000111\u0663", false, "a digit outside 0 to 9 after it"],
    ["000111", "\u{1d7ce}000111", false, "a digit that takes two code units before it"],
    ["000111", "000111\u{1d7ce}", false, "a digit that takes two code units after it"],
    ["000111", "\u2167000111", false, "a number letter (category Nl) before it"],
    ["11", "111 11", true, "alone only after a place inside a longer number"],
    ["A B1", "REF ab1", true, "lower case, and white space only removed from the config value"],
    ["ab1", "REF a b1", false, "the description keeps its white space"],
    ["0.1", "KID 0.1", true, "the value is a text, not a pattern"],
    ["0.1", "KID 001", false, "the value is a text, not a pattern"],
  ];
  for (const [kid, description, fits, why] of kids)
    it(`${show(kid)} in ${show(description)}: ${why}`, () => {
      const loans = [ruled({ kid })];
      expect(find({ description }, loans)).toStrictEqual(fits ? paymentOf("loan-x") : NEITHER);
    });

  it("a KID in a field is not read", () => {
    const changes = withFields({ creditor_name: "000111", remittance: "000111" });
    expect(find(changes, [ruled({ kid: "000111" })])).toStrictEqual(NEITHER);
  });
});

describe("LP2 matchers: the payee's name", () => {
  const names: [creditor_name: string | null, description: string, expected: LoanPaymentMatches][] =
    [
      ["EXAMPLE LENDER AS", "", paymentOf("loan-n")],
      ["Another shop", "", NEITHER],
      [null, "to example   LENDER", paymentOf("loan-n")],
      [null, "GROCERY 1", NEITHER],
      ["Another shop", "Example Lender", NEITHER],
    ];
  for (const [creditor_name, description, expected] of names)
    it(`PF5 creditor_name ${show(creditor_name)} with description ${show(description)}`, () => {
      const changes = withFields({ creditor_name }, description);
      expect(find(changes, [LOAN_LN])).toStrictEqual(expected);
    });

  it("PF6 no field at all and another description is neither", () => {
    expect(find({ fields: {}, description: "GROCERY 1" })).toStrictEqual(NEITHER);
  });

  it("PF6 one letter written as two characters is the same letter", () => {
    const loan = detected("loan-n", { payee_name_contains: "L\u00c5N" });
    const changes = withFields({ creditor_name: "la\u030an 1" });
    expect(find(changes, [loan])).toStrictEqual(paymentOf("loan-n"));
  });

  it("the config value can be the one with two characters, with white space around it", () => {
    const loan = detected("loan-n", { payee_name_contains: " LA\u030aN\t" });
    const changes = withFields({ creditor_name: "xl\u00e5nx" });
    expect(find(changes, [loan])).toStrictEqual(paymentOf("loan-n"));
  });

  for (const creditor_name of ["", " \u00a0\t"])
    it(`a creditor_name ${show(creditor_name)} has no value, so the description is read`, () => {
      const changes = withFields({ creditor_name }, "Example Lender");
      expect(find(changes, [LOAN_LN])).toStrictEqual(paymentOf("loan-n"));
    });
});

describe("LP2 fields that are null, absent or not the record's own", () => {
  const LOAN = ruled({ kid: "000111", payee_account: "00000000001" });
  const missing: [string, LoanPaymentRecord["fields"]][] = [
    ["null", { creditor_account: null }],
    ["absent", {}],
    ["empty", { creditor_account: "" }],
    ["empty after the rewriting", { creditor_account: " .-" }],
    [
      "inherited, not an own key",
      Object.create({ creditor_account: "00000000001" }) as LoanPaymentRecord["fields"],
    ],
    ["the debtor's, which a payment does not read", { debtor_account: "00000000001" }],
  ];
  for (const [what, fields] of missing)
    it(`a creditor_account that is ${what} has no value`, () => {
      expect(find({ fields }, [LOAN])).toStrictEqual(unclearOf([["loan-x", ["payee_account"]]]));
    });
});

describe("LP3 not certain: one unclear record, and no payment", () => {
  const BOTH_KID = unclearOf([
    ["loan-a", ["kid"]],
    ["loan-b", ["kid"]],
  ]);
  for (const description of ["9000111", "0001112", "000 111", ""])
    it(`PF7 description ${show(description)} does not hold a KID alone`, () => {
      expect(find({ description })).toStrictEqual(BOTH_KID);
    });

  it("PF7 a kid that is only white space in the config is always not found", () => {
    const loan = detected("loan-a", { payee_account: "0000.00.00001", kid: " " });
    expect(find({}, [loan, LOAN_LB])).toStrictEqual(BOTH_KID);
  });

  it("PF8 creditor_account null, and no field at all: loan-a alone is a candidate and still gets no payment", () => {
    const expected = unclearOf([["loan-a", ["payee_account"]]]);
    expect(find({ fields: { ...FIELDS_R, creditor_account: null } })).toStrictEqual(expected);
    expect(find({ fields: {} })).toStrictEqual(expected);
  });

  it("PF9 two loans that fit completely", () => {
    const loanB = detected("loan-b", { payee_account: "0000.00.00001", kid: "000111" });
    expect(find({}, [LOAN_LA, loanB])).toStrictEqual(
      unclearOf([
        ["loan-a", []],
        ["loan-b", []],
      ]),
    );
  });

  it("a loan that fits in part is no candidate when two others fit completely, and more matchers do not win", () => {
    const loans = [
      LOAN_LB,
      detected("loan-z", { payee_account: "0000.00.00001" }),
      LOAN_LA,
      detected("Loan-y", { kid: "000111" }),
    ];
    // By UTF-16 code unit, an upper-case letter is before a lower-case one.
    expect(find({}, loans)).toStrictEqual(
      unclearOf([
        ["Loan-y", []],
        ["loan-a", []],
        ["loan-z", []],
      ]),
    );
  });

  const all = {
    payee_name_contains: "Example Lender",
    kid: "000111",
    payee_account: "00000000001",
  };
  const parts: [string, Changes, readonly LoanMatcher[]][] = [
    [
      "only the name fits",
      withFields({ creditor_account: null, creditor_name: "Example Lender" }),
      ["payee_account", "kid"],
    ],
    [
      "only the KID fits",
      { fields: {}, description: "000111" },
      ["payee_account", "payee_name_contains"],
    ],
    ["only the account fits", withFields({}), ["kid", "payee_name_contains"]],
  ];
  for (const [what, changes, notFound] of parts)
    it(`three matchers, ${what}: notFound names the others in the stated order`, () => {
      expect(find(changes, [ruled(all)])).toStrictEqual(unclearOf([["loan-x", notFound]]));
    });

  it("one matcher that differs is enough for neither, whatever fits", () => {
    const changes = withFields({ creditor_name: "Another shop" }, "000111");
    expect(find(changes, [ruled(all)])).toStrictEqual(NEITHER);
  });

  it("matchers that are all not found are neither", () => {
    expect(find({ fields: {}, description: "" }, [ruled(all)])).toStrictEqual(NEITHER);
  });

  for (const rules of [{ payee_account: " .-" }, { kid: "\t" }, { payee_name_contains: " " }])
    it(`a loan with only ${JSON.stringify(rules)} finds nothing, also in empty fields`, () => {
      for (const text of ["", " ", "x"]) {
        const changes = withFields({ creditor_account: text, creditor_name: text }, text);
        expect(find(changes, [ruled(rules)])).toStrictEqual(NEITHER);
      }
    });
});

describe("LP4 which records are read", () => {
  const BACK = { amount: m(112_000) };

  it("PF10 money that comes back is a return, read from the debtor's fields", () => {
    const fields = { ...FIELDS_R, creditor_account: null, debtor_account: "00000000001" };
    expect(find({ ...BACK, fields })).toStrictEqual(paymentOf("loan-a", "return"));
    expect(find(BACK)).toStrictEqual(unclearOf([["loan-a", ["payee_account"]]], "return"));
  });

  it("a return reads debtor_name, and the description when that has no value", () => {
    const run = (debtor_name: string | null, description: string) =>
      find(
        { ...BACK, ...withFields({ creditor_name: "Another shop", debtor_name }, description) },
        [LOAN_LN],
      );
    expect(run("Example Lender", "")).toStrictEqual(paymentOf("loan-n", "return"));
    expect(run(null, "Example Lender")).toStrictEqual(paymentOf("loan-n", "return"));
    expect(run("Yet another", "Example Lender")).toStrictEqual(NEITHER);
  });

  const notRead: [string, Changes][] = [
    ["pending without a booking date", { status: "pending", bookingDate: null }],
    ["pending with a booking date", { status: "pending" }],
    ["vanished", { status: "vanished" }],
    ["of amount 0", { amount: m(0) }],
    ["of another account", { accountId: "acc-002" }],
  ];
  for (const [what, changes] of notRead)
    it(`PF11 a record that is ${what} is neither`, () => {
      expect(find(changes)).toStrictEqual(NEITHER);
    });

  it("a record belongs only to a loan that names its account", () => {
    const other = {
      ...LOAN_LA,
      id: "loan-o",
      detection: { ...LOAN_LA.detection, from_account: "acc-002" },
    };
    const loans = [LOAN_LA, other];
    expect(find({}, loans)).toStrictEqual(paymentOf("loan-a"));
    const second = find({ accountId: "acc-002" }, loans).payments;
    expect(second.map((p) => [p.loanId, p.accountId])).toEqual([["loan-o", "acc-002"]]);
  });

  it("the smallest amounts, 1 øre in each direction, are read and lose their sign", () => {
    const out = find({ amount: m(-1) }).payments;
    expect(out.map((p) => [p.kind, p.amount])).toEqual([["payment", 1]]);
    const back = find({ amount: m(1) }).unclear;
    expect(back.map((u) => [u.kind, u.amount])).toEqual([["return", 1]]);
  });

  it("PF12 payments are sorted by day and then by record id; no records and no loans give two empty lists", () => {
    const records = [
      record({ id: "r2" }),
      record({ id: "r1" }),
      record({ id: "r3", bookingDate: "2030-01-15" }),
    ];
    const ids = findLoanPayments([LOAN_LA, LOAN_LB], records).payments.map((p) => p.recordId);
    expect(ids).toEqual(["r3", "r1", "r2"]);
    expect(findLoanPayments([LOAN_LA, LOAN_LB], [])).toStrictEqual(NEITHER);
    expect(findLoanPayments([], records)).toStrictEqual(NEITHER);
  });

  it("both lists: by day, a payment before a return, then account and record id by UTF-16 code unit", () => {
    // U+1F600 is two code units from U+D83D on, so it comes before U+FF5E.
    const wanted: [day: IsoDate, amount: number, accountId: string, id: string][] = [
      ["2029-12-31", 1, "acc-002", "z"],
      ["2030-01-20", -1, "Acc-003", "z"],
      ["2030-01-20", -1, "acc-001", "B"],
      ["2030-01-20", -1, "acc-001", "a"],
      ["2030-01-20", -1, "acc-001", "\u00e5"],
      ["2030-01-20", -1, "acc-001", "\u{1f600}"],
      ["2030-01-20", -1, "acc-001", "\uff5e"],
      ["2030-01-20", -1, "acc-002", "a"],
      ["2030-01-20", 1, "acc-001", "a2"],
      ["2030-01-21", -1, "acc-001", "a3"],
    ];
    const accounts = ["acc-001", "acc-002", "Acc-003"];
    const loansOf = (rules: Omit<LoanDetection, "from_account">) =>
      accounts.map((from_account) => ({
        ...LOAN_C,
        id: `loan-${from_account}`,
        detection: { from_account, ...rules },
      }));
    const records = wanted.map(([bookingDate, amount, accountId, id]) =>
      record({ bookingDate, amount: m(amount), accountId, id, description: "000111", fields: {} }),
    );
    const expected = wanted.map(([, , accountId, id]) => [accountId, id]);
    for (const list of [records, [...records].reverse()]) {
      const certain = findLoanPayments(loansOf({ kid: "000111" }), list);
      expect(certain.payments.map((p) => [p.accountId, p.recordId])).toEqual(expected);
      expect(certain.unclear).toEqual([]);
      const partial = findLoanPayments(loansOf({ kid: "000111", payee_account: "1" }), list);
      expect(partial.unclear.map((u) => [u.accountId, u.recordId])).toEqual(expected);
      expect(partial.payments).toEqual([]);
    }
  });
});

describe("LP5 due day: the planned payment day nearest to the day of the payment", () => {
  /** `loan`, recognised by a KID alone. */
  const byKid = (loan: LoanConfig): LoanConfig => ({
    ...loan,
    detection: { from_account: "acc-001", kid: "000111" },
  });
  const matches = (loan: LoanConfig, bookingDate: IsoDate) => find({ bookingDate }, [byKid(loan)]);
  const dueDays = (loan: LoanConfig, bookingDate: IsoDate) =>
    matches(loan, bookingDate).payments.map((p) => [p.day, p.dueDay]);

  const rows: [name: string, loan: LoanConfig, day: IsoDate, dueDay: IsoDate][] = [
    ["PD1 Loan C, on the day", LOAN_C, "2030-01-20", "2030-01-20"],
    ["PD1 Loan C, 15 days late", LOAN_C, "2030-02-04", "2030-01-20"],
    ["PD2 Loan C, 15 days early", LOAN_C, "2030-02-05", "2030-02-20"],
    ["PD3 Loan C, 14 days to both", LOAN_C, "2030-03-06", "2030-02-20"],
    ["PD3 Loan C, the day after", LOAN_C, "2030-03-07", "2030-03-20"],
    ["PD4 Loan C31, after a short month", LOAN_C31, "2030-03-01", "2030-02-28"],
    ["PD4 Loan C31, 15 days late", LOAN_C31, "2030-03-15", "2030-02-28"],
    ["PD4 Loan C31, 15 days early", LOAN_C31, "2030-03-16", "2030-03-31"],
    ["PD5 Loan C, before the first payment", LOAN_C, "2029-12-01", "2030-01-20"],
    ["PD6 Loan Q, a payment day in every month", LOAN_Q, "2029-12-20", "2029-12-15"],
    ["Loan C, after its 12 months", LOAN_C, "2035-06-21", "2035-06-20"],
    [
      "Loan C, in a full holiday",
      {
        ...LOAN_C,
        payment_holidays: [{ from: "2030-02-01", to: "2030-02-28", kind: "full" }],
      },
      "2030-02-21",
      "2030-02-20",
    ],
    [
      "Loan C with a leap year and payment day 31",
      { ...LOAN_C31, start_date: "2028-01-01" },
      "2028-03-01",
      "2028-02-29",
    ],
    ["Loan Q, when the next payment day is in the year 10000", LOAN_Q, "9999-12-31", "9999-12-15"],
    [
      "Loan C with start_date 9999-12-20, its only payment day",
      { ...LOAN_C, start_date: "9999-12-20" },
      "9999-12-31",
      "9999-12-20",
    ],
  ];
  for (const [name, loan, day, dueDay] of rows)
    it(`${name}: ${day} has the due day ${dueDay}`, () => {
      expect(dueDays(loan, day)).toEqual([[day, dueDay]]);
    });

  it("PD7 a loan whose first payment would be after 9999-12-31 has no payment and is no candidate", () => {
    const loan = { ...LOAN_C, start_date: "9999-12-25" };
    expect(matches(loan, "9999-12-28")).toStrictEqual(NEITHER);
    const inPart = { ...LOAN_LA, start_date: "9999-12-25" };
    const changes = { bookingDate: "9999-12-28", description: "" };
    expect(find(changes, [inPart])).toStrictEqual(NEITHER);
    expect(find(changes, [LOAN_LA]).unclear).toHaveLength(1);
  });
});
