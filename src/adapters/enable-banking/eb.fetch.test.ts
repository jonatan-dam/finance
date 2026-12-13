// T021 Enable Banking adapter: fetching (SPEC.md § Fetching; acceptance criteria A3, A7, A8, A9, A13
// and A15; synthetic examples X10, X11, X12, X17 and X29). Shared setup: link acc-001 / uid-synth-1,
// window 2026-03-01..2026-03-31, maxPages 3, maxRetries 2.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALLOWED_ROUTES,
  BAL_ROUTE,
  balRoute,
  BASE_URL,
  err,
  FakeHttp,
  harness,
  item,
  LINK,
  OPTIONS,
  ok,
  page,
  pathOf,
  PROFILE,
  RAW_REF,
  reply,
  routeOf,
  TX_ROUTE,
  txRoute,
  WINDOW,
} from "../../../tests/helpers/enable-banking.js";
import { parseTransactions } from "./index.js";

const BALANCES = JSON.stringify({ balances: [] });

describe("A3 every URL starts with baseUrl, and only the six method and path pairs are sent", () => {
  it("across every operation, each request matches one of the six pairs under baseUrl", async () => {
    const h = harness();
    h.http
      .on("POST /auth", reply(200, { url: "https://bank.example/authorize" }))
      .on(
        "POST /sessions",
        reply(200, {
          session_id: "sess-syn-1",
          access: { valid_until: "2026-05-30T10:00:00Z" },
          accounts: [{ uid: LINK.uid, currency: "NOK" }],
        }),
      )
      .on(TX_ROUTE, reply(503), reply(200, page([item()], "k1")), reply(200, page([], null)))
      .on(BAL_ROUTE, reply(200, BALANCES));
    await h.adapter.startAuthorization({
      aspsp: { name: "Example Bank", country: "NO" },
      validUntil: new Date("2026-05-30T10:00:00Z"),
      redirectUrl: "https://app.example/consent/callback",
      state: "s-1",
    });
    await h.adapter.completeAuthorization({ code: "c-1", state: "s-1", expectedState: "s-1" });
    await h.adapter.sessionStatus("sess-syn-1");
    await h.adapter.revokeSession("sess-syn-1");
    await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(h.http.requests.length).toBeGreaterThanOrEqual(8);
    for (const req of h.http.requests) {
      expect(req.url.startsWith(`${BASE_URL}/`), req.url).toBe(true);
      const allowed = ALLOWED_ROUTES.some(
        (r) => r.method === req.method && r.path.test(pathOf(req)),
      );
      expect(allowed, routeOf(req)).toBe(true);
    }
  });

  it("a different baseUrl (with a path) is used as given, for every request", async () => {
    const base = "https://other-aggregator.example/api";
    const h = harness({ options: { baseUrl: base } });
    await h.adapter.sessionStatus("sess-syn-1");
    await h.adapter.revokeSession("sess-syn-1");
    await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(h.http.requests.map((r) => `${r.method} ${r.url.split("?")[0] ?? ""}`)).toEqual([
      `GET ${base}/sessions/sess-syn-1`,
      `DELETE ${base}/sessions/sess-syn-1`,
      `GET ${base}/accounts/uid-synth-1/transactions`,
      `GET ${base}/accounts/uid-synth-1/balances`,
    ]);
  });

  it("every request carries timeoutMs = options.requestTimeoutMs (§ Public API, HttpRequest)", async () => {
    const h = harness({ options: { requestTimeoutMs: 2500 } });
    await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(h.http.requests.length).toBeGreaterThan(0);
    for (const req of h.http.requests) expect(req.timeoutMs).toBe(2500);
  });
});

describe("A7 fetchAccounts follows continuation_key; query is date_from, date_to and the key only", () => {
  it("X10: two pages; the second GET carries continuation_key=k1; the parsed batch has 3 transactions", async () => {
    const page1 = page([item({ entry_reference: "r1" }), item({ entry_reference: "r2" })], "k1");
    const page2 = page([item({ entry_reference: "r3" })]);
    const h = harness();
    h.http.on(TX_ROUTE, reply(200, page1), reply(200, page2)).on(BAL_ROUTE, reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    const tx = h.http.to(TX_ROUTE);
    expect(tx).toHaveLength(2);
    const first = new URL(tx[0]?.url ?? "");
    const second = new URL(tx[1]?.url ?? "");
    expect([...first.searchParams.keys()].sort()).toEqual(["date_from", "date_to"]);
    expect(first.searchParams.get("date_from")).toBe("2026-03-01");
    expect(first.searchParams.get("date_to")).toBe("2026-03-31");
    expect([...second.searchParams.keys()].sort()).toEqual([
      "continuation_key",
      "date_from",
      "date_to",
    ]);
    expect(second.searchParams.get("continuation_key")).toBe("k1");
    expect(second.searchParams.get("date_from")).toBe("2026-03-01");
    expect(second.searchParams.get("date_to")).toBe("2026-03-31");
    if (fetch === undefined) throw new Error("no fetch result");
    const raw = ok(fetch.transactions);
    expect(raw).toEqual({ accountId: "acc-001", window: WINDOW, pages: [page1, page2] });
    const parsed = ok(parseTransactions(raw, RAW_REF, PROFILE));
    expect(parsed.batch.transactions.map((t) => t.fields.entry_reference)).toEqual([
      "r1",
      "r2",
      "r3",
    ]);
  });

  it("X29: a page whose continuation_key is null ends the fetch after 1 GET", async () => {
    const page1 = page([item()], null);
    const h = harness();
    h.http.on(TX_ROUTE, reply(200, page1)).on(BAL_ROUTE, reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(h.http.to(TX_ROUTE)).toHaveLength(1);
    expect(
      ok(fetch?.transactions ?? { ok: false, error: { kind: "invalid-window" } }).pages,
    ).toEqual([page1]);
  });

  it('a page whose continuation_key is "" or absent ends the fetch too', async () => {
    for (const last of [page([item()], ""), page([item()])]) {
      const h = harness();
      h.http.on(TX_ROUTE, reply(200, last)).on(BAL_ROUTE, reply(200, BALANCES));
      const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
      expect(h.http.to(TX_ROUTE), last).toHaveLength(1);
      expect(fetch?.transactions).toEqual({
        ok: true,
        value: { accountId: "acc-001", window: WINDOW, pages: [last] },
      });
    }
  });

  it("each later request carries the previous page's key, and pages hold the bodies in request order", async () => {
    const bodies = [page([item()], "k1"), page([item()], "k2"), page([item()], null)];
    const h = harness();
    h.http.on(TX_ROUTE, ...bodies.map((b) => reply(200, b))).on(BAL_ROUTE, reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    const keys = h.http
      .to(TX_ROUTE)
      .map((r) => new URL(r.url).searchParams.get("continuation_key"));
    expect(keys).toEqual([null, "k1", "k2"]);
    expect(fetch?.transactions).toEqual({
      ok: true,
      value: { accountId: "acc-001", window: WINDOW, pages: bodies },
    });
  });

  it("a key with reserved characters is percent-encoded and arrives unchanged", async () => {
    const key = "k/1 &date_from=1999-01-01+x";
    const h = harness();
    h.http
      .on(TX_ROUTE, reply(200, page([item()], key)), reply(200, page([], null)))
      .on(BAL_ROUTE, reply(200, BALANCES));
    await h.adapter.fetchAccounts([LINK], WINDOW);
    const second = new URL(h.http.to(TX_ROUTE)[1]?.url ?? "");
    expect(second.searchParams.getAll("continuation_key")).toEqual([key]);
    expect(second.searchParams.getAll("date_from")).toEqual(["2026-03-01"]);
    expect([...second.searchParams.keys()].sort()).toEqual([
      "continuation_key",
      "date_from",
      "date_to",
    ]);
  });

  it("the account uid is percent-encoded as one path segment", async () => {
    const uid = "uid/syn 1?x#";
    const h = harness();
    await h.adapter.fetchAccounts([{ accountId: "acc-001", uid }], WINDOW);
    const paths = h.http.requests.map(pathOf);
    expect(paths).toHaveLength(2);
    for (const [i, suffix] of ["/transactions", "/balances"].entries()) {
      const path = paths[i] ?? "";
      expect(path.startsWith("/accounts/") && path.endsWith(suffix), path).toBe(true);
      const segment = path.slice("/accounts/".length, path.length - suffix.length);
      expect(segment).not.toMatch(/[/?# ]/);
      expect(decodeURIComponent(segment)).toBe(uid);
    }
  });

  it("for each account the transactions come first, then the balances; accounts in link order", async () => {
    const http = new FakeHttp();
    const links = [
      { accountId: "acc-001", uid: "uid-a" },
      { accountId: "acc-002", uid: "uid-b" },
    ];
    for (const l of links)
      http.on(txRoute(l.uid), reply(200, page([], null))).on(balRoute(l.uid), reply(200, BALANCES));
    const h = harness({ http });
    const result = await h.adapter.fetchAccounts(links, WINDOW);
    expect(h.http.requests.map(routeOf)).toEqual([
      txRoute("uid-a"),
      balRoute("uid-a"),
      txRoute("uid-b"),
      balRoute("uid-b"),
    ]);
    expect(result.map((r) => r.accountId)).toEqual(["acc-001", "acc-002"]);
    expect(result[1]?.balances).toEqual({
      ok: true,
      value: { accountId: "acc-002", body: BALANCES },
    });
  });

  it("no links gives an empty result and no request", async () => {
    const h = harness();
    expect(await h.adapter.fetchAccounts([], WINDOW)).toEqual([]);
    expect(h.http.requests).toHaveLength(0);
  });
});

describe("A8 a repeated key gives pagination-loop; more than maxPages pages gives pagination-limit", () => {
  it("X11: page 1 key k1, page 2 key k1 gives pagination-loop after 2 requests", async () => {
    const h = harness();
    h.http
      .on(TX_ROUTE, reply(200, page([item()], "k1")), reply(200, page([item()], "k1")))
      .on(BAL_ROUTE, reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(fetch?.transactions).toEqual({ ok: false, error: { kind: "pagination-loop" } });
    expect(h.http.to(TX_ROUTE)).toHaveLength(2);
  });

  it("a key seen two pages earlier is a loop too (k1, k2, k1)", async () => {
    const h = harness({ options: { maxPages: 10 } });
    h.http
      .on(
        TX_ROUTE,
        reply(200, page([], "k1")),
        reply(200, page([], "k2")),
        reply(200, page([], "k1")),
      )
      .on(BAL_ROUTE, reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(fetch?.transactions).toEqual({ ok: false, error: { kind: "pagination-loop" } });
    expect(h.http.to(TX_ROUTE)).toHaveLength(3);
  });

  it("keys are per account: the same key on two accounts is not a loop", async () => {
    const http = new FakeHttp();
    for (const uid of ["uid-a", "uid-b"])
      http
        .on(txRoute(uid), reply(200, page([], "k1")), reply(200, page([], null)))
        .on(balRoute(uid), reply(200, BALANCES));
    const h = harness({ http });
    const result = await h.adapter.fetchAccounts(
      [
        { accountId: "acc-001", uid: "uid-a" },
        { accountId: "acc-002", uid: "uid-b" },
      ],
      WINDOW,
    );
    for (const r of result) expect(r.transactions.ok, r.accountId).toBe(true);
  });

  it("X12: pages 1–3 all carry a new key gives pagination-limit (pages 3) after 3 requests", async () => {
    const h = harness();
    h.http
      .on(
        TX_ROUTE,
        reply(200, page([item()], "k1")),
        reply(200, page([item()], "k2")),
        reply(200, page([item()], "k3")),
        reply(200, page([item()], null)),
      )
      .on(BAL_ROUTE, reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(fetch?.transactions).toEqual({
      ok: false,
      error: { kind: "pagination-limit", pages: OPTIONS.maxPages },
    });
    expect(h.http.to(TX_ROUTE)).toHaveLength(3);
  });

  it("exactly maxPages pages, the last without a key, is a success", async () => {
    const bodies = [page([], "k1"), page([], "k2"), page([], null)];
    const h = harness();
    h.http.on(TX_ROUTE, ...bodies.map((b) => reply(200, b))).on(BAL_ROUTE, reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(
      ok(fetch?.transactions ?? { ok: false, error: { kind: "invalid-window" } }).pages,
    ).toEqual(bodies);
  });

  it("maxPages 1: a first page with a key gives pagination-limit (pages 1) after 1 request", async () => {
    const h = harness({ options: { maxPages: 1 } });
    h.http.on(TX_ROUTE, reply(200, page([], "k1")), reply(200, page([], null)));
    h.http.on(BAL_ROUTE, reply(200, BALANCES));
    const [fetch] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(fetch?.transactions).toEqual({
      ok: false,
      error: { kind: "pagination-limit", pages: 1 },
    });
    expect(h.http.to(TX_ROUTE)).toHaveLength(1);
  });
});

describe("A9 window.from > window.to gives invalid-window for every account and no request", () => {
  it("two accounts, from 2026-03-31 to 2026-03-01: both parts invalid-window, 0 requests", async () => {
    const h = harness();
    const result = await h.adapter.fetchAccounts(
      [LINK, { accountId: "acc-002", uid: "uid-synth-2" }],
      { from: "2026-03-31", to: "2026-03-01" },
    );
    const invalid = { ok: false, error: { kind: "invalid-window" } };
    expect(result).toEqual([
      { accountId: "acc-001", transactions: invalid, balances: invalid },
      { accountId: "acc-002", transactions: invalid, balances: invalid },
    ]);
    expect(h.http.requests).toHaveLength(0);
  });

  it("from one day after to (across a month end) is invalid; from = to is a valid one-day window", async () => {
    const bad = harness();
    const [r] = await bad.adapter.fetchAccounts([LINK], { from: "2026-04-01", to: "2026-03-31" });
    expect(r?.transactions).toEqual({ ok: false, error: { kind: "invalid-window" } });
    expect(bad.http.requests).toHaveLength(0);

    const good = harness();
    good.http.on(TX_ROUTE, reply(200, page([], null))).on(BAL_ROUTE, reply(200, BALANCES));
    const [g] = await good.adapter.fetchAccounts([LINK], { from: "2026-03-15", to: "2026-03-15" });
    expect(g?.transactions.ok).toBe(true);
    const url = new URL(good.http.to(TX_ROUTE)[0]?.url ?? "");
    expect(url.searchParams.get("date_from")).toBe("2026-03-15");
    expect(url.searchParams.get("date_to")).toBe("2026-03-15");
  });
});

const EXPIRED = reply(401, { error: "SYN_EXPIRED", message: "expired", code: 401 });
const CONSENT_EXPIRED = { ok: false, error: { kind: "consent-expired" } };
const THREE = [
  { accountId: "acc-001", uid: "uid-a" },
  { accountId: "acc-002", uid: "uid-b" },
  { accountId: "acc-003", uid: "uid-c" },
];

describe("A13 consent-expired stops every later request of the call; earlier results are kept", () => {
  it("X17: acc-002 transactions answers 401 SYN_EXPIRED", async () => {
    const http = new FakeHttp()
      .on(txRoute("uid-a"), reply(200, page([], null)))
      .on(balRoute("uid-a"), reply(200, BALANCES))
      .on(txRoute("uid-b"), EXPIRED)
      .on(balRoute("uid-b"), reply(200, BALANCES))
      .on(txRoute("uid-c"), reply(200, page([], null)))
      .on(balRoute("uid-c"), reply(200, BALANCES));
    const h = harness({ http });
    const result = await h.adapter.fetchAccounts(THREE, WINDOW);
    expect(result[0]?.transactions.ok).toBe(true);
    expect(result[0]?.balances.ok).toBe(true);
    expect(result[1]).toEqual({
      accountId: "acc-002",
      transactions: CONSENT_EXPIRED,
      balances: CONSENT_EXPIRED,
    });
    expect(result[2]).toEqual({
      accountId: "acc-003",
      transactions: CONSENT_EXPIRED,
      balances: CONSENT_EXPIRED,
    });
    expect(h.http.requests.map(routeOf)).toEqual([
      txRoute("uid-a"),
      balRoute("uid-a"),
      txRoute("uid-b"),
    ]);
  });

  it("an expired answer to acc-002's balances keeps its transactions and stops acc-003", async () => {
    const http = new FakeHttp()
      .on(txRoute("uid-a"), reply(200, page([], null)))
      .on(balRoute("uid-a"), reply(200, BALANCES))
      .on(txRoute("uid-b"), reply(200, page([], null)))
      .on(balRoute("uid-b"), reply(403, { error: "SYN_EXPIRED" }));
    const h = harness({ http });
    const result = await h.adapter.fetchAccounts(THREE, WINDOW);
    expect(result[1]?.transactions.ok).toBe(true);
    expect(result[1]?.balances).toEqual(CONSENT_EXPIRED);
    expect(result[2]).toEqual({
      accountId: "acc-003",
      transactions: CONSENT_EXPIRED,
      balances: CONSENT_EXPIRED,
    });
    expect(h.http.requests).toHaveLength(4);
  });

  it("an expired answer on a later transactions page stops the rest of the call too", async () => {
    const http = new FakeHttp()
      .on(txRoute("uid-a"), reply(200, page([], "k1")), reply(400, { error: "SYN_EXPIRED" }))
      .on(balRoute("uid-a"), reply(200, BALANCES));
    const h = harness({ http });
    const result = await h.adapter.fetchAccounts(THREE.slice(0, 2), WINDOW);
    expect(result).toEqual([
      { accountId: "acc-001", transactions: CONSENT_EXPIRED, balances: CONSENT_EXPIRED },
      { accountId: "acc-002", transactions: CONSENT_EXPIRED, balances: CONSENT_EXPIRED },
    ]);
    expect(h.http.requests).toHaveLength(2);
  });

  it("sessionStatus answered with a consent-expired code returns consent-expired", async () => {
    const h = harness();
    h.http.on("GET /sessions/sess-syn-1", reply(401, { error: "SYN_EXPIRED" }));
    expect(err(await h.adapter.sessionStatus("sess-syn-1"))).toEqual({ kind: "consent-expired" });
    expect(h.http.requests).toHaveLength(1);
  });
});

describe("A15 one part's failure does not stop the balances or the next account", () => {
  it("a client-error on acc-001 transactions: its balances and acc-002 are still requested", async () => {
    const http = new FakeHttp()
      .on(txRoute("uid-a"), reply(404, { error: "SYN_OTHER" }))
      .on(balRoute("uid-a"), reply(200, BALANCES))
      .on(txRoute("uid-b"), reply(200, page([], null)))
      .on(balRoute("uid-b"), reply(200, BALANCES));
    const h = harness({ http });
    const result = await h.adapter.fetchAccounts(THREE.slice(0, 2), WINDOW);
    expect(result[0]?.transactions).toEqual({
      ok: false,
      error: { kind: "client-error", status: 404, code: "SYN_OTHER" },
    });
    expect(result[0]?.balances).toEqual({
      ok: true,
      value: { accountId: "acc-001", body: BALANCES },
    });
    expect(result[1]?.transactions.ok).toBe(true);
    expect(result[1]?.balances.ok).toBe(true);
    expect(h.http.requests.map(routeOf)).toEqual([
      txRoute("uid-a"),
      balRoute("uid-a"),
      txRoute("uid-b"),
      balRoute("uid-b"),
    ]);
  });

  it("retries exhausted, a page loop, a rate limit or a bad body on one part leave the others running", async () => {
    const failures = [
      [reply(503), reply(503), reply(503)],
      [reply(200, page([], "k1")), reply(200, page([], "k1"))],
      [reply(429)],
      [reply(200, "not json")],
    ];
    for (const replies of failures) {
      const http = new FakeHttp()
        .on(txRoute("uid-a"), ...replies)
        .on(balRoute("uid-a"), reply(200, BALANCES))
        .on(txRoute("uid-b"), reply(200, page([], null)))
        .on(balRoute("uid-b"), reply(200, BALANCES));
      const h = harness({ http });
      const result = await h.adapter.fetchAccounts(THREE.slice(0, 2), WINDOW);
      expect(result[0]?.transactions.ok).toBe(false);
      expect(result[0]?.balances.ok).toBe(true);
      expect(result[1]?.transactions.ok).toBe(true);
      expect(result[1]?.balances.ok).toBe(true);
    }
  });

  it("a balances failure on acc-001 does not stop acc-002", async () => {
    const http = new FakeHttp()
      .on(txRoute("uid-a"), reply(200, page([], null)))
      .on(balRoute("uid-a"), reply(404, { error: "SYN_OTHER" }))
      .on(txRoute("uid-b"), reply(200, page([], null)))
      .on(balRoute("uid-b"), reply(200, BALANCES));
    const h = harness({ http });
    const result = await h.adapter.fetchAccounts(THREE.slice(0, 2), WINDOW);
    expect(result[0]?.balances.ok).toBe(false);
    expect(result[1]?.transactions.ok).toBe(true);
    expect(result[1]?.balances.ok).toBe(true);
  });
});
