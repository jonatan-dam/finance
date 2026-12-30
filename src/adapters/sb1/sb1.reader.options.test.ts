// T177 SB1 adapter, fetching: the options of the reader (SPEC.md § Facts and options of the reader; acceptance
// criterion SF1; synthetic example G1).
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { READER, readerHarness } from "../../../tests/helpers/sb1-reader.js";
import type { Sb1ReaderOptions } from "./index.js";

type Case = readonly [what: string, options: Partial<Sb1ReaderOptions>];

/** What createSb1Reader throws for the setup with these options; null when it accepts them. */
function thrown(options: Partial<Sb1ReaderOptions>): unknown {
  try {
    readerHarness({ options });
    return null;
  } catch (error) {
    return error;
  }
}

/**
 * Fails unless the options give a RangeError that shows no text option, no part "marker" of one, and none of
 * `hidden`, also not in a hidden property. The names of the options may be in the text.
 */
function expectRefused(options: Partial<Sb1ReaderOptions>, hidden: readonly string[] = []) {
  const error = thrown(options);
  expect(error).toBeInstanceOf(RangeError);
  const shown = `${String(error)}\n${inspect(error, { showHidden: true, depth: Infinity })}`;
  const texts = Object.values({ ...READER.options, ...options }).filter(
    (value) => typeof value === "string" && value.trim() !== "",
  );
  expect(texts.length).toBeGreaterThanOrEqual(3);
  for (const text of [...texts, ...hidden]) expect(shown).not.toContain(text);
  expect(shown.toLowerCase()).not.toContain("marker");
}

const TRANSACTIONS = READER.options.transactionsRequest;

describe("SF1 the setup", () => {
  it("is accepted", () => {
    expect(thrown({})).toBeNull();
  });
});

describe("SF1 each option of G1 gives a RangeError that holds none of the options", () => {
  it.each<Case>([
    ["baseUrl with http:", { baseUrl: "http://api.example" }],
    ["baseUrl with a / at its end", { baseUrl: "https://api.example/" }],
    ["baseUrl with a user name", { baseUrl: "https://u@api.example" }],
    ["an empty accept", { accept: "" }],
    ["accept with a line break", { accept: "application/json\nx: y" }],
    ["accountsRequest with another host", { accountsRequest: "//other.example/x" }],
    ["accountsRequest with a segment ..", { accountsRequest: "/syn/../x" }],
    ["accountsRequest with #", { accountsRequest: "/syn/accounts#x" }],
    ["accountsRequest with {account}", { accountsRequest: "/syn/accounts?a={account}" }],
    [
      "transactionsRequest without {to}",
      { transactionsRequest: "/syn/transactions?account={account}&from={from}" },
    ],
    [
      "transactionsRequest with {account} twice",
      { transactionsRequest: `${TRANSACTIONS}&again={account}` },
    ],
    ["transactionsRequest with {page}", { transactionsRequest: `${TRANSACTIONS}&page={page}` }],
    [
      "transactionsRequest with {account} before the ?",
      { transactionsRequest: "/syn/{account}/transactions?from={from}&to={to}" },
    ],
    ["transactionsRequest with a rowLimit", { transactionsRequest: `${TRANSACTIONS}&rowLimit=9` }],
    ["rowLimit 0", { rowLimit: 0 }],
    ["rowLimit 1.5", { rowLimit: 1.5 }],
    ["maxRetries -1", { maxRetries: -1 }],
    ["maxRetries NaN", { maxRetries: NaN }],
    ["requestTimeoutMs 0", { requestTimeoutMs: 0 }],
  ])("%s", (_what, options) => {
    expectRefused(options);
  });
});

describe("SF1 baseUrl", () => {
  it.each([
    ["a password", "https://:marker@marker.example"],
    ["a path", "https://marker.example/marker"],
    ["a query", "https://marker.example?marker=1"],
    ["only a ? at its end", "https://marker.example?"],
    ["a fragment", "https://marker.example#marker"],
    ["a host in capitals", "https://MARKER.example"],
    ["the standard port", "https://marker.example:443"],
    ["a space at its end", "https://marker.example "],
    ["another scheme", "ftp://marker.example"],
    ["no scheme", "marker.example"],
    ["no text", ""],
  ])("with %s is refused", (_what, baseUrl) => {
    expectRefused({ baseUrl });
  });

  it("with a port of its own is accepted", () => {
    expect(thrown({ baseUrl: "https://api.example:8443" })).toBeNull();
  });
});

describe("SF1 accept", () => {
  it.each([
    ["257 characters", "m".repeat(257)],
    ["a tab", "marker\tx"],
    ["a line break at its end", "marker\n"],
    ["the character after ~", "marker\u007f"],
    ["a letter outside ASCII", "marker/å"],
  ])("with %s is refused", (_what, accept) => {
    expectRefused({ accept });
  });

  it.each([
    ["1 character", "~"],
    ["256 characters", "m".repeat(256)],
    ["a space and a parameter", "application/vnd.syn.v1+json; charset=utf-8"],
  ])("with %s is accepted", (_what, accept) => {
    expect(thrown({ accept })).toBeNull();
  });
});

/** What both requests refuse, put into the path or added to the query of a request that is accepted. */
const PATHS = [
  ["no / at its start", "marker/x"],
  ["two / at its start", "//marker.example/x"],
  ["a \\ after the first /", "/\\marker.example/x"],
  ["a \\ in the path", "/marker\\x"],
  ["a space", "/marker x"],
  ["a tab", "/marker\tx"],
  ["a line break", "/marker\nx"],
  ["a # in the path", "/marker#x"],
  ["a segment .", "/marker/./x"],
  ["a segment ..", "/marker/../x"],
  ["a segment . at its end", "/marker/."],
  ["a segment .. at its end", "/marker/.."],
  ["a brace in the path", "/marker/{x"],
] as const;
const QUERIES = [
  ["a second ?", "&marker=1?x"],
  ["a # in the query", "&x=1#marker"],
  ["a \\ in the query", "&x=\\marker"],
  ["a space in the query", "&x=marker 1"],
  ["a line break at its end", "&x=marker\n"],
  ["an opening brace", "&x={marker"],
  ["a closing brace", "&x=marker}"],
  ["another name in braces", "&x={marker}"],
] as const;

describe("SF1 accountsRequest", () => {
  it.each(PATHS)("with %s is refused", (_what, path) => {
    expectRefused({ accountsRequest: `${path}?all=true` });
    expectRefused({ accountsRequest: path });
  });

  it.each(QUERIES)("with %s is refused", (_what, added) => {
    expectRefused({ accountsRequest: `/syn/accounts?all=true${added}` });
  });

  it("without any text is refused", () => {
    expectRefused({ accountsRequest: "" });
  });

  it.each([
    ["no query", "/syn/accounts"],
    ["dots that are no segment of their own", "/syn/v1..2/.../a.b"],
    ["dots and / in the query", "/syn/accounts?x=/../y"],
  ])("with %s is accepted", (_what, accountsRequest) => {
    expect(thrown({ accountsRequest })).toBeNull();
  });
});

describe("SF1 transactionsRequest", () => {
  const query = "account={account}&from={from}&to={to}";

  it.each(PATHS)("with %s is refused", (_what, path) => {
    expectRefused({ transactionsRequest: `${path}?${query}` });
  });

  it.each(QUERIES)("with %s is refused", (_what, added) => {
    expectRefused({ transactionsRequest: `/syn/transactions?${query}${added}` });
  });

  it.each([
    ["no ?", `/marker&${query}`],
    ["no {account}", "/marker?from={from}&to={to}"],
    ["no {from}", "/marker?account={account}&to={to}"],
    ["{from} twice", `/marker?${query}&x={from}`],
    ["{to} twice", `/marker?${query}&x={to}`],
    ["{from} before the ?", "/marker/{from}?account={account}&to={to}"],
    ["{to} before the ? and after it", `/marker/{to}?${query}`],
    ["a name in capitals", "/marker?account={ACCOUNT}&from={from}&to={to}"],
    ["double braces", "/marker?account={{account}}&from={from}&to={to}"],
    ["rowLimit as the first parameter", `/marker?rowLimit=9&${query}`],
    ["rowLimit without a value", `/marker?${query}&rowLimit`],
  ])("with %s is refused", (_what, transactionsRequest) => {
    expectRefused({ transactionsRequest });
  });

  it.each([
    ["the values in another order", "/syn/transactions?to={to}&account={account}&from={from}"],
    ["parameters of its own", `/syn/transactions?a=1&${query}&b=x/../y`],
    ["names that only hold rowLimit", `/syn/transactions?${query}&xrowLimit=9&rowLimitx=9`],
  ])("with %s is accepted", (_what, transactionsRequest) => {
    expect(thrown({ transactionsRequest })).toBeNull();
  });
});

describe("SF1 numbers", () => {
  const LEAST = { rowLimit: 1, requestTimeoutMs: 1, maxRetries: 0, retryBackoffMs: 0 };
  const names = Object.keys(LEAST) as (keyof typeof LEAST)[];

  it.each(names)("%s: the number below the least one, and one that is no safe integer", (name) => {
    for (const value of [LEAST[name] - 1, LEAST[name] + 0.5, NaN, Infinity, -Infinity, 2 ** 53])
      expectRefused({ [name]: value });
  });

  it.each(names)("%s: the text of the RangeError does not hold the value", (name) => {
    for (const value of [-98_765, 98_765.5])
      expectRefused({ [name]: value }, ["98765", "98_765", "98,765"]);
  });

  it.each(names)("%s: the least number and the largest safe integer are accepted", (name) => {
    expect(thrown({ [name]: LEAST[name] })).toBeNull();
    expect(thrown({ [name]: Number.MAX_SAFE_INTEGER })).toBeNull();
  });
});
