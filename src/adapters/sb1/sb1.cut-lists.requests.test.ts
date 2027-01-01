// T201 SB1 adapter, cut lists: the request for a longer period and what is stored (SPEC.md § Cut lists, Requests and
// What is stored for a cut list; acceptance criteria CL1 to CL5). All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, reply, type Reply } from "../../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bodyOf, onDays, textOfItem } from "../../../tests/helpers/sb1-cut-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountsBody,
  failed,
  fetchAccount,
  type FetchRequest,
  READER,
  readerHarness,
  requestsOf,
  storedPage,
  valueOf,
} from "../../../tests/helpers/sb1-reader.js";
import type { Sb1ReadError } from "./index.js";

/** The body of a list with one item for each of these days of March 2026. */
const march = (...days: readonly string[]): string =>
  bodyOf(onDays(...days.map((day) => `2026-03-${day}`)).map(textOfItem));

const ONE = march("09");
const TWO = march("05", "12");
/** The body of a longer period with `n` items; its texts are in no other answer. */
const longerBody = (n: number): string =>
  bodyOf(Array.from({ length: n }, (_, i) => `{"description":"LONGER-${String(i)}"}`));
const LONGER = reply(200, longerBody(5));

const BALANCE = {
  ok: true,
  value: {
    accountId: "acc-001",
    body: '{"balance":1500.00,"availableBalance":-20.5,"currencyCode":"NOK"}',
  },
} as const;
/** The transactions part with this stored text. */
const storedAs = (page: string) => ({
  ok: true,
  value: { accountId: "acc-001", window: READER.window, pages: [page] },
});

describe("CL1 the request", () => {
  it("neither the first list nor the longer period has a parameter rowLimit", async () => {
    const h = readerHarness({ transactions: [reply(200, TWO), LONGER] });
    await fetchAccount(h);
    const names = h.sentTo("transactions").map(({ url }) => [...new URL(url).searchParams.keys()]);
    expect(names).toEqual([
      ["account", "from", "to"],
      ["account", "from", "to"],
    ]);
  });
});

describe("CL1 othersMost", () => {
  const WRONG = [-1, 1.5, NaN, Infinity, 2 ** 53];

  it.each(WRONG)("%d: fetchAccount rejects with a RangeError and sends nothing", async (n) => {
    const h = readerHarness();
    await expect(fetchAccount(h, { othersMost: n })).rejects.toBeInstanceOf(RangeError);
    expect(h.requests).toEqual([]);
    expect(h.logs).toEqual([]);
  });

  it.each(WRONG)("%d: also with an empty token, a wrong window or a wrong key", async (n) => {
    const h = readerHarness();
    for (const over of [
      { accessToken: "" },
      { window: { from: "2026-04-01", to: "2026-03-31" } },
      { link: { accountId: "acc-001", accountKey: "" } },
    ] satisfies Partial<FetchRequest>[])
      await expect(fetchAccount(h, { ...over, othersMost: n })).rejects.toBeInstanceOf(RangeError);
    expect(h.requests).toEqual([]);
  });

  it.each([
    ["absent", {}, null],
    ["undefined", { othersMost: undefined }, null],
    ["null", { othersMost: null }, null],
    ["0", { othersMost: 0 }, 0],
    ["the largest safe integer", { othersMost: Number.MAX_SAFE_INTEGER }, 9_007_199_254_740_991],
  ])("%s is accepted, and is in the stored text as others", async (_what, over, others) => {
    const h = readerHarness({ transactions: [reply(200, TWO), LONGER] });
    const { transactions } = await fetchAccount(h, over as Partial<FetchRequest>);
    expect(valueOf(transactions).pages).toStrictEqual([storedPage(TWO, { longer: 5, others })]);
  });
});

describe("CL2 order", () => {
  it("the first list, the balance, then the longer period from 366 days before from, to to", async () => {
    const h = readerHarness({ transactions: [reply(200, ONE), LONGER] });
    await fetchAccount(h);
    expect(h.events).toEqual(["transactions", "accounts", "transactions"]);
    expect(h.requests.map(({ url }) => url)).toEqual([
      "https://api.example/syn/transactions?account=key%2F1%3D&from=2026-03-01&to=2026-03-31",
      "https://api.example/syn/accounts?all=true",
      "https://api.example/syn/transactions?account=key%2F1%3D&from=2025-02-28&to=2026-03-31",
    ]);
    const [first, , longer] = h.requests;
    expect({ ...longer, url: "" }).toStrictEqual({ ...first, url: "" });
  });

  it.each([
    ["2026-03-29", "2025-03-28"],
    ["2026-01-01", "2024-12-31"],
    ["2025-01-01", "2024-01-01"],
    ["2024-03-01", "2023-03-01"],
    ["2024-02-29", "2023-02-28"],
    ["2000-01-01", "1998-12-31"],
    ["0001-01-02", "0000-01-02"],
    ["0001-01-01", "0000-01-01"],
  ])("for a window from %s the longer period starts on %s", async (from, start) => {
    const h = readerHarness({ transactions: [reply(200, ONE), LONGER] });
    await fetchAccount(h, { window: { from, to: "2026-04-01" } });
    const periods = h.sentTo("transactions").map(({ url }) => {
      const { searchParams } = new URL(url);
      return [searchParams.get("from"), searchParams.get("to")];
    });
    expect(periods).toEqual([
      [from, "2026-04-01"],
      [start, "2026-04-01"],
    ]);
  });

  it.each([0, 1, 2, 9])(
    "the longer period is the last request, also when it has %i items",
    async (n) => {
      const h = readerHarness({ transactions: [reply(200, TWO), reply(200, longerBody(n))] });
      await fetchAccount(h);
      expect(h.events).toEqual(["transactions", "accounts", "transactions"]);
    },
  );
});

type Quiet = {
  readonly what: string;
  readonly transactions: readonly Reply[];
  readonly accounts?: readonly Reply[];
  readonly over?: Partial<FetchRequest>;
  readonly maxRetries?: number;
  /** The number of requests for transactions, and the number of items that `requests` names. */
  readonly sent: number;
  readonly most: number | null;
};

const QUIET: readonly Quiet[] = [
  { what: "an empty list", transactions: [reply(200, march())], sent: 1, most: 0 },
  {
    what: "a close list of one item below othersMost",
    transactions: [reply(200, ONE)],
    over: { othersMost: 2 },
    sent: 1,
    most: 1,
  },
  {
    what: "a close list of three items over two days and a half, below othersMost",
    transactions: [reply(200, march("11", "09", "10"))],
    over: { othersMost: 4 },
    sent: 1,
    most: 3,
  },
  ...['["E"]', '"E"', '""', "{}", "0", "false"].map((errors) => ({
    what: `a list with the errors ${errors}`,
    transactions: [reply(200, bodyOf(["{}"], errors))],
    sent: 1,
    most: null,
  })),
  ...["{}", '{"transactions":{}}', '{"transactions":null}', "[{}]", "null", "7"].map((body) => ({
    what: `the body ${body}, without a list transactions`,
    transactions: [reply(200, body)],
    sent: 1,
    most: null,
  })),
  { what: "a first list that is not JSON", transactions: [reply(200, "<")], sent: 1, most: null },
  { what: "a first list with a 404", transactions: [reply(404), LONGER], sent: 1, most: null },
  { what: "a first list with a 429", transactions: [reply(429), LONGER], sent: 1, most: null },
  { what: "a first list with a 401", transactions: [reply(401), LONGER], sent: 1, most: null },
  { what: "a first list with a 503 each time", transactions: [reply(503)], sent: 3, most: null },
  {
    what: "a first list without a connection, with maxRetries 0",
    transactions: [failure("network"), LONGER],
    maxRetries: 0,
    sent: 1,
    most: null,
  },
  {
    what: "a balance with access-refused",
    transactions: [reply(200, ONE)],
    accounts: [reply(401)],
    sent: 1,
    most: 1,
  },
  {
    what: "a balance with rate-limited",
    transactions: [reply(200, ONE)],
    accounts: [reply(429)],
    sent: 1,
    most: 1,
  },
  {
    what: "a balance with rate-limited after a 503",
    transactions: [reply(200, ONE)],
    accounts: [reply(503), reply(429)],
    sent: 1,
    most: 1,
  },
  {
    what: "a from before 0001-01-01",
    transactions: [reply(200, ONE)],
    over: { window: { from: "0000-12-31", to: "2026-03-31" } },
    sent: 1,
    most: 1,
  },
  {
    what: "C7: a first list after one 503, with maxRetries 1",
    transactions: [reply(503), reply(200, ONE)],
    maxRetries: 1,
    sent: 2,
    most: 1,
  },
  {
    what: "C7: a first list after two 503, with maxRetries 2",
    transactions: [reply(503), reply(503), reply(200, ONE)],
    sent: 3,
    most: 1,
  },
];

describe("CL3 no extra request", () => {
  it.each(QUIET)(
    "for $what",
    async ({ transactions, accounts, over, maxRetries = 2, sent, most }) => {
      const h = readerHarness({
        transactions,
        ...(accounts === undefined ? {} : { accounts }),
        options: { maxRetries },
      });
      const result = await fetchAccount(h, over);
      expect(h.sentTo("transactions")).toHaveLength(sent);
      const urls = new Set(h.sentTo("transactions").map(({ url }) => url));
      expect(urls.size).toBe(1);
      expect(requestsOf(result)).toStrictEqual({ sent, most, stoppedBy: null });
    },
  );
});

describe("CL3 the nearest cases that do get the extra request", () => {
  const asks = async (setup: Omit<Quiet, "what" | "sent" | "most">): Promise<number> => {
    const { transactions, accounts, over, maxRetries = 2 } = setup;
    const h = readerHarness({
      transactions: [...transactions, LONGER],
      ...(accounts === undefined ? {} : { accounts }),
      options: { maxRetries },
    });
    const result = await fetchAccount(h, over);
    expect(requestsOf(result)).toMatchObject({ most: 5, stoppedBy: null });
    return h.sentTo("transactions").length - transactions.length;
  };

  it.each([
    ["a close list with as many items as othersMost", ONE, 1],
    ["a close list above othersMost", march("09", "09"), 1],
    ["a close list and othersMost null", ONE, null],
    ["a close list and othersMost 0", ONE, 0],
    ["a list over three days, below othersMost", march("09", "12"), 100],
    [
      "a list below othersMost whose first and last items are the close ones",
      march("09", "20", "10"),
      100,
    ],
  ])("%s", async (_what, body, othersMost) => {
    expect(await asks({ transactions: [reply(200, body)], over: { othersMost } })).toBe(1);
  });

  it.each([
    ["has no date", { date: undefined }],
    ["has a date that is a text", { date: '"2026-03-09"' }],
    ["has a date in seconds", { date: "1773057600" }],
  ])("a list below othersMost in which an item %s is not close", async (_what, over) => {
    const body = bodyOf([
      textOfItem({ kroner: 1, day: "2026-03-09" }),
      textOfItem({ kroner: 2, day: "2026-03-09", over }),
    ]);
    expect(await asks({ transactions: [reply(200, body)], over: { othersMost: 100 } })).toBe(1);
  });

  it.each(["null", "[]"])("a list with the errors %s, which is none", async (errors) => {
    expect(await asks({ transactions: [reply(200, bodyOf(["{}"], errors))] })).toBe(1);
  });

  it.each<[string, Reply]>([
    ["account-not-listed", reply(200, accountsBody())],
    ["a 404", reply(404)],
    ["a 503 each time", reply(503)],
    ["no answer in time", failure("timeout")],
    ["a body that is not JSON", reply(200, "<html>")],
    ["a body of the wrong shape", reply(200, "{}")],
  ])("a balance with %s", async (_what, answer) => {
    expect(await asks({ transactions: [reply(200, ONE)], accounts: [answer] })).toBe(1);
  });

  it("a first list after one 503, with maxRetries 2, and at once with maxRetries 0 and 1", async () => {
    expect(await asks({ transactions: [reply(503), reply(200, ONE)] })).toBe(1);
    expect(await asks({ transactions: [reply(200, ONE)], maxRetries: 0 })).toBe(1);
    expect(await asks({ transactions: [reply(200, ONE)], maxRetries: 1 })).toBe(1);
  });
});

describe("CL4 faults in the extra request", () => {
  it.each<[string, Reply, Sb1ReadError | null]>([
    ["no connection", failure("network"), { kind: "network", cause: "network", attempts: 1 }],
    ["no answer in time", failure("timeout"), { kind: "network", cause: "timeout", attempts: 1 }],
    ["a 500", reply(500), { kind: "server-error", status: 500, attempts: 1 }],
    ["a 503", reply(503), { kind: "server-error", status: 503, attempts: 1 }],
    [
      "a 429 with retry-after 60",
      reply(429, "", { "retry-after": "60" }),
      { kind: "rate-limited", retryAfterSeconds: 60 },
    ],
    ["a 429", reply(429), { kind: "rate-limited", retryAfterSeconds: null }],
    ["a 401", reply(401), { kind: "access-refused" }],
    ["a 400", reply(400), null],
    ["a 403", reply(403), null],
    ["a 404", reply(404), null],
    ["a 302", reply(302), null],
    ["a body that is not JSON", reply(200, "<"), { kind: "invalid-response", detail: "json" }],
    ["no body", reply(204), { kind: "invalid-response", detail: "json" }],
    ["{}", reply(200, "{}"), { kind: "invalid-response", detail: "shape" }],
    [
      "transactions that are no list",
      reply(200, '{"transactions":{"length":9}}'),
      { kind: "invalid-response", detail: "shape" },
    ],
    [
      "a list and not an object",
      reply(200, "[{},{},{}]"),
      { kind: "invalid-response", detail: "shape" },
    ],
    ["a list with errors", reply(200, bodyOf(["{}", "{}", "{}"], '["E"]')), null],
    ["a list with a text as errors", reply(200, bodyOf(["{}", "{}", "{}"], '"E"')), null],
  ])(
    "%s: it is sent once, and the first list and the balance stay",
    async (_what, answer, stoppedBy) => {
      // A second try would get a good answer.
      const h = readerHarness({ transactions: [reply(200, TWO), answer, LONGER] });
      expect(await fetchAccount(h)).toStrictEqual({
        transactions: storedAs(storedPage(TWO)),
        balance: BALANCE,
        requests: { sent: 2, most: 2, stoppedBy },
      });
      expect(h.events).toEqual(["transactions", "accounts", "transactions"]);
      expect(h.sleeps).toEqual([]);
    },
  );

  it("an error of the balance stays as it was too", async () => {
    const h = readerHarness({
      transactions: [reply(200, TWO), reply(503)],
      accounts: [reply(404)],
    });
    expect((await fetchAccount(h)).balance).toStrictEqual(
      failed({ kind: "client-error", status: 404, code: null }),
    );
    expect(h.events).toEqual(["transactions", "accounts", "transactions"]);
  });
});

describe("CL5 stored text", () => {
  it("is exactly the text of the SPEC, with the body as it was received", async () => {
    const body = ` {"transactions" : [ {"n":1.50} ,\n {"n":1e400} ]} `;
    const h = readerHarness({ transactions: [reply(200, body), LONGER] });
    expect((await fetchAccount(h, { othersMost: 7 })).transactions).toStrictEqual(
      storedAs(
        `{"longer":5,"others":7,"lists":[{"as":"first","from":"2026-03-01","to":"2026-03-31","answer":${body}}]}`,
      ),
    );
  });

  it.each([
    ["no item", 0, 2],
    ["fewer items than the first list", 1, 2],
    ["as many items", 2, 2],
    ["one item more", 3, 3],
  ])(
    "a longer period with %s: longer is its number, and most the higher one",
    async (_what, n, most) => {
      const h = readerHarness({ transactions: [reply(200, TWO), reply(200, longerBody(n))] });
      const result = await fetchAccount(h);
      expect(result).toStrictEqual({
        transactions: storedAs(storedPage(TWO, { longer: n })),
        balance: BALANCE,
        requests: { sent: 2, most, stoppedBy: null },
      });
      expect(JSON.stringify(result)).not.toContain("LONGER");
    },
  );

  it("requests counts every try, and the failed ones have no number of items", async () => {
    const h = readerHarness({
      transactions: [failure("timeout"), reply(503), reply(200, TWO), LONGER],
      options: { maxRetries: 3 },
    });
    expect(requestsOf(await fetchAccount(h))).toStrictEqual({ sent: 4, most: 5, stoppedBy: null });
  });
});
