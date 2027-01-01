// T180 SB1 adapter, parsing: the source fields and the description (SPEC.md § Parsing, Fields; acceptance
// criterion SP6 with the examples P6).
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCOUNT_ID,
  DEBIT_POSITIVE,
  item,
  type Members,
  parseItems,
  RAW_REF,
  SPEC_FIELDS,
  transactionOf,
} from "../../../tests/helpers/sb1-parse.js";
import { SB1_FIELDS, SB1_UNSTABLE_FIELDS } from "./index.js";

/** The fields of `ITEM`. */
const FIELDS = {
  status: "BOOKED",
  transaction_date: "2026-03-02",
  value_date: "2026-03-02",
  amount: "-12550",
  currency: "NOK",
  description: "Example shop",
  title: "Purchase",
  creditor_name: "Example shop AS",
  creditor_account: "SYNTH-0002",
  debtor_name: null,
  debtor_account: null,
  type_code: "SYN",
};
const DEBTOR = {
  creditor_name: null,
  creditor_account: null,
  debtor_name: "Example shop AS",
  debtor_account: "SYNTH-0002",
};
const NO_PARTY = { ...DEBTOR, debtor_name: null, debtor_account: null };

describe("SP6 the names of the fields", () => {
  it("SB1_FIELDS has the names of § Parsing, in that order", () => {
    expect(SB1_FIELDS).toStrictEqual([...SPEC_FIELDS]);
  });

  it("SB1_UNSTABLE_FIELDS has the two ids, and neither is in SB1_FIELDS", () => {
    expect(SB1_UNSTABLE_FIELDS).toStrictEqual(["transaction_id", "non_unique_id"]);
    expect(SB1_FIELDS.filter((name) => SB1_UNSTABLE_FIELDS.includes(name))).toEqual([]);
  });

  it("every transaction has exactly these keys in that order, also when all texts are absent", () => {
    const absent = {
      interestDate: undefined,
      description: undefined,
      transactionTitle: undefined,
      remoteAccountName: undefined,
      remoteAccountNumber: undefined,
      typeCode: undefined,
    };
    for (const text of [item(), item({ bookingStatus: '"PENDING"' }), item(absent)])
      expect(Object.keys(transactionOf(text).fields)).toStrictEqual([...SPEC_FIELDS]);
  });
});

describe("SP6 fields and description", () => {
  it("P6: ITEM gives exactly this transaction", () => {
    expect(transactionOf(item())).toStrictEqual({
      accountId: ACCOUNT_ID,
      status: "booked",
      amount: -12_550,
      bookingDate: "2026-03-02",
      transactionDate: "2026-03-02",
      description: "Example shop",
      fields: FIELDS,
      rawRef: RAW_REF,
    });
  });

  it.each<{ what: string; over: Members; fields: object; description: string }>([
    {
      what: "P6: an amount above 0",
      over: { amount: "125.50" },
      fields: { amount: "12550", ...DEBTOR },
      description: "Example shop",
    },
    {
      what: "P6: an amount of 0",
      over: { amount: "0" },
      fields: { amount: "0", ...NO_PARTY },
      description: "Example shop",
    },
    {
      what: "P6: no description",
      over: { description: undefined },
      fields: { description: null },
      description: "Purchase",
    },
    {
      what: "P6: no description and no transactionTitle",
      over: { description: undefined, transactionTitle: undefined },
      fields: { description: null, title: null },
      description: "",
    },
    {
      what: "a description of white space only",
      over: { description: '" \\t\\n "' },
      fields: { description: null },
      description: "Purchase",
    },
    {
      what: "a description that is not a text",
      over: { description: "7" },
      fields: { description: null },
      description: "Purchase",
    },
    {
      what: "a pending item",
      over: { bookingStatus: '"PENDING"' },
      fields: { status: "PENDING" },
      description: "Example shop",
    },
  ])("$what", ({ over, fields, description }) => {
    const transaction = transactionOf(item(over));
    expect(transaction.fields).toStrictEqual({ ...FIELDS, ...fields });
    expect(transaction.description).toBe(description);
  });

  it('the other party follows the signed amount: "debit_positive" turns it around', () => {
    expect(transactionOf(item(), DEBIT_POSITIVE).fields).toStrictEqual({
      ...FIELDS,
      amount: "12550",
      ...DEBTOR,
    });
    expect(transactionOf(item({ amount: "125.50" }), DEBIT_POSITIVE).fields).toStrictEqual(FIELDS);
  });

  /** The fields that hold a text of the answer. */
  const TEXTS = [
    { member: "description", field: "description" },
    { member: "transactionTitle", field: "title" },
    { member: "remoteAccountName", field: "creditor_name" },
    { member: "remoteAccountNumber", field: "creditor_account" },
    { member: "typeCode", field: "type_code" },
  ] as const;

  it.each(TEXTS)("$member is trimmed and gives $field", ({ member, field }) => {
    const over = { [member]: '"\\t A  b \\n"' };
    expect(transactionOf(item(over)).fields).toStrictEqual({ ...FIELDS, [field]: "A  b" });
  });

  it.each(TEXTS)("$member gives $field null when it is not a text, or is empty", (names) => {
    for (const text of [undefined, "null", "7", "true", "{}", '["A"]', '""', '"  "']) {
      const { fields } = transactionOf(item({ [names.member]: text }));
      expect(fields, text).toStrictEqual({ ...FIELDS, [names.field]: null });
    }
  });
});

describe("SP6 the ids of the API", () => {
  it("no value of id or nonUniqueId is anywhere in the result", () => {
    const ids = { id: '"MARKER-ID"', nonUniqueId: '"MARKER-NU"' };
    const result = parseItems([item(ids), item({ ...ids, amount: undefined })]);
    expect([result.batch.transactions.length, result.skipped.length]).toEqual([1, 1]);
    expect(inspect(result, { showHidden: true, depth: Infinity })).not.toContain("MARKER");
  });
});
