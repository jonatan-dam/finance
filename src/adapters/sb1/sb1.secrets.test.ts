// T135 SB1 adapter: no secret in an error or a log entry (SPEC.md § Invariants; acceptance criterion LT11).
// Every value that goes in, and every field and header of an answer, is a marker. After each scenario the log
// has one entry per request with exactly its four keys, and neither the log nor the error holds a marker.
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  clientOf,
  exchange,
  failure,
  type Harness,
  harness,
  refresh,
  reply,
  type Reply,
} from "../../../tests/helpers/sb1.js";
import type { Sb1LoginError, Sb1LoginOptions } from "./index.js";

const MARK = "MARKER";
const ID = `${MARK}-ID`;
const SECRET = `${MARK}-SECRET`;
const CODE = `${MARK}-CODE`;
const STATE = `${MARK}-STATE`;
const SENT_TOKEN = `${MARK}-RT-SENT`;
/** In the `authorization` header the markers are base64, so that text is looked for as well. */
const BASIC = Buffer.from(`${ID}:${SECRET}`).toString("base64");

const HEADERS = {
  "retry-after": `${MARK}-RETRY`,
  location: `https://${MARK}.example/${MARK}`,
  "x-syn": `${MARK}-HEADER`,
};
/** An answer with a marker in every field and header, except in the fields of `over`. */
const marked = (status: number, over: Readonly<Record<string, unknown>> = {}): Reply =>
  reply(
    status,
    {
      access_token: `${MARK}-AT`,
      refresh_token: `${MARK}-RT`,
      token_type: "Bearer",
      expires_in: `${MARK}-SECONDS`,
      scope: `${MARK}-SCOPE`,
      error: `${MARK}-ERROR`,
      error_description: `${MARK}-TEXT`,
      error_uri: `https://${MARK}.example/`,
      [`${MARK}-NAME`]: [`${MARK}-ITEM`],
      ...over,
    },
    HEADERS,
  );

type Case = {
  readonly what: string;
  readonly answer: Reply;
  /** The status in the log. */
  readonly status: number | null;
  /** What it gives; for a refused grant this differs between the two calls. */
  readonly kind: Sb1LoginError["kind"] | "ok" | "refused grant";
};
const CASES: readonly Case[] = [
  { what: "a usable answer", answer: marked(200), status: 200, kind: "ok" },
  {
    what: "another token type",
    answer: marked(200, { token_type: MARK }),
    status: 200,
    kind: "invalid-response",
  },
  {
    what: "a body that is not JSON",
    answer: reply(200, `<${MARK}>`, HEADERS),
    status: 200,
    kind: "invalid-response",
  },
  {
    what: "a refused grant",
    answer: marked(400, { error: "invalid_grant" }),
    status: 400,
    kind: "refused grant",
  },
  {
    what: "a known code",
    answer: marked(401, { error: "invalid_client" }),
    status: 401,
    kind: "client-error",
  },
  { what: "an unknown code", answer: marked(400), status: 400, kind: "client-error" },
  {
    what: "a 4xx that is not JSON",
    answer: reply(403, MARK, HEADERS),
    status: 403,
    kind: "client-error",
  },
  { what: "a redirect", answer: marked(302), status: 302, kind: "client-error" },
  { what: "a 429", answer: marked(429), status: 429, kind: "rate-limited" },
  { what: "a 503", answer: marked(503), status: 503, kind: "server-error" },
  { what: "no connection", answer: failure("network"), status: null, kind: "network" },
  { what: "no answer in time", answer: failure("timeout"), status: null, kind: "network" },
];

const markedHarness = (
  clientAuthentication: Sb1LoginOptions["clientAuthentication"],
  answer: Reply,
) => harness({ answer, client: clientOf(ID, SECRET), options: { clientAuthentication } });

/** Fails when JSON.stringify or util.inspect, hidden properties included, shows a marker of `value`. */
function expectNoMarker(value: unknown) {
  const text = `${JSON.stringify(value)}\n${inspect(value, { showHidden: true, depth: Infinity })}`;
  expect(text).not.toContain(MARK);
  expect(text).not.toContain(BASIC);
}

const OPERATIONS = [
  {
    op: "exchange-code",
    refused: "code-refused",
    call: (h: Harness) => exchange(h, { code: CODE, state: STATE, expectedState: STATE }),
  },
  {
    op: "refresh-tokens",
    refused: "consent-expired",
    call: (h: Harness) => refresh(h, { refreshToken: SENT_TOKEN }),
  },
] as const;

describe.each(OPERATIONS)("LT11 secrecy: $op", ({ op, refused, call }) => {
  describe.each(["body", "basic"] as const)('with "%s"', (clientAuthentication) => {
    it.each(CASES)("$what", async ({ answer, status, kind }) => {
      const h = markedHarness(clientAuthentication, answer);
      const result = await call(h);
      expect(result.ok ? "ok" : result.error.kind).toBe(kind === "refused grant" ? refused : kind);
      if (!result.ok) expectNoMarker(result.error);
      expect(h.requests).toHaveLength(1);
      // Exactly the four keys, and one entry for the one request.
      expect(h.logs).toStrictEqual([{ op, method: "POST", status, attempt: 1 }]);
      expectNoMarker(h.logs);
    });
  });
});

describe("LT11 secrecy: calls that send nothing", () => {
  it("another state and an empty code give an error without a marker, and no log entry", async () => {
    const h = markedHarness("body", marked(200));
    const results = [
      await exchange(h, { code: CODE, state: `${STATE}-2`, expectedState: STATE }),
      await exchange(h, { code: "", state: STATE, expectedState: STATE }),
    ];
    expect(results.map((r) => (r.ok ? "ok" : r.error.kind))).toEqual([
      "state-mismatch",
      "code-refused",
    ]);
    expectNoMarker(results);
    expect(h.requests).toEqual([]);
    expect(h.logs).toEqual([]);
  });

  it("the result of loginUrl does not hold the client secret, and nothing is logged", () => {
    for (const clientAuthentication of ["body", "basic"] as const) {
      const h = markedHarness(clientAuthentication, marked(200));
      const url = h.login.loginUrl({ redirectUrl: "https://app.example/cb", state: STATE });
      expect(url).toContain(ID);
      expect(url).not.toContain(SECRET);
      expect(url).not.toContain(BASIC);
      expect(h.logs).toEqual([]);
    }
  });
});
