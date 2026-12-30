// T180 SB1 adapter, parsing: the balance (SPEC.md § Parsing, Balance; acceptance criterion SP9 with the examples
// P8).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCOUNT_ID,
  DEBIT_POSITIVE,
  DEFAULT_PROFILE,
  deepFreeze,
  type Members,
  nested,
  NO_BALANCE_TYPE,
  objectText,
  parseBody,
  RAW_REF,
  refused,
} from "../../../tests/helpers/sb1-parse.js";
import { parseBalance } from "./index.js";
import type { Sb1ParseError } from "./index.js";

/** The members of the first text of G7. */
const G7 = { balance: "1500.00", availableBalance: "-20.5", currencyCode: '"NOK"' };
const body = (over: Members = {}): string => objectText({ ...G7, ...over });

/** The two values of `amount_sign`; it changes no balance. */
const SIGNS = [DEFAULT_PROFILE, DEBIT_POSITIVE];

/** The balance of the setup with this amount. */
const balance = (amount: number, balanceType = "balance") => ({
  ok: true,
  value: { accountId: ACCOUNT_ID, amount, balanceType, referenceDate: null, rawRef: RAW_REF },
});

describe("SP9 a balance", () => {
  it("P8: the text of G7 with the default profile", () => {
    expect(body()).toBe('{"balance":1500.00,"availableBalance":-20.5,"currencyCode":"NOK"}');
    for (const profile of SIGNS) expect(parseBody(body(), profile)).toStrictEqual(balance(150_000));
  });

  it('P8: balance_type "availableBalance", with the sign as delivered', () => {
    for (const profile of SIGNS)
      expect(parseBody(body(), { ...profile, balance_type: "availableBalance" })).toStrictEqual(
        balance(-2_050, "availableBalance"),
      );
  });

  it('a profile without balance_type gives "balance"', () => {
    expect(parseBody(body(), NO_BALANCE_TYPE)).toStrictEqual(balance(150_000));
  });

  it.each([
    { text: "-0.0", amount: 0 },
    { text: "0", amount: 0 },
    { text: "4.35", amount: 435 },
    { text: "90071992547409.91", amount: Number.MAX_SAFE_INTEGER },
    { text: "-90071992547409.91", amount: -Number.MAX_SAFE_INTEGER },
  ])("$text gives $amount øre, never -0", ({ text, amount }) => {
    for (const profile of SIGNS)
      expect(parseBody(body({ balance: text }), profile)).toStrictEqual(balance(amount));
  });

  it("accountId and rawRef are those passed in, and the input is not changed", () => {
    const raw = deepFreeze({ accountId: "acc-other", body: body() });
    const profile = deepFreeze(structuredClone(DEFAULT_PROFILE));
    const result = parseBalance(raw, "raw-other", profile);
    expect(result).toMatchObject({
      ok: true,
      value: { accountId: "acc-other", rawRef: "raw-other" },
    });
    expect(parseBalance(raw, "raw-other", profile)).toStrictEqual(result);
  });
});

describe("SP9 no balance", () => {
  const NO_BALANCE: Sb1ParseError = { kind: "missing-balance-type", balanceType: "balance" };
  const CURRENCY: Sb1ParseError = { kind: "unsupported-currency" };
  const AMOUNT: Sb1ParseError = { kind: "invalid-amount" };

  it.each<{ what: string; text: string; error: Sb1ParseError }>([
    { what: "P8: balance null", text: body({ balance: "null" }), error: NO_BALANCE },
    { what: "no balance", text: body({ balance: undefined }), error: NO_BALANCE },
    { what: "balance as a text", text: body({ balance: '"1500.00"' }), error: NO_BALANCE },
    { what: "balance {}", text: body({ balance: "{}" }), error: NO_BALANCE },
    { what: "P8: balance 1e3", text: body({ balance: "1e3" }), error: AMOUNT },
    { what: "balance 12.345", text: body({ balance: "12.345" }), error: AMOUNT },
    {
      what: "balance 90071992547409.92, out of range",
      text: body({ balance: "90071992547409.92" }),
      error: AMOUNT,
    },
    { what: "P8: EUR", text: body({ currencyCode: '"EUR"' }), error: CURRENCY },
    { what: "P8: currency null", text: body({ currencyCode: "null" }), error: CURRENCY },
    { what: "no currency", text: body({ currencyCode: undefined }), error: CURRENCY },
    { what: "currency nok", text: body({ currencyCode: '"nok"' }), error: CURRENCY },
    {
      what: "EUR and balance null: the currency comes first",
      text: body({ currencyCode: '"EUR"', balance: "null" }),
      error: CURRENCY,
    },
    {
      what: "P8: HTML",
      text: "<html>",
      error: { kind: "invalid-response", detail: "json" },
    },
    {
      what: "a list beside the balance that is nested 100 000 levels deep",
      text: body({ deep: nested(100_000) }),
      error: { kind: "invalid-response", detail: "json" },
    },
    { what: "P8: []", text: "[]", error: { kind: "invalid-response", detail: "shape" } },
    { what: "null", text: "null", error: { kind: "invalid-response", detail: "shape" } },
    { what: "7", text: "7", error: { kind: "invalid-response", detail: "shape" } },
  ])("$what gives $error", ({ text, error }) => {
    for (const profile of SIGNS) expect(parseBody(text, profile)).toStrictEqual(refused(error));
  });

  it("the other balance is never used, and the error names the one of the profile", () => {
    const profile = { ...DEFAULT_PROFILE, balance_type: "availableBalance" };
    expect(parseBody(body({ availableBalance: "null" }), profile)).toStrictEqual(
      refused({ kind: "missing-balance-type", balanceType: "availableBalance" }),
    );
    expect(parseBody(body({ balance: "null" }), profile)).toStrictEqual(
      balance(-2_050, "availableBalance"),
    );
  });
});
