// Shared helpers for the tests of the SB1 adapter's reader (src/adapters/sb1/sb1.reader.*.test.ts, T177).
// Everything is synthetic: the setup of SPEC.md § Synthetic examples of fetching
// (fixtures/adapters/sb1/fetching.json), a stand-in for the HTTP client with a list of answers for each of the
// two addresses, a fake sleep and a log collector. Nothing here touches the network. Test code only; nothing
// here is implementation.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import { createSb1Reader } from "../../src/adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import type {
  AccountFetch,
  AccountLink,
  HttpRequest,
  RawBalance,
  RawTransactions,
  Sb1Account,
  Sb1AccountList,
  Sb1LogEntry,
  Sb1Reader,
  Sb1ReaderOptions,
  Sb1ReadError,
  Sb1RequestCount,
  Sb1Result,
} from "../../src/adapters/sb1/index.js";
import { readJson } from "./json.js";
import { reply, type Reply } from "./sb1.js";

// ---- Setup (SPEC.md § Synthetic examples of fetching) ----

export const READER = readJson("fixtures/adapters/sb1/fetching.json") as unknown as {
  readonly options: Sb1ReaderOptions;
  readonly accessToken: string;
  readonly link: AccountLink;
  readonly window: RawTransactions["window"];
  /** The JSON text `ENTRY`; a text, because the way in which its numbers are written matters. */
  readonly entry: string;
};

/** `ENTRY` as an object, for tests in which the text of its numbers does not matter. */
export const ENTRY = JSON.parse(READER.entry) as Readonly<Record<string, unknown>>;

/** The account that `ENTRY` gives. */
export const ENTRY_ACCOUNT: Sb1Account = {
  accountKey: "key/1=",
  currency: "NOK",
  name: "Example Account",
  numberEnd: "1234",
  matchKey: null,
};

/** The body of a list of accounts, from the JSON texts of its entries. */
export const accountsBody = (...entries: readonly string[]): string =>
  `{"accounts":[${entries.join(",")}]}`;

export const GOOD_ACCOUNTS = accountsBody(READER.entry);
export const GOOD_TRANSACTIONS = '{"transactions":[]}';

/** The text that is stored for the body of a first list (SPEC.md § What is stored for a cut list). */
export const storedPage = (
  body: string,
  {
    longer = null,
    others = null,
    window = READER.window,
  }: {
    readonly longer?: number | null;
    readonly others?: number | null;
    readonly window?: RawTransactions["window"];
  } = {},
): string =>
  `{"longer":${String(longer)},"others":${String(others)},"lists":[{"as":"first","from":"${window.from}","to":"${window.to}","answer":${body}}]}`;

// ---- A reader on the stand-in ----

export type Address = "accounts" | "transactions";

export type ReaderHarness = {
  readonly reader: Sb1Reader;
  /** Every request that was sent, in order. */
  readonly requests: HttpRequest[];
  /** The requests that were sent to one of the two addresses. */
  readonly sentTo: (address: Address) => HttpRequest[];
  /** The time of each call of `sleep`. */
  readonly sleeps: number[];
  /** The address of each request, and "slept" when a sleep is over, in the order in which they happened. */
  readonly events: (Address | "slept")[];
  readonly logs: Sb1LogEntry[];
};

/** An answer to the `n`th request for transactions, counted from 1, made from the query of that request. */
export type Answering = (query: URLSearchParams, n: number) => Reply;

/**
 * A reader whose requests get the answers of their address in order. The last answer is given again and
 * again, so a request too many is counted. Without a list, every answer is a good one.
 * In place of a list, `transactions` can be a function: a fake server (sb1-cut-lists.ts).
 */
export function readerHarness(
  setup: {
    readonly accounts?: readonly Reply[];
    readonly transactions?: readonly Reply[] | Answering;
    readonly options?: Partial<Sb1ReaderOptions>;
  } = {},
): ReaderHarness {
  const options = { ...READER.options, ...setup.options };
  const answers = {
    accounts: setup.accounts ?? [reply(200, GOOD_ACCOUNTS)],
    transactions: setup.transactions ?? [reply(200, GOOD_TRANSACTIONS)],
  };
  const transactionsPath = options.transactionsRequest.split("?")[0] ?? "";
  const addressOf = (url: string): Address | null => {
    if (url === options.baseUrl + options.accountsRequest) return "accounts";
    return url.startsWith(`${options.baseUrl}${transactionsPath}?`) ? "transactions" : null;
  };
  const requests: HttpRequest[] = [];
  const sentTo = (address: Address) => requests.filter(({ url }) => addressOf(url) === address);
  const sleeps: number[] = [];
  const events: ReaderHarness["events"] = [];
  const logs: Sb1LogEntry[] = [];
  const reader = createSb1Reader(
    {
      http: (request) => {
        const address = addressOf(request.url);
        if (address === null) return Promise.reject(new Error("a request to a third address"));
        const list = answers[address];
        const before = sentTo(address).length;
        const answer =
          typeof list === "function"
            ? list(new URL(request.url).searchParams, before + 1)
            : list[Math.min(before, list.length - 1)];
        requests.push(request);
        events.push(address);
        if (answer === undefined) return Promise.reject(new Error("the list of answers is empty"));
        return Promise.resolve(answer);
      },
      // Over only after a turn of the event loop, so a reader that does not wait for it is seen.
      sleep: async (ms) => {
        sleeps.push(ms);
        await new Promise((resolve) => setImmediate(resolve));
        events.push("slept");
      },
      log: (entry) => {
        logs.push(entry);
      },
    },
    options,
  );
  return { reader, requests, sentTo, sleeps, events, logs };
}

export type FetchRequest = Parameters<Sb1Reader["fetchAccount"]>[0];

/** `fetchAccount` with the token, link and window of the setup. */
export const fetchAccount = (
  h: ReaderHarness,
  over: Partial<FetchRequest> = {},
): Promise<AccountFetch> =>
  h.reader.fetchAccount({
    accessToken: READER.accessToken,
    link: READER.link,
    window: READER.window,
    ...over,
  });

// ---- The three things that a GET is sent for ----

export type PartResult = Sb1Result<Sb1AccountList | RawTransactions | RawBalance, Sb1ReadError>;

export type Part = {
  readonly name: string;
  readonly op: Sb1LogEntry["op"];
  readonly address: Address;
  /** What a good answer gives. */
  readonly value: Sb1AccountList | RawTransactions | RawBalance;
  /** Runs the call; the requests for this part get `answers`, those for the other part a good answer. */
  readonly run: (
    answers: readonly Reply[],
    options?: Partial<Sb1ReaderOptions>,
    over?: Partial<FetchRequest>,
  ) => Promise<{ readonly h: ReaderHarness; readonly result: PartResult }>;
};

export const PARTS: readonly Part[] = [
  {
    name: "listAccounts",
    op: "accounts",
    address: "accounts",
    value: {
      accounts: [ENTRY_ACCOUNT],
      accountsWithoutKey: 0,
      accountsWithoutOwner: 0,
      incomplete: false,
    },
    run: async (answers, options = {}, over = {}) => {
      const h = readerHarness({ accounts: answers, options });
      return { h, result: await h.reader.listAccounts(over.accessToken ?? READER.accessToken) };
    },
  },
  {
    name: "the transactions of fetchAccount",
    op: "transactions",
    address: "transactions",
    value: {
      accountId: "acc-001",
      window: { from: "2026-03-01", to: "2026-03-31" },
      pages: [storedPage(GOOD_TRANSACTIONS)],
    },
    run: async (answers, options = {}, over = {}) => {
      const h = readerHarness({ transactions: answers, options });
      return { h, result: (await fetchAccount(h, over)).transactions };
    },
  },
  {
    name: "the balance of fetchAccount",
    op: "balance",
    address: "accounts",
    value: {
      accountId: "acc-001",
      body: '{"balance":1500.00,"availableBalance":-20.5,"currencyCode":"NOK"}',
    },
    run: async (answers, options = {}, over = {}) => {
      const h = readerHarness({ accounts: answers, options });
      return { h, result: (await fetchAccount(h, over)).balance };
    },
  },
];

/** What a call reports of its requests for transactions; fails the test when it reports nothing. */
export function requestsOf(result: Partial<Pick<AccountFetch, "requests">>): Sb1RequestCount {
  if (result.requests === undefined) throw new Error("expected the member requests");
  return result.requests;
}

/** The good answer of an address. */
export const goodAnswer = (address: Address): Reply =>
  reply(200, address === "accounts" ? GOOD_ACCOUNTS : GOOD_TRANSACTIONS);

/** The value of a result; fails the test for an error. */
export function valueOf<T>(result: Sb1Result<T, Sb1ReadError>): T {
  if (!result.ok) throw new Error(`expected a value, got ${result.error.kind}`);
  return result.value;
}

/** The result with this error. */
export const failed = (error: Sb1ReadError) => ({ ok: false, error }) as const;
