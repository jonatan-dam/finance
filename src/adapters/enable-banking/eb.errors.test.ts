// T021 Enable Banking adapter: errors, retries and rate limits (SPEC.md § Errors, retries and rate
// limits; acceptance criteria A10, A11, A12, A14 and A16; synthetic examples X13, X14, X15, X16 and
// X18). Shared setup: maxRetries 2, retryBackoffMs 1000, rateLimitedCodes ["SYN_LIMIT"],
// consentExpiredCodes ["SYN_EXPIRED"]. The fake sleep records every wait.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BAL_ROUTE,
  err,
  harness,
  item,
  LINK,
  ok,
  page,
  reply,
  TX_ROUTE,
  transport,
  WINDOW,
  type Harness,
  type Reply,
} from "../../../tests/helpers/enable-banking.js";
import type { EbResult } from "./index.js";

const BALANCES = JSON.stringify({ balances: [] });
const PAGE = page([item()], null);
const SESSION_GET = "GET /sessions/sess-syn-1";
const STATUS_OK = reply(200, {
  status: "AUTHORIZED",
  access: { valid_until: "2026-05-30T10:00:00Z" },
});

/** The transactions result of one account fetch, with the balances answered 200. */
async function fetchTx(h: Harness, ...replies: Reply[]): Promise<EbResult<unknown>> {
  h.http.on(TX_ROUTE, ...replies).on(BAL_ROUTE, reply(200, BALANCES));
  const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
  if (fetch === undefined) throw new Error("no fetch result");
  return fetch.transactions;
}

/** The four single-request operations that send POST or DELETE, each with its route. */
const WRITES: { name: string; route: string; run: (h: Harness) => Promise<EbResult<unknown>> }[] = [
  {
    name: "startAuthorization (POST /auth)",
    route: "POST /auth",
    run: (h) =>
      h.adapter.startAuthorization({
        aspsp: { name: "Example Bank", country: "NO" },
        validUntil: new Date("2026-05-30T10:00:00Z"),
        redirectUrl: "https://app.example/consent/callback",
        state: "s-1",
      }),
  },
  {
    name: "completeAuthorization (POST /sessions)",
    route: "POST /sessions",
    run: (h) =>
      h.adapter.completeAuthorization({ code: "c-1", state: "s-1", expectedState: "s-1" }),
  },
  {
    name: "revokeSession (DELETE /sessions/{id})",
    route: "DELETE /sessions/sess-syn-1",
    run: (h) => h.adapter.revokeSession("sess-syn-1"),
  },
];

describe("A10 a GET answered with 5xx or a transport failure is retried, at most maxRetries times", () => {
  it("X13: transactions 503, 503, 200 succeeds after 3 attempts with 2 sleeps of 1000 ms", async () => {
    const h = harness();
    const result = await fetchTx(h, reply(503), reply(503), reply(200, PAGE));
    expect(ok(result)).toEqual({ accountId: "acc-001", window: WINDOW, pages: [PAGE] });
    expect(h.http.to(TX_ROUTE)).toHaveLength(3);
    expect(h.sleeps).toEqual([1000, 1000]);
  });

  it("X14: transactions 503 three times gives server-error 503 with attempts 3", async () => {
    const h = harness();
    const result = await fetchTx(h, reply(503), reply(503), reply(503), reply(200, PAGE));
    expect(err(result)).toEqual({ kind: "server-error", status: 503, attempts: 3 });
    expect(h.http.to(TX_ROUTE)).toHaveLength(3);
    expect(h.sleeps).toEqual([1000, 1000]);
  });

  it("transport failures are retried; exhaustion gives network with the cause and attempts 3", async () => {
    for (const cause of ["network", "timeout"] as const) {
      const h = harness();
      const result = await fetchTx(
        h,
        transport(cause),
        transport(cause),
        transport(cause),
        reply(200, PAGE),
      );
      expect(err(result), cause).toEqual({ kind: "network", cause, attempts: 3 });
      expect(h.http.to(TX_ROUTE)).toHaveLength(3);
      expect(h.sleeps).toEqual([1000, 1000]);
    }
  });

  it("a transport failure then a 5xx then 200 succeeds", async () => {
    const h = harness();
    const result = await fetchTx(h, transport("timeout"), reply(500), reply(200, PAGE));
    expect(ok(result)).toEqual({ accountId: "acc-001", window: WINDOW, pages: [PAGE] });
    expect(h.sleeps).toEqual([1000, 1000]);
  });

  it("the wait is options.retryBackoffMs, and the attempts follow options.maxRetries", async () => {
    const h = harness({ options: { maxRetries: 4, retryBackoffMs: 250 } });
    const result = await fetchTx(h, ...Array.from({ length: 6 }, () => reply(502)));
    expect(err(result)).toEqual({ kind: "server-error", status: 502, attempts: 5 });
    expect(h.http.to(TX_ROUTE)).toHaveLength(5);
    expect(h.sleeps).toEqual([250, 250, 250, 250]);
  });

  it("maxRetries 0: one attempt, no sleep, attempts 1", async () => {
    const h = harness({ options: { maxRetries: 0 } });
    const result = await fetchTx(h, reply(503), reply(200, PAGE));
    expect(err(result)).toEqual({ kind: "server-error", status: 503, attempts: 1 });
    expect(h.http.to(TX_ROUTE)).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });

  it("a second page is retried on its own and keeps its continuation_key", async () => {
    const h = harness();
    const result = await fetchTx(h, reply(200, page([item()], "k1")), reply(503), reply(200, PAGE));
    expect(ok(result)).toEqual({
      accountId: "acc-001",
      window: WINDOW,
      pages: [page([item()], "k1"), PAGE],
    });
    const keys = h.http
      .to(TX_ROUTE)
      .map((r) => new URL(r.url).searchParams.get("continuation_key"));
    expect(keys).toEqual([null, "k1", "k1"]);
    expect(h.sleeps).toEqual([1000]);
  });

  it("balances GET is retried the same way", async () => {
    const h = harness();
    h.http
      .on(TX_ROUTE, reply(200, PAGE))
      .on(BAL_ROUTE, transport("network"), reply(504), reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(fetch?.balances).toEqual({ ok: true, value: { accountId: "acc-001", body: BALANCES } });
    expect(h.http.to(BAL_ROUTE)).toHaveLength(3);
    expect(h.sleeps).toEqual([1000, 1000]);
  });

  it("sessionStatus GET is retried the same way", async () => {
    const h = harness();
    h.http.on(SESSION_GET, reply(500), transport("timeout"), STATUS_OK);
    expect(ok(await h.adapter.sessionStatus("sess-syn-1")).active).toBe(true);
    expect(h.http.requests).toHaveLength(3);
    expect(h.sleeps).toEqual([1000, 1000]);

    const out = harness();
    out.http.on(SESSION_GET, transport("timeout"), transport("timeout"), transport("timeout"));
    expect(err(await out.adapter.sessionStatus("sess-syn-1"))).toEqual({
      kind: "network",
      cause: "timeout",
      attempts: 3,
    });
  });
});

describe("A11 POST and DELETE are sent once, never retried, whatever the failure", () => {
  const failures: [string, Reply, unknown][] = [
    ["503", reply(503), { kind: "server-error", status: 503, attempts: 1 }],
    ["500", reply(500), { kind: "server-error", status: 500, attempts: 1 }],
    ["network", transport("network"), { kind: "network", cause: "network", attempts: 1 }],
    ["timeout", transport("timeout"), { kind: "network", cause: "timeout", attempts: 1 }],
    ["429", reply(429), { kind: "rate-limited", retryAfterSeconds: null }],
    [
      "404",
      reply(404, { error: "SYN_OTHER" }),
      { kind: "client-error", status: 404, code: "SYN_OTHER" },
    ],
  ];
  for (const op of WRITES) {
    for (const [name, failure, expected] of failures) {
      it(`${op.name}: ${name} gives its error after 1 request and no sleep`, async () => {
        const h = harness();
        h.http.on(op.route, failure, failure, reply(200, {}));
        expect(err(await op.run(h))).toEqual(expected);
        expect(h.http.requests).toHaveLength(1);
        expect(h.sleeps).toEqual([]);
      });
    }
  }
});

describe("A12 429, or a 4xx with a rate-limit code, gives rate-limited after one request and no sleep", () => {
  it("X15: 429 with retry-after 120 gives rate-limited 120, 1 request, no sleep", async () => {
    const h = harness();
    const result = await fetchTx(h, reply(429, {}, { "retry-after": "120" }), reply(200, PAGE));
    expect(err(result)).toEqual({ kind: "rate-limited", retryAfterSeconds: 120 });
    expect(h.http.to(TX_ROUTE)).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });

  it("X16: 400 with body error SYN_LIMIT and no header gives rate-limited null", async () => {
    const h = harness();
    const result = await fetchTx(h, reply(400, { error: "SYN_LIMIT", message: "limit" }));
    expect(err(result)).toEqual({ kind: "rate-limited", retryAfterSeconds: null });
    expect(h.http.to(TX_ROUTE)).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });

  it("a rate-limit code is recognised under any 4xx status", async () => {
    for (const status of [401, 403, 404, 422]) {
      const h = harness();
      const result = await fetchTx(h, reply(status, { error: "SYN_LIMIT" }));
      expect(err(result), String(status)).toEqual({
        kind: "rate-limited",
        retryAfterSeconds: null,
      });
    }
  });

  it("the codes come from options.rateLimitedCodes", async () => {
    const h = harness({ options: { rateLimitedCodes: ["SYN_OTHER_LIMIT"] } });
    expect(err(await fetchTx(h, reply(400, { error: "SYN_OTHER_LIMIT" })))).toEqual({
      kind: "rate-limited",
      retryAfterSeconds: null,
    });
    const h2 = harness({ options: { rateLimitedCodes: ["SYN_OTHER_LIMIT"] } });
    expect(err(await fetchTx(h2, reply(400, { error: "SYN_LIMIT" })))).toEqual({
      kind: "client-error",
      status: 400,
      code: "SYN_LIMIT",
    });
  });

  const headers: [string, Record<string, string>, number | null][] = [
    ["absent", {}, null],
    ['"0"', { "retry-after": "0" }, 0],
    ['"120"', { "retry-after": "120" }, 120],
    ['"-5"', { "retry-after": "-5" }, null],
    ['"1.5"', { "retry-after": "1.5" }, null],
    ['"abc"', { "retry-after": "abc" }, null],
    ['""', { "retry-after": "" }, null],
    ["an HTTP date", { "retry-after": "Sun, 01 Mar 2026 00:02:00 GMT" }, null],
  ];
  for (const [name, h429, expected] of headers) {
    it(`retry-after ${name} gives retryAfterSeconds ${String(expected)}`, async () => {
      const h = harness();
      expect(err(await fetchTx(h, reply(429, {}, h429))).valueOf()).toEqual({
        kind: "rate-limited",
        retryAfterSeconds: expected,
      });
    });
  }

  it("429 is rate-limited even when the body carries a consent-expired code (mapping order)", async () => {
    const h = harness();
    expect(err(await fetchTx(h, reply(429, { error: "SYN_EXPIRED" })))).toEqual({
      kind: "rate-limited",
      retryAfterSeconds: null,
    });
  });

  it("sessionStatus: 429 is not retried", async () => {
    const h = harness();
    h.http.on(SESSION_GET, reply(429), STATUS_OK);
    expect(err(await h.adapter.sessionStatus("sess-syn-1"))).toEqual({
      kind: "rate-limited",
      retryAfterSeconds: null,
    });
    expect(h.http.requests).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });
});

describe("A14 any other 4xx gives client-error with the status and the body's error code; no retry", () => {
  it("X18: 404 with error SYN_OTHER gives client-error 404 SYN_OTHER after 1 request", async () => {
    const h = harness();
    const result = await fetchTx(h, reply(404, { error: "SYN_OTHER" }), reply(200, PAGE));
    expect(err(result)).toEqual({ kind: "client-error", status: 404, code: "SYN_OTHER" });
    expect(h.http.to(TX_ROUTE)).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });

  const bodies: [string, string, string | null][] = [
    ["a JSON body without error", JSON.stringify({ message: "nope", code: 400 }), null],
    ["an empty body", "", null],
    ["a body that is not JSON", "<html>Bad request</html>", null],
    [
      "a full error body (message, code and detail are ignored)",
      JSON.stringify({ message: "m", code: 422, error: "SYN_VALIDATION", detail: { x: 1 } }),
      "SYN_VALIDATION",
    ],
  ];
  for (const [name, body, code] of bodies) {
    it(`${name} gives code ${String(code)}`, async () => {
      const h = harness();
      const result = await fetchTx(h, reply(422, body));
      expect(err(result)).toEqual({ kind: "client-error", status: 422, code });
      expect(h.http.to(TX_ROUTE)).toHaveLength(1);
    });
  }

  it("the status is kept as delivered across 4xx statuses (400, 401, 403, 404, 409, 499)", async () => {
    for (const status of [400, 401, 403, 404, 409, 499]) {
      const h = harness();
      expect(err(await fetchTx(h, reply(status, { error: "SYN_OTHER" }))), String(status)).toEqual({
        kind: "client-error",
        status,
        code: "SYN_OTHER",
      });
    }
  });
});

describe("A16 a 2xx body that is not JSON gives invalid-response json; missing fields give shape", () => {
  it("transactions and balances: a non-JSON 2xx body gives invalid-response json, not retried", async () => {
    const h = harness();
    h.http
      .on(TX_ROUTE, reply(200, "not json"), reply(200, PAGE))
      .on(BAL_ROUTE, reply(200, "{broken"), reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(fetch?.transactions).toEqual({
      ok: false,
      error: { kind: "invalid-response", detail: "json" },
    });
    expect(fetch?.balances).toEqual({
      ok: false,
      error: { kind: "invalid-response", detail: "json" },
    });
    expect(h.http.requests).toHaveLength(2);
    expect(h.sleeps).toEqual([]);
  });

  it("every operation: a non-JSON 2xx body gives invalid-response json", async () => {
    for (const op of [
      ...WRITES.filter((w) => !w.route.startsWith("DELETE")),
      {
        name: "sessionStatus",
        route: SESSION_GET,
        run: (h: Harness) => h.adapter.sessionStatus("sess-syn-1"),
      },
    ]) {
      const h = harness();
      h.http.on(op.route, reply(200, "<html>ok</html>"));
      expect(err(await op.run(h)), op.name).toEqual({ kind: "invalid-response", detail: "json" });
      expect(h.http.requests).toHaveLength(1);
    }
  });

  it("startAuthorization: an answer without url gives invalid-response shape", async () => {
    for (const body of [{}, { authorization_id: "auth-syn-1" }, [], null]) {
      const h = harness();
      h.http.on("POST /auth", reply(200, JSON.stringify(body)));
      const op = WRITES[0];
      if (op === undefined) throw new Error("no op");
      expect(err(await op.run(h)), JSON.stringify(body)).toEqual({
        kind: "invalid-response",
        detail: "shape",
      });
    }
  });

  it("sessionStatus: a JSON body that is not an object gives invalid-response shape", async () => {
    for (const body of ["[]", "null", '"AUTHORIZED"', "42"]) {
      const h = harness();
      h.http.on(SESSION_GET, reply(200, body));
      expect(err(await h.adapter.sessionStatus("sess-syn-1")), body).toEqual({
        kind: "invalid-response",
        detail: "shape",
      });
    }
  });

  it("other 2xx statuses (201, 204 with a JSON body) are successes", async () => {
    const h = harness();
    h.http.on(
      SESSION_GET,
      reply(203, { status: "AUTHORIZED", access: { valid_until: "2026-05-30T10:00:00Z" } }),
    );
    expect(ok(await h.adapter.sessionStatus("sess-syn-1")).active).toBe(true);
    const h2 = harness();
    h2.http.on("POST /auth", reply(201, { url: "https://bank.example/authorize" }));
    const op = WRITES[0];
    if (op === undefined) throw new Error("no op");
    expect(ok(await op.run(h2))).toEqual({ url: "https://bank.example/authorize" });
  });
});
