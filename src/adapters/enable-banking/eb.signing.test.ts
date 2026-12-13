// T021 Enable Banking adapter: request signing (SPEC.md § Request signing; acceptance criteria A1 and
// A2; synthetic example X1). The key pair is generated at test time; the fake clock starts at
// 2026-03-01T00:00:00Z and the fake sleep moves it forward by the waited time.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BAL_ROUTE,
  bearer,
  decodeJwt,
  harness,
  KEY_ID,
  LINK,
  OPTIONS,
  page,
  item,
  reply,
  TX_ROUTE,
  transport,
  verifiesWithTestKey,
  WINDOW,
  type Harness,
} from "../../../tests/helpers/enable-banking.js";

/** Runs every adapter operation once, so every request kind is signed at least once. */
async function everyOperation(h: Harness): Promise<void> {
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
    .on(
      "GET /sessions/sess-syn-1",
      reply(200, { status: "AUTHORIZED", access: { valid_until: "2026-05-30T10:00:00Z" } }),
    )
    .on("DELETE /sessions/sess-syn-1", reply(200, {}))
    .on(TX_ROUTE, reply(200, page([item()], null)))
    .on(BAL_ROUTE, reply(200, { balances: [] }));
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
}

describe("A1 every request has Authorization: Bearer <jwt> signed RS256 with the test key", () => {
  it("all six request kinds carry a bearer JWT that verifies with the test public key", async () => {
    const h = harness();
    await everyOperation(h);
    expect(h.http.requests).toHaveLength(6);
    for (const req of h.http.requests) expect(verifiesWithTestKey(bearer(req)), req.url).toBe(true);
  });

  it("the header is exactly {alg RS256, typ JWT, kid signer.keyId}, serialised in that key order", async () => {
    const h = harness();
    await everyOperation(h);
    for (const req of h.http.requests) {
      const jwt = decodeJwt(bearer(req));
      expect(jwt.header).toEqual({ alg: "RS256", typ: "JWT", kid: KEY_ID });
      expect(jwt.headerText).toBe('{"alg":"RS256","typ":"JWT","kid":"synthetic-key-1"}');
    }
  });

  it("kid follows the injected signer's keyId, not a fixed value", async () => {
    const h = harness({ keyId: "synthetic-key-2" });
    h.http.on("DELETE /sessions/sess-syn-1", reply(200, {}));
    await h.adapter.revokeSession("sess-syn-1");
    expect(h.http.requests).toHaveLength(1);
    const [req] = h.http.requests;
    if (req === undefined) throw new Error("no request");
    expect(decodeJwt(bearer(req)).header).toEqual({
      alg: "RS256",
      typ: "JWT",
      kid: "synthetic-key-2",
    });
  });

  it("the claims are exactly iss, aud, iat, exp from options and the clock, with exp − iat = jwtLifetimeSeconds", async () => {
    const h = harness({
      options: {
        jwtIssuer: "other-issuer",
        jwtAudience: "other-audience",
        jwtLifetimeSeconds: 600,
      },
      clock: "2026-04-15T12:30:45Z",
    });
    h.http.on("DELETE /sessions/sess-syn-1", reply(200, {}));
    await h.adapter.revokeSession("sess-syn-1");
    const [req] = h.http.requests;
    if (req === undefined) throw new Error("no request");
    const jwt = decodeJwt(bearer(req));
    const iat = Date.parse("2026-04-15T12:30:45Z") / 1000;
    expect(jwt.claimsText).toBe(
      JSON.stringify({ iss: "other-issuer", aud: "other-audience", iat, exp: iat + 600 }),
    );
  });

  it("iat is floor(now / 1000): whole seconds, never rounded up", async () => {
    const h = harness({ clock: "2026-03-01T00:00:00.999Z" });
    h.http.on("DELETE /sessions/sess-syn-1", reply(200, {}));
    await h.adapter.revokeSession("sess-syn-1");
    const [req] = h.http.requests;
    if (req === undefined) throw new Error("no request");
    const { claims } = decodeJwt(bearer(req));
    expect(claims.iat).toBe(1772323200);
    expect(claims.exp).toBe(1772323200 + OPTIONS.jwtLifetimeSeconds);
  });

  it("the signer is given exactly base64url(header) + '.' + base64url(claims) as UTF-8 bytes", async () => {
    const h = harness();
    h.http.on("DELETE /sessions/sess-syn-1", reply(200, {}));
    await h.adapter.revokeSession("sess-syn-1");
    const [req] = h.http.requests;
    if (req === undefined) throw new Error("no request");
    const jwt = decodeJwt(bearer(req));
    expect(h.signer.inputs).toHaveLength(1);
    expect(Buffer.from(h.signer.inputs[0] ?? new Uint8Array()).toString("utf8")).toBe(
      jwt.signingInput,
    );
    expect(jwt.signature).toBe(h.signer.signatures[0]);
  });
});

describe("A28 X1 JWT at clock 2026-03-01T00:00:00Z", () => {
  it("header and claims are exactly the SPEC's", async () => {
    const h = harness({ clock: "2026-03-01T00:00:00Z" });
    h.http.on(TX_ROUTE, reply(200, page([], null))).on(BAL_ROUTE, reply(200, { balances: [] }));
    await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(h.http.requests.length).toBeGreaterThan(0);
    for (const req of h.http.requests) {
      const jwt = decodeJwt(bearer(req));
      expect(jwt.headerText).toBe('{"alg":"RS256","typ":"JWT","kid":"synthetic-key-1"}');
      expect(jwt.claimsText).toBe(
        '{"iss":"synthetic-issuer","aud":"synthetic-audience","iat":1772323200,"exp":1772326800}',
      );
    }
  });
});

describe("A2 one token per method call, retries included; a later call makes a new token", () => {
  it("fetchAccounts: pages, balances and retries (with the clock moving during sleeps) share one token", async () => {
    const h = harness();
    h.http
      .on(TX_ROUTE, reply(503), transport("timeout"), reply(200, page([item()], "k1")))
      .on(TX_ROUTE, reply(200, page([item()], null)))
      .on(BAL_ROUTE, transport("network"), reply(200, { balances: [] }));
    await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(h.http.requests).toHaveLength(6);
    expect(h.sleeps.length).toBeGreaterThan(0);
    const tokens = new Set(h.http.requests.map(bearer));
    expect(tokens.size).toBe(1);
    expect(h.signer.inputs).toHaveLength(1);
  });

  it("sessionStatus retries carry the same token as the first attempt", async () => {
    const h = harness();
    h.http.on(
      "GET /sessions/sess-syn-1",
      reply(500),
      reply(200, { status: "AUTHORIZED", access: { valid_until: "2026-05-30T10:00:00Z" } }),
    );
    await h.adapter.sessionStatus("sess-syn-1");
    expect(h.http.requests).toHaveLength(2);
    expect(new Set(h.http.requests.map(bearer)).size).toBe(1);
  });

  it("two calls with the clock advanced by one second make tokens with different iat", async () => {
    const h = harness();
    h.http.on("DELETE /sessions/sess-syn-1", reply(200, {}), reply(200, {}));
    await h.adapter.revokeSession("sess-syn-1");
    h.clock.ms += 1000;
    await h.adapter.revokeSession("sess-syn-1");
    const [first, second] = h.http.requests.map((r) => decodeJwt(bearer(r)).claims);
    expect(first?.iat).toBe(1772323200);
    expect(second?.iat).toBe(1772323201);
    expect(h.signer.inputs).toHaveLength(2);
  });
});
