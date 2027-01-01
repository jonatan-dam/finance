// T177 SB1 adapter, fetching: the requests, and what is refused before one is sent (SPEC.md § Requests and
// answers; acceptance criteria SF2 and SF3; synthetic examples G2 and G3).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  failed,
  fetchAccount,
  type FetchRequest,
  READER,
  readerHarness,
} from "../../../tests/helpers/sb1-reader.js";
import type { HttpRequest, Sb1ReadError } from "./index.js";

/** The GET of G2 for this address. */
const get = (url: string): HttpRequest => ({
  method: "GET",
  url,
  headers: { accept: "application/json", authorization: "Bearer AT-1" },
  body: null,
  timeoutMs: 10_000,
});
const ACCOUNTS = get("https://api.example/syn/accounts?all=true");
const TRANSACTIONS = get(
  "https://api.example/syn/transactions?account=key%2F1%3D&from=2026-03-01&to=2026-03-31&rowLimit=3",
);

const link = (accountKey: string) => ({ ...READER.link, accountKey });

describe("SF2 requests", () => {
  it("G2: listAccounts sends exactly the request for the accounts", async () => {
    const h = readerHarness();
    await h.reader.listAccounts("AT-1");
    expect(h.requests).toStrictEqual([ACCOUNTS]);
  });

  it("G2: fetchAccount sends the request for the transactions, then the one for the accounts", async () => {
    const h = readerHarness();
    await fetchAccount(h);
    expect(h.requests).toStrictEqual([TRANSACTIONS, ACCOUNTS]);
  });

  it("every option that a request holds is used as it was given", async () => {
    const h = readerHarness({
      options: {
        baseUrl: "https://other.example:8443",
        accept: "application/vnd.syn.v1+json; charset=utf-8",
        accountsRequest: "/v9/list",
        transactionsRequest: "/v9/items?to={to}&x=1&key={account}&since={from}",
        rowLimit: 750,
        requestTimeoutMs: 2500,
      },
    });
    await fetchAccount(h, { accessToken: "AT-2" });
    const common = {
      method: "GET",
      headers: {
        accept: "application/vnd.syn.v1+json; charset=utf-8",
        authorization: "Bearer AT-2",
      },
      body: null,
      timeoutMs: 2500,
    };
    const items =
      "https://other.example:8443/v9/items?to=2026-03-31&x=1&key=key%2F1%3D&since=2026-03-01&rowLimit=750";
    expect(h.requests).toStrictEqual([
      { ...common, url: items },
      { ...common, url: "https://other.example:8443/v9/list" },
    ]);
  });

  it.each([
    ["& and =", "a&b=c&to=x"],
    ["/ and ?", "a/b?c"],
    ["{from}, {to} and {account}", "{from}{to}{account}"],
    ["the patterns of a replacement", "$&$1$$$`$'"],
    ["# and +", "a#b+c"],
    ["what is already encoded", "%2F%26"],
    ["all of these", "a&b=c/{from}$&"],
  ])("an account key with %s comes back unchanged from the query", async (_what, accountKey) => {
    const h = readerHarness();
    await fetchAccount(h, { link: link(accountKey) });
    const url = new URL(h.requests[0]?.url ?? "");
    expect([...url.searchParams]).toEqual([
      ["account", accountKey],
      ["from", "2026-03-01"],
      ["to", "2026-03-31"],
      ["rowLimit", "3"],
    ]);
    expect(url.hash).toBe("");
  });
});

const REFUSED = {
  token: { kind: "access-refused" },
  window: { kind: "invalid-window" },
  link: { kind: "invalid-link" },
} satisfies Record<string, Sb1ReadError>;

const TOKENS = [
  ["G3: an empty token", ""],
  ["G3: a token with a space", "A T"],
  ["a token with a line break at its end", "AT-1\n"],
  ["a token with a letter outside ASCII", "AT-å"],
  ["a token of 8193 characters", "a".repeat(8193)],
] as const;

/** Fails unless both parts have the error, and nothing was sent, waited for or logged. */
async function expectRefused(over: Partial<FetchRequest>, error: Sb1ReadError) {
  const h = readerHarness();
  expect(await fetchAccount(h, over)).toStrictEqual({
    transactions: failed(error),
    balance: failed(error),
  });
  expect(h.requests).toEqual([]);
  expect(h.sleeps).toEqual([]);
  expect(h.logs).toEqual([]);
}

describe("SF3 refused before a request: the token", () => {
  it.each(TOKENS)("%s gives access-refused for listAccounts", async (_what, accessToken) => {
    const h = readerHarness();
    expect(await h.reader.listAccounts(accessToken)).toStrictEqual(failed(REFUSED.token));
    expect(h.requests).toEqual([]);
    expect(h.logs).toEqual([]);
  });

  it.each(TOKENS)("%s gives access-refused for fetchAccount", async (_what, accessToken) => {
    await expectRefused({ accessToken }, REFUSED.token);
  });

  it.each([
    ["1 character", "!"],
    ["8192 characters", "~".repeat(8192)],
  ])("a token of %s is sent", async (_what, accessToken) => {
    const h = readerHarness();
    await h.reader.listAccounts(accessToken);
    await fetchAccount(h, { accessToken });
    expect(h.requests.map(({ headers }) => headers["authorization"])).toEqual(
      Array.from({ length: 3 }, () => `Bearer ${accessToken}`),
    );
  });
});

/** Texts that are no real date `YYYY-MM-DD`, for both ends of a window. */
const NO_DATES = [
  ["G3: 30 February", "2026-02-30"],
  ["29 February in a year without it", "2026-02-29"],
  ["31 April", "2026-04-31"],
  ["month 13", "2026-13-01"],
  ["month 0", "2026-00-10"],
  ["day 0", "2026-03-00"],
  ["a month of one digit", "2026-3-01"],
  ["no separators", "20260301"],
  ["a time", "2026-03-01T00:00:00Z"],
  ["a space before it", " 2026-03-01"],
  ["a line break after it", "2026-03-01\n"],
  ["no text", ""],
] as const;

describe("SF3 refused before a request: the window", () => {
  it("G3: from after to gives invalid-window", async () => {
    await expectRefused({ window: { from: "2026-04-01", to: "2026-03-31" } }, REFUSED.window);
  });

  it.each(NO_DATES)("%s gives invalid-window, as from and as to", async (_what, date) => {
    await expectRefused({ window: { from: date, to: "2027-12-31" } }, REFUSED.window);
    await expectRefused({ window: { from: "2020-01-01", to: date } }, REFUSED.window);
  });

  it.each([
    ["one day", "2026-03-01", "2026-03-01"],
    ["29 February in a leap year", "2024-02-29", "2024-02-29"],
    ["the end of a year", "2025-12-31", "2026-01-01"],
  ])("a window of %s is sent", async (_what, from, to) => {
    const h = readerHarness();
    await fetchAccount(h, { window: { from, to } });
    expect(h.requests[0]?.url).toBe(
      `https://api.example/syn/transactions?account=key%2F1%3D&from=${from}&to=${to}&rowLimit=3`,
    );
  });
});

describe("SF3 refused before a request: the account key", () => {
  it.each([
    ["G3: an empty key", ""],
    ["G3: a key with a space", "key 1"],
    ["G3: a key of 513 characters", "k".repeat(513)],
    ["a key with a line break at its end", "key/1=\n"],
    ["a key with the character after ~", "key\u007f"],
    ["a key with a letter outside ASCII", "kåy"],
  ])("%s gives invalid-link", async (_what, accountKey) => {
    await expectRefused({ link: link(accountKey) }, REFUSED.link);
  });

  it.each([
    ["1 character", "!"],
    ["512 characters", "~".repeat(512)],
  ])("a key of %s is sent", async (_what, accountKey) => {
    const h = readerHarness();
    await fetchAccount(h, { link: link(accountKey) });
    expect(new URL(h.requests[0]?.url ?? "").searchParams.get("account")).toBe(accountKey);
  });
});

describe("SF3 the order when several apply: token, window, link", () => {
  const token = { accessToken: "" };
  const window = { window: { from: "2026-04-01", to: "2026-03-31" } };
  const key = { link: link("") };

  it.each<[string, Partial<FetchRequest>, Sb1ReadError]>([
    ["G3: token and window", { ...token, ...window }, REFUSED.token],
    ["token and link", { ...token, ...key }, REFUSED.token],
    ["window and link", { ...window, ...key }, REFUSED.window],
    ["all three", { ...token, ...window, ...key }, REFUSED.token],
  ])("%s", async (_what, over, error) => {
    await expectRefused(over, error);
  });
});
