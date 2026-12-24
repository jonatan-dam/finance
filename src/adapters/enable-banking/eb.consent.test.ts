// T021 Enable Banking adapter: consent (SPEC.md § Consent; acceptance criteria A4, A5 and A6;
// synthetic examples X19, X20, X26, X27 and X28). Answers follow the checked API shapes with
// synthetic values; the fake HTTP client records every request. The accounts' details (T072: name,
// numberEnd, matchKey) are tested in eb.account-details.test.ts.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BASE_URL,
  err,
  harness,
  ok,
  pathOf,
  reply,
  transport,
} from "../../../tests/helpers/enable-banking.js";

const X26_REQUEST = {
  aspsp: { name: "Example Bank", country: "NO" },
  validUntil: new Date("2026-05-30T10:00:00Z"),
  redirectUrl: "https://app.example/consent/callback",
  state: "s-1",
};

const SESSION_ANSWER = {
  session_id: "SESSION-SYNTH-SECRET",
  access: { valid_until: "2026-05-30T10:00:00Z" },
  accounts: [{ uid: "uid-synth-1", currency: "NOK" }],
};

describe("A4 startAuthorization sends one POST /auth with exactly the SPEC's body", () => {
  it("X26: one POST to baseUrl/auth; the body deep-equals the SPEC's", async () => {
    const h = harness();
    h.http.on("POST /auth", reply(200, { url: "https://bank.example/authorize?x=1" }));
    await h.adapter.startAuthorization(X26_REQUEST);
    expect(h.http.requests).toHaveLength(1);
    const [req] = h.http.requests;
    expect(req?.method).toBe("POST");
    expect(req?.url).toBe(`${BASE_URL}/auth`);
    expect(JSON.parse(req?.body ?? "null")).toEqual({
      access: { valid_until: "2026-05-30T10:00:00.000Z" },
      aspsp: { name: "Example Bank", country: "NO" },
      state: "s-1",
      redirect_url: "https://app.example/consent/callback",
      psu_type: "personal",
    });
  });

  it("returns the answer's url, and only that", async () => {
    const h = harness();
    h.http.on(
      "POST /auth",
      reply(200, {
        url: "https://bank.example/authorize?x=1",
        authorization_id: "auth-syn-1",
        psu_id_hash: "hash-syn-1",
      }),
    );
    const result = await h.adapter.startAuthorization(X26_REQUEST);
    expect(ok(result)).toEqual({ url: "https://bank.example/authorize?x=1" });
  });

  it("access holds only valid_until, in ISO 8601 UTC form, also for a validUntil with milliseconds", async () => {
    const h = harness();
    h.http.on("POST /auth", reply(200, { url: "https://bank.example/authorize" }));
    await h.adapter.startAuthorization({
      ...X26_REQUEST,
      validUntil: new Date("2026-06-01T23:59:59.250Z"),
    });
    const body = JSON.parse(h.http.requests[0]?.body ?? "null") as Record<string, unknown>;
    expect(body.access).toEqual({ valid_until: "2026-06-01T23:59:59.250Z" });
  });

  it("the body requests no payment scope: no key other than the five, no payment wording", async () => {
    const h = harness();
    h.http.on("POST /auth", reply(200, { url: "https://bank.example/authorize" }));
    await h.adapter.startAuthorization(X26_REQUEST);
    const text = h.http.requests[0]?.body ?? "";
    const body = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
      ["access", "aspsp", "psu_type", "redirect_url", "state"].sort(),
    );
    expect(text).not.toMatch(/payment/i);
  });
});

describe("A5 completeAuthorization: state check, then one POST /sessions", () => {
  it("X20: state s-1 against expectedState s-2 gives state-mismatch and sends no request", async () => {
    const h = harness();
    h.http.on("POST /sessions", reply(200, SESSION_ANSWER));
    const result = await h.adapter.completeAuthorization({
      code: "CODE-SYNTH-SECRET",
      state: "s-1",
      expectedState: "s-2",
    });
    expect(err(result)).toEqual({ kind: "state-mismatch" });
    expect(h.http.requests).toHaveLength(0);
  });

  it("states of different length, or differing only in case, are a mismatch too", async () => {
    const h = harness();
    for (const [state, expectedState] of [
      ["s-1", "s-10"],
      ["s-10", "s-1"],
      ["S-1", "s-1"],
      ["", "s-1"],
    ] as const) {
      const result = await h.adapter.completeAuthorization({
        code: "c-1",
        state,
        expectedState,
      });
      expect(err(result), `${state} / ${expectedState}`).toEqual({ kind: "state-mismatch" });
    }
    expect(h.http.requests).toHaveLength(0);
  });

  it("equal states send one POST to baseUrl/sessions with body exactly {code}", async () => {
    const h = harness();
    h.http.on("POST /sessions", reply(200, SESSION_ANSWER));
    await h.adapter.completeAuthorization({
      code: "CODE-SYNTH-SECRET",
      state: "s-1",
      expectedState: "s-1",
    });
    expect(h.http.requests).toHaveLength(1);
    const [req] = h.http.requests;
    expect(req?.method).toBe("POST");
    expect(req?.url).toBe(`${BASE_URL}/sessions`);
    expect(JSON.parse(req?.body ?? "null")).toEqual({ code: "CODE-SYNTH-SECRET" });
  });

  it("returns sessionId, validUntil from access.valid_until, and only the SPEC's keys of each account", async () => {
    const h = harness();
    h.http.on(
      "POST /sessions",
      reply(200, {
        ...SESSION_ANSWER,
        accounts: [
          { uid: "uid-synth-1", currency: "NOK", name: "HOLDER-SYNTH", product: "x" },
          { uid: "uid-synth-2", currency: "NOK" },
        ],
        aspsp: { name: "Example Bank", country: "NO" },
        psu_type: "personal",
      }),
    );
    const result = await h.adapter.completeAuthorization({
      code: "c-1",
      state: "s-1",
      expectedState: "s-1",
    });
    expect(ok(result)).toEqual({
      sessionId: "SESSION-SYNTH-SECRET",
      validUntil: new Date("2026-05-30T10:00:00Z"),
      accounts: [
        { uid: "uid-synth-1", currency: "NOK", name: "x", numberEnd: null, matchKey: null },
        { uid: "uid-synth-2", currency: "NOK", name: null, numberEnd: null, matchKey: null },
      ],
      accountsWithoutUid: 0,
    });
  });

  it('X27: accounts without a uid (absent or "") are left out and counted', async () => {
    const h = harness();
    h.http.on(
      "POST /sessions",
      reply(200, {
        session_id: "SESSION-SYNTH-SECRET",
        access: { valid_until: "2026-05-30T10:00:00Z" },
        accounts: [
          { uid: "uid-synth-1", currency: "NOK" },
          { currency: "NOK" },
          { uid: "", currency: "NOK" },
        ],
      }),
    );
    const value = ok(
      await h.adapter.completeAuthorization({ code: "c-1", state: "s-1", expectedState: "s-1" }),
    );
    expect(value.accounts).toEqual([
      { uid: "uid-synth-1", currency: "NOK", name: null, numberEnd: null, matchKey: null },
    ]);
    expect(value.accountsWithoutUid).toBe(2);
    expect(value.validUntil.toISOString()).toBe("2026-05-30T10:00:00.000Z");
  });

  it("an account whose uid is null is left out and counted too", async () => {
    const h = harness();
    h.http.on(
      "POST /sessions",
      reply(200, { ...SESSION_ANSWER, accounts: [{ uid: null, currency: "NOK" }] }),
    );
    const value = ok(
      await h.adapter.completeAuthorization({ code: "c-1", state: "s-1", expectedState: "s-1" }),
    );
    expect(value.accounts).toEqual([]);
    expect(value.accountsWithoutUid).toBe(1);
  });

  it("an empty accounts array is a valid answer with no accounts", async () => {
    const h = harness();
    h.http.on("POST /sessions", reply(200, { ...SESSION_ANSWER, accounts: [] }));
    const value = ok(
      await h.adapter.completeAuthorization({ code: "c-1", state: "s-1", expectedState: "s-1" }),
    );
    expect(value.accounts).toEqual([]);
    expect(value.accountsWithoutUid).toBe(0);
  });

  const missing: [string, Record<string, unknown>][] = [
    ["session_id", { access: SESSION_ANSWER.access, accounts: SESSION_ANSWER.accounts }],
    ["access", { session_id: SESSION_ANSWER.session_id, accounts: SESSION_ANSWER.accounts }],
    [
      "access.valid_until",
      { session_id: SESSION_ANSWER.session_id, access: {}, accounts: SESSION_ANSWER.accounts },
    ],
    ["accounts", { session_id: SESSION_ANSWER.session_id, access: SESSION_ANSWER.access }],
  ];
  for (const [what, body] of missing) {
    it(`a 2xx answer without ${what} gives invalid-response "shape"`, async () => {
      const h = harness();
      h.http.on("POST /sessions", reply(200, body));
      const result = await h.adapter.completeAuthorization({
        code: "c-1",
        state: "s-1",
        expectedState: "s-1",
      });
      expect(err(result)).toEqual({ kind: "invalid-response", detail: "shape" });
    });
  }

  it('X19: a transport failure on POST /sessions gives network "network" after 1 attempt', async () => {
    const h = harness();
    h.http.on("POST /sessions", transport("network"), reply(200, SESSION_ANSWER));
    const result = await h.adapter.completeAuthorization({
      code: "CODE-SYNTH-SECRET",
      state: "s-1",
      expectedState: "s-1",
    });
    expect(err(result)).toEqual({ kind: "network", cause: "network", attempts: 1 });
    expect(h.http.requests).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });
});

const STATUS_ANSWER = (status: string) => ({
  status,
  access: { valid_until: "2026-05-30T10:00:00Z" },
  accounts: ["uid-synth-1"],
});

describe("A6 sessionStatus and revokeSession", () => {
  it("sessionStatus sends one GET to baseUrl/sessions/{id}", async () => {
    const h = harness();
    h.http.on("GET /sessions/sess-syn-1", reply(200, STATUS_ANSWER("AUTHORIZED")));
    await h.adapter.sessionStatus("sess-syn-1");
    expect(h.http.requests).toHaveLength(1);
    expect(h.http.requests[0]?.method).toBe("GET");
    expect(h.http.requests[0]?.url).toBe(`${BASE_URL}/sessions/sess-syn-1`);
  });

  it("revokeSession sends one DELETE to baseUrl/sessions/{id} and returns null", async () => {
    const h = harness();
    h.http.on("DELETE /sessions/sess-syn-1", reply(200, { message: "OK" }));
    const result = await h.adapter.revokeSession("sess-syn-1");
    expect(ok(result)).toBeNull();
    expect(h.http.requests).toHaveLength(1);
    expect(h.http.requests[0]?.method).toBe("DELETE");
    expect(h.http.requests[0]?.url).toBe(`${BASE_URL}/sessions/sess-syn-1`);
  });

  it("the session id is percent-encoded as one path segment, for both methods", async () => {
    const id = "sess/syn 1?x=#%";
    const h = harness();
    await h.adapter.sessionStatus(id);
    await h.adapter.revokeSession(id);
    expect(h.http.requests.map((r) => r.method)).toEqual(["GET", "DELETE"]);
    for (const req of h.http.requests) {
      const url = new URL(req.url);
      expect(url.search).toBe("");
      expect(url.hash).toBe("");
      const segment = pathOf(req).slice("/sessions/".length);
      expect(pathOf(req)).toBe(`/sessions/${segment}`);
      expect(segment).not.toMatch(/[/?# ]/);
      expect(decodeURIComponent(segment)).toBe(id);
    }
  });

  it("X28: AUTHORIZED is active; EXPIRED and an unlisted status are not; status as delivered", async () => {
    const cases: [string, boolean][] = [
      ["AUTHORIZED", true],
      ["EXPIRED", false],
      ["SYN_NEW_STATUS", false],
    ];
    for (const [status, active] of cases) {
      const h = harness();
      h.http.on("GET /sessions/sess-syn-1", reply(200, STATUS_ANSWER(status)));
      expect(ok(await h.adapter.sessionStatus("sess-syn-1")), status).toEqual({
        status,
        active,
        validUntil: new Date("2026-05-30T10:00:00Z"),
      });
    }
  });

  it("every other listed status, and a different case of AUTHORIZED, gives active false", async () => {
    for (const status of [
      "CANCELLED",
      "CLOSED",
      "INVALID",
      "PENDING_AUTHORIZATION",
      "RETURNED_FROM_BANK",
      "REVOKED",
      "authorized",
    ]) {
      const h = harness();
      h.http.on("GET /sessions/sess-syn-1", reply(200, STATUS_ANSWER(status)));
      const value = ok(await h.adapter.sessionStatus("sess-syn-1"));
      expect(value.active, status).toBe(false);
      expect(value.status).toBe(status);
    }
  });

  it('a missing status gives invalid-response "shape"', async () => {
    const h = harness();
    h.http.on(
      "GET /sessions/sess-syn-1",
      reply(200, { access: { valid_until: "2026-05-30T10:00:00Z" } }),
    );
    expect(err(await h.adapter.sessionStatus("sess-syn-1"))).toEqual({
      kind: "invalid-response",
      detail: "shape",
    });
  });

  it('a missing access.valid_until gives invalid-response "shape"', async () => {
    for (const body of [{ status: "AUTHORIZED" }, { status: "AUTHORIZED", access: {} }]) {
      const h = harness();
      h.http.on("GET /sessions/sess-syn-1", reply(200, body));
      expect(err(await h.adapter.sessionStatus("sess-syn-1")), JSON.stringify(body)).toEqual({
        kind: "invalid-response",
        detail: "shape",
      });
    }
  });
});
