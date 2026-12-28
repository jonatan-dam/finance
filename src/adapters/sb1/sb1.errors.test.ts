// T135 SB1 adapter: errors of the two requests, and that none is sent twice (SPEC.md § Errors and retries;
// acceptance criteria LT7 and LT8; synthetic example L11).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { CALLS, failure, good, harness, reply, type Reply } from "../../../tests/helpers/sb1.js";
import type { OAuthErrorCode, Sb1LoginError } from "./index.js";

const clientError = (status: number, code: OAuthErrorCode | null = null): Sb1LoginError => ({
  kind: "client-error",
  status,
  code,
});
const serverError = (status: number): Sb1LoginError => ({
  kind: "server-error",
  status,
  attempts: 1,
});
const limited = (retryAfterSeconds: number | null): Sb1LoginError => ({
  kind: "rate-limited",
  retryAfterSeconds,
});
const network = (cause: "network" | "timeout"): Sb1LoginError => ({
  kind: "network",
  cause,
  attempts: 1,
});

const GRANT = { error: "invalid_grant" };
const KNOWN = { error: "invalid_client" };
const after = (value: string) => reply(429, "", { "retry-after": value });

/** Answers that give the same error for an exchange and for a refresh. */
const SAME: readonly (readonly [string, Reply, Sb1LoginError])[] = [
  ["L11: 401 invalid_client", reply(401, KNOWN), clientError(401, "invalid_client")],
  ["L11: 400 with another text", reply(400, { error: "SYN-TEXT" }), clientError(400)],
  ["L11: 400 without JSON", reply(400, "no json"), clientError(400)],
  ["400 with an empty body", reply(400, ""), clientError(400)],
  ["400 with the body null", reply(400, "null"), clientError(400)],
  ["400 with a list", reply(400, '["invalid_grant"]'), clientError(400)],
  ["400 with only a text", reply(400, '"invalid_grant"'), clientError(400)],
  ["400 without an error", reply(400, { message: "invalid_client" }), clientError(400)],
  ["400 with an error that is a number", reply(400, { error: 7 }), clientError(400)],
  ["400 with an error in a list", reply(400, { error: ["invalid_grant"] }), clientError(400)],
  ["400 with a code in capitals", reply(400, { error: "INVALID_CLIENT" }), clientError(400)],
  ["400 with the code constructor", reply(400, { error: "constructor" }), clientError(400)],
  ["404", reply(404, "{}"), clientError(404)],
  ["L11: 429 with retry-after 60", after("60"), limited(60)],
  ["L11: 429 with retry-after soon", after("soon"), limited(null)],
  ["429 with retry-after 0", after("0"), limited(0)],
  ["429 with an empty retry-after", after(""), limited(null)],
  ["429 with retry-after -1", after("-1"), limited(null)],
  ["429 with retry-after 1.5", after("1.5"), limited(null)],
  ["429 with retry-after 1e3", after("1e3"), limited(null)],
  ["429 with a date as retry-after", after("Sun, 01 Mar 2026 10:01:00 GMT"), limited(null)],
  ["429 with the largest safe integer", after("9007199254740991"), limited(9_007_199_254_740_991)],
  ["429 with the next number", after("9007199254740992"), limited(null)],
  ["429 without retry-after", reply(429, ""), limited(null)],
  ["429 with a refused grant", reply(429, GRANT), limited(null)],
  ["L11: 503", reply(503, ""), serverError(503)],
  ["500 with a refused grant", reply(500, GRANT), serverError(500)],
  ["599", reply(599, ""), serverError(599)],
  ["L11: 302", reply(302, ""), clientError(302)],
  ["302 with a refused grant", reply(302, GRANT), clientError(302, "invalid_grant")],
  ["199", reply(199, ""), clientError(199)],
  ["300", reply(300, "{}"), clientError(300)],
  ["399", reply(399, ""), clientError(399)],
  ["600", reply(600, ""), clientError(600)],
  ["L11: no answer in time", failure("timeout"), network("timeout")],
  ["no connection", failure("network"), network("network")],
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

/** What a code of `grantRefusedCodes` gives. */
const REFUSED = {
  exchange: { ok: false, error: { kind: "code-refused" } },
  refresh: { ok: false, error: { kind: "consent-expired" } },
} as const;

describe.each(CALLS)("LT7 errors of a POST: $name", ({ name, at, call }) => {
  it.each(SAME)("%s", async (_what, answer, error) => {
    expect(await call(harness({ at, answer }))).toStrictEqual({ ok: false, error });
  });

  it.each([400, 401, 499])("L11: %i invalid_grant is a refused grant", async (status) => {
    const h = harness({ at, answer: reply(status, GRANT) });
    expect(await call(h)).toStrictEqual(REFUSED[name]);
  });

  it("each code of grantRefusedCodes is one, also a code that is no OAuthErrorCode", async () => {
    const options = { grantRefusedCodes: ["SYN-GONE", "invalid_request"] };
    const [first, second, other] = [
      await call(harness({ at, options, answer: reply(400, { error: "SYN-GONE" }) })),
      await call(harness({ at, options, answer: reply(400, { error: "invalid_request" }) })),
      await call(harness({ at, options, answer: reply(400, GRANT) })),
    ];
    expect(first).toStrictEqual(REFUSED[name]);
    expect(second).toStrictEqual(REFUSED[name]);
    expect(other).toStrictEqual({ ok: false, error: clientError(400, "invalid_grant") });
  });

  it.each(CODES)("without refused codes, %s is the code of client-error", async (code) => {
    const answer = reply(400, { error: code, error_description: "SYN-TEXT" });
    const h = harness({ at, answer, options: { grantRefusedCodes: [] } });
    expect(await call(h)).toStrictEqual({ ok: false, error: clientError(400, code) });
  });
});

describe.each(CALLS)("LT8 no second POST: $name", ({ at, call }) => {
  it.each<[string, Reply, number | undefined]>([
    ["a transport failure", failure("network"), 1],
    ["a time-out", failure("timeout"), 1],
    ["a 429", after("0"), undefined],
    ["a 4xx", reply(400, GRANT), undefined],
    ["a 5xx", reply(503, ""), 1],
    ["a 302", reply(302, "", { location: "https://other.example/token" }), undefined],
    ["an answer that is not JSON", reply(200, "<html>"), undefined],
    ["an unusable answer", good({ access_token: 7 }), undefined],
  ])("after %s exactly one request was sent", async (_what, answer, attempts) => {
    const h = harness({ at, answer });
    const result = await call(h);
    expect(h.requests.map((r) => r.url)).toEqual(["https://login.example/token"]);
    if (result.ok) throw new Error("expected an error");
    expect("attempts" in result.error ? result.error.attempts : undefined).toBe(attempts);
  });
});
