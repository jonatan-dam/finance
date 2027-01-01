// T177 SB1 adapter, fetching: errors of a GET, what is sent again, and how the two parts of fetchAccount depend
// on each other (SPEC.md § Requests and answers, Errors of a GET; acceptance criteria SF9 and SF10; synthetic
// example G9).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, reply, type Reply } from "../../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  failed,
  fetchAccount,
  goodAnswer,
  PARTS,
  readerHarness,
} from "../../../tests/helpers/sb1-reader.js";
import type { OAuthErrorCode, Sb1ReadError } from "./index.js";

const ACCESS_REFUSED: Sb1ReadError = { kind: "access-refused" };
const NOT_JSON: Sb1ReadError = { kind: "invalid-response", detail: "json" };
const clientError = (status: number): Sb1ReadError => ({
  kind: "client-error",
  status,
  code: null,
});
const serverError = (status: number, attempts: number): Sb1ReadError => ({
  kind: "server-error",
  status,
  attempts,
});
const network = (cause: "network" | "timeout", attempts: number): Sb1ReadError => ({
  kind: "network",
  cause,
  attempts,
});
const limited = (retryAfterSeconds: number | null): Sb1ReadError => ({
  kind: "rate-limited",
  retryAfterSeconds,
});
const after = (value: string) => reply(429, "", { "retry-after": value });

type ErrorCase = {
  readonly what: string;
  /** The answers in order. */
  readonly answers: readonly Reply[];
  readonly error: Sb1ReadError;
  readonly requests: number;
};

/** The answers of G9 that end in an error, with the setup: at most 2 retries. */
const G9: readonly ErrorCase[] = [
  {
    what: "503 three times",
    answers: [reply(503), reply(503), reply(503)],
    error: serverError(503, 3),
    requests: 3,
  },
  {
    what: "no connection three times",
    answers: [failure("network"), failure("network"), failure("network")],
    error: network("network", 3),
    requests: 3,
  },
  {
    what: "no answer in time, then 401",
    answers: [failure("timeout"), reply(401)],
    error: ACCESS_REFUSED,
    requests: 2,
  },
  { what: "429 with retry-after 60", answers: [after("60")], error: limited(60), requests: 1 },
  { what: "429", answers: [reply(429)], error: limited(null), requests: 1 },
  { what: "401", answers: [reply(401)], error: ACCESS_REFUSED, requests: 1 },
  { what: "403", answers: [reply(403)], error: clientError(403), requests: 1 },
  { what: "404", answers: [reply(404)], error: clientError(404), requests: 1 },
  { what: "302", answers: [reply(302)], error: clientError(302), requests: 1 },
];

/** Every value of OAuthErrorCode; the type makes the list complete. */
const CODES = Object.keys({
  invalid_request: true,
  invalid_client: true,
  invalid_grant: true,
  unauthorized_client: true,
  unsupported_grant_type: true,
  invalid_scope: true,
} satisfies Record<OAuthErrorCode, true>) as OAuthErrorCode[];

const times = <T>(n: number, value: T): T[] => Array.from({ length: n }, () => value);

describe.each(PARTS)("SF9 errors of a GET: $name", ({ address, value, run }) => {
  const good = goodAnswer(address);

  it("G9: 503, 503, then 200 gives the value after 3 requests, each new one after a sleep", async () => {
    const { h, result } = await run([reply(503), reply(503), good]);
    expect(result).toStrictEqual({ ok: true, value });
    expect(h.sleeps).toEqual([1000, 1000]);
    const own = [address, "slept", address, "slept", address];
    expect(h.events.join(" ")).toContain(own.join(" "));
    expect(h.sentTo(address)).toHaveLength(3);
  });

  it.each(G9)("G9: $what", async ({ answers, error, requests }) => {
    const { h, result } = await run(answers);
    expect(result).toStrictEqual(failed(error));
    expect(h.sentTo(address)).toHaveLength(requests);
    expect(h.sleeps).toEqual(times(requests - 1, 1000));
  });

  it("a request that is sent again is the same request", async () => {
    const { h } = await run([failure("timeout"), reply(500), good]);
    const [first, ...others] = h.sentTo(address);
    expect(others).toStrictEqual([first, first]);
  });

  it.each<[string, readonly Reply[], Sb1ReadError, number]>([
    ["503, no answer, then 404", [reply(503), failure("timeout"), reply(404)], clientError(404), 3],
    ["503, then 429", [reply(503), after("5")], limited(5), 2],
    ["503, then a body that is no JSON", [reply(503), reply(200, "<html>")], NOT_JSON, 2],
    [
      "503, no connection, no answer in time",
      [reply(503), failure("network"), failure("timeout")],
      network("timeout", 3),
      3,
    ],
    [
      "no connection twice, then 502",
      [failure("network"), failure("network"), reply(502)],
      serverError(502, 3),
      3,
    ],
  ])("the last answer decides: %s", async (_what, answers, error, requests) => {
    const { h, result } = await run(answers);
    expect(result).toStrictEqual(failed(error));
    expect(h.sentTo(address)).toHaveLength(requests);
    expect(h.sleeps).toEqual(times(requests - 1, 1000));
  });

  it.each([199, 300, 304, 399, 400, 402, 428, 430, 499, 600])(
    "the status %i gives client-error after 1 request",
    async (status) => {
      const { h, result } = await run([reply(status), good]);
      expect(result).toStrictEqual(failed(clientError(status)));
      expect(h.sentTo(address)).toHaveLength(1);
      expect(h.sleeps).toEqual([]);
    },
  );

  it.each([500, 599])("the status %i is tried again", async (status) => {
    const { h, result } = await run([reply(status), good]);
    expect(result).toStrictEqual({ ok: true, value });
    expect(h.sentTo(address)).toHaveLength(2);
    const always = await run([reply(status)]);
    expect(always.result).toStrictEqual(failed(serverError(status, 3)));
  });

  it.each([200, 201, 299])("the status %i is read as an answer", async (status) => {
    if (!good.ok) throw new Error("the good answer is an answer");
    const { result } = await run([reply(status, good.response.body)]);
    expect(result).toStrictEqual({ ok: true, value });
  });

  it("204 without a body is an answer that is no JSON, and is not tried again", async () => {
    const { h, result } = await run([reply(204), good]);
    expect(result).toStrictEqual(failed(NOT_JSON));
    expect(h.sentTo(address)).toHaveLength(1);
  });

  it.each([
    ["0", 0],
    ["9007199254740991", 9_007_199_254_740_991],
    ["9007199254740992", null],
    ["soon", null],
    ["", null],
    ["-1", null],
    ["1.5", null],
    ["1e3", null],
    ["Sun, 01 Mar 2026 10:01:00 GMT", null],
  ])("429 with retry-after %j gives %j seconds", async (header, seconds) => {
    const { result } = await run([after(header)]);
    expect(result).toStrictEqual(failed(limited(seconds)));
  });

  it.each(CODES)("the code of client-error is null for a body with the error %s", async (code) => {
    const { result } = await run([reply(400, { error: code })]);
    expect(result).toStrictEqual(failed(clientError(400)));
    const refused = await run([reply(401, { error: code })]);
    expect(refused.result).toStrictEqual(failed(ACCESS_REFUSED));
  });

  it("with maxRetries 0 nothing is sent again", async () => {
    for (const [answer, error] of [
      [reply(503), serverError(503, 1)],
      [failure("network"), network("network", 1)],
      [failure("timeout"), network("timeout", 1)],
    ] as const) {
      const { h, result } = await run([answer, good], { maxRetries: 0 });
      expect(result).toStrictEqual(failed(error));
      expect(h.sentTo(address)).toHaveLength(1);
      expect(h.sleeps).toEqual([]);
    }
  });

  it("maxRetries and retryBackoffMs are those of the options", async () => {
    const { h, result } = await run([reply(503)], { maxRetries: 4, retryBackoffMs: 250 });
    expect(result).toStrictEqual(failed(serverError(503, 5)));
    expect(h.sentTo(address)).toHaveLength(5);
    expect(h.sleeps).toEqual([250, 250, 250, 250]);
  });
});

describe("SF10 the two parts of fetchAccount", () => {
  const refused = G9.filter(({ error }) => error.kind === "access-refused");
  const others = [
    ...G9.filter(({ error }) => error.kind !== "access-refused"),
    {
      what: "a body that is not JSON",
      answers: [reply(200, "<html>")],
      error: NOT_JSON,
      requests: 1,
    },
  ];

  it("G9 has both kinds of errors", () => {
    expect(readerHarness().requests).toEqual([]);
    expect(refused).toHaveLength(2);
    expect(others).toHaveLength(8);
  });

  it.each(refused)(
    "after $what for the transactions, the balance has the same error without a request",
    async ({ answers, requests }) => {
      const h = readerHarness({ transactions: answers });
      expect(await fetchAccount(h)).toStrictEqual({
        transactions: failed(ACCESS_REFUSED),
        balance: failed(ACCESS_REFUSED),
        requests: { sent: requests, most: null, stoppedBy: null },
      });
      expect(h.sentTo("transactions")).toHaveLength(requests);
      expect(h.sentTo("accounts")).toEqual([]);
    },
  );

  it.each(others)(
    "after $what for the transactions, the balance is still asked for",
    async ({ answers, error, requests }) => {
      const h = readerHarness({ transactions: answers });
      expect(await fetchAccount(h)).toStrictEqual({
        transactions: failed(error),
        balance: {
          ok: true,
          value: {
            accountId: "acc-001",
            body: '{"balance":1500.00,"availableBalance":-20.5,"currencyCode":"NOK"}',
          },
        },
        requests: { sent: requests, most: null, stoppedBy: null },
      });
      expect(h.sentTo("accounts")).toHaveLength(1);
      expect(h.events.at(-1)).toBe("accounts");
    },
  );

  it("each part has its own maxRetries, also when both fail", async () => {
    const h = readerHarness({ transactions: [reply(503)], accounts: [failure("timeout")] });
    expect(await fetchAccount(h)).toStrictEqual({
      transactions: failed(serverError(503, 3)),
      balance: failed(network("timeout", 3)),
      requests: { sent: 3, most: null, stoppedBy: null },
    });
    expect(h.sentTo("transactions")).toHaveLength(3);
    expect(h.sentTo("accounts")).toHaveLength(3);
    expect(h.sleeps).toEqual(times(4, 1000));
  });

  it.each(G9)(
    "after $what for the balance, the transactions stay ok",
    async ({ answers, error }) => {
      const { transactions, balance } = await fetchAccount(readerHarness({ accounts: answers }));
      expect(balance).toStrictEqual(failed(error));
      expect(transactions).toMatchObject({ ok: true });
    },
  );
});
