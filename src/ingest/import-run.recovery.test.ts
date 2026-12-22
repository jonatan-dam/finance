// T069 ingest: responses that an earlier run left, and deleting old ones (src/ingest/SPEC.md § Order of a run,
// steps 2 and 3; acceptance criteria F16 and F19). A real store in a temporary directory; a crash is a run
// that never hears of its last commit. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_2,
  answer,
  bankOf,
  both,
  COFFEE,
  crashAfterCommit,
  DAY,
  FETCHED,
  firstRun,
  holds,
  NEXT,
  outcomeOf,
  RESPONSE,
  routeOf,
  runAt,
  runOne,
  skipped,
  stateOf,
  withCommits,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fakePages,
  failed,
  NONE,
  type RawResponse,
  SAVED,
  SHARED_STATE,
  stateWith,
  storeWith,
} from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC, addDays, booked, bookedRecord } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentWith, EMPTY_STATE, summer, winter } from "../../tests/helpers/schedule.js";
import type { FetchState, ImportBank } from "./index.js";

installGuards();

const AFTERNOON = winter(DAY, "16:00");
const NOT_FOUND = { ok: false, error: { kind: "not-found" } };

/** A stored response of `day` with COFFEE 1 and balance 120000. */
const response = (day: string): RawResponse => ({
  day,
  transactions: fakePages([COFFEE], { from: "2025-12-10", to: day }),
  balances: "120000",
});

/** The only outcome for `acc-001` of a bank with these settings. */
async function outcomeAt(
  imports: Parameters<typeof runAt>[0],
  now: Date,
  bank: ImportBank,
): Promise<unknown> {
  const [outcome] = await runAt(imports, now, [bank]);
  return outcome;
}

describe("F16 a response that a crash left is imported by the next run", () => {
  it("on the same day, the end state is that of a run without a crash, and no request is sent", async () => {
    const extra = booked(DAY, -9900, "BOOKS 1");
    const ends = [];
    for (const crash of [false, true]) {
      const { imports } = (await freshStore()).store;
      await firstRun(imports);
      const { route, requests } = routeOf((_, window) =>
        answer(window, { items: [COFFEE, extra], balance: 90000 }),
      );
      if (crash) {
        await crashAfterCommit(imports, RESPONSE, AFTERNOON, [bankOf(route)]);
        expect(await stateOf(imports)).toMatchObject({ pendingTransactions: 2, pendingBalance: 2 });
      } else await runOne(imports, AFTERNOON, route);
      expect(await runOne(imports, winter(DAY, "16:15"), route)).toStrictEqual(
        skipped("not-due", crash ? { retried: both(1) } : {}),
      );
      expect(requests).toHaveLength(1);
      ends.push(await holds(imports));
    }
    expect(ends[1]).toStrictEqual(ends[0]);
    expect(ends[0]?.records).toHaveLength(2);
  });

  const bank = (over: Partial<ImportBank> = {}) => bankOf(routeOf().route, [ACC], over);
  const unlinked = { accounts: [{ accountId: ACC, linked: false }] };
  it.each([
    ["not due", "not-due", {}, bank()],
    ["paused", "paused", { pausedUntil: "2026-03-10T20:00:00.000Z" }, bank()],
    ["without consent", "no-consent", {}, bank({ consent: null })],
    ["with an expired consent", "consent-expired", { expiredConsent: "c1" }, bank()],
    ["not linked", "not-linked", {}, bank(unlinked)],
  ] as const)("also when the account is %s", async (_, reason, over, settings) => {
    const { imports } = await storeWith({ state: stateWith(over), raws: { 1: response(DAY) } });
    expect(await outcomeAt(imports, winter(DAY, "06:10"), settings)).toStrictEqual(
      skipped(reason, { retried: both(1) }),
    );
    expect(await stateOf(imports)).toStrictEqual({
      ...SHARED_STATE,
      ...over,
      importedTo: DAY,
      pendingTransactions: null,
      pendingBalance: null,
    });
  });

  it("also when it is older than rawRetentionDays: imported first, then deleted", async () => {
    const { imports } = await storeWith({ state: SHARED_STATE, raws: { 1: response(DAY) } });
    const outcome = await outcomeAt(
      imports,
      summer("2026-06-01", "12:00"),
      bank({ consent: null }),
    );
    expect(outcome).toStrictEqual(skipped("no-consent", { retried: both(1) }));
    const after = await holds(imports);
    expect(after.records).toHaveLength(1);
    expect(after.balances.map((b) => b.day)).toEqual([DAY]);
    expect(after.state).toMatchObject({ importedTo: DAY, raws: [] });
    expect(await imports.raw(ACC, 1)).toStrictEqual(NOT_FOUND);
  });

  it("only one pointer is left: only that part is imported", async () => {
    const state = stateWith({ pendingTransactions: null });
    const { imports } = await storeWith({ state, raws: { 1: response(DAY) } });
    expect(await runOne(imports, winter(DAY, "06:10"), routeOf().route)).toStrictEqual(
      skipped("not-due", { retried: { transactions: NONE, balance: SAVED } }),
    );
  });
});

describe("F16 a failed import of the transactions does not stop the next fetch", () => {
  it("a parser error: the next fetch has the same from, and its response replaces the pointer", async () => {
    const { imports } = (await freshStore()).store;
    await firstRun(imports);
    const parser = routeOf().route;
    // Response 2 cannot be parsed; every other response can.
    const { route, requests } = routeOf(undefined, {
      parseTransactions: (accountId, raw, rawRef) =>
        rawRef === "raw:acc-001:2"
          ? { ok: false, error: "bad-page" }
          : parser.parseTransactions(accountId, raw, rawRef),
    });
    const broken = failed("bad-page");
    expect(await runOne(imports, AFTERNOON, route)).toStrictEqual(
      outcomeOf(FETCHED, { imported: { transactions: broken, balance: SAVED } }),
    );
    expect(await stateOf(imports)).toMatchObject({ importedTo: DAY, pendingTransactions: 2 });

    expect(await runOne(imports, winter(NEXT, "06:00"), route)).toStrictEqual(
      outcomeOf(FETCHED, {
        retried: { transactions: broken, balance: NONE },
        imported: both(0),
      }),
    );
    expect(requests.map((r) => r.window.from)).toEqual(["2026-02-28", "2026-02-28"]);
    expect(await stateOf(imports)).toMatchObject({ importedTo: NEXT, pendingTransactions: null });
  });

  it("an invalid stored record: the account is still fetched, and the pointer names the new response", async () => {
    const record = bookedRecord(COFFEE);
    const { imports } = await storeWith({
      state: { ...SHARED_STATE, importedTo: DAY },
      raws: { 1: response(DAY) },
      records: [{ id: record.id, document: { ...record, note: "synthetic" } }],
    });
    const { route, requests } = routeOf();
    const invalid = failed("stored-invalid");
    expect(await runOne(imports, AFTERNOON, route)).toStrictEqual(
      outcomeOf(FETCHED, {
        retried: { transactions: invalid, balance: SAVED },
        imported: { transactions: invalid, balance: SAVED },
      }),
    );
    expect(requests.map((r) => r.window)).toStrictEqual([{ from: "2026-02-28", to: DAY }]);
    expect(await stateOf(imports)).toMatchObject({
      importedTo: DAY,
      pendingTransactions: 2,
      pendingBalance: null,
    });
  });
});

describe("F19 old raw responses are deleted", () => {
  // Today is 2026-04-09, 30 days after 2026-03-10.
  const NOW = summer("2026-04-09", "12:00");
  const LIMIT = "2026-03-10";
  /** Response 1 is on the last day that is kept, 2 a day older (the clock was put back), 3 newer. */
  const RAWS = [
    { number: 1, day: LIMIT },
    { number: 2, day: addDays(LIMIT, -1) },
    { number: 3, day: "2026-04-09" },
  ];
  const HELD: FetchState = {
    ...EMPTY_STATE,
    attempts: 3,
    lastAttempt: { at: { day: "2026-04-09", time: "06:00" }, countThatDay: 1 },
    importedTo: "2026-04-09",
    raws: RAWS,
  };
  const held = (state: FetchState = HELD) =>
    storeWith({
      state,
      raws: Object.fromEntries(state.raws.map(({ number, day }) => [number, response(day)])),
    });

  it.each([
    ["not-due", bankOf(routeOf().route)],
    ["no-consent", bankOf(routeOf().route, [ACC], { consent: null })],
    ["not-linked", bankOf(routeOf().route, [{ accountId: ACC, linked: false }])],
    [
      "consent-expired",
      bankOf(routeOf().route, [ACC], { consent: consentWith({ validUntil: NOW }) }),
    ],
  ] as const)(
    "before today − 30 days, and not on that day; the account is %s",
    async (reason, bank) => {
      const { imports } = await held();
      expect(await outcomeAt(imports, NOW, bank)).toStrictEqual(skipped(reason));
      expect(await stateOf(imports)).toStrictEqual({ ...HELD, raws: [RAWS[0], RAWS[2]] });
      expect(await imports.raw(ACC, 2)).toStrictEqual(NOT_FOUND);
      for (const number of [1, 3]) okOf(await imports.raw(ACC, number));
    },
  );

  it("also when the account is fetched, and when the bank's consent expired in this run", async () => {
    const { imports } = await held({
      ...HELD,
      attempts: 4,
      lastAttempt: { at: { day: "2026-04-08", time: "16:00" }, countThatDay: 1 },
    });
    const { route } = routeOf((accountId, window) =>
      answer(
        window,
        accountId === ACC_2
          ? { transactions: { kind: "consent-expired" }, balances: { kind: "consent-expired" } }
          : {},
      ),
    );
    const banks = [bankOf(route, [ACC])];
    expect((await runAt(imports, NOW, banks))[0]?.fetch).toStrictEqual(FETCHED);
    expect((await stateOf(imports)).raws.map((r) => r.number)).toEqual([1, 3, 5]);

    const other = await held();
    const outcomes = await runAt(other.imports, NOW, [bankOf(route, [ACC_2, ACC])]);
    expect(outcomes[1]).toStrictEqual(skipped("consent-expired"));
    expect((await stateOf(other.imports)).raws.map((r) => r.number)).toEqual([1, 3]);
  });

  it("not for a stopped account", async () => {
    const { imports } = await held();
    const run = await runAt(imports, NOW, [bankOf(routeOf().route)], {
      deps: { stopped: () => true },
    });
    expect(run).toStrictEqual([skipped("stopped")]);
    expect(await stateOf(imports)).toStrictEqual(HELD);
    okOf(await imports.raw(ACC, 2));
  });

  it("nothing is written when no response is old", async () => {
    const state = { ...HELD, raws: [RAWS[0], RAWS[2]] as FetchState["raws"] };
    const { imports } = await held(state);
    const hooked = withCommits(imports, ACC, (_, real) => real());
    expect(await runOne(hooked.imports, NOW, routeOf().route)).toStrictEqual(skipped("not-due"));
    expect(hooked.seen).toEqual([]);
  });

  it("a named response whose import fails is deleted all the same; its pointers become null in that commit", async () => {
    const { imports } = await held({ ...HELD, pendingTransactions: 2, pendingBalance: 2 });
    const hooked = withCommits(imports, ACC, (_, real) => real());
    const { route, parsed } = routeOf(undefined, {
      parseTransactions: () => ({ ok: false, error: "bad-page" }),
      parseBalance: () => ({ ok: false, error: "bad-body" }),
    });
    const outcome = await runOne(hooked.imports, NOW, route);
    const retried = { transactions: failed("bad-page"), balance: failed("bad-body") };
    expect(outcome).toStrictEqual(skipped("not-due", { retried }));
    expect(parsed()).toHaveLength(2);
    expect(hooked.seen).toStrictEqual([
      { deleteRaws: [2], state: { ...HELD, raws: [RAWS[0], RAWS[2]] } },
    ]);
    expect(await imports.raw(ACC, 2)).toStrictEqual(NOT_FOUND);
  });

  it("a pointer to a response that is kept stays", async () => {
    const { imports } = await held({ ...HELD, pendingTransactions: 2, pendingBalance: 3 });
    const { route } = routeOf(undefined, {
      parseTransactions: () => ({ ok: false, error: "bad-page" }),
      parseBalance: () => ({ ok: false, error: "bad-body" }),
    });
    await runOne(imports, NOW, route);
    expect(await stateOf(imports)).toStrictEqual({
      ...HELD,
      raws: [RAWS[0], RAWS[2]],
      pendingBalance: 3,
    });
  });
});
