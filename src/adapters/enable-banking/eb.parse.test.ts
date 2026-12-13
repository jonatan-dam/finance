// T021 Enable Banking adapter: parsing of stored raw responses (SPEC.md § Parsing; acceptance criteria
// A18–A24; synthetic examples X2–X9, X21, X22 and X30). Shared setup: account acc-001, window
// 2026-03-01..2026-03-31, profile p1 (amount_sign debit_negative, booking_date_field booking_date,
// balance_type ITAV). Every input is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC,
  err,
  item,
  ok,
  page,
  PROFILE,
  profileWith,
  RAW_REF,
  rawBal,
  rawTx,
  SPEC_FIELDS,
  WINDOW,
  X21_BALANCES,
  type Item,
} from "../../../tests/helpers/enable-banking.js";
import { parseBalances, parseTransactions } from "./index.js";
import type { BankProfile } from "../../config/index.js";
import type { FetchedTransaction } from "./index.js";

/** Parses one page holding `items` with the given profile (p1 by default). */
function parse(items: readonly Item[], profile: BankProfile = PROFILE) {
  return parseTransactions(rawTx([page(items, null)]), RAW_REF, profile);
}

/** The only transaction of a one-item page that must parse. */
function only(items: readonly Item[], profile: BankProfile): FetchedTransaction {
  const { batch } = ok(parse(items, profile));
  expect(batch.transactions).toHaveLength(1);
  const [t] = batch.transactions;
  if (t === undefined) throw new Error("no transaction");
  return t;
}

/** The helper's booked NOK debit with `over` applied (undefined removes a key). */
function one(over: Item, profile: BankProfile = PROFILE): FetchedTransaction {
  return only([item(over)], profile);
}

/** An item exactly as given, without the helper's defaults. */
function exact(fields: Item, profile: BankProfile = PROFILE): FetchedTransaction {
  return only([fields], profile);
}

const X2: Item = {
  status: "BOOK",
  booking_date: "2026-03-02",
  transaction_amount: { currency: "NOK", amount: "125.50" },
  credit_debit_indicator: "DBIT",
  remittance_information: ["COFFEE", " SHOP 1 "],
};

describe("A18 status: BOOK is booked, PDNG is pending, others are skipped with index and status", () => {
  it("BOOK maps to booked and PDNG to pending", () => {
    expect(one({ status: "BOOK" }).status).toBe("booked");
    expect(one({ status: "PDNG", booking_date: undefined, value_date: "2026-03-05" }).status).toBe(
      "pending",
    );
  });

  it('X9: item 2 with status "INFO" is left out; skipped is [{index: 2, status: "INFO"}]', () => {
    const items = [
      item({ entry_reference: "r-0" }),
      item({ entry_reference: "r-1" }),
      item({ entry_reference: "r-2", status: "INFO" }),
      item({ entry_reference: "r-3" }),
    ];
    const { batch, skipped } = ok(parse(items));
    expect(skipped).toEqual([{ index: 2, status: "INFO" }]);
    expect(batch.transactions.map((t) => t.fields.entry_reference)).toEqual(["r-0", "r-1", "r-3"]);
  });

  it("every other status the API lists (CNCL, HOLD, OTHR, RJCT, SCHD) is skipped, in item order", () => {
    const statuses = ["CNCL", "HOLD", "OTHR", "RJCT", "SCHD"];
    const items = [item(), ...statuses.map((status) => item({ status }))];
    const { batch, skipped } = ok(parse(items));
    expect(batch.transactions).toHaveLength(1);
    expect(skipped).toEqual(statuses.map((status, i) => ({ index: i + 1, status })));
  });

  it("status codes are matched exactly: lower-case book and pdng are skipped as delivered", () => {
    const { batch, skipped } = ok(parse([item({ status: "book" }), item({ status: "pdng" })]));
    expect(batch.transactions).toEqual([]);
    expect(skipped).toEqual([
      { index: 0, status: "book" },
      { index: 1, status: "pdng" },
    ]);
  });

  it("indexes count items across pages from 0", () => {
    const raw = rawTx([
      page([item(), item()], "k1"),
      page([item({ status: "RJCT" }), item()], "k2"),
      page([item({ status: "SCHD" })], null),
    ]);
    const { batch, skipped } = ok(parseTransactions(raw, RAW_REF, PROFILE));
    expect(batch.transactions).toHaveLength(3);
    expect(skipped).toEqual([
      { index: 2, status: "RJCT" },
      { index: 4, status: "SCHD" },
    ]);
  });

  it("transactions keep the order of the pages and of the items in them", () => {
    const raw = rawTx([
      page([item({ entry_reference: "a" }), item({ entry_reference: "b" })], "k1"),
      page([item({ entry_reference: "c" })], null),
    ]);
    const { batch } = ok(parseTransactions(raw, RAW_REF, PROFILE));
    expect(batch.transactions.map((t) => t.fields.entry_reference)).toEqual(["a", "b", "c"]);
  });
});

describe("A19 amount sign: the indicator decides; without one, the profile's amount_sign does", () => {
  it("X2: DBIT 125.50 gives −12550", () => {
    expect(one(X2).amount).toBe(-12550);
  });

  it("X3: CRDT 1000.00 gives +100000", () => {
    expect(
      one({
        ...X2,
        transaction_amount: { currency: "NOK", amount: "1000.00" },
        credit_debit_indicator: "CRDT",
      }).amount,
    ).toBe(100000);
  });

  it("X4: −45.00 without an indicator gives −4500 under debit_negative and +4500 under debit_positive", () => {
    const noIndicator = {
      credit_debit_indicator: undefined,
      transaction_amount: { currency: "NOK", amount: "-45.00" },
    };
    expect(one(noIndicator, profileWith({ amount_sign: "debit_negative" })).amount).toBe(-4500);
    expect(one(noIndicator, profileWith({ amount_sign: "debit_positive" })).amount).toBe(4500);
  });

  it("without an indicator, a positive amount is kept under debit_negative and flipped under debit_positive", () => {
    const noIndicator = {
      credit_debit_indicator: undefined,
      transaction_amount: { currency: "NOK", amount: "45.00" },
    };
    expect(one(noIndicator, profileWith({ amount_sign: "debit_negative" })).amount).toBe(4500);
    expect(one(noIndicator, profileWith({ amount_sign: "debit_positive" })).amount).toBe(-4500);
  });

  it("with an indicator the delivered sign does not matter: DBIT is −|a| and CRDT is +|a|", () => {
    const signed = (amount: string, indicator: string) =>
      one({ transaction_amount: { currency: "NOK", amount }, credit_debit_indicator: indicator })
        .amount;
    expect(signed("-125.50", "DBIT")).toBe(-12550);
    expect(signed("125.50", "DBIT")).toBe(-12550);
    expect(signed("-10.00", "CRDT")).toBe(1000);
    expect(signed("10.00", "CRDT")).toBe(1000);
  });

  it("with an indicator the profile's amount_sign is not used", () => {
    for (const amount_sign of ["debit_negative", "debit_positive"] as const) {
      const profile = profileWith({ amount_sign });
      expect(one({ credit_debit_indicator: "DBIT" }, profile).amount, amount_sign).toBe(-12550);
      expect(one({ credit_debit_indicator: "CRDT" }, profile).amount, amount_sign).toBe(12550);
    }
  });

  it("a zero amount is 0 for either indicator", () => {
    for (const indicator of ["DBIT", "CRDT"]) {
      const t = one({
        transaction_amount: { currency: "NOK", amount: "0.00" },
        credit_debit_indicator: indicator,
      });
      expect(t.amount, indicator).toBe(0);
      expect(t.fields.amount, indicator).toBe("0");
    }
  });

  it("amounts with no or one decimal are read exactly (12 is 1200 øre, 12.5 is 1250 øre)", () => {
    const credit = (amount: string) =>
      one({ transaction_amount: { currency: "NOK", amount }, credit_debit_indicator: "CRDT" })
        .amount;
    expect(credit("12")).toBe(1200);
    expect(credit("12.5")).toBe(1250);
    expect(credit("0.01")).toBe(1);
  });
});

describe("A20 invalid amounts give invalid-amount with the index; a currency other than NOK is unsupported", () => {
  it('X5: amount "12.345" at index 4 gives invalid-amount, index 4', () => {
    const items = [
      item(),
      item(),
      item(),
      item(),
      item({ transaction_amount: { currency: "NOK", amount: "12.345" } }),
    ];
    expect(err(parse(items))).toEqual({ kind: "invalid-amount", index: 4 });
  });

  it("the index counts across pages", () => {
    const raw = rawTx([
      page([item(), item(), item()], "k1"),
      page([item(), item({ transaction_amount: { currency: "NOK", amount: "1.001" } })], null),
    ]);
    expect(err(parseTransactions(raw, RAW_REF, PROFILE))).toEqual({
      kind: "invalid-amount",
      index: 4,
    });
  });

  it.each(["", "abc", "1,50", "1e3", "+5.00", "12.", ".50", " 12.00", "12.00 ", "--1.00", "0x10"])(
    "a decimal string parseMoney rejects (%j) gives invalid-amount",
    (amount) => {
      const items = [item(), item({ transaction_amount: { currency: "NOK", amount } })];
      expect(err(parse(items))).toEqual({ kind: "invalid-amount", index: 1 });
    },
  );

  it('more than two decimals is invalid even when the extra digits are zero ("10.000")', () => {
    const items = [item({ transaction_amount: { currency: "NOK", amount: "10.000" } })];
    expect(err(parse(items))).toEqual({ kind: "invalid-amount", index: 0 });
  });

  it('X6: currency "EUR" gives unsupported-currency "EUR" for the whole account', () => {
    const items = [
      item(),
      item({ transaction_amount: { currency: "EUR", amount: "10.00" } }),
      item(),
    ];
    expect(err(parse(items))).toEqual({ kind: "unsupported-currency", currency: "EUR" });
  });

  it("the currency is compared exactly: lower-case nok is unsupported", () => {
    const items = [item({ transaction_amount: { currency: "nok", amount: "10.00" } })];
    expect(err(parse(items))).toEqual({ kind: "unsupported-currency", currency: "nok" });
  });
});

describe("A21 dates: bookingDate from the profile's field; transactionDate by the fallback order", () => {
  it("X2: a booked item with only booking_date has bookingDate and transactionDate 2026-03-02", () => {
    const t = one(X2);
    expect(t.bookingDate).toBe("2026-03-02");
    expect(t.transactionDate).toBe("2026-03-02");
  });

  it("X7: booking_date_field value_date; booking_date 03-02, value_date 03-03 gives both dates 2026-03-03", () => {
    const t = one(
      { booking_date: "2026-03-02", value_date: "2026-03-03" },
      profileWith({ booking_date_field: "value_date" }),
    );
    expect(t.bookingDate).toBe("2026-03-03");
    expect(t.transactionDate).toBe("2026-03-03");
  });

  it("booking_date_field transaction_date takes bookingDate from transaction_date", () => {
    const t = one(
      { booking_date: "2026-03-02", value_date: "2026-03-03", transaction_date: "2026-03-01" },
      profileWith({ booking_date_field: "transaction_date" }),
    );
    expect(t.bookingDate).toBe("2026-03-01");
  });

  it("a booked item whose booking_date_field is null or absent gives missing-date with its index", () => {
    const profile = profileWith({ booking_date_field: "value_date" });
    const absent = [item(), item({ booking_date: "2026-03-02" })];
    expect(err(parse(absent, profile))).toEqual({ kind: "missing-date", index: 0 });
    const nulled = [item({ value_date: "2026-03-02" }), item({ value_date: null })];
    expect(err(parse(nulled, profile))).toEqual({ kind: "missing-date", index: 1 });
  });

  it("X8: a pending item with only value_date 03-05 has bookingDate null and transactionDate 2026-03-05", () => {
    const t = exact({
      status: "PDNG",
      value_date: "2026-03-05",
      transaction_amount: { currency: "NOK", amount: "50.00" },
      credit_debit_indicator: "DBIT",
    });
    expect(t.status).toBe("pending");
    expect(t.bookingDate).toBeNull();
    expect(t.transactionDate).toBe("2026-03-05");
  });

  it("a pending item has bookingDate null even when its booking_date_field is filled", () => {
    const t = one({ status: "PDNG", booking_date: "2026-03-06" });
    expect(t.bookingDate).toBeNull();
    expect(t.transactionDate).toBe("2026-03-06");
  });

  it("transactionDate prefers transaction_date over bookingDate", () => {
    const t = one({ booking_date: "2026-03-02", transaction_date: "2026-03-01" });
    expect(t.bookingDate).toBe("2026-03-02");
    expect(t.transactionDate).toBe("2026-03-01");
  });

  it("transactionDate of a booked item falls back to bookingDate before value_date", () => {
    const t = one(
      { booking_date: "2026-03-02", value_date: "2026-03-04" },
      profileWith({ booking_date_field: "booking_date" }),
    );
    expect(t.transactionDate).toBe("2026-03-02");
  });

  it("pending: transaction_date, then value_date, then booking_date", () => {
    const pending = (dates: Item) => one({ status: "PDNG", booking_date: undefined, ...dates });
    expect(
      pending({
        transaction_date: "2026-03-04",
        value_date: "2026-03-05",
        booking_date: "2026-03-06",
      }).transactionDate,
    ).toBe("2026-03-04");
    expect(pending({ value_date: "2026-03-05", booking_date: "2026-03-06" }).transactionDate).toBe(
      "2026-03-05",
    );
    expect(pending({ booking_date: "2026-03-06" }).transactionDate).toBe("2026-03-06");
    expect(
      pending({ transaction_date: null, value_date: null, booking_date: "2026-03-06" })
        .transactionDate,
    ).toBe("2026-03-06");
  });

  it("a pending item with no date at all gives missing-date with its index", () => {
    const items = [item(), item({ status: "PDNG", booking_date: undefined }), item()];
    expect(err(parse(items))).toEqual({ kind: "missing-date", index: 1 });
    const nulls = [
      item({ status: "PDNG", booking_date: null, value_date: null, transaction_date: null }),
    ];
    expect(err(parse(nulls))).toEqual({ kind: "missing-date", index: 0 });
  });
});

describe("A22 fields have exactly the SPEC's keys; amounts in øre, dates YYYY-MM-DD, empty is null; description", () => {
  it('X2: description "COFFEE SHOP 1" and fields.amount "-12550"', () => {
    const t = one(X2);
    expect(t.description).toBe("COFFEE SHOP 1");
    expect(t.fields.amount).toBe("-12550");
  });

  it("fields has exactly the keys of ENABLE_BANKING_FIELDS, also for a sparse item", () => {
    const sparse = exact({
      status: "BOOK",
      booking_date: "2026-03-02",
      transaction_amount: { currency: "NOK", amount: "1.00" },
    });
    expect(Object.keys(sparse.fields).sort()).toEqual([...SPEC_FIELDS].sort());
    const full = one({
      transaction_id: "tx-syn-1",
      value_date: "2026-03-03",
      transaction_date: "2026-03-01",
      merchant_category_code: "5999",
    });
    expect(Object.keys(full.fields).sort()).toEqual([...SPEC_FIELDS].sort());
  });

  it("a field the bank left out is null", () => {
    const t = exact({
      status: "BOOK",
      booking_date: "2026-03-02",
      transaction_amount: { currency: "NOK", amount: "1.00" },
    });
    for (const name of [
      "entry_reference",
      "transaction_id",
      "value_date",
      "transaction_date",
      "credit_debit_indicator",
      "merchant_category_code",
    ])
      expect(t.fields[name], name).toBeNull();
  });

  it("delivered values are kept: dates as YYYY-MM-DD, currency, indicator, ids", () => {
    const t = one({
      entry_reference: "ref-syn-9",
      transaction_id: "tx-syn-9",
      booking_date: "2026-03-02",
      value_date: "2026-03-03",
      transaction_date: "2026-03-01",
      merchant_category_code: "5999",
    });
    expect(t.fields.entry_reference).toBe("ref-syn-9");
    expect(t.fields.transaction_id).toBe("tx-syn-9");
    expect(t.fields.booking_date).toBe("2026-03-02");
    expect(t.fields.value_date).toBe("2026-03-03");
    expect(t.fields.transaction_date).toBe("2026-03-01");
    expect(t.fields.currency).toBe("NOK");
    expect(t.fields.credit_debit_indicator).toBe("DBIT");
    expect(t.fields.merchant_category_code).toBe("5999");
  });

  it("fields.amount is the signed øre amount as an integer string", () => {
    expect(one({ credit_debit_indicator: "CRDT" }).fields.amount).toBe("12550");
    expect(one({ credit_debit_indicator: "DBIT" }).fields.amount).toBe("-12550");
    const noIndicator = {
      credit_debit_indicator: undefined,
      transaction_amount: { currency: "NOK", amount: "-45.00" },
    };
    expect(one(noIndicator, profileWith({ amount_sign: "debit_positive" })).fields.amount).toBe(
      "4500",
    );
  });

  it("string values are trimmed, and an empty or blank value is null", () => {
    expect(one({ entry_reference: "  ref-syn-2  " }).fields.entry_reference).toBe("ref-syn-2");
    expect(one({ entry_reference: "" }).fields.entry_reference).toBeNull();
    expect(one({ entry_reference: "   " }).fields.entry_reference).toBeNull();
    expect(one({ transaction_id: null }).fields.transaction_id).toBeNull();
  });

  it("description joins the remittance strings with one space and trims the result", () => {
    expect(one({ remittance_information: ["SHOP 1", "REF 2"] }).description).toBe("SHOP 1 REF 2");
    expect(one({ remittance_information: [" SHOP 1", "REF 2 "] }).description).toBe("SHOP 1 REF 2");
    expect(one({ remittance_information: ["ONLY"] }).description).toBe("ONLY");
  });

  it('description is "" when remittance_information is absent, null or empty', () => {
    expect(one({ remittance_information: undefined }).description).toBe("");
    expect(one({ remittance_information: null }).description).toBe("");
    expect(one({ remittance_information: [] }).description).toBe("");
  });
});

describe("A23 batch: pendingComplete true, window from raw, rawRef on every transaction, deterministic", () => {
  it("the batch carries the account, raw.window and pendingComplete true; each transaction the account and rawRef", () => {
    const raw = rawTx([page([item(), item({ status: "PDNG" })], "k1"), page([item()], null)]);
    const { batch } = ok(parseTransactions(raw, RAW_REF, PROFILE));
    expect(batch.accountId).toBe(ACC);
    expect(batch.window).toEqual(WINDOW);
    expect(batch.pendingComplete).toBe(true);
    expect(batch.transactions).toHaveLength(3);
    for (const t of batch.transactions) {
      expect(t.rawRef).toBe(RAW_REF);
      expect(t.accountId).toBe(ACC);
    }
  });

  it("the window is raw.window as given, also when it differs from the shared one", () => {
    const window = { from: "2026-02-20", to: "2026-02-28" };
    const { batch } = ok(
      parseTransactions(rawTx([page([item()], null)], window), RAW_REF, PROFILE),
    );
    expect(batch.window).toEqual(window);
  });

  it("X2 in full: the whole transaction", () => {
    const t = one(X2);
    expect({ ...t, fields: undefined }).toEqual({
      accountId: ACC,
      status: "booked",
      amount: -12550,
      bookingDate: "2026-03-02",
      transactionDate: "2026-03-02",
      description: "COFFEE SHOP 1",
      fields: undefined,
      rawRef: RAW_REF,
    });
  });

  it("an empty page, or no page, gives an empty batch with nothing skipped", () => {
    for (const pages of [[page([], null)], [] as string[]]) {
      const result = ok(parseTransactions(rawTx(pages), RAW_REF, PROFILE));
      expect(result.batch.transactions).toEqual([]);
      expect(result.batch.pendingComplete).toBe(true);
      expect(result.skipped).toEqual([]);
    }
  });

  it("the same input gives a deep-equal output", () => {
    const raw = rawTx([page([item(X2), item({ status: "PDNG" }), item({ status: "INFO" })], null)]);
    expect(parseTransactions(raw, RAW_REF, PROFILE)).toEqual(
      parseTransactions(raw, RAW_REF, PROFILE),
    );
  });
});

describe("A24 parseBalances: the first balance of the profile's type, amount in øre with the sign as delivered", () => {
  it("X21: ITAV gives amount 120000, balanceType ITAV, referenceDate 2026-03-01", () => {
    expect(ok(parseBalances(rawBal(X21_BALANCES), RAW_REF, PROFILE))).toEqual({
      accountId: ACC,
      amount: 120000,
      balanceType: "ITAV",
      referenceDate: "2026-03-01",
      rawRef: RAW_REF,
    });
  });

  it("the profile's balance_type selects the entry (CLBD gives 150000)", () => {
    const balance = ok(
      parseBalances(rawBal(X21_BALANCES), RAW_REF, profileWith({ balance_type: "CLBD" })),
    );
    expect(balance.amount).toBe(150000);
    expect(balance.balanceType).toBe("CLBD");
  });

  it('X22: profile balance_type "XPCD" gives missing-balance-type "XPCD"', () => {
    const result = parseBalances(
      rawBal(X21_BALANCES),
      RAW_REF,
      profileWith({ balance_type: "XPCD" }),
    );
    expect(err(result)).toEqual({ kind: "missing-balance-type", balanceType: "XPCD" });
  });

  it("an empty balances array gives missing-balance-type", () => {
    expect(err(parseBalances(rawBal({ balances: [] }), RAW_REF, PROFILE))).toEqual({
      kind: "missing-balance-type",
      balanceType: "ITAV",
    });
  });

  it("with several entries of the type, the first one is returned", () => {
    const body = {
      balances: [
        {
          balance_type: "ITAV",
          balance_amount: { currency: "NOK", amount: "1200.00" },
          reference_date: "2026-03-01",
        },
        {
          balance_type: "ITAV",
          balance_amount: { currency: "NOK", amount: "1300.00" },
          reference_date: "2026-03-02",
        },
      ],
    };
    const balance = ok(parseBalances(rawBal(body), RAW_REF, PROFILE));
    expect(balance.amount).toBe(120000);
    expect(balance.referenceDate).toBe("2026-03-01");
  });

  it("X30: profile debit_positive and ITAV amount −250.00 gives −25000 (sign as delivered)", () => {
    const body = {
      balances: [{ balance_type: "ITAV", balance_amount: { currency: "NOK", amount: "-250.00" } }],
    };
    const balance = ok(
      parseBalances(rawBal(body), RAW_REF, profileWith({ amount_sign: "debit_positive" })),
    );
    expect(balance.amount).toBe(-25000);
  });

  it("the sign is as delivered under either amount_sign, for positive and negative balances", () => {
    for (const amount_sign of ["debit_negative", "debit_positive"] as const) {
      for (const [amount, expected] of [
        ["250.00", 25000],
        ["-250.00", -25000],
      ] as const) {
        const body = {
          balances: [{ balance_type: "ITAV", balance_amount: { currency: "NOK", amount } }],
        };
        const balance = ok(parseBalances(rawBal(body), RAW_REF, profileWith({ amount_sign })));
        expect(balance.amount, `${amount_sign} ${amount}`).toBe(expected);
      }
    }
  });

  it("referenceDate is null when the entry has no reference_date", () => {
    const body = {
      balances: [{ balance_type: "ITAV", balance_amount: { currency: "NOK", amount: "1.00" } }],
    };
    expect(ok(parseBalances(rawBal(body), RAW_REF, PROFILE)).referenceDate).toBeNull();
  });

  it("a balance in a currency other than NOK gives unsupported-currency", () => {
    const body = {
      balances: [{ balance_type: "ITAV", balance_amount: { currency: "EUR", amount: "1.00" } }],
    };
    expect(err(parseBalances(rawBal(body), RAW_REF, PROFILE))).toEqual({
      kind: "unsupported-currency",
      currency: "EUR",
    });
  });

  it("a balance amount with more than two decimals, or one parseMoney rejects, gives invalid-amount", () => {
    for (const amount of ["1.234", "1,00", ""]) {
      const body = {
        balances: [{ balance_type: "ITAV", balance_amount: { currency: "NOK", amount } }],
      };
      expect(err(parseBalances(rawBal(body), RAW_REF, PROFILE)).kind, amount).toBe(
        "invalid-amount",
      );
    }
  });

  it("the same input gives a deep-equal output", () => {
    const raw = rawBal(X21_BALANCES);
    expect(parseBalances(raw, RAW_REF, PROFILE)).toEqual(parseBalances(raw, RAW_REF, PROFILE));
  });
});

// A16 applied to the pure parsers: they read the stored raw bodies, so a body that is not JSON, or
// one without the array the parser reads (§ Parsing: the `transactions` array of each page, the
// `balances` array), is an invalid response, not an empty result.
describe("A16 parsing a stored body: not JSON gives invalid-response json; no array to read gives shape", () => {
  it("parseTransactions: a page that is not JSON gives invalid-response json", () => {
    for (const body of ["not json", "{broken", ""]) {
      expect(err(parseTransactions(rawTx([body]), RAW_REF, PROFILE)), body).toEqual({
        kind: "invalid-response",
        detail: "json",
      });
    }
  });

  it("parseTransactions: a bad later page fails the whole account, after a valid first page", () => {
    const pages = [page([item({})], "k1"), "{broken"];
    expect(err(parseTransactions(rawTx(pages), RAW_REF, PROFILE))).toEqual({
      kind: "invalid-response",
      detail: "json",
    });
  });

  it("parseTransactions: a JSON page without a transactions array gives invalid-response shape", () => {
    for (const body of [
      "{}",
      '{"continuation_key":null}',
      "[]",
      "null",
      '"BOOK"',
      "42",
      '{"transactions":"none"}',
      '{"transactions":{}}',
    ]) {
      expect(err(parseTransactions(rawTx([body]), RAW_REF, PROFILE)), body).toEqual({
        kind: "invalid-response",
        detail: "shape",
      });
    }
  });

  it("parseTransactions: an empty transactions array is valid and gives no transactions", () => {
    const { batch, skipped } = ok(parseTransactions(rawTx([page([], null)]), RAW_REF, PROFILE));
    expect(batch.transactions).toEqual([]);
    expect(skipped).toEqual([]);
  });

  it("parseBalances: a body that is not JSON gives invalid-response json", () => {
    for (const body of ["not json", "{broken", ""]) {
      expect(err(parseBalances(rawBal(body), RAW_REF, PROFILE)), body).toEqual({
        kind: "invalid-response",
        detail: "json",
      });
    }
  });

  it("parseBalances: a JSON body without a balances array gives invalid-response shape", () => {
    for (const body of [
      "{}",
      "[]",
      "null",
      '"ITAV"',
      "42",
      '{"balances":{}}',
      '{"balances":"ITAV"}',
    ]) {
      expect(err(parseBalances(rawBal(body), RAW_REF, PROFILE)), body).toEqual({
        kind: "invalid-response",
        detail: "shape",
      });
    }
  });
});
