// T135 SB1 adapter: the address of the login and the two requests (SPEC.md § Login and tokens; acceptance
// criteria LT1 to LT3; synthetic examples L1 to L4).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  clientOf,
  exchange,
  type Harness,
  harness,
  refresh,
  SETUP,
} from "../../../tests/helpers/sb1.js";

const L1 =
  "https://login.example/authorize?response_type=code&client_id=synthetic-client" +
  "&redirect_uri=https%3A%2F%2Fapp.example%2Fcb&state=s-1";
const BANK = { name: "syn_bank", value: "bank-x" };

const address = (h: Harness, state = "s-1", redirectUrl = SETUP.redirectUrl) =>
  h.login.loginUrl({ redirectUrl, state });

describe("LT1 address", () => {
  it("L1: exactly this text, and no request", () => {
    const h = harness();
    expect(address(h)).toBe(L1);
    expect(h.requests).toEqual([]);
  });

  it("L2: scope and bank parameter follow, in this order", () => {
    const h = harness({ options: { scope: "syn.read", bankParameter: BANK } });
    expect(address(h)).toBe(`${L1}&scope=syn.read&syn_bank=bank-x`);
    expect(h.requests).toEqual([]);
  });

  it("only a scope, and only a bank parameter", () => {
    expect(address(harness({ options: { scope: "syn.read" } }))).toBe(`${L1}&scope=syn.read`);
    expect(address(harness({ options: { bankParameter: BANK } }))).toBe(`${L1}&syn_bank=bank-x`);
  });

  it("a redirect address and a state with &, =, #, a space and å come back unchanged", () => {
    const state = "s&t=u#v w+å%20";
    const redirectUrl = "https://app.example/cb?a=1&b=å c#d";
    const bankParameter = { name: "b&k", value: "x=y z" };
    const h = harness({ options: { scope: "syn.a syn&b", bankParameter } });
    expect([...new URL(address(h, state, redirectUrl)).searchParams]).toEqual([
      ["response_type", "code"],
      ["client_id", "synthetic-client"],
      ["redirect_uri", redirectUrl],
      ["state", state],
      ["scope", "syn.a syn&b"],
      ["b&k", "x=y z"],
    ]);
    expect(h.requests).toEqual([]);
  });

  it("property: any redirect address and state come back unchanged", () => {
    const text = fc.string({ unit: "binary" });
    fc.assert(
      fc.property(text, text, (redirectUrl, state) => {
        const query = new URL(address(harness(), state, redirectUrl)).searchParams;
        expect(query.getAll("redirect_uri")).toEqual([redirectUrl]);
        expect(query.getAll("state")).toEqual([state]);
      }),
    );
  });
});

describe("LT2 exchange: refused before any request", () => {
  it.each([
    ["another state of the same length", "s-2", "s-1"],
    ["a longer state", "s-12", "s-1"],
    ["a shorter state", "s-", "s-1"],
    ["another case", "S-1", "s-1"],
    ["the same number of characters, but not of bytes", "s-å", "s-1"],
    ["an empty state", "", "s-1"],
    ["an empty expectedState", "s-1", ""],
    ["both empty", "", ""],
  ])("state-mismatch for %s", async (_what, state, expectedState) => {
    const h = harness();
    const result = await exchange(h, { state, expectedState });
    expect(result).toStrictEqual({ ok: false, error: { kind: "state-mismatch" } });
    expect(h.requests).toEqual([]);
  });

  it("code-refused for an empty code", async () => {
    const h = harness();
    const result = await exchange(h, { code: "" });
    expect(result).toStrictEqual({ ok: false, error: { kind: "code-refused" } });
    expect(h.requests).toEqual([]);
  });

  it("the state is checked before the code", async () => {
    const h = harness();
    const result = await exchange(h, { code: "", state: "s-2" });
    expect(result).toStrictEqual({ ok: false, error: { kind: "state-mismatch" } });
    expect(h.requests).toEqual([]);
  });
});

const FORM_HEADERS = {
  "content-type": "application/x-www-form-urlencoded",
  accept: "application/json",
};
/** The headers for "basic"; `pair` is the text before base64. */
const basic = (pair: string) => ({
  ...FORM_HEADERS,
  authorization: `Basic ${Buffer.from(pair).toString("base64")}`,
});

/** The two requests, with the start of the body that L3 and L4 give for each. */
const REQUESTS = [
  {
    name: "LT2 exchange (L3)",
    send: (h: Harness) => exchange(h),
    grant: "grant_type=authorization_code&code=CODE-1&redirect_uri=https%3A%2F%2Fapp.example%2Fcb",
  },
  {
    name: "LT3 refresh (L4)",
    send: (h: Harness) => refresh(h),
    grant: "grant_type=refresh_token&refresh_token=RT-1",
  },
];

describe.each(REQUESTS)("$name: exactly one POST to tokenUrl", ({ send, grant }) => {
  const request = { method: "POST", url: "https://login.example/token", timeoutMs: 10_000 };

  it('"body": the client id and secret are in the body', async () => {
    const h = harness();
    expect((await send(h)).ok).toBe(true);
    const body = `${grant}&client_id=synthetic-client&client_secret=SECRET-SYNTH`;
    expect(h.requests).toStrictEqual([{ ...request, headers: FORM_HEADERS, body }]);
  });

  it('"basic": they are in the header and not in the body', async () => {
    const h = harness({ options: { clientAuthentication: "basic" } });
    expect((await send(h)).ok).toBe(true);
    const headers = basic("synthetic-client:SECRET-SYNTH");
    expect(h.requests).toStrictEqual([{ ...request, headers, body: grant }]);
  });

  it('"basic": an id with ":" and a secret with "+" and "/" are form-encoded first', async () => {
    const client = clientOf("c:1", "s+/2");
    const h = harness({ client, options: { clientAuthentication: "basic" } });
    await send(h);
    const headers = basic("c%3A1:s%2B%2F2");
    expect(h.requests).toStrictEqual([{ ...request, headers, body: grant }]);
  });

  it("timeoutMs is requestTimeoutMs", async () => {
    const h = harness({ options: { requestTimeoutMs: 1234 } });
    await send(h);
    expect(h.requests.map((r) => r.timeoutMs)).toEqual([1234]);
  });

  it("property: any id and secret can be read back from the request", async () => {
    // Every character that createClient accepts, from "!" to "~".
    const unit = fc.integer({ min: 0x21, max: 0x7e }).map((n) => String.fromCharCode(n));
    const value = fc.string({ unit, minLength: 1 });
    const decoded = (text: string) => new URLSearchParams(`v=${text}`).get("v");
    await fc.assert(
      fc.asyncProperty(value, value, async (id, secret) => {
        const client = clientOf(id, secret);
        const inBody = harness({ client });
        await send(inBody);
        const form = new URLSearchParams(inBody.requests[0]?.body ?? "");
        expect([form.getAll("client_id"), form.getAll("client_secret")]).toEqual([[id], [secret]]);

        const inHeader = harness({ client, options: { clientAuthentication: "basic" } });
        await send(inHeader);
        const header = inHeader.requests[0]?.headers["authorization"] ?? "";
        const pair = Buffer.from(header.replace(/^Basic /, ""), "base64").toString();
        expect(pair.split(":").map(decoded)).toEqual([id, secret]);
      }),
    );
  });
});

describe("LT2 and LT3: special characters, and a refresh token that has ended", () => {
  const formOf = (h: Harness) => [...new URLSearchParams(h.requests[0]?.body ?? "")];

  it("LT2: a code and a redirect address with special characters are form-encoded", async () => {
    const h = harness();
    const code = "C&1=2+3 å";
    const redirectUrl = "https://app.example/cb?a=1&b=2";
    await exchange(h, { code, redirectUrl });
    expect(formOf(h)).toEqual([
      ["grant_type", "authorization_code"],
      ["code", code],
      ["redirect_uri", redirectUrl],
      ["client_id", "synthetic-client"],
      ["client_secret", "SECRET-SYNTH"],
    ]);
  });

  it("LT3: a refresh token with special characters is form-encoded", async () => {
    const h = harness();
    await refresh(h, { refreshToken: "R+T/1&x=2%" });
    expect(formOf(h)).toEqual([
      ["grant_type", "refresh_token"],
      ["refresh_token", "R+T/1&x=2%"],
      ["client_id", "synthetic-client"],
      ["client_secret", "SECRET-SYNTH"],
    ]);
  });

  it.each(["body", "basic"] as const)(
    'LT3: with "%s", one POST is sent also when refreshTokenUntil is before now()',
    async (clientAuthentication) => {
      const h = harness({ at: "2026-03-21T10:00:01Z", options: { clientAuthentication } });
      expect((await refresh(h)).ok).toBe(true);
      expect(h.requests).toHaveLength(1);
      expect(formOf(h).slice(0, 2)).toEqual([
        ["grant_type", "refresh_token"],
        ["refresh_token", "RT-1"],
      ]);
    },
  );
});
