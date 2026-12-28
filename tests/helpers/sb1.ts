// Shared helpers for the tests of the SB1 adapter's login and tokens (src/adapters/sb1/*.test.ts, T135).
// Everything is synthetic: the shared setup of SPEC.md § Synthetic examples (fixtures/adapters/sb1/login.json),
// a stand-in for the HTTP client that records requests, a fake clock and a log collector. Nothing here
// touches the network. Test code only; nothing here is implementation.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import { createSb1Login } from "../../src/adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import type {
  HttpClient,
  HttpRequest,
  Sb1Client,
  Sb1LogEntry,
  Sb1Login,
  Sb1LoginError,
  Sb1LoginOptions,
  Sb1Result,
  TokenGrant,
} from "../../src/adapters/sb1/index.js";
import { readJson } from "./json.js";

// Deterministic property runs: a fixed seed, no time or randomness outside fast-check.
fc.configureGlobal({ seed: 1350, numRuns: 200, includeErrorInReport: true });

// ---- Shared setup (SPEC.md § Synthetic examples) ----

export const SETUP = readJson("fixtures/adapters/sb1/login.json") as unknown as {
  readonly options: Sb1LoginOptions;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUrl: string;
  readonly loginAt: string;
  readonly refreshAt: string;
  readonly refreshToken: string;
  readonly refreshTokenUntil: string;
  readonly good: Readonly<Record<string, unknown>>;
};

export const clientOf = (id: string, secret: string): Sb1Client => ({
  clientId: () => id,
  clientSecret: () => secret,
});

// ---- Answers of the stand-in ----

export type Reply = Awaited<ReturnType<HttpClient>>;

/** An answer; an object is written as JSON, a text is sent as it is. */
export function reply(
  status: number,
  body: unknown = "",
  headers: Readonly<Record<string, string>> = {},
): Reply {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return { ok: true, response: { status, headers, body: text } };
}

/** The answer `GOOD`, with other or extra fields; a field that is `undefined` is left out. */
export const good = (over: Readonly<Record<string, unknown>> = {}): Reply =>
  reply(200, { ...SETUP.good, ...over });

/** `GOOD` with the field `name` written as the JSON text `raw`, for numbers such as `240.0` and `1e300`. */
export function goodWithRaw(name: string, raw: string): Reply {
  const others = JSON.stringify({ ...SETUP.good, [name]: undefined });
  return reply(200, `{${JSON.stringify(name)}:${raw},${others.slice(1)}`);
}

export const failure = (cause: "network" | "timeout"): Reply => ({ ok: false, failure: cause });

// ---- A login on the stand-in ----

export type Harness = {
  readonly login: Sb1Login;
  /** Every request that was sent, in order. */
  readonly requests: HttpRequest[];
  readonly logs: Sb1LogEntry[];
  /** How often the clock was read, in all and before the first request was sent. */
  readonly reads: { total: number; beforeRequest: number };
};

/**
 * A login whose every request gets `answer`, also a second one, so that a repeated request is counted.
 * The clock stands at `at`; it moves on by `openMs` while a request is open.
 */
export function harness(
  setup: {
    readonly answer?: Reply;
    readonly options?: Partial<Sb1LoginOptions>;
    readonly client?: Sb1Client;
    readonly at?: string;
    readonly openMs?: number;
  } = {},
): Harness {
  const requests: HttpRequest[] = [];
  const logs: Sb1LogEntry[] = [];
  const reads = { total: 0, beforeRequest: 0 };
  let time = Date.parse(setup.at ?? SETUP.loginAt);
  const login = createSb1Login(
    {
      http: (request) => {
        if (requests.length === 0) reads.beforeRequest = reads.total;
        requests.push(request);
        time += setup.openMs ?? 0;
        return Promise.resolve(setup.answer ?? good());
      },
      client: setup.client ?? clientOf(SETUP.clientId, SETUP.clientSecret),
      now: () => {
        reads.total += 1;
        return new Date(time);
      },
      log: (entry) => {
        logs.push(entry);
      },
    },
    { ...SETUP.options, ...setup.options },
  );
  return { login, requests, logs, reads };
}

export type LoginResult = Sb1Result<TokenGrant, Sb1LoginError>;

/** The exchange of L3: the code `CODE-1`, with the state that is expected. */
export const exchange = (
  h: Harness,
  over: Partial<Parameters<Sb1Login["exchangeCode"]>[0]> = {},
): Promise<LoginResult> =>
  h.login.exchangeCode({
    code: "CODE-1",
    state: "s-1",
    expectedState: "s-1",
    redirectUrl: SETUP.redirectUrl,
    ...over,
  });

/** The refresh of L4: the token `RT-1` with its end. */
export const refresh = (
  h: Harness,
  over: Partial<Parameters<Sb1Login["refreshTokens"]>[0]> = {},
): Promise<LoginResult> =>
  h.login.refreshTokens({
    refreshToken: SETUP.refreshToken,
    refreshTokenUntil: new Date(SETUP.refreshTokenUntil),
    ...over,
  });

/** Both calls that send a request, each with the time of its examples. */
export const CALLS = [
  { name: "exchange", at: SETUP.loginAt, call: (h: Harness) => exchange(h) },
  { name: "refresh", at: SETUP.refreshAt, call: (h: Harness) => refresh(h) },
] as const;

/** The grant of a result; fails the test for an error. */
export function grantOf(result: LoginResult): TokenGrant {
  if (!result.ok) throw new Error(`expected a TokenGrant, got ${result.error.kind}`);
  return result.value;
}
