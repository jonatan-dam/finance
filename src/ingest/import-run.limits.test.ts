// T069 ingest: when the import run sends no request (src/ingest/SPEC.md § Order of a run, steps 4 and 6;
// acceptance criteria F13, F14 and F15, and the daily limit). A real store in a temporary directory and a
// fake route. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_2,
  type Answer,
  answer,
  ATTEMPT,
  attempted,
  bankOf,
  both,
  clockAt,
  commitElsewhere,
  DAY,
  errorOf,
  EXPIRED,
  failure,
  FETCHED,
  firstRun,
  limited,
  NEXT,
  outcomeOf,
  type Part,
  routeOf,
  runAt,
  runOne,
  skipped,
  stateOf,
  storeError,
  withCommits,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { NONE, SAVED } from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentWith, lastAt, winter } from "../../tests/helpers/schedule.js";
import type { ImportRepository } from "../store/index.js";
import type { Consent, FetchState, SkipReason } from "./index.js";

installGuards();

const MORNING = winter(DAY, "06:05");
const AFTERNOON = winter(DAY, "16:00");
const HOUR = 3_600_000;
const MAX_PAUSE = 31 * 24 * HOUR;

const freshImports = async (): Promise<ImportRepository> => (await freshStore()).store.imports;
const failing = (transactions: Part, balances: Part = transactions) =>
  routeOf((_, window) => answer(window, { transactions, balances }));
const after = (now: Date, ms: number): string => new Date(now.getTime() + ms).toISOString();

describe("F13 a rate limit pauses the account", () => {
  it.each([
    ["no time given: rateLimitPauseMinutes", limited(), limited(), HOUR],
    ["the time that is given", limited(90), limited(90), 90_000],
    ["0 seconds", limited(0), limited(0), 0],
    ["a negative time: rateLimitPauseMinutes", limited(-1), limited(-1), HOUR],
    ["NaN: rateLimitPauseMinutes", limited(NaN), limited(NaN), HOUR],
    ["both limited: the longer one is the second", limited(90), limited(120), 120_000],
    ["both limited: the longer one is the first", limited(7200), limited(), 2 * HOUR],
    ["both limited: rateLimitPauseMinutes is longer", limited(90), limited(), HOUR],
    ["only the transactions limited", limited(90), failure("timeout"), 90_000],
    ["only the balance limited", failure("timeout"), limited(90), 90_000],
    ["exactly 31 days", limited(MAX_PAUSE / 1000), limited(0), MAX_PAUSE],
    ["more than 31 days", limited(MAX_PAUSE / 1000 + 1), limited(0), MAX_PAUSE],
    ["a time that no date can hold", limited(Number.MAX_VALUE), limited(0), MAX_PAUSE],
    ["a part of a millisecond is rounded up", limited(0.0001), limited(0), 1],
  ] as const)("%s", async (_, transactions, balances, pause) => {
    const imports = await freshImports();
    const outcome = await runOne(imports, MORNING, failing(transactions, balances).route);
    const code = (part: Part) =>
      part === "ok" ? part : part.kind === "failed" ? part.code : part.kind;
    expect(outcome).toStrictEqual(outcomeOf(attempted(code(transactions), code(balances))));
    expect((await stateOf(imports)).pausedUntil).toBe(after(MORNING, pause));
  });

  it("rateLimitPauseMinutes above 31 days also counts as 31 days", async () => {
    const imports = await freshImports();
    const input = { rateLimitPauseMinutes: 31 * 24 * 60 + 1 };
    await runOne(imports, MORNING, failing(limited()).route, { input });
    expect((await stateOf(imports)).pausedUntil).toBe(after(MORNING, MAX_PAUSE));
  });

  it("the pause counts from the answer, not from the start of the account", async () => {
    const imports = await freshImports();
    const clock = clockAt(MORNING);
    const answered = winter(DAY, "06:09:30.250");
    const { route } = routeOf((_, window) => {
      clock.at = answered;
      return answer(window, { transactions: limited(90), balances: limited(90) });
    });
    await runOne(imports, MORNING, route, { deps: { now: clock.now } });
    expect((await stateOf(imports)).pausedUntil).toBe(after(answered, 90_000));
  });

  it("the part that is not limited is still stored and imported", async () => {
    const imports = await freshImports();
    const outcome = await runOne(imports, MORNING, failing(limited(), "ok").route);
    expect(outcome).toStrictEqual(
      outcomeOf(attempted("rate-limited", "ok"), {
        imported: { transactions: NONE, balance: SAVED },
      }),
    );
    expect((await stateOf(imports)).pausedUntil).toBe(after(MORNING, HOUR));
  });

  it("a stored later pausedUntil is kept, and then nothing is saved after the attempt", async () => {
    for (const [stored, expected, commits] of [
      [after(MORNING, 2 * HOUR), after(MORNING, 2 * HOUR), ATTEMPT],
      [after(MORNING, HOUR / 2), after(MORNING, HOUR), ATTEMPT + 1],
    ] as const) {
      const imports = await freshImports();
      const hooked = withCommits(imports, ACC, (_, real) => real());
      // Another run saves its pause while the request is open.
      const { route } = routeOf(async (_, window) => {
        await commitElsewhere(imports, { pausedUntil: stored });
        return answer(window, { transactions: limited(), balances: limited() });
      });
      await runOne(hooked.imports, MORNING, route);
      expect((await stateOf(imports)).pausedUntil).toBe(expected);
      expect(hooked.seen).toHaveLength(commits);
    }
  });

  it("the pause ends exactly at pausedUntil", async () => {
    const imports = await freshImports();
    const end = winter(DAY, "16:30");
    const seconds = (end.getTime() - MORNING.getTime()) / 1000;
    await runOne(imports, MORNING, failing(limited(seconds)).route);
    const { route, requests } = routeOf();
    const before = await runOne(imports, new Date(end.getTime() - 1), route);
    expect(before).toStrictEqual(skipped("paused"));
    expect(requests).toEqual([]);
    expect((await runOne(imports, end, route)).fetch).toStrictEqual(FETCHED);
  });

  it("the other accounts of the bank are still fetched, also in a later run", async () => {
    const imports = await freshImports();
    const { route, accounts } = routeOf((accountId, window) =>
      answer(
        window,
        accountId === ACC ? { transactions: limited(86_400), balances: limited(86_400) } : {},
      ),
    );
    const banks = [bankOf(route, [ACC, ACC_2])];
    await runAt(imports, MORNING, banks);
    const later = await runAt(imports, AFTERNOON, banks);
    expect(later.map((o) => o.fetch)).toStrictEqual([
      { kind: "skipped", reason: "paused" },
      FETCHED,
    ]);
    expect(accounts()).toEqual([ACC, ACC_2, ACC_2]);
    expect((await stateOf(imports, ACC_2)).pausedUntil).toBeNull();
  });
});

describe("F14 an expired or missing consent", () => {
  const expiredFor = (id: string, transactions: Part = EXPIRED, balances: Part = EXPIRED) =>
    routeOf((accountId, window) =>
      answer(window, accountId === id ? { transactions, balances } : {}),
    );

  it.each([
    ["both parts", EXPIRED, EXPIRED, attempted("consent-expired", "consent-expired")],
    ["only the transactions", EXPIRED, "ok", attempted("consent-expired", "ok")],
    ["only the balance", "ok", EXPIRED, attempted("ok", "consent-expired")],
  ] as const)(
    "%s: no further request to that bank in this run or a later one, in any order; other banks go on",
    async (_, transactions, balances, fetch) => {
      const imports = await freshImports();
      const { route, accounts } = expiredFor(ACC_2, transactions, balances);
      const other = routeOf();
      const ids = ["acc-000", ACC_2, "acc-003", "acc-004"];
      // The other bank has the same consent id: the rule holds per bank.
      const otherBank = bankOf(other.route, ["acc-005"], { bankId: "bank-2" });
      const outcomes = await runAt(imports, MORNING, [bankOf(route, ids), otherBank]);
      const gone = { kind: "skipped", reason: "consent-expired" };
      expect(outcomes.map((o) => o.fetch)).toStrictEqual([FETCHED, fetch, gone, gone, FETCHED]);
      expect(accounts()).toEqual(["acc-000", ACC_2]);
      expect((await stateOf(imports, ACC_2)).expiredConsent).toBe(consentWith().id);

      const reversed = [bankOf(route, [...ids].reverse()), otherBank];
      const later = await runAt(imports, AFTERNOON, reversed);
      expect(later.map((o) => o.fetch)).toStrictEqual([gone, gone, gone, gone, FETCHED]);
      expect(accounts()).toHaveLength(2);
      expect(other.requests).toHaveLength(2);
    },
  );

  it("with a new consent id, fetching starts again for every account of the bank", async () => {
    const imports = await freshImports();
    await runAt(imports, MORNING, [bankOf(expiredFor(ACC).route, [ACC, ACC_2])]);
    const { route, accounts } = routeOf();
    const consent = consentWith({ id: "c2" });
    const outcomes = await runAt(imports, AFTERNOON, [bankOf(route, [ACC, ACC_2], { consent })]);
    expect(outcomes.map((o) => o.fetch)).toStrictEqual([FETCHED, FETCHED]);
    expect(accounts()).toEqual([ACC, ACC_2]);
  });

  it("the rule also holds in this run when the commit after the fetch fails", async () => {
    const imports = await freshImports();
    const hooked = withCommits(imports, ACC, (n, real) =>
      n === ATTEMPT ? real() : storeError("storage"),
    );
    const { route, accounts } = expiredFor(ACC);
    const outcomes = await runAt(hooked.imports, MORNING, [bankOf(route, [ACC, ACC_2])]);
    expect(outcomes).toStrictEqual([
      outcomeOf(errorOf("storage")),
      skipped("consent-expired", { accountId: ACC_2 }),
    ]);
    expect(accounts()).toEqual([ACC]);
  });

  it("at validUntil, after it and with an invalid validUntil there is no request; just before it there is", async () => {
    const imports = await freshImports();
    const { route, requests } = routeOf();
    const run = async (validUntil: Date) => {
      const bank = bankOf(route, [ACC], { consent: consentWith({ validUntil }) });
      return (await runAt(imports, MORNING, [bank]))[0];
    };
    for (const validUntil of [MORNING, winter(DAY, "06:00"), new Date(NaN)])
      expect(await run(validUntil)).toStrictEqual(skipped("consent-expired"));
    expect(requests).toEqual([]);
    expect(await stateOf(imports)).toBeNull();
    expect((await run(new Date(MORNING.getTime() + 1)))?.fetch).toStrictEqual(FETCHED);
  });

  const NOT_DUE = lastAt(DAY, "16:00");
  const CLOCK = lastAt(NEXT, "06:00", 1, { pausedUntil: after(AFTERNOON, HOUR) });
  const PAUSED = lastAt(DAY, "16:00", 1, { pausedUntil: after(AFTERNOON, HOUR) });
  const FULL = lastAt(DAY, "10:00", 4);
  const EXPIRED_STATE = { ...CLOCK, expiredConsent: "c1" };
  const TIME_OVER = consentWith({ validUntil: AFTERNOON });
  const order: readonly [SkipReason, string, Consent | null, boolean, FetchState][] = [
    ["no-consent", "all other reasons apply", null, false, EXPIRED_STATE],
    ["consent-expired", "by the state, and not linked", consentWith(), false, EXPIRED_STATE],
    ["consent-expired", "by validUntil, and not linked", TIME_OVER, false, CLOCK],
    ["not-linked", "and the clock is wrong", consentWith(), false, CLOCK],
    ["clock", "and paused", consentWith(), true, CLOCK],
    ["paused", "and not due", consentWith(), true, PAUSED],
    ["not-due", "last attempt at this sync time", consentWith(), true, NOT_DUE],
    ["daily-limit", "4 attempts today", consentWith(), true, FULL],
  ];
  it.each(order)("skip reason %s: %s", async (reason, _, consent, linked, state) => {
    const imports = await freshImports();
    await commitElsewhere(imports, state);
    const { route, requests } = routeOf();
    const bank = bankOf(route, [{ accountId: ACC, linked }], { consent });
    expect(await runAt(imports, AFTERNOON, [bank])).toStrictEqual([skipped(reason)]);
    expect(requests).toEqual([]);
    expect(await stateOf(imports)).toStrictEqual(state);
  });

  it("the daily limit is configMaxPerDay when that is given, else the fact", async () => {
    const imports = await freshImports();
    await commitElsewhere(imports, lastAt(DAY, "10:00", 2));
    const { route } = routeOf();
    const low = await runOne(imports, AFTERNOON, route, { input: { configMaxPerDay: 2 } });
    expect(low).toStrictEqual(skipped("daily-limit"));
    expect((await runOne(imports, AFTERNOON, route)).fetch).toStrictEqual(FETCHED);
  });
});

describe("F15 after any other error the account waits for its next sync time", () => {
  const UNEXPECTED = attempted("unexpected", "unexpected");
  const wrong = (value: unknown) => () => value as Answer;
  const good = answer({ from: DAY, to: DAY });
  it.each([
    [
      "an error of both parts",
      failing(failure("timeout"), failure("x")).route,
      attempted("timeout", "x"),
    ],
    [
      "a fetchAccount that throws",
      routeOf(() => {
        throw new Error("synthetic");
      }).route,
      UNEXPECTED,
    ],
    [
      "a fetchAccount that rejects",
      routeOf(() => Promise.reject(new Error("synthetic"))).route,
      UNEXPECTED,
    ],
    ["the answer undefined", routeOf(wrong(undefined)).route, UNEXPECTED],
    ["the answer null", routeOf(wrong(null)).route, UNEXPECTED],
    ["a text as answer", routeOf(wrong("synthetic")).route, UNEXPECTED],
    ["an empty answer", routeOf(wrong({})).route, UNEXPECTED],
    ["only transactions", routeOf(wrong({ transactions: good.transactions })).route, UNEXPECTED],
    ["only a balance", routeOf(wrong({ balances: good.balances })).route, UNEXPECTED],
    ["null for the balance", routeOf(wrong({ ...good, balances: null })).route, UNEXPECTED],
    [
      "null for the transactions",
      routeOf(wrong({ ...good, transactions: null })).route,
      UNEXPECTED,
    ],
  ])("%s", async (_, route, fetch) => {
    const imports = await freshImports();
    await firstRun(imports);
    const before = await stateOf(imports);
    expect(await runOne(imports, AFTERNOON, route)).toStrictEqual(outcomeOf(fetch));
    expect(await stateOf(imports)).toStrictEqual({
      ...before,
      attempts: 2,
      lastAttempt: { at: { day: DAY, time: "16:00" }, countThatDay: 2 },
    });

    const next = routeOf();
    for (const now of [AFTERNOON, winter(DAY, "16:01"), winter(NEXT, "05:59")])
      expect(await runOne(imports, now, next.route)).toStrictEqual(skipped("not-due"));
    expect(next.requests).toEqual([]);
    expect(await runOne(imports, winter(NEXT, "06:00"), next.route)).toStrictEqual(
      outcomeOf(FETCHED, { imported: both(0) }),
    );
  });
});
