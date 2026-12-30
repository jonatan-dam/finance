// T180 SB1 adapter, parsing: status, amount, sign and currency of one item (SPEC.md § Parsing; acceptance criteria
// SP2, SP3 and SP4 with the examples P2, P3 and P4). An item that is skipped stands between two good ones, which
// must both stay.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  DEBIT_POSITIVE,
  DEFAULT_PROFILE,
  expectSkipped,
  item,
  type Members,
  transactionOf,
} from "../../../tests/helpers/sb1-parse.js";

describe("SP2 status", () => {
  it.each([
    { bookingStatus: '"BOOKED"', status: "booked" },
    { bookingStatus: '"PENDING"', status: "pending" },
  ])("P2: $bookingStatus gives $status", ({ bookingStatus, status }) => {
    expect(transactionOf(item({ bookingStatus })).status).toBe(status);
  });

  it.each([
    ...['"booked"', '"RESERVED"', "null", undefined, "7"],
    ...['""', '" BOOKED "', '"Pending"', '["BOOKED"]'],
  ])('%s is skipped with the reason "status"', (bookingStatus) => {
    expectSkipped(item({ bookingStatus }), "status");
  });
});

describe("SP3 amount and sign", () => {
  it.each([
    { amount: "-125.50", ore: -12_550 },
    { amount: "1000", ore: 100_000 },
    { amount: "0.1", ore: 10 },
    { amount: "-0.0", ore: 0 },
    { amount: "0", ore: 0 },
    { amount: "-0.01", ore: -1 },
    // A product with 100 in floating point is not 435 and 113 999.
    { amount: "4.35", ore: 435 },
    { amount: "1139.99", ore: 113_999 },
    // The ends of the range of Money.
    { amount: "90071992547409.91", ore: Number.MAX_SAFE_INTEGER },
    { amount: "-90071992547409.91", ore: -Number.MAX_SAFE_INTEGER },
  ])('$amount gives $ore øre, and "debit_positive" turns the sign around', ({ amount, ore }) => {
    const turned = ore === 0 ? 0 : -ore;
    for (const [profile, expected] of [
      [DEFAULT_PROFILE, ore],
      [DEBIT_POSITIVE, turned],
    ] as const) {
      const transaction = transactionOf(item({ amount }), profile);
      // toBe tells 0 from -0.
      expect(transaction.amount).toBe(expected);
      expect(transaction.fields.amount).toBe(String(expected));
    }
  });

  it.each([
    ...["12.345", "1e3", "99999999999999999", '"125.50"', "null", undefined],
    // Beyond the examples: the first amounts outside the range, a third decimal of 0, and other kinds of values.
    ...["90071992547409.92", "-90071992547409.92", "1.500", "1.5E1", '""', "true", "[1]", "{}"],
  ])('%s is skipped with the reason "amount", with both signs', (amount) => {
    expectSkipped(item({ amount }), "amount", DEFAULT_PROFILE);
    expectSkipped(item({ amount }), "amount", DEBIT_POSITIVE);
  });
});

describe("SP4 currency", () => {
  const NOK = '"NOK"';
  const EUR = '"EUR"';

  it.each<Members>([
    { currencyCode: NOK, accountCurrency: undefined },
    { currencyCode: NOK, accountCurrency: NOK },
    { currencyCode: "null", accountCurrency: NOK },
    { currencyCode: '""', accountCurrency: NOK },
    { currencyCode: NOK, accountCurrency: "null" },
    { currencyCode: NOK, accountCurrency: '""' },
    { currencyCode: undefined, accountCurrency: NOK },
    { currencyCode: NOK, accountCurrency: NOK, currencyAmount: "-125.50" },
    { currencyCode: undefined, accountCurrency: NOK, currencyAmount: "null" },
  ])("P4: %o gives a transaction in NOK", (members) => {
    const transaction = transactionOf(item(members));
    expect(transaction.fields.currency).toBe("NOK");
    expect(transaction.amount).toBe(-12_550);
  });

  it.each<Members>([
    { currencyCode: undefined, accountCurrency: undefined },
    { currencyCode: EUR, accountCurrency: undefined },
    { currencyCode: EUR, accountCurrency: NOK },
    { currencyCode: NOK, accountCurrency: EUR },
    { currencyCode: "7", accountCurrency: NOK },
    { currencyCode: '"nok"', accountCurrency: undefined },
    { currencyCode: undefined, accountCurrency: NOK, currencyAmount: "-11.00" },
    // Beyond the examples: both absent in other ways, a code that is not exactly NOK, and other kinds of values.
    { currencyCode: "null", accountCurrency: '""' },
    { currencyCode: '" NOK"', accountCurrency: undefined },
    { currencyCode: NOK, accountCurrency: "7" },
    // `currencyCode` counts as absent, and `currencyAmount` is there, whatever its value is.
    { currencyCode: "null", accountCurrency: NOK, currencyAmount: "-125.50" },
    { currencyCode: '""', accountCurrency: NOK, currencyAmount: "0" },
    { currencyCode: undefined, accountCurrency: NOK, currencyAmount: '""' },
  ])('P4: %o is skipped with the reason "currency"', (members) => {
    expectSkipped(item(members), "currency");
  });

  it("currencyAmount is never used as the amount", () => {
    const members = { currencyCode: NOK, currencyAmount: "-11.00" };
    expect(transactionOf(item(members)).amount).toBe(-12_550);
    expectSkipped(item({ ...members, amount: undefined }), "amount");
  });
});
