// T023 amendment: consent answer checks, revoke, empty fetch, fetch shape checks and statuses outside
// 2xx/4xx/5xx (SPEC.md § Consent, § Fetching, § Errors; acceptance criteria A37–A41; synthetic examples
// X37–X40). Answers follow the checked API shapes with synthetic values; the fake HTTP client records
// every request. These criteria describe merged T021 behaviour: a failure here is a SPEC/code mismatch.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BAL_ROUTE,
  balRoute,
  err,
  harness,
  item,
  LINK,
  ok,
  page,
  PROFILE,
  RAW_REF,
  reply,
  TX_ROUTE,
  txRoute,
  WINDOW,
  X21_BALANCES,
} from "../../../tests/helpers/enable-banking.js";
import { parseBalances, parseTransactions } from "./index.js";

const SHAPE = { kind: "invalid-response", detail: "shape" };
const JSON_ERROR = { kind: "invalid-response", detail: "json" };

const COMPLETE = { code: "code-syn-1", state: "s-1", expectedState: "s-1" };
const SESSION_ANSWER = {
  session_id: "sess-syn-1",
  access: { valid_until: "2026-05-30T10:00:00Z" },
  accounts: [{ uid: "uid-synth-1", currency: "NOK" }],
};
const AUTH_REQUEST = {
  aspsp: { name: "Example Bank", country: "NO" },
  validUntil: new Date("2026-05-30T10:00:00Z"),
  redirectUrl: "https://app.example/consent/callback",
  state: "s-1",
};

/** completeAuthorization against one scripted POST /sessions answer. */
async function complete(answer: unknown) {
  const h = harness();
  h.http.on("POST /sessions", reply(200, answer));
  return h.adapter.completeAuthorization(COMPLETE);
}

/** sessionStatus against one scripted GET /sessions/sess-syn-1 answer. */
async function status(answer: unknown) {
  const h = harness();
  h.http.on("GET /sessions/sess-syn-1", reply(200, answer));
  return h.adapter.sessionStatus("sess-syn-1");
}

describe("A37 consent answer checks (X37)", () => {
  it('X37: session_id "" gives "shape"', async () => {
    expect(err(await complete({ ...SESSION_ANSWER, session_id: "" }))).toEqual(SHAPE);
  });

  it('a session_id that is not a string gives "shape"', async () => {
    for (const sessionId of [7, null, { id: "sess-syn-1" }]) {
      expect(
        err(await complete({ ...SESSION_ANSWER, session_id: sessionId })),
        JSON.stringify(sessionId),
      ).toEqual(SHAPE);
    }
  });

  it('X37: access.valid_until "not-a-date" gives "shape"', async () => {
    const answer = { ...SESSION_ANSWER, access: { valid_until: "not-a-date" } };
    expect(err(await complete(answer))).toEqual(SHAPE);
  });

  it('an access.valid_until that is not a string (a number) gives "shape"', async () => {
    const answer = { ...SESSION_ANSWER, access: { valid_until: 20260530 } };
    expect(err(await complete(answer))).toEqual(SHAPE);
  });

  it('X37: accounts [{uid,currency},"x",null] gives ok with 1 account and accountsWithoutUid 2', async () => {
    const answer = {
      ...SESSION_ANSWER,
      accounts: [{ uid: "uid-synth-1", currency: "NOK" }, "x", null],
    };
    const session = ok(await complete(answer));
    expect(session.accounts).toEqual([
      { uid: "uid-synth-1", currency: "NOK", name: null, numberEnd: null, matchKey: null },
    ]);
    expect(session.accountsWithoutUid).toBe(2);
  });

  it('X37: an account with a uid and no currency gives "shape"', async () => {
    const answer = { ...SESSION_ANSWER, accounts: [{ uid: "uid-synth-2" }] };
    expect(err(await complete(answer))).toEqual(SHAPE);
  });

  it('an account with a uid and a non-string currency gives "shape" for the whole answer', async () => {
    const answer = {
      ...SESSION_ANSWER,
      accounts: [
        { uid: "uid-synth-1", currency: "NOK" },
        { uid: "uid-synth-2", currency: 7 },
      ],
    };
    expect(err(await complete(answer))).toEqual(SHAPE);
  });

  it('X37: sessionStatus with "status":7 gives "shape"', async () => {
    const answer = { status: 7, access: { valid_until: "2026-05-30T10:00:00Z" } };
    expect(err(await status(answer))).toEqual(SHAPE);
  });

  it('sessionStatus with an unparseable access.valid_until gives "shape"', async () => {
    const answer = { status: "AUTHORIZED", access: { valid_until: "not-a-date" } };
    expect(err(await status(answer))).toEqual(SHAPE);
  });

  it('startAuthorization with a url that is not a string gives "shape"', async () => {
    for (const url of [7, null, { href: "https://bank.example/authorize" }]) {
      const h = harness();
      h.http.on("POST /auth", reply(200, { url }));
      expect(err(await h.adapter.startAuthorization(AUTH_REQUEST)), JSON.stringify(url)).toEqual(
        SHAPE,
      );
    }
  });
});

describe("A38 revokeSession returns ok null for any 2xx answer (X39)", () => {
  it('X39: 204 with body "" gives ok null', async () => {
    const h = harness();
    h.http.on("DELETE /sessions/sess-syn-1", reply(204, ""));
    expect(ok(await h.adapter.revokeSession("sess-syn-1"))).toBeNull();
    expect(h.http.requests).toHaveLength(1);
  });

  it('X39: 200 with the non-JSON body "done" gives ok null', async () => {
    const h = harness();
    h.http.on("DELETE /sessions/sess-syn-1", reply(200, "done"));
    expect(ok(await h.adapter.revokeSession("sess-syn-1"))).toBeNull();
  });

  it("another 2xx status (202) with a non-JSON body gives ok null", async () => {
    const h = harness();
    h.http.on("DELETE /sessions/sess-syn-1", reply(202, "<accepted>"));
    expect(ok(await h.adapter.revokeSession("sess-syn-1"))).toBeNull();
  });
});

describe("A39 fetchAccounts([], window) does no work (X39)", () => {
  it("X39: returns [], sends no request and calls signer.sign zero times", async () => {
    const h = harness();
    expect(await h.adapter.fetchAccounts([], WINDOW)).toEqual([]);
    expect(h.http.requests).toHaveLength(0);
    expect(h.signer.inputs).toHaveLength(0);
  });
});

describe("A40 shape checks during fetchAccounts (X40)", () => {
  const BALANCES = JSON.stringify(X21_BALANCES);

  it('X40: a transactions page [1,2] (JSON, not an object) gives "shape"', async () => {
    const h = harness();
    h.http.on(TX_ROUTE, reply(200, "[1,2]")).on(BAL_ROUTE, reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(fetch?.transactions).toEqual({ ok: false, error: SHAPE });
  });

  it('a transactions page that is JSON null or a string gives "shape"', async () => {
    for (const body of ["null", '"page"']) {
      const h = harness();
      h.http.on(TX_ROUTE, reply(200, body)).on(BAL_ROUTE, reply(200, BALANCES));
      const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
      expect(fetch?.transactions, body).toEqual({ ok: false, error: SHAPE });
    }
  });

  it('X40: continuation_key 5 (neither string, null nor absent) gives "shape"', async () => {
    for (const key of [5, true, { next: "k1" }]) {
      const h = harness();
      h.http
        .on(TX_ROUTE, reply(200, { transactions: [], continuation_key: key }))
        .on(BAL_ROUTE, reply(200, BALANCES));
      const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
      expect(fetch?.transactions, JSON.stringify(key)).toEqual({ ok: false, error: SHAPE });
    }
  });

  it('a transactions page that is not JSON gives "json"', async () => {
    const h = harness();
    h.http.on(TX_ROUTE, reply(200, "not json")).on(BAL_ROUTE, reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(fetch?.transactions).toEqual({ ok: false, error: JSON_ERROR });
  });

  it('X40: a page {"continuation_key":null} without transactions succeeds with 1 body; parsing it gives "shape"', async () => {
    const body = '{"continuation_key":null}';
    const h = harness();
    h.http.on(TX_ROUTE, reply(200, body)).on(BAL_ROUTE, reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    if (fetch === undefined) throw new Error("no AccountFetch");
    const raw = ok(fetch.transactions);
    expect(raw.pages).toEqual([body]);
    expect(h.http.to(TX_ROUTE)).toHaveLength(1);
    expect(err(parseTransactions(raw, RAW_REF, PROFILE))).toEqual(SHAPE);
  });

  it('X40: a balances body {"other":1} succeeds at fetch level; parsing it gives "shape"', async () => {
    const body = '{"other":1}';
    const h = harness();
    h.http.on(TX_ROUTE, reply(200, page([item()], null))).on(BAL_ROUTE, reply(200, body));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    if (fetch === undefined) throw new Error("no AccountFetch");
    const raw = ok(fetch.balances);
    expect(raw).toEqual({ accountId: "acc-001", body });
    expect(err(parseBalances(raw, RAW_REF, PROFILE))).toEqual(SHAPE);
  });

  it("a balances body that is JSON of any shape succeeds at fetch level", async () => {
    for (const body of ["[1,2]", "null", "7", '"text"']) {
      const h = harness();
      h.http.on(TX_ROUTE, reply(200, page([item()], null))).on(BAL_ROUTE, reply(200, body));
      const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
      expect(fetch?.balances, body).toEqual({ ok: true, value: { accountId: "acc-001", body } });
    }
  });

  it('a balances body that is not JSON gives "json"', async () => {
    const h = harness();
    h.http.on(TX_ROUTE, reply(200, page([item()], null))).on(BAL_ROUTE, reply(200, "not json"));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(fetch?.balances).toEqual({ ok: false, error: JSON_ERROR });
  });
});

describe("A41 a status outside 2xx, 4xx and 5xx is client-error, never retried (X38)", () => {
  const LINK_2 = { accountId: "acc-002", uid: "uid-synth-2" };
  const BALANCES = JSON.stringify(X21_BALANCES);

  /** Two links; acc-001's transactions GET answers `statusCode` with `body`; everything else succeeds. */
  async function otherStatus(statusCode: number, body: unknown) {
    const h = harness();
    h.http
      .on(TX_ROUTE, reply(statusCode, body))
      .on(BAL_ROUTE, reply(200, BALANCES))
      .on(txRoute(LINK_2.uid), reply(200, page([item()], null)))
      .on(balRoute(LINK_2.uid), reply(200, BALANCES));
    const result = await h.adapter.fetchAccounts([LINK, LINK_2], WINDOW);
    return { h, result };
  }

  it('X38: 302 with {"error":"SYN_EXPIRED"} gives client-error 302 "SYN_EXPIRED"; 1 request, no sleep; the rest is still fetched', async () => {
    const { h, result } = await otherStatus(302, { error: "SYN_EXPIRED" });
    expect(result[0]?.transactions).toEqual({
      ok: false,
      error: { kind: "client-error", status: 302, code: "SYN_EXPIRED" },
    });
    expect(h.http.to(TX_ROUTE)).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
    expect(h.http.to(BAL_ROUTE)).toHaveLength(1);
    expect(h.http.to(txRoute(LINK_2.uid))).toHaveLength(1);
    expect(h.http.to(balRoute(LINK_2.uid))).toHaveLength(1);
    expect(result[0]?.balances.ok).toBe(true);
    expect(result[1]?.transactions.ok).toBe(true);
    expect(result[1]?.balances.ok).toBe(true);
  });

  it('X38: 101 with body "" gives client-error 101 with code null; 1 request, no sleep', async () => {
    const { h, result } = await otherStatus(101, "");
    expect(result[0]?.transactions).toEqual({
      ok: false,
      error: { kind: "client-error", status: 101, code: null },
    });
    expect(h.http.to(TX_ROUTE)).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });

  it("304 and 600 give client-error after one request; a rate-limit code does not change that", async () => {
    for (const statusCode of [304, 600]) {
      for (const [body, code] of [
        [{ error: "SYN_LIMIT" }, "SYN_LIMIT"],
        [{ message: "no error code" }, null],
      ] as const) {
        const { h, result } = await otherStatus(statusCode, body);
        const what = `${String(statusCode)} ${JSON.stringify(body)}`;
        expect(result[0]?.transactions, what).toEqual({
          ok: false,
          error: { kind: "client-error", status: statusCode, code },
        });
        expect(h.http.to(TX_ROUTE), what).toHaveLength(1);
        expect(h.sleeps, what).toEqual([]);
        expect(result[1]?.transactions.ok, what).toBe(true);
      }
    }
  });

  it('a POST answered 302 {"error":"SYN_LIMIT"} gives client-error 302 "SYN_LIMIT" after one request', async () => {
    const h = harness();
    h.http.on("POST /auth", reply(302, { error: "SYN_LIMIT" }));
    expect(err(await h.adapter.startAuthorization(AUTH_REQUEST))).toEqual({
      kind: "client-error",
      status: 302,
      code: "SYN_LIMIT",
    });
    expect(h.http.requests).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });
});
