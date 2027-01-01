// T177 SB1 adapter, fetching: nothing secret or personal in an error or a log entry (SPEC.md § Invariants of
// fetching; acceptance criterion SF11). The access token, the account key, the account id, and every field and
// header of an answer are markers. After each scenario the log has one entry per request with exactly its four
// keys, and neither the log nor an error holds a marker. The last tests are CL9, for the request for the longer period.
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, reply, type Reply } from "../../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fetchAccount,
  type FetchRequest,
  PARTS,
  READER,
  readerHarness,
  requestsOf,
} from "../../../tests/helpers/sb1-reader.js";
import type { Sb1LogEntry, Sb1ReadError } from "./index.js";

const MARK = "MARKER";
const TOKEN = `${MARK}-AT`;
const LINK = { accountId: `${MARK}-ID`, accountKey: `${MARK}/KEY=` };
const REQUEST = { accessToken: TOKEN, link: LINK } satisfies Partial<FetchRequest>;

const HEADERS = {
  "retry-after": `${MARK}-RETRY`,
  location: `https://${MARK}.example/${MARK}`,
  "x-syn": `${MARK}-HEADER`,
};
/** An answer for both addresses with a marker in every field and header. */
const marked = (status: number, over: Readonly<Record<string, unknown>> = {}): Reply =>
  reply(
    status,
    {
      transactions: [{ id: `${MARK}-TX`, [`${MARK}-NAME`]: `${MARK}-TEXT` }],
      accounts: [
        {
          key: LINK.accountKey,
          name: `${MARK}-ACCOUNT`,
          accountNumber: `${MARK}00001234`,
          owner: { name: `${MARK}-HOLDER` },
          currencyCode: `${MARK}-CURRENCY`,
          balance: `${MARK}-BALANCE`,
        },
        `${MARK}-ENTRY`,
      ],
      errors: [`${MARK}-ERROR`],
      error: `${MARK}-CODE`,
      ...over,
    },
    HEADERS,
  );

/** Fails when JSON.stringify or util.inspect, hidden properties included, shows a marker of `value`. */
function expectNoMarker(value: unknown) {
  const text = `${JSON.stringify(value)}\n${inspect(value, { showHidden: true, depth: Infinity })}`;
  expect(text).not.toContain(MARK);
  // The key as it is written in an address.
  expect(text).not.toContain(encodeURIComponent(LINK.accountKey));
}

type Case = {
  readonly what: string;
  readonly answers: readonly Reply[];
  /** The status of each log entry. */
  readonly statuses: readonly (number | null)[];
  readonly kind: Sb1ReadError["kind"] | "ok";
};
const CASES: readonly Case[] = [
  { what: "a usable answer", answers: [marked(200)], statuses: [200], kind: "ok" },
  {
    what: "a usable answer after a 503 and no answer",
    answers: [marked(503), failure("timeout"), marked(200)],
    statuses: [503, null, 200],
    kind: "ok",
  },
  {
    what: "a body that is not JSON",
    answers: [reply(200, `<${MARK}>`, HEADERS)],
    statuses: [200],
    kind: "invalid-response",
  },
  { what: "a 401", answers: [marked(401)], statuses: [401], kind: "access-refused" },
  { what: "a 403", answers: [marked(403)], statuses: [403], kind: "client-error" },
  {
    what: "a 404 that is not JSON",
    answers: [reply(404, MARK, HEADERS)],
    statuses: [404],
    kind: "client-error",
  },
  { what: "a redirect", answers: [marked(302)], statuses: [302], kind: "client-error" },
  { what: "a 429", answers: [marked(429)], statuses: [429], kind: "rate-limited" },
  {
    what: "a 503 each time",
    answers: [marked(503)],
    statuses: [503, 503, 503],
    kind: "server-error",
  },
  {
    what: "no connection each time",
    answers: [failure("network")],
    statuses: [null, null, null],
    kind: "network",
  },
];

/** The entries of one part: one per request, counted from 1. */
const entries = (op: Sb1LogEntry["op"], statuses: readonly (number | null)[]): Sb1LogEntry[] =>
  statuses.map((status, i) => ({ op, method: "GET", status, attempt: i + 1 }));

describe.each(PARTS)("SF11 secrecy: $name", ({ op, address, run }) => {
  it.each(CASES)("$what", async ({ answers, statuses, kind }) => {
    const { h, result } = await run(answers, {}, REQUEST);
    expect(result.ok ? "ok" : result.error.kind).toBe(kind);
    if (!result.ok) expectNoMarker(result.error);
    expect(h.sentTo(address)).toHaveLength(statuses.length);
    // toStrictEqual: exactly the four keys.
    expect(h.logs.filter((entry) => entry.op === op)).toStrictEqual(entries(op, statuses));
    expect(h.logs).toHaveLength(h.requests.length);
    expectNoMarker(h.logs);
  });
});

describe("SF11 secrecy: errors about the content of an answer", () => {
  it("a list of the wrong shape, an account that is not listed, and one that is there twice", async () => {
    const entry = { key: LINK.accountKey, name: `${MARK}-ACCOUNT` };
    const lists = [
      { accounts: `${MARK}-LIST` },
      { accounts: [{ ...entry, key: `${MARK}-OTHER` }] },
      { accounts: [entry, entry] },
    ];
    const kinds: string[] = [];
    for (const over of lists) {
      const h = readerHarness({ accounts: [marked(200, over)] });
      const listed = await h.reader.listAccounts(TOKEN);
      const { balance } = await fetchAccount(h, REQUEST);
      for (const result of [listed, balance]) {
        kinds.push(result.ok ? "ok" : result.error.kind);
        if (!result.ok) expectNoMarker(result.error);
      }
      expectNoMarker(h.logs);
    }
    expect(kinds).toEqual([
      ...["invalid-response", "invalid-response"],
      ...["ok", "account-not-listed"],
      ...["invalid-response", "invalid-response"],
    ]);
  });
});

describe("SF11 secrecy: calls that send nothing", () => {
  it.each<[string, Partial<FetchRequest>, Sb1ReadError["kind"]]>([
    ["a token", { ...REQUEST, accessToken: `${MARK} AT` }, "access-refused"],
    [
      "a window",
      { ...REQUEST, window: { from: `${MARK}-FROM`, to: `${MARK}-TO` } },
      "invalid-window",
    ],
    ["a key", { ...REQUEST, link: { ...LINK, accountKey: `${MARK} KEY` } }, "invalid-link"],
  ])(
    "%s that is refused gives an error without a marker, and no log entry",
    async (_what, over, kind) => {
      const h = readerHarness();
      const { transactions, balance } = await fetchAccount(h, over);
      for (const result of [transactions, balance])
        expect(result.ok ? "ok" : result.error.kind).toBe(kind);
      expectNoMarker([transactions, balance]);
      expect(h.logs).toEqual([]);
    },
  );
});

describe("SF11 the log of fetchAccount", () => {
  it("has one entry per request in order, and attempt counts from 1 for each part", async () => {
    const h = readerHarness({
      transactions: [failure("network"), marked(502), marked(200)],
      accounts: [marked(503), marked(404)],
    });
    await fetchAccount(h, REQUEST);
    expect(h.logs).toStrictEqual([
      ...entries("transactions", [null, 502, 200]),
      ...entries("balance", [503, 404]),
    ]);
  });

  it("CL9 the longer period has an entry of its own after the balance, with attempt 1", async () => {
    const h = readerHarness({
      transactions: [failure("network"), marked(200, { errors: undefined }), marked(503)],
      accounts: [marked(503), marked(200)],
    });
    await fetchAccount(h, REQUEST);
    expect(h.logs).toStrictEqual([
      ...entries("transactions", [null, 200]),
      ...entries("balance", [503, 200]),
      ...entries("transactions", [503]),
    ]);
    expectNoMarker(h.logs);
  });

  it("counts from 1 again for the next call of the same reader", async () => {
    const h = readerHarness();
    await h.reader.listAccounts(READER.accessToken);
    await fetchAccount(h);
    await h.reader.listAccounts(READER.accessToken);
    expect(h.logs).toStrictEqual([
      ...entries("accounts", [200]),
      ...entries("transactions", [200]),
      ...entries("balance", [200]),
      ...entries("accounts", [200]),
    ]);
  });
});

describe("CL9 secrecy of the request for the longer period", () => {
  it.each<[string, Reply, Sb1ReadError["kind"] | null]>([
    ["a list", marked(200, { errors: undefined }), null],
    ["a list with errors", marked(200), null],
    [
      "no list",
      marked(200, { errors: undefined, transactions: `${MARK}-LIST` }),
      "invalid-response",
    ],
    ["a body that is not JSON", reply(200, `<${MARK}>`, HEADERS), "invalid-response"],
    ["a 401", marked(401), "access-refused"],
    ["a 404", marked(404), null],
    ["a 429", marked(429), "rate-limited"],
    ["a 503", marked(503), "server-error"],
    ["no answer", failure("timeout"), "network"],
  ])("%s: requests holds numbers and an error without a marker", async (_what, answer, kind) => {
    const h = readerHarness({ transactions: [marked(200, { errors: undefined }), answer] });
    const requests = requestsOf(await fetchAccount(h, REQUEST));
    expect(requests.stoppedBy?.kind ?? null).toBe(kind);
    expect(h.logs.map(({ op, attempt }) => [op, attempt])).toEqual([
      ["transactions", 1],
      ["balance", 1],
      ["transactions", 1],
    ]);
    expect(Object.keys(requests).sort()).toEqual(["most", "sent", "stoppedBy"]);
    expectNoMarker(requests);
    expectNoMarker(h.logs);
  });

  it("the RangeError for a wrong othersMost holds no value of the call", async () => {
    const h = readerHarness();
    const call = fetchAccount(h, { ...REQUEST, othersMost: -98_765 });
    const error: unknown = await call.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(RangeError);
    expectNoMarker(error);
    expect(`${String(error)}${inspect(error)}`).not.toMatch(/98[_,]?765/);
    expect(h.logs).toEqual([]);
  });
});
