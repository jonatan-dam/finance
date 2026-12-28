// T135 SB1 adapter: the invariants of the login and the tokens, for any answer (SPEC.md § Invariants).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CALLS,
  exchange,
  failure,
  grantOf,
  harness,
  refresh,
  reply,
  SETUP,
  type Reply,
} from "../../../tests/helpers/sb1.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const T = Date.parse(SETUP.refreshAt);

/** Seconds as an answer can give them: usable, unusable, absent, and too large for a Date. */
const seconds = fc.oneof(
  fc.nat({ max: 1000 }),
  fc.nat({ max: 5_000_000 }),
  fc.constantFrom(undefined, null, "240", -1, 0.5, 1e15, 1e300),
);
const options = fc.record({
  accessTokenMinutes: fc.integer({ min: 1, max: 100_000 }),
  refreshTokenDays: fc.integer({ min: 1, max: 4000 }),
  refreshRollsForward: fc.boolean(),
  refreshEndField: fc.constantFrom(null, "syn_end"),
});
/** A usable answer to a refresh; its refresh token is absent, the one that was sent, or another one. */
const usable = fc.record({
  access_token: fc.constant("AT-1"),
  expires_in: seconds,
  syn_end: seconds,
  refresh_token: fc.constantFrom(undefined, null, "", "RT-1", "RT-2", "RT-3"),
});
/** The end that the caller passes in: up to about 11 years before or after the refresh. */
const until = fc.integer({ min: -4000 * DAY, max: 4000 * DAY }).map((ms) => new Date(T + ms));

describe("invariants of a successful refresh", () => {
  it("no end is later than is known, and saveFirst is true exactly for another token", async () => {
    const seen = { kept: 0, replaced: 0, rollsForward: 0, fixed: 0 };
    await fc.assert(
      fc.asyncProperty(options, usable, until, async (over, body, refreshTokenUntil) => {
        const h = harness({ at: SETUP.refreshAt, options: over, answer: reply(200, body) });
        const passedIn = refreshTokenUntil.getTime();
        const grant = grantOf(await refresh(h, { refreshTokenUntil }));

        const accessEnd = grant.accessTokenUntil.getTime();
        expect(accessEnd).toBeGreaterThanOrEqual(T);
        expect(accessEnd).toBeLessThanOrEqual(T + over.accessTokenMinutes * MINUTE);

        const latest = over.refreshRollsForward
          ? Math.max(passedIn, T + over.refreshTokenDays * DAY)
          : passedIn;
        expect(grant.refreshTokenUntil.getTime()).toBeLessThanOrEqual(latest);

        expect(grant.refreshToken).toBe(body.refresh_token ? body.refresh_token : "RT-1");
        expect(grant.saveFirst).toBe(grant.refreshToken !== "RT-1");
        seen[grant.saveFirst ? "replaced" : "kept"] += 1;
        seen[over.refreshRollsForward ? "rollsForward" : "fixed"] += 1;
      }),
    );
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
  });
});

/** Any JSON body, a usable one, or one whose fields have values of any kind. */
const anyFields = fc.record({
  access_token: fc.jsonValue(),
  refresh_token: fc.jsonValue(),
  token_type: fc.jsonValue(),
  error: fc.jsonValue(),
});
const anyBody = fc.oneof(
  fc.string(),
  fc.json(),
  anyFields.map((body) => JSON.stringify(body)),
  usable.map((body) => JSON.stringify(body)),
);
const anyStatus = fc.oneof(fc.integer({ min: 100, max: 599 }), fc.constantFrom(200, 400, 429, 500));
const anyHeaders = fc.dictionary(fc.constantFrom("retry-after", "location"), fc.string());
const anyAnswer: fc.Arbitrary<Reply> = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(failure("network"), failure("timeout")) },
  {
    weight: 9,
    arbitrary: fc
      .tuple(anyStatus, anyBody, anyHeaders)
      .map(([status, body, headers]) => reply(status, body, headers)),
  },
);

describe("invariants for any answer", () => {
  it.each(CALLS)(
    "$name: a result, after one POST to tokenUrl with one log entry; it never rejects",
    async ({ at, call }) => {
      const seen = { ok: 0, error: 0 };
      await fc.assert(
        fc.asyncProperty(anyAnswer, async (answer) => {
          const h = harness({ at, answer });
          const result = await call(h);
          seen[result.ok ? "ok" : "error"] += 1;
          expect(h.requests.map(({ method, url }) => ({ method, url }))).toEqual([
            { method: "POST", url: SETUP.options.tokenUrl },
          ]);
          expect(h.logs).toHaveLength(1);
        }),
      );
      expect(seen.ok).toBeGreaterThan(0);
      expect(seen.error).toBeGreaterThan(0);
    },
  );

  it("exchange: a request is sent only for the expected state and with a code", async () => {
    const seen = { "state-mismatch": 0, "code-refused": 0, ok: 0 };
    const text = fc.constantFrom("", "a", "b", "å", "ab");
    await fc.assert(
      fc.asyncProperty(text, text, text, async (code, state, expectedState) => {
        const right = expectedState !== "" && state === expectedState;
        const expected = !right ? "state-mismatch" : code === "" ? "code-refused" : "ok";
        const h = harness();
        const result = await exchange(h, { code, state, expectedState });
        expect(result.ok ? "ok" : result.error.kind).toBe(expected);
        expect(h.requests).toHaveLength(expected === "ok" ? 1 : 0);
        seen[expected] += 1;
      }),
    );
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
  });
});
