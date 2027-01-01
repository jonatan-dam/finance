// Shared helpers for the tests of the SB1 route (src/ingest/sb1-route.*.test.ts, T184): the setup of RX1 to RX9
// (src/ingest/SPEC.md § Synthetic examples of the SB1 route; fixtures/ingest/sb1-route.json), a route over
// stand-ins for the reader and for `access` that record their calls, a clock that the test sets, and the expected
// parts. Test code only; nothing here is the implementation. Every token, id and answer is invented.
import * as fc from "fast-check";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import type {
  AccountFetch,
  AccountLink,
  Sb1Reader,
  Sb1ReadError,
  Sb1RequestCount,
} from "../../src/adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IngestConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { MoneyResult } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type {
  BankRoute,
  RouteError,
  Sb1RouteAccess,
  Sb1RouteAccessError,
} from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import { createSb1Route } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ImportRepository } from "../../src/store/index.js";
import { ACC_2, bankOf, clockAt, DAY, runAt, type Window } from "./import-run.js";
import { ACC } from "./ingest.js";
import { readJson } from "./json.js";
import { DEFAULT_PROFILE, item, stored } from "./sb1-parse.js";
import { okOf } from "./scenarios.js";
import { consentWith, winter } from "./schedule.js";

// Deterministic property runs: a fixed seed, no time or randomness outside fast-check.
fc.configureGlobal({ seed: 1840, numRuns: 200, includeErrorInReport: true });

// ---- Setup ----

/** The bank of the examples: `acc-001` to `key-1`, `acc-002` to `key-2`, consent `c1`, overlap 10. */
export const SB1 = readJson("fixtures/ingest/sb1-route.json") as unknown as {
  readonly consentId: string;
  readonly links: readonly [AccountLink, AccountLink];
  readonly ingest: IngestConfig;
  readonly overlapDays: number;
  readonly accessMinutes: number;
  readonly window: Window;
  /** The stored text of a balance; 150000 øre. */
  readonly balance: string;
};
/** The third account of OX1 to OX4, and the links of the bank with it. */
export const ACC_3 = "acc-003";
export const THREE_LINKS: readonly AccountLink[] = [
  ...SB1.links,
  { accountId: ACC_3, accountKey: "key-3" },
];
/** An account without a link. */
export const NO_LINK = "acc-009";
/** The clock at the start of every route that is not told otherwise. */
export const START = winter(DAY, "06:05");

export const minutesAfter = (at: Date, minutes: number): Date =>
  new Date(at.getTime() + minutes * 60_000);

/** The JSON text of `date` for a transaction of `day`: midnight in Norway, in winter. */
export const dateOf = (day: string): string => String(winter(day, "00:00").getTime());

/** `stored` of sb1-parse.ts, with the days of this window; that of the setup unless told otherwise. */
export const storedFor = (
  items: Parameters<typeof stored>[0],
  parts: Parameters<typeof stored>[1] = {},
  window: Window = SB1.window,
): string =>
  stored(items, { from: JSON.stringify(window.from), to: JSON.stringify(window.to), ...parts });

/** The stored text of the `n`th answer of the reader: one item, with an amount of its own. */
export const textOf = (n: number, window: Window = SB1.window): string =>
  storedFor([item({ amount: `-${String(n)}.00` })], {}, window);

/** What the reader says of its requests when one answer with one item, and one for a longer period, arrived. */
const REQUESTS: Sb1RequestCount = { sent: 2, most: 100, stoppedBy: null };
const NO_ANSWER: Sb1RequestCount = { sent: 1, most: null, stoppedBy: null };

// ---- Stand-in for `access` ----

export type AccessResult = MoneyResult<Sb1RouteAccess, Sb1RouteAccessError>;

/** An access token that `access` gives, with the consent id `c1` unless told otherwise. */
export const grant = (token: string, until: Date, id = SB1.consentId): AccessResult => ({
  ok: true,
  value: { accessToken: () => token, accessTokenUntil: until, consent: { id } },
});
export const noAccess = (error: Sb1RouteAccessError): AccessResult => ({ ok: false, error });
/** An access whose `accessToken()` throws. */
export const brokenToken = (until: Date, message = "synthetic"): AccessResult => ({
  ok: true,
  value: {
    accessToken: () => {
      throw new Error(message);
    },
    accessTokenUntil: until,
    consent: { id: SB1.consentId },
  },
});

// ---- Stand-in for the reader ----

export type ReaderRequest = Parameters<Sb1Reader["fetchAccount"]>[0];

/** What the reader gives for a request: `text` and `balance` arrive unless a part has an error. */
export const arrived = (
  request: ReaderRequest,
  o: {
    readonly text?: string;
    readonly body?: string;
    readonly transactions?: Sb1ReadError | undefined;
    readonly balance?: Sb1ReadError | undefined;
    /** Other values of `requests`, such as the number `most` of this answer and the error of the extra request. */
    readonly requests?: Partial<Sb1RequestCount>;
  } = {},
): AccountFetch => {
  const { accountId } = request.link;
  return {
    transactions:
      o.transactions === undefined
        ? {
            ok: true,
            value: {
              accountId,
              window: request.window,
              pages: [o.text ?? textOf(1, request.window)],
            },
          }
        : { ok: false, error: o.transactions },
    balance:
      o.balance === undefined
        ? { ok: true, value: { accountId, body: o.body ?? SB1.balance } }
        : { ok: false, error: o.balance },
    requests: { ...(o.transactions === undefined ? REQUESTS : NO_ANSWER), ...o.requests },
  };
};

export const REFUSED = { kind: "access-refused" } as const;
export const limitedBy = (retryAfterSeconds: number | null) =>
  ({ kind: "rate-limited", retryAfterSeconds }) as const;

// ---- A route on the stand-ins ----

type Clock = ReturnType<typeof clockAt>;
type RouteInput = Parameters<typeof createSb1Route>[0];
export type Setup = {
  /** Answers call `n` (from 1) of `access`; without it `AT-1`, `AT-2` and so on, valid for 5 minutes. */
  readonly access?: (n: number, consentId: string, clock: Clock) => AccessResult | Promise<never>;
  /** Answers call `n` (from 1) of the reader; without it `textOf(n)` and the balance arrive. */
  readonly reader?: (
    request: ReaderRequest,
    n: number,
    clock: Clock,
  ) => AccountFetch | Promise<never>;
  readonly at?: Date;
  readonly input?: Partial<Omit<RouteInput, "access" | "reader" | "now">>;
};

/** The arguments of `createSb1Route`, and what the stand-ins were asked for, in order. */
export function sb1Input(setup: Setup = {}) {
  const start = setup.at ?? START;
  const clock = clockAt(start);
  const consentIds: string[] = [];
  const requests: ReaderRequest[] = [];
  const access =
    setup.access ??
    ((n: number) =>
      grant(`AT-${String(n)}`, minutesAfter(clock.at ?? start, SB1.accessMinutes), SB1.consentId));
  const reader =
    setup.reader ??
    ((request: ReaderRequest, n: number) => arrived(request, { text: textOf(n, request.window) }));
  const input: RouteInput = {
    // Neither is async: a stand-in that throws then throws, and does not reject.
    access: (consentId) => {
      consentIds.push(consentId);
      return Promise.resolve(access(consentIds.length, consentId, clock));
    },
    reader: {
      fetchAccount: (request) => {
        requests.push(request);
        return Promise.resolve(reader(request, requests.length, clock));
      },
    },
    now: () => clock.now(),
    consentId: SB1.consentId,
    profile: DEFAULT_PROFILE,
    ingest: SB1.ingest,
    links: SB1.links,
    parseRules: { pendingComplete: true },
    overlapDays: SB1.overlapDays,
    ...setup.input,
  };
  return {
    input,
    clock,
    consentIds,
    requests,
    tokens: () => requests.map((r) => r.accessToken),
    /** The calls of `access` and of the reader until now, as in the SPEC's "calls 2 / 1". */
    calls: (): [access: number, reader: number] => [consentIds.length, requests.length],
  };
}

/** A route with the setup of the examples, and what `sb1Input` gives. */
export function sb1Route(setup: Setup = {}) {
  const stand = sb1Input(setup);
  return { ...stand, route: okOf(createSb1Route(stand.input)) };
}

/** `fetchAccount` for the window of the setup. */
export const fetchFrom = (route: BankRoute, accountId = ACC) =>
  route.fetchAccount(accountId, SB1.window);

/** One run for both accounts with a new route, at `at` and with the consent `consentId`. */
export async function runSb1(
  imports: ImportRepository,
  at: Date,
  setup: Omit<Setup, "at"> & {
    readonly consentId?: string;
    readonly accounts?: readonly string[];
  } = {},
) {
  const consentId = setup.consentId ?? SB1.consentId;
  const stand = sb1Route({ ...setup, at, input: { consentId, ...setup.input } });
  const bank = bankOf(stand.route, setup.accounts ?? [ACC, ACC_2], {
    consent: consentWith({ id: consentId }),
  });
  const outcomes = await runAt(imports, at, [bank], { deps: { now: stand.clock.now } });
  return { ...stand, outcomes };
}

// ---- Expected parts ----

type Refused = { readonly ok: false; readonly error: RouteError };
export const failedPart = (code: string): Refused => ({
  ok: false,
  error: { kind: "failed", code },
});
export const limitedPart = (retryAfterSeconds: number | null): Refused => ({
  ok: false,
  error: limitedBy(retryAfterSeconds),
});
export const EXPIRED_PART: Refused = { ok: false, error: { kind: "consent-expired" } };
export const bothParts = (part: Refused) => ({ transactions: part, balances: part });

/** The transactions part with this one text, for the window of the setup. */
export const pagesPart = (text: string) => ({
  ok: true,
  value: { window: SB1.window, pages: [text] },
});
export const BALANCE_PART = { ok: true, value: SB1.balance };
/** Both parts of the `n`th answer of the reader. */
export const answerPart = (n: number) => ({
  transactions: pagesPart(textOf(n)),
  balances: BALANCE_PART,
});

// ---- The two tables of errors (SPEC § Fetching an account) ----

type AccessCase = { readonly error: Sb1RouteAccessError; readonly part: Refused };
type Cause = Extract<Sb1RouteAccessError, { readonly kind: "refresh-failed" }>["cause"];

/** Every cause of `refresh-failed`; the type makes a missing kind a type error. */
const CAUSES: { readonly [K in Cause["kind"]]: Extract<Cause, { readonly kind: K }> } = {
  "rate-limited": { kind: "rate-limited", retryAfterSeconds: 900 },
  "client-error": { kind: "client-error", status: 400, code: "invalid_request" },
  "server-error": { kind: "server-error", status: 503, attempts: 3 },
  network: { kind: "network", cause: "timeout", attempts: 3 },
  "invalid-response": { kind: "invalid-response", detail: "json" },
};
const refreshFailed = (cause: Cause, part: Refused): AccessCase => ({
  error: { kind: "refresh-failed", cause },
  part,
});

/** The part for every error without a cause; the type makes a missing kind a type error. */
const WITHOUT_CAUSE: Readonly<
  Record<Exclude<Sb1RouteAccessError["kind"], "refresh-failed">, Refused>
> = {
  "no-consent": EXPIRED_PART,
  "consent-expired": EXPIRED_PART,
  busy: failedPart("access-busy"),
  conflict: failedPart("access-conflict"),
  "not-saved": failedPart("access-not-saved"),
  storage: failedPart("access-storage"),
  "stored-invalid": failedPart("access-stored-invalid"),
};

/** The part that each error of the table "Errors of `access`" gives, by a name for the test. */
export const ACCESS_ERRORS: Readonly<Record<string, AccessCase>> = {
  ...Object.fromEntries(
    Object.entries(WITHOUT_CAUSE).map(([kind, part]) => [
      kind,
      { error: { kind: kind as keyof typeof WITHOUT_CAUSE }, part },
    ]),
  ),
  "refresh-failed, rate-limited with 900 seconds": refreshFailed(
    CAUSES["rate-limited"],
    limitedPart(900),
  ),
  "refresh-failed, rate-limited without a time": refreshFailed(limitedBy(null), limitedPart(null)),
  ...Object.fromEntries(
    Object.values(CAUSES)
      .filter((cause) => cause.kind !== "rate-limited")
      .map((cause) => [
        `refresh-failed, ${cause.kind}`,
        refreshFailed(cause, failedPart("access-refresh-failed")),
      ]),
  ),
};

/** Every error after which the route goes on; the type makes a missing kind a type error. */
export const GOES_ON: {
  readonly [K in Exclude<Sb1ReadError["kind"], "access-refused" | "rate-limited">]: Extract<
    Sb1ReadError,
    { readonly kind: K }
  >;
} = {
  network: { kind: "network", cause: "network", attempts: 3 },
  "server-error": { kind: "server-error", status: 503, attempts: 3 },
  "client-error": { kind: "client-error", status: 404, code: null },
  "invalid-response": { kind: "invalid-response", detail: "shape" },
  "invalid-window": { kind: "invalid-window" },
  "invalid-link": { kind: "invalid-link" },
  "account-not-listed": { kind: "account-not-listed" },
};

/** Fails when `text` holds one of the values that no error, message or outcome may hold. */
export function expectNone(text: string, values: readonly string[]): void {
  for (const value of values) expect(text).not.toContain(value);
}
