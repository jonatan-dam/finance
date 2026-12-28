// T135 SB1 adapter: what a token answer gives (SPEC.md § Login and tokens; acceptance criteria LT4 to LT6;
// synthetic examples L5 to L10).
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CALLS,
  exchange,
  good,
  goodWithRaw,
  grantOf,
  harness,
  refresh,
  reply,
  SETUP,
  type Reply,
} from "../../../tests/helpers/sb1.js";
import type { Sb1LoginOptions } from "./index.js";

const LONGEST = "a".repeat(8192);
const invalid = (detail: "json" | "shape") => ({
  ok: false,
  error: { kind: "invalid-response", detail },
});

const UNUSABLE: readonly (readonly [string, "json" | "shape", Reply])[] = [
  ["L9: <html>", "json", reply(200, "<html>")],
  ["an empty body", "json", reply(200, "")],
  ["an empty body with status 204", "json", reply(204, "")],
  ["L9: a list", "shape", reply(200, "[]")],
  ["null", "shape", reply(200, "null")],
  ["a text", "shape", reply(200, '"AT-1"')],
  ["an error with status 200", "shape", reply(200, { error: "invalid_grant" })],
  ["L9: no access_token", "shape", good({ access_token: undefined })],
  ["access_token null", "shape", good({ access_token: null })],
  ["an empty access_token", "shape", good({ access_token: "" })],
  ["L9: an access_token with a space", "shape", good({ access_token: "A T" })],
  ["an access_token with the character after ~", "shape", good({ access_token: "A\u007f" })],
  ["an access_token with å", "shape", good({ access_token: "Aå" })],
  ["an access_token with a line break at its end", "shape", good({ access_token: "AT-1\n" })],
  ["an access_token of 8193 characters", "shape", good({ access_token: `${LONGEST}a` })],
  ["L9: an access_token that is a number", "shape", good({ access_token: 7 })],
  ["L9: another token_type", "shape", good({ token_type: "mac" })],
  ["an empty token_type", "shape", good({ token_type: "" })],
  ["a token_type that is a number", "shape", good({ token_type: 7 })],
  ["L9: a refresh_token that is a number", "shape", good({ refresh_token: 7 })],
  ["L9: a refresh_token with a line break", "shape", good({ refresh_token: "R\nT" })],
  ["a refresh_token of 8193 characters", "shape", good({ refresh_token: `${LONGEST}a` })],
];

const USABLE: readonly (readonly [string, Reply])[] = [
  ["GOOD", good()],
  ["GOOD with status 201", reply(201, SETUP.good)],
  ["GOOD with status 299", reply(299, SETUP.good)],
  ['L10: token_type "bearer"', good({ token_type: "bearer" })],
  ['token_type "bEaReR"', good({ token_type: "bEaReR" })],
  ["L10: no token_type", good({ token_type: undefined })],
  ["token_type null", good({ token_type: null })],
  ['L10: expires_in "soon"', good({ expires_in: "soon" })],
  ["L10: an unknown extra field", good({ syn_extra: { a: [1] } })],
];

describe.each(CALLS)("LT4 token answer: $name", ({ at, call }) => {
  it.each(UNUSABLE)('%s gives invalid-response "%s"', async (_what, detail, answer) => {
    expect(await call(harness({ at, answer }))).toStrictEqual(invalid(detail));
  });

  it.each(USABLE)("%s gives a TokenGrant with AT-1 and RT-2", async (_what, answer) => {
    const grant = grantOf(await call(harness({ at, answer })));
    expect(Object.keys(grant).sort()).toEqual([
      "accessToken",
      "accessTokenUntil",
      "refreshToken",
      "refreshTokenUntil",
      "saveFirst",
    ]);
    expect(grant).toMatchObject({ accessToken: "AT-1", refreshToken: "RT-2" });
  });

  it.each([
    ["1 character, the first one allowed", "!"],
    ["1 character, the last one allowed", "~"],
    ["8192 characters", LONGEST],
  ])("tokens of %s are usable", async (_what, token) => {
    const answer = good({ access_token: token, refresh_token: token });
    const grant = grantOf(await call(harness({ at, answer })));
    // Compared as booleans: a failing text comparison would print 8192 characters.
    expect([grant.accessToken === token, grant.refreshToken === token]).toEqual([true, true]);
  });
});

/** The three answers that have no refresh token. */
const NO_TOKEN = [
  ["absent", undefined],
  ["null", null],
  ["empty", ""],
] as const;

describe("LT4 and LT6: an answer without a refresh token", () => {
  it.each(NO_TOKEN)('LT4, L9: %s gives "shape" for an exchange', async (_what, refresh_token) => {
    const h = harness({ answer: good({ refresh_token }) });
    expect(await exchange(h)).toStrictEqual(invalid("shape"));
  });

  it.each(NO_TOKEN)(
    "LT6: %s gives the token that was sent with saveFirst false, for a refresh",
    async (_what, refresh_token) => {
      const h = harness({ at: SETUP.refreshAt, answer: good({ refresh_token }) });
      expect(grantOf(await refresh(h))).toMatchObject({
        accessToken: "AT-1",
        refreshToken: "RT-1",
        saveFirst: false,
      });
    },
  );
});

describe("LT6 new or same refresh token", () => {
  it("a refresh with another refresh token gives that one with saveFirst true", async () => {
    const grant = grantOf(await refresh(harness({ at: SETUP.refreshAt })));
    expect(grant).toMatchObject({ refreshToken: "RT-2", saveFirst: true });
  });

  it("a refresh with the one that was sent gives it with saveFirst false", async () => {
    const h = harness({ at: SETUP.refreshAt, answer: good({ refresh_token: "RT-1" }) });
    expect(grantOf(await refresh(h))).toMatchObject({ refreshToken: "RT-1", saveFirst: false });
  });

  it("a token that differs only in capitals is another one", async () => {
    const h = harness({ at: SETUP.refreshAt, answer: good({ refresh_token: "rt-1" }) });
    expect(grantOf(await refresh(h))).toMatchObject({ refreshToken: "rt-1", saveFirst: true });
  });

  it("after an exchange saveFirst is true", async () => {
    const grant = grantOf(await exchange(harness()));
    expect(grant).toMatchObject({ refreshToken: "RT-2", saveFirst: true });
  });
});

// ---- When a token ends ----

/** `expires_in` as JSON text, and the minute and second after 10:00 at which the access token ends. */
const ACCESS_ENDS = [
  ["240", "04:00"],
  ["900", "05:00"],
  ['"240"', "05:00"],
  ["null", "05:00"],
  ["0", "00:00"],
  ["-1", "05:00"],
  ["240.0", "04:00"],
  ["2.4e2", "04:00"],
  ["240.5", "05:00"],
  ["1", "00:01"],
  ["299", "04:59"],
  ["300", "05:00"],
  ["301", "05:00"],
  ["1e15", "05:00"],
  ["1e300", "05:00"],
] as const;

describe.each(CALLS)("LT5 end of the access token (L5): $name", ({ at, call }) => {
  const end = (minutes: string) => new Date(at.replace("00:00Z", `${minutes}Z`));

  it.each(ACCESS_ENDS)("expires_in %s ends at 10:%s", async (raw, minutes) => {
    const h = harness({ at, answer: goodWithRaw("expires_in", raw) });
    expect(grantOf(await call(h)).accessTokenUntil).toEqual(end(minutes));
  });

  it("without expires_in it ends at 10:05:00", async () => {
    const h = harness({ at, answer: good({ expires_in: undefined }) });
    expect(grantOf(await call(h)).accessTokenUntil).toEqual(end("05:00"));
  });

  it("both ends count from the now() before the request, which is read once", async () => {
    const options = { refreshRollsForward: true };
    const h = harness({ at, options, openMs: 90 * 60_000 });
    const grant = grantOf(await call(h));
    expect(grant.accessTokenUntil).toEqual(end("04:00"));
    expect(grant.refreshTokenUntil.getTime() - Date.parse(at)).toBe(20 * 24 * 3_600_000);
    expect(h.reads).toEqual({ total: 1, beforeRequest: 1 });
  });
});

type EndCase = {
  readonly what: string;
  readonly options?: Partial<Sb1LoginOptions>;
  readonly answer?: Reply;
  /** The end that the caller passes in, when it is not that of the shared setup. */
  readonly until?: string;
  readonly end: string;
};
const SYN_END = { refreshEndField: "syn_end" };
const ROLLS = { refreshRollsForward: true };

const AFTER_LOGIN: readonly EndCase[] = [
  { what: "L6: GOOD", end: "2026-03-21T10:00:00Z" },
  {
    what: "L6: the answer names an earlier end",
    options: SYN_END,
    answer: good({ syn_end: 864_000 }),
    end: "2026-03-11T10:00:00Z",
  },
  {
    what: "L6: the answer names a later end",
    options: SYN_END,
    answer: good({ syn_end: 2_592_000 }),
    end: "2026-03-21T10:00:00Z",
  },
  {
    what: "no option names the field",
    answer: good({ syn_end: 864_000 }),
    end: "2026-03-21T10:00:00Z",
  },
  { what: "the named field is absent", options: SYN_END, end: "2026-03-21T10:00:00Z" },
  {
    what: "the named field is a text",
    options: SYN_END,
    answer: good({ syn_end: "864000" }),
    end: "2026-03-21T10:00:00Z",
  },
  {
    what: "the named field is negative",
    options: SYN_END,
    answer: good({ syn_end: -1 }),
    end: "2026-03-21T10:00:00Z",
  },
  {
    what: "the named field is not a whole number",
    options: SYN_END,
    answer: good({ syn_end: 0.5 }),
    end: "2026-03-21T10:00:00Z",
  },
  {
    what: "the named field is 0",
    options: SYN_END,
    answer: good({ syn_end: 0 }),
    end: "2026-03-01T10:00:00Z",
  },
  {
    what: "the named field is 1e300",
    options: SYN_END,
    answer: goodWithRaw("syn_end", "1e300"),
    end: "2026-03-21T10:00:00Z",
  },
];

const AFTER_REFRESH: readonly EndCase[] = [
  { what: "L7: a new token, not rolling forward", end: "2026-03-21T10:00:00Z" },
  { what: "L7: a new token, rolling forward", options: ROLLS, end: "2026-03-31T10:00:00Z" },
  {
    what: "L8: rolling forward, but no new token",
    options: ROLLS,
    answer: good({ refresh_token: undefined }),
    end: "2026-03-21T10:00:00Z",
  },
  {
    what: "rolling forward, but the same token",
    options: ROLLS,
    answer: good({ refresh_token: "RT-1" }),
    end: "2026-03-21T10:00:00Z",
  },
  {
    what: "L8: the answer names an earlier end",
    options: SYN_END,
    answer: good({ syn_end: 86_400 }),
    end: "2026-03-12T10:00:00Z",
  },
  {
    what: "L8: the answer names a later end",
    options: SYN_END,
    answer: good({ syn_end: 2_592_000 }),
    end: "2026-03-21T10:00:00Z",
  },
  {
    what: "L8: rolling forward, a later end named",
    options: { ...SYN_END, ...ROLLS },
    answer: good({ syn_end: 2_592_000 }),
    end: "2026-03-31T10:00:00Z",
  },
  {
    what: "rolling forward, an earlier end named",
    options: { ...SYN_END, ...ROLLS },
    answer: good({ syn_end: 86_400 }),
    end: "2026-03-12T10:00:00Z",
  },
  {
    what: "no new token, an earlier end named",
    options: SYN_END,
    answer: good({ refresh_token: undefined, syn_end: 86_400 }),
    end: "2026-03-12T10:00:00Z",
  },
  {
    what: "rolling forward, a later end passed in",
    options: ROLLS,
    until: "2026-04-30T10:00:00Z",
    end: "2026-03-31T10:00:00Z",
  },
  {
    what: "not rolling, a later end passed in",
    until: "2026-04-30T10:00:00Z",
    end: "2026-04-30T10:00:00Z",
  },
  {
    what: "the end passed in is over",
    options: SYN_END,
    answer: good({ syn_end: 86_400 }),
    until: "2026-03-10T10:00:00Z",
    end: "2026-03-10T10:00:00Z",
  },
];

describe("LT5 end of the refresh token", () => {
  it.each(AFTER_LOGIN)("after a login (L6), $what: $end", async ({ options, answer, end }) => {
    const h = harness({ answer: answer ?? good(), options: options ?? {} });
    expect(grantOf(await exchange(h)).refreshTokenUntil).toEqual(new Date(end));
  });

  it.each(AFTER_REFRESH)(
    "after a refresh (L7, L8), $what: $end",
    async ({ options, answer, until, end }) => {
      const at = SETUP.refreshAt;
      const h = harness({ at, answer: answer ?? good(), options: options ?? {} });
      const refreshTokenUntil = new Date(until ?? SETUP.refreshTokenUntil);
      const grant = grantOf(await refresh(h, { refreshTokenUntil }));
      expect(grant.refreshTokenUntil).toEqual(new Date(end));
    },
  );

  describe("in a time zone with summer time", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("a day has 24 hours, also when summer time begins within the period", async () => {
      vi.stubEnv("TZ", "Europe/Oslo");
      const end = new Date("2026-03-31T10:00:00Z");
      const offsets = [new Date(SETUP.refreshAt), end].map((t) => t.getTimezoneOffset());
      expect(offsets, "the time zone of the test applies").toEqual([-60, -120]);
      const h = harness({ at: SETUP.refreshAt, options: ROLLS });
      expect(grantOf(await refresh(h)).refreshTokenUntil).toEqual(end);
    });
  });
});
