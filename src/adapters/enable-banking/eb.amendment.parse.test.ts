// T023 amendment: parsing details settled from T021 (SPEC.md § Parsing; acceptance criteria A30–A36;
// synthetic examples X31–X36). Shared setup: account acc-001, window 2026-03-01..2026-03-31, profile p1
// (amount_sign debit_negative, booking_date_field booking_date, balance_type ITAV). Every input is
// synthetic. These criteria describe merged T021 behaviour: a failure here is a SPEC/code mismatch.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  err,
  item,
  ok,
  page,
  PROFILE,
  profileWithout,
  RAW_REF,
  rawBal,
  rawTx,
  type Item,
} from "../../../tests/helpers/enable-banking.js";
import { parseBalances, parseTransactions } from "./index.js";
import type { FetchedTransaction } from "./index.js";

/** Parses one page holding `items` with profile p1. */
function parse(items: readonly Item[]) {
  return parseTransactions(rawTx([page(items, null)]), RAW_REF, PROFILE);
}

/** The only transaction of a one-item page that must parse. */
function only(fields: Item): FetchedTransaction {
  const { batch } = ok(parse([fields]));
  expect(batch.transactions).toHaveLength(1);
  const [t] = batch.transactions;
  if (t === undefined) throw new Error("no transaction");
  return t;
}

/** X2 of the SPEC: a booked NOK debit of 125.50 with a booking date and two remittance strings. */
const X2: Item = {
  status: "BOOK",
  booking_date: "2026-03-02",
  transaction_amount: { currency: "NOK", amount: "125.50" },
  credit_debit_indicator: "DBIT",
  remittance_information: ["COFFEE", " SHOP 1 "],
};

/** X2 with `over` applied; an undefined value removes the key. */
function x2(over: Item): Item {
  const merged: Item = { ...X2, ...over };
  for (const [k, v] of Object.entries(merged))
    if (v === undefined) Reflect.deleteProperty(merged, k);
  return merged;
}

/** A pending item with only the given dates (no booking_date unless given). */
function pendingItem(dates: Item): Item {
  return {
    status: "PDNG",
    transaction_amount: { currency: "NOK", amount: "-45.00" },
    credit_debit_indicator: "DBIT",
    ...dates,
  };
}

describe("A30 description: trimmed strings, blanks and non-strings dropped, joined with one space (X31)", () => {
  it('X31: ["  ","RENT",42,""," MARCH  2026 "] gives "RENT MARCH  2026" (inner double space kept)', () => {
    const t = only(x2({ remittance_information: ["  ", "RENT", 42, "", " MARCH  2026 "] }));
    expect(t.description).toBe("RENT MARCH  2026");
    expect(t.fields.remittance_information).toBe("RENT MARCH  2026");
  });

  it('X31: ["", " "] gives "" and fields.remittance_information null', () => {
    const t = only(x2({ remittance_information: ["", " "] }));
    expect(t.description).toBe("");
    expect(t.fields.remittance_information).toBeNull();
  });

  it('X31: "RENT" (a string, not an array) gives ""', () => {
    const t = only(x2({ remittance_information: "RENT" }));
    expect(t.description).toBe("");
    expect(t.fields.remittance_information).toBeNull();
  });

  it('an absent array, an empty array and an array of only non-strings give ""', () => {
    for (const value of [undefined, [], [null, 7, { text: "RENT" }, ["RENT"]]]) {
      const t = only(x2({ remittance_information: value }));
      expect(t.description, JSON.stringify(value)).toBe("");
      expect(t.fields.remittance_information, JSON.stringify(value)).toBeNull();
    }
  });

  it("property: description is the trimmed non-blank strings joined with one space; the field is that or null", () => {
    const entry = fc.oneof(
      fc.string(),
      fc.constantFrom("", " ", "  ", " RENT ", "A  B"),
      fc.integer(),
      fc.constant(null),
      fc.boolean(),
    );
    fc.assert(
      fc.property(fc.array(entry, { maxLength: 6 }), (list) => {
        const expected = list
          .filter((v): v is string => typeof v === "string")
          .map((s) => s.trim())
          .filter((s) => s !== "")
          .join(" ");
        const t = only(x2({ remittance_information: list }));
        expect(t.description).toBe(expected);
        expect(t.fields.remittance_information).toBe(expected === "" ? null : expected);
      }),
    );
  });
});

describe("A31 fields hold the values of the §Parsing › Fields table (X32)", () => {
  it("X32: every field of the extended X2 item has the SPEC value", () => {
    const t = only(
      x2({
        entry_reference: " ref-synth-1 ",
        creditor: { name: " Synthetic Shop " },
        creditor_account: { other: { identification: "SYNTH-ACC-1" } },
        debtor_account: { iban: "SYNTH-IBAN-1", other: { identification: "SYNTH-ACC-2" } },
        balance_after_transaction: { amount: "1000.00" },
        exchange_rate: {
          exchange_rate: "11.5",
          instructed_amount: { amount: "10.00", currency: "EUR" },
        },
        merchant_category_code: 5814,
      }),
    );
    expect(t.fields).toEqual({
      entry_reference: "ref-synth-1",
      transaction_id: null,
      status: "BOOK",
      booking_date: "2026-03-02",
      value_date: null,
      transaction_date: null,
      amount: "-12550",
      currency: "NOK",
      credit_debit_indicator: "DBIT",
      creditor_name: "Synthetic Shop",
      creditor_account: "SYNTH-ACC-1",
      debtor_name: null,
      debtor_account: "SYNTH-IBAN-1",
      remittance_information: "COFFEE SHOP 1",
      merchant_category_code: null,
      balance_after_transaction: "100000",
      exchange_rate: "11.5",
      instructed_amount: "10.00",
      instructed_currency: "EUR",
    });
  });

  it('status is the delivered code: "BOOK" for a booked item and "PDNG" for a pending one', () => {
    expect(only(x2({})).fields.status).toBe("BOOK");
    expect(only(pendingItem({ value_date: "2026-03-05" })).fields.status).toBe("PDNG");
  });

  it("an account key takes iban when present, else other.identification", () => {
    const t = only(
      x2({
        creditor_account: { iban: "SYNTH-IBAN-3" },
        debtor_account: { other: { identification: "SYNTH-ACC-4" } },
      }),
    );
    expect(t.fields.creditor_account).toBe("SYNTH-IBAN-3");
    expect(t.fields.debtor_account).toBe("SYNTH-ACC-4");
  });

  it("balance_after_transaction keeps the delivered sign, whatever the item's indicator", () => {
    const debit = only(x2({ balance_after_transaction: { amount: "-250.00" } }));
    expect(debit.fields.balance_after_transaction).toBe("-25000");
    const credit = only(
      x2({ credit_debit_indicator: "CRDT", balance_after_transaction: { amount: "250.00" } }),
    );
    expect(credit.fields.balance_after_transaction).toBe("25000");
  });

  it("a non-string value of another key is null (number, object, array)", () => {
    const t = only(
      x2({
        entry_reference: 7,
        transaction_id: { id: "tx-syn-1" },
        merchant_category_code: ["5814"],
        creditor: { name: 12 },
        debtor: { name: null },
      }),
    );
    expect(t.fields.entry_reference).toBeNull();
    expect(t.fields.transaction_id).toBeNull();
    expect(t.fields.merchant_category_code).toBeNull();
    expect(t.fields.creditor_name).toBeNull();
    expect(t.fields.debtor_name).toBeNull();
  });

  it("credit_debit_indicator is the trimmed indicator, or null when there is none", () => {
    expect(only(x2({ credit_debit_indicator: " CRDT " })).fields.credit_debit_indicator).toBe(
      "CRDT",
    );
    expect(
      only(x2({ credit_debit_indicator: undefined })).fields.credit_debit_indicator,
    ).toBeNull();
    expect(only(x2({ credit_debit_indicator: " " })).fields.credit_debit_indicator).toBeNull();
  });
});

describe("A32 a balance_after_transaction amount that is present but invalid is invalid-amount (X33)", () => {
  const withBalanceAfter = (value: unknown): Item[] => [
    item({ entry_reference: "r-0" }),
    item({ entry_reference: "r-1" }),
    item({ entry_reference: "r-2" }),
    item({ entry_reference: "r-3", balance_after_transaction: value }),
  ];

  it('X33: item 3 with {"amount":"1.005"} gives invalid-amount index 3', () => {
    expect(err(parse(withBalanceAfter({ amount: "1.005" })))).toEqual({
      kind: "invalid-amount",
      index: 3,
    });
  });

  it('X33: item 3 with {"amount":12} (not a string) gives invalid-amount index 3', () => {
    expect(err(parse(withBalanceAfter({ amount: 12 })))).toEqual({
      kind: "invalid-amount",
      index: 3,
    });
  });

  it("X33: item 3 with {} gives fields.balance_after_transaction null", () => {
    const { batch } = ok(parse(withBalanceAfter({})));
    expect(batch.transactions[3]?.fields.balance_after_transaction).toBeNull();
  });

  it("an absent balance_after_transaction gives null", () => {
    const { batch } = ok(parse(withBalanceAfter(undefined)));
    expect(batch.transactions[3]?.fields.balance_after_transaction).toBeNull();
  });
});

describe("A33 a missing indicator uses amount_sign; an unknown one is invalid-amount (X34)", () => {
  const minus45 = (indicator: unknown): Item =>
    x2({
      transaction_amount: { currency: "NOK", amount: "-45.00" },
      credit_debit_indicator: indicator,
    });

  it('X34: indicator " " uses the debit_negative fallback: -4500', () => {
    expect(only(minus45(" ")).amount).toBe(-4500);
  });

  it("X34: indicator null uses the fallback: -4500", () => {
    expect(only(minus45(null)).amount).toBe(-4500);
  });

  it("an absent, empty or non-string indicator uses the fallback: -4500", () => {
    for (const indicator of [undefined, "", 5, { code: "DBIT" }]) {
      expect(only(minus45(indicator)).amount, JSON.stringify(indicator)).toBe(-4500);
    }
  });

  it('X34: indicator " CRDT " is trimmed and gives +4500', () => {
    expect(only(minus45(" CRDT ")).amount).toBe(4500);
  });

  it('X34: indicator "DEBIT" at index 1 gives invalid-amount index 1 (no fallback)', () => {
    const items = [item({ entry_reference: "r-0" }), minus45("DEBIT")];
    expect(err(parse(items))).toEqual({ kind: "invalid-amount", index: 1 });
  });

  it("lower-case codes are not DBIT or CRDT: invalid-amount", () => {
    expect(err(parse([minus45("dbit")]))).toEqual({ kind: "invalid-amount", index: 0 });
    expect(err(parse([minus45("crdt")]))).toEqual({ kind: "invalid-amount", index: 0 });
  });
});

describe("A34 a date counts only as a trimmed YYYY-MM-DD real calendar date (X35)", () => {
  it('X35: BOOK with booking_date "2026-02-30" at index 0 gives missing-date index 0', () => {
    expect(err(parse([x2({ booking_date: "2026-02-30" })]))).toEqual({
      kind: "missing-date",
      index: 0,
    });
  });

  it("X35: PDNG with a timestamp transaction_date falls back to value_date; fields.transaction_date is null", () => {
    const t = only(
      pendingItem({ transaction_date: "2026-03-05T10:00:00Z", value_date: "2026-03-04" }),
    );
    expect(t.bookingDate).toBeNull();
    expect(t.transactionDate).toBe("2026-03-04");
    expect(t.fields.transaction_date).toBeNull();
    expect(t.fields.value_date).toBe("2026-03-04");
  });

  it('X35: BOOK with booking_date " 2028-02-29 " gives bookingDate 2028-02-29 (trimmed, leap year)', () => {
    const t = only(x2({ booking_date: " 2028-02-29 " }));
    expect(t.bookingDate).toBe("2028-02-29");
    expect(t.transactionDate).toBe("2028-02-29");
    expect(t.fields.booking_date).toBe("2028-02-29");
  });

  it('X35: BOOK with booking_date "2027-02-29" (not a leap year) gives missing-date', () => {
    expect(err(parse([x2({ booking_date: "2027-02-29" })]))).toEqual({
      kind: "missing-date",
      index: 0,
    });
  });

  it("other formats and non-strings count as absent", () => {
    for (const value of ["02.03.2026", "2026-3-2", "20260302", "2026-03-02T00:00:00Z", 20260302]) {
      expect(err(parse([x2({ booking_date: value })])), JSON.stringify(value)).toEqual({
        kind: "missing-date",
        index: 0,
      });
    }
  });

  it("an invalid date in another date key gives null in fields", () => {
    const t = only(x2({ value_date: "2026-02-30", transaction_date: "2026-13-01" }));
    expect(t.fields.value_date).toBeNull();
    expect(t.fields.transaction_date).toBeNull();
    expect(t.transactionDate).toBe("2026-03-02");
  });

  it("an invalid reference_date gives referenceDate null", () => {
    const body = {
      balances: [
        {
          balance_type: "ITAV",
          balance_amount: { currency: "NOK", amount: "12.30" },
          reference_date: "2026-02-30",
        },
      ],
    };
    expect(ok(parseBalances(rawBal(body), RAW_REF, PROFILE)).referenceDate).toBeNull();
  });

  /** Days in a month of the proleptic Gregorian calendar (month 1–12). */
  const daysIn = (year: number, month: number): number =>
    new Date(Date.UTC(year, month, 0)).getUTCDate();
  const pad = (n: number, width: number): string => String(n).padStart(width, "0");

  it("property: a real calendar date, with any spaces around it, is the booking date", () => {
    const realDate = fc
      .record({
        year: fc.integer({ min: 1900, max: 2100 }),
        month: fc.integer({ min: 1, max: 12 }),
      })
      .chain(({ year, month }) =>
        fc
          .integer({ min: 1, max: daysIn(year, month) })
          .map((day) => `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`),
      );
    const spaces = fc.constantFrom("", " ", "  ");
    fc.assert(
      fc.property(realDate, spaces, spaces, (date, before, after) => {
        const t = only(x2({ booking_date: `${before}${date}${after}` }));
        expect(t.bookingDate).toBe(date);
        expect(t.fields.booking_date).toBe(date);
      }),
    );
  });

  it("property: a day past the end of its month makes a booked item's booking date missing", () => {
    const pastEnd = fc
      .record({
        year: fc.integer({ min: 1900, max: 2100 }),
        month: fc.integer({ min: 1, max: 12 }),
      })
      .filter(({ year, month }) => daysIn(year, month) < 31)
      .chain(({ year, month }) =>
        fc
          .integer({ min: daysIn(year, month) + 1, max: 31 })
          .map((day) => `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`),
      );
    fc.assert(
      fc.property(pastEnd, (date) => {
        expect(err(parse([x2({ booking_date: date })]))).toEqual({
          kind: "missing-date",
          index: 0,
        });
      }),
    );
  });
});

describe("A35 parser shape checks: json and shape", () => {
  const shape = { kind: "invalid-response", detail: "shape" };
  const json = { kind: "invalid-response", detail: "json" };

  it('a transactions page that is not JSON gives "json"', () => {
    expect(err(parseTransactions(rawTx(["not json"]), RAW_REF, PROFILE))).toEqual(json);
  });

  it('a page without a transactions array gives "shape"', () => {
    for (const body of ['{"continuation_key":null}', '{"transactions":"x"}', "[1,2]", "null"]) {
      expect(err(parseTransactions(rawTx([body]), RAW_REF, PROFILE)), body).toEqual(shape);
    }
  });

  it('an item whose status is not a string gives "shape"', () => {
    expect(err(parse([item({ status: 7 })]))).toEqual(shape);
    expect(err(parse([item({ status: undefined })]))).toEqual(shape);
  });

  it('a transaction whose currency is not a string gives "shape"', () => {
    const items = [item({ transaction_amount: { currency: 578, amount: "125.50" } })];
    expect(err(parse(items))).toEqual(shape);
  });

  it('a balances body that is not JSON gives "json"', () => {
    expect(err(parseBalances(rawBal("not json"), RAW_REF, PROFILE))).toEqual(json);
  });

  it('a balances body without a balances array gives "shape"', () => {
    for (const body of [{ other: 1 }, { balances: "x" }, [1, 2]]) {
      expect(err(parseBalances(rawBal(body), RAW_REF, PROFILE)), JSON.stringify(body)).toEqual(
        shape,
      );
    }
  });

  it('a chosen balance whose currency is not a string gives "shape"', () => {
    const body = {
      balances: [{ balance_type: "ITAV", balance_amount: { currency: 578, amount: "12.30" } }],
    };
    expect(err(parseBalances(rawBal(body), RAW_REF, PROFILE))).toEqual(shape);
  });
});

describe("A36 balance index, entries not read, and a profile without balance_type (X36)", () => {
  const x36 = (amount: string, extra: Item = {}) => ({
    balances: [
      { balance_type: "CLBD" },
      7,
      { balance_type: "ITAV", balance_amount: { currency: "NOK", amount }, ...extra },
    ],
  });

  it('X36: the chosen ITAV entry at position 2 with amount "12.345" gives invalid-amount index 2', () => {
    expect(err(parseBalances(rawBal(x36("12.345")), RAW_REF, PROFILE))).toEqual({
      kind: "invalid-amount",
      index: 2,
    });
  });

  it('X36: amount "12.30" with reference_date "01.03.2026" gives amount 1230 and referenceDate null', () => {
    const balance = ok(
      parseBalances(rawBal(x36("12.30", { reference_date: "01.03.2026" })), RAW_REF, PROFILE),
    );
    expect(balance).toEqual({
      accountId: "acc-001",
      amount: 1230,
      balanceType: "ITAV",
      referenceDate: null,
      rawRef: RAW_REF,
    });
  });

  it("a malformed entry after the chosen one, or a second ITAV entry, is not read", () => {
    const body = {
      balances: [
        { balance_type: "ITAV", balance_amount: { currency: "NOK", amount: "12.30" } },
        { balance_type: "ITAV", balance_amount: { currency: 578, amount: "bad" } },
        "x",
      ],
    };
    expect(ok(parseBalances(rawBal(body), RAW_REF, PROFILE)).amount).toBe(1230);
  });

  it('a profile without balance_type gives missing-balance-type with balanceType ""', () => {
    const body = x36("12.30");
    expect(err(parseBalances(rawBal(body), RAW_REF, profileWithout("balance_type")))).toEqual({
      kind: "missing-balance-type",
      balanceType: "",
    });
  });
});
