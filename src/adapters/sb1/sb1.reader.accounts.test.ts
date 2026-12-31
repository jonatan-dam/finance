// T177 SB1 adapter, fetching: the list of accounts (SPEC.md § Requests and answers, listAccounts and Errors in
// an answer; acceptance criteria SF4 and SF5; synthetic examples G4 and G5).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply } from "../../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountsBody,
  ENTRY,
  ENTRY_ACCOUNT,
  failed,
  READER,
  readerHarness,
  valueOf,
} from "../../../tests/helpers/sb1-reader.js";
import type { Sb1Account, Sb1ReaderOptions } from "./index.js";

/** The result of listAccounts for this body. */
const list = (body: string, options: Partial<Sb1ReaderOptions> = {}) =>
  readerHarness({ accounts: [reply(200, body)], options }).reader.listAccounts(READER.accessToken);

/** The one account of a list with only `ENTRY`, with other or extra members. */
async function accountOf(over: Readonly<Record<string, unknown>>): Promise<Sb1Account> {
  const { accounts } = valueOf(await list(accountsBody(JSON.stringify({ ...ENTRY, ...over }))));
  expect(accounts).toHaveLength(1);
  return accounts[0] as Sb1Account;
}

const G4 = accountsBody(
  JSON.stringify({ ...ENTRY, name: " Example\u0007  Account " }),
  '{"key":"k-2","owner":{},"currencyCode":"EUR","accountNumber":"1234"}',
  '{"key":"k-3","currencyCode":"NOK"}',
  '{"key":"k 4","owner":{}}',
  '{"key":42,"owner":{}}',
  "7",
);
const g4Accounts = (matchKeys: readonly [string | null, string | null]) => ({
  accounts: [
    { ...ENTRY_ACCOUNT, name: "Example  Account", matchKey: matchKeys[0] },
    { accountKey: "k-2", currency: "EUR", name: null, numberEnd: null, matchKey: matchKeys[1] },
  ],
  accountsWithoutKey: 3,
  accountsWithoutOwner: 1,
  incomplete: false,
});

describe("SF4 the list of G4", () => {
  it("gives two accounts and the counts, with matchKey null", async () => {
    expect(valueOf(await list(G4))).toStrictEqual(g4Accounts([null, null]));
  });

  it("gives matchKey equal to accountKey when accountKeyStable is true", async () => {
    expect(valueOf(await list(G4, { accountKeyStable: true }))).toStrictEqual(
      g4Accounts(["key/1=", "k-2"]),
    );
  });
});

describe("SF4 which entries are accounts", () => {
  it.each([
    ["null", "null"],
    ["a list", '[{"key":"k-1","owner":{}}]'],
    ["a text", '"k-1"'],
    ["an entry without a key", '{"owner":{}}'],
    ["an empty key", '{"key":"","owner":{}}'],
    ["a key of 513 characters", `{"key":"${"k".repeat(513)}","owner":{}}`],
    ["a key with a line break at its end", '{"key":"k-1\\n","owner":{}}'],
    ["neither a usable key nor an owner", '{"key":"k 1"}'],
  ])("%s is counted only in accountsWithoutKey", async (_what, entry) => {
    expect(valueOf(await list(accountsBody(entry, READER.entry)))).toStrictEqual({
      accounts: [ENTRY_ACCOUNT],
      accountsWithoutKey: 1,
      accountsWithoutOwner: 0,
      incomplete: false,
    });
  });

  it.each(["null", '"HOLDER-SYNTH"', "7", "true", "[]", '[{"name":"HOLDER-SYNTH"}]'])(
    "an entry with the owner %s is counted only in accountsWithoutOwner",
    async (owner) => {
      const entry = `{"key":"k-1","owner":${owner}}`;
      expect(valueOf(await list(accountsBody(entry, READER.entry)))).toStrictEqual({
        accounts: [ENTRY_ACCOUNT],
        accountsWithoutKey: 0,
        accountsWithoutOwner: 1,
        incomplete: false,
      });
    },
  );

  it("a key of 512 characters is usable", async () => {
    const key = "k".repeat(512);
    expect((await accountOf({ key })).accountKey).toBe(key);
  });
});

describe("SF4 the members of an account", () => {
  it.each([
    ["USD", "USD"],
    ["kr", null],
    ["nok", null],
    ["NOKK", null],
    ["NOK\n", null],
    ["", null],
    [578, null],
    [null, null],
    [undefined, null],
  ])("the currencyCode %j gives the currency %j", async (currencyCode, currency) => {
    expect((await accountOf({ currencyCode })).currency).toBe(currency);
  });

  it.each<[string, unknown, string | null]>([
    ["a control character is removed, not replaced", "Exa\tmple\n", "Example"],
    [
      "characters of the categories Cf, Co, Cs and Cn are removed",
      "\u200bEx\u00ada\ue000m\ud800p\u0378le\u202e",
      "Example",
    ],
    ["a line and a paragraph separator are removed", "Exam\u2028ple\u2029", "Example"],
    ["it is trimmed after that", "\u0007  Example \u0007", "Example"],
    ["other spaces and letters stay", "Bø  \u{1f3e0} 1", "Bø  \u{1f3e0} 1"],
    ["40 code points stay", "\u{1f3e0}".repeat(40), "\u{1f3e0}".repeat(40)],
    ["41 code points are cut to 40", `${"\u{1f3e0}".repeat(40)}x`, "\u{1f3e0}".repeat(40)],
    ["it is cut after the rest", `${"\u0007 ".repeat(30)}${"x".repeat(40)}`, "x".repeat(40)],
    ["an empty text gives null", "", null],
    ["only spaces and control characters give null", " \u0007 ", null],
    ["a number gives null", 7, null],
    ["a list gives null", ["Example"], null],
    ["no name gives null", undefined, null],
  ])("name: %s", async (_what, name, expected) => {
    expect((await accountOf({ name })).name).toBe(expected);
  });

  it.each<[string, unknown, string | null]>([
    ["white space and dots are removed", " 0000.00\t0 12.3 4\u00a0", "1234"],
    ["letters and capitals stay", "00000000aBcD", "aBcD"],
    ["8 characters", "0.0.0.0.1234", "1234"],
    ["7 characters give null", "000.1234", null],
    ["64 characters", `${"0".repeat(60)}1234`, "1234"],
    ["65 characters give null", `${"0".repeat(61)}1234`, null],
    ["another separator gives null", "0000-00-01234", null],
    ["a letter outside ASCII gives null", "0000000å1234", null],
    ["a number gives null", 12_345_678, null],
    ["an empty text gives null", "", null],
    ["no number gives null", undefined, null],
  ])("numberEnd: %s", async (_what, accountNumber, expected) => {
    expect((await accountOf({ accountNumber })).numberEnd).toBe(expected);
  });
});

describe("SF5 a wrong list", () => {
  it.each([
    ["G5: <html>", "<html>"],
    ["no text", ""],
    ["a list that stops halfway", '{"accounts":['],
  ])('%s gives "json"', async (_what, body) => {
    expect(await list(body)).toStrictEqual(failed({ kind: "invalid-response", detail: "json" }));
  });

  it.each([
    ["G5: []", "[]"],
    ["G5: {}", "{}"],
    ['G5: {"accounts":{}}', '{"accounts":{}}'],
    [
      "G5: two entries with the key k-2",
      accountsBody('{"key":"k-2","owner":{}}', READER.entry, '{"key":"k-2","owner":{}}'),
    ],
    [
      "two entries with the same key, one without an owner",
      accountsBody('{"key":"k-2","owner":{}}', '{"key":"k-2"}'),
    ],
    [
      "two entries with the same key, both without an owner",
      accountsBody('{"key":"k-2"}', '{"key":"k-2"}'),
    ],
    ["null", "null"],
    ["a text", '"accounts"'],
    ['{"accounts":null}', '{"accounts":null}'],
    ["no list, but errors", '{"errors":["E"]}'],
  ])('%s gives "shape"', async (_what, body) => {
    expect(await list(body)).toStrictEqual(failed({ kind: "invalid-response", detail: "shape" }));
  });

  it("two entries with the same key that is not usable are only counted", async () => {
    const body = accountsBody('{"key":"k 4","owner":{}}', READER.entry, '{"key":"k 4","owner":{}}');
    const { accounts, accountsWithoutKey } = valueOf(await list(body));
    expect(accounts).toStrictEqual([ENTRY_ACCOUNT]);
    expect(accountsWithoutKey).toBe(2);
  });

  it("keys that are names of JavaScript, and that differ only in capitals, are different keys", async () => {
    const keys = ["constructor", "__proto__", "toString", "k-a", "k-A"];
    const body = accountsBody(...keys.map((key) => `{"key":"${key}","owner":{}}`));
    expect(valueOf(await list(body)).accounts.map(({ accountKey }) => accountKey)).toEqual(keys);
  });
});

describe("SF5 an incomplete list", () => {
  const none = { accounts: [], accountsWithoutKey: 0, accountsWithoutOwner: 0 };

  it("G5: an empty list gives no accounts and is not incomplete", async () => {
    expect(valueOf(await list(accountsBody()))).toStrictEqual({ ...none, incomplete: false });
  });

  it.each(["null", "[]"])("G5: errors %s are none", async (errors) => {
    const body = `{"accounts":[],"errors":${errors}}`;
    expect(valueOf(await list(body))).toStrictEqual({ ...none, incomplete: false });
  });

  it.each(['["E"]', '"E"', '""', "{}", "0", "false", "[null]"])(
    "G5: errors %s make the list incomplete, and the accounts that arrived are given",
    async (errors) => {
      const empty = `{"accounts":[],"errors":${errors}}`;
      expect(valueOf(await list(empty))).toStrictEqual({ ...none, incomplete: true });
      const one = `{"errors":${errors},"accounts":[${READER.entry}]}`;
      expect(valueOf(await list(one))).toStrictEqual({
        ...none,
        accounts: [ENTRY_ACCOUNT],
        incomplete: true,
      });
    },
  );
});
