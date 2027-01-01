// T177 SB1 adapter, fetching: the texts that are stored (SPEC.md § What is stored and § Incomplete answers;
// acceptance criteria SF6, SF7 and SF8; synthetic examples G6, G7 and G8). Also CL5 for the text of the first list.
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply } from "../../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountsBody,
  failed,
  fetchAccount,
  GOOD_TRANSACTIONS,
  READER,
  readerHarness,
  storedPage,
  valueOf,
} from "../../../tests/helpers/sb1-reader.js";
import type { Sb1ReadError } from "./index.js";

const NOT_JSON = failed({ kind: "invalid-response", detail: "json" });
const SHAPE: Sb1ReadError = { kind: "invalid-response", detail: "shape" };

describe("SF6 stored transactions", () => {
  const transactions = async (body: string) => {
    const h = readerHarness({ transactions: [reply(200, body)] });
    return (await fetchAccount(h)).transactions;
  };

  it.each([
    [
      "G6: a body with errors and a space before a comma",
      '{"transactions":[] , "errors":"E"}',
      '{"longer":null,"others":null,"lists":[{"as":"first","from":"2026-03-01","to":"2026-03-31","answer":{"transactions":[] , "errors":"E"}}]}',
    ],
    [
      "G6: a list with 1.50",
      "[1.50]",
      '{"longer":null,"others":null,"lists":[{"as":"first","from":"2026-03-01","to":"2026-03-31","answer":[1.50]}]}',
    ],
  ])("%s", async (_what, body, page) => {
    expect(await transactions(body)).toStrictEqual({
      ok: true,
      value: { accountId: "acc-001", window: READER.window, pages: [page] },
    });
  });

  it.each([
    ["a list of errors", '{"errors":[{"code":"E"}],"transactions":[{"n":1}]}'],
    ["no list transactions", '{"syn":true}'],
    ["transactions that are no list", '{"transactions":{}}'],
    ["null", "null"],
    ["a text", '"å \\u00e5 $& {from}"'],
    ["line breaks and white space around it", '\r\n { "transactions" : [\n\t] }\n'],
    ["numbers that no float holds", "[12345678901234567890.10,-0,1E+2,1e400]"],
    ["an empty list", '{"transactions":[]}'],
  ])("a body with %s is stored unchanged, after one request", async (_what, body) => {
    const h = readerHarness({ transactions: [reply(200, body)] });
    const { pages } = valueOf((await fetchAccount(h)).transactions);
    expect(pages).toStrictEqual([storedPage(body)]);
    expect(h.sentTo("transactions")).toHaveLength(1);
  });

  it.each([
    ["one item", '{"transactions":[{"n":1}]}'],
    ["as many items as the longer period", '{"transactions":[{"n":1},{"n":2},{"n":3}]}'],
    ["more items than the longer period", '{"transactions":[{"n":1},{"n":2},{"n":3},{"n":4}]}'],
    ["white space and numbers that no float holds", ' { "transactions" : [ 1e400 , -0 ] } '],
    ["the same member twice", '{"transactions":[1],"transactions":[2]}'],
  ])(
    "a body with %s is stored unchanged, with the number of the longer period",
    async (_what, body) => {
      const longer = '{"transactions":[{"n":7},{"n":8},{"n":9}]}';
      const h = readerHarness({ transactions: [reply(200, body), reply(200, longer)] });
      const { pages } = valueOf((await fetchAccount(h)).transactions);
      expect(pages).toStrictEqual([storedPage(body, { longer: 3 })]);
      expect(h.sentTo("transactions")).toHaveLength(2);
    },
  );

  it("the result has the accountId and the window of the request", async () => {
    const window = { from: "2025-12-31", to: "2026-01-02" };
    const link = { accountId: "acc-009", accountKey: "k-9" };
    const { transactions: result } = await fetchAccount(readerHarness(), { window, link });
    expect(valueOf(result)).toStrictEqual({
      accountId: "acc-009",
      window,
      pages: [storedPage(GOOD_TRANSACTIONS, { window })],
    });
  });

  it.each(["<html>", "", "{", "[1.]", "[] []"])('the body %j gives "json"', async (body) => {
    expect(await transactions(body)).toStrictEqual(NOT_JSON);
  });
});

/** The result of the balance for this list of accounts. */
const balance = async (body: string) =>
  (await fetchAccount(readerHarness({ accounts: [reply(200, body)] }))).balance;

/** The stored text for this list of accounts. */
const stored = async (body: string): Promise<string> => valueOf(await balance(body)).body;

/** The four members of `ENTRY` that the balance is made from, and the text that they give. */
const MEMBERS = '"key":"key/1=","currencyCode":"NOK","balance":1500.00,"availableBalance":-20.5';
const NORMAL = '{"balance":1500.00,"availableBalance":-20.5,"currencyCode":"NOK"}';

describe("SF7 stored balance", () => {
  it("G7: the three members of the entry, and the accountId of the request", async () => {
    const body = `{"accounts":[7,{"key":"k-2"},${READER.entry}],"errors":["E"]}`;
    expect(await balance(body)).toStrictEqual({
      ok: true,
      value: { accountId: "acc-001", body: NORMAL },
    });
  });

  it("G7: no owner, a balance that is a text, 1e3, and a currency that is no code", async () => {
    const entry =
      '{"key":"key/1=","name":"Example Account","accountNumber":"0000.00.01234","currencyCode":"kr","balance":"1500.00","availableBalance":1e3}';
    const body = `{"accounts":[7,{"key":"k-2"},${entry}],"errors":["E"]}`;
    expect(await stored(body)).toBe('{"balance":null,"availableBalance":1e3,"currencyCode":null}');
  });

  it.each(["0", "-0", "-0.00", "0.10", "1E+2", "1.5e-7", "12345678901234567890.10", "1e400"])(
    "the number %s is stored as it is written",
    async (number) => {
      const entry = `{"key":"key/1=","balance":${number},"availableBalance":${number}}`;
      expect(await stored(accountsBody(entry))).toBe(
        `{"balance":${number},"availableBalance":${number},"currencyCode":null}`,
      );
    },
  );

  it.each(["null", '"1.50"', "true", "[1.50]", '{"balance":1.50}'])(
    "%s in place of a number is stored as null",
    async (value) => {
      const entry = `{"key":"key/1=","currencyCode":"NOK","balance":${value},"availableBalance":${value}}`;
      expect(await stored(accountsBody(entry))).toBe(
        '{"balance":null,"availableBalance":null,"currencyCode":"NOK"}',
      );
    },
  );

  it("members that are absent are stored as null", async () => {
    expect(await stored(accountsBody('{"key":"key/1="}'))).toBe(
      '{"balance":null,"availableBalance":null,"currencyCode":null}',
    );
  });

  it("members in another order, white space, and a key with \\/ give the same text", async () => {
    const entry =
      '{ "availableBalance" : -20.5 ,\n "currencyCode" : "NOK",\t"balance" : 1500.00 , "key" : "key\\/1=" }';
    expect(await stored(` {\n"accounts" : [ ${entry} ] } `)).toBe(NORMAL);
  });

  it("numbers and texts elsewhere in the answer that look like a balance change nothing", async () => {
    const decoy = '{"key":"key/1=","balance":9.99,"availableBalance":9.99,"currencyCode":"EUR"}';
    const text = JSON.stringify(decoy);
    const entry = `{"name":${text},"owner":${decoy},"syn":[${decoy}],${MEMBERS},"last":${decoy}}`;
    const other = `{"key":"k-2","owner":${decoy},"balance":8.88,"availableBalance":8.88}`;
    const body = `{"balance":7.77,"syn":${decoy},"accounts":[[${decoy}],${text},${other},${entry},${decoy.replace("key/1=", "k-3")}],"last":${decoy}}`;
    expect(await stored(body)).toBe(NORMAL);
  });

  it("no marker in another place of the answer is in the result", async () => {
    const mark = '"MARKER"';
    const entry = `{"MARKER":${mark},"name":${mark},"accountNumber":${mark},"owner":{"name":${mark},"MARKER":1},"syn":[${mark}],${MEMBERS}}`;
    const other = `{"key":"MARKER-2","name":${mark},"owner":{"name":${mark}},"currencyCode":${mark}}`;
    const body = `{"MARKER":${mark},"accounts":[${other},${mark},${entry}],"errors":[${mark}]}`;
    const headers = { "x-syn": "MARKER" };
    const h = readerHarness({ accounts: [reply(200, body, headers)] });
    const result = (await fetchAccount(h)).balance;
    expect(valueOf(result).body).toBe(NORMAL);
    const shown = `${JSON.stringify(result)}\n${inspect(result, { showHidden: true, depth: Infinity })}`;
    expect(shown).not.toContain("MARKER");
  });

  it("two other entries with the same key do not matter", async () => {
    const other = '{"key":"k-2","owner":{},"balance":8.88}';
    expect(await stored(accountsBody(other, READER.entry, other))).toBe(NORMAL);
  });
});

describe("SF8 no balance", () => {
  const NOT_LISTED: Sb1ReadError = { kind: "account-not-listed" };
  const JSON_ERROR: Sb1ReadError = { kind: "invalid-response", detail: "json" };

  it.each<[string, string, Sb1ReadError]>([
    ["G8: an empty list", '{"accounts":[]}', NOT_LISTED],
    ["G8: an empty list with errors", '{"accounts":[],"errors":["E"]}', NOT_LISTED],
    ["only other entries", accountsBody('{"key":"k-2","owner":{}}', "7", "null"), NOT_LISTED],
    ["a key that differs in capitals", accountsBody('{"key":"KEY/1="}'), NOT_LISTED],
    ["a key that only starts the same", accountsBody('{"key":"key/1=="}'), NOT_LISTED],
    ["the key in another member", accountsBody('{"id":"key/1=","owner":{}}'), NOT_LISTED],
    ["G8: ENTRY twice", accountsBody(READER.entry, READER.entry), SHAPE],
    [
      "ENTRY and an entry with the same key and no owner",
      accountsBody(READER.entry, '{"key":"key/1="}'),
      SHAPE,
    ],
    ["G8: {}", "{}", SHAPE],
    ["[]", "[]", SHAPE],
    ['{"accounts":{}}', '{"accounts":{}}', SHAPE],
    ["null", "null", SHAPE],
    ["G8: <html>", "<html>", JSON_ERROR],
    ["no text", "", JSON_ERROR],
  ])("%s gives the error, and the transactions stay ok", async (_what, body, error) => {
    const h = readerHarness({ accounts: [reply(200, body)] });
    const result = await fetchAccount(h);
    expect(result.balance).toStrictEqual(failed(error));
    expect(result.transactions).toStrictEqual({
      ok: true,
      value: {
        accountId: "acc-001",
        window: READER.window,
        pages: [storedPage(GOOD_TRANSACTIONS)],
      },
    });
    expect(h.events).toEqual(["transactions", "accounts"]);
  });
});
