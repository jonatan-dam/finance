// T069 ingest: what one account's fetch stores, and in which order (src/ingest/SPEC.md § Order of a run, steps
// 5 to 7; acceptance criteria F8, F9, F10 and F12). A real store in a temporary directory; its commits are
// watched, or made to fail. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_2,
  answer,
  ATTEMPT,
  attempted,
  bankOf,
  both,
  clockAt,
  COFFEE,
  DAY,
  errorOf,
  failure,
  FETCHED,
  firstRun,
  holds,
  inputOf,
  never,
  NEXT,
  outcomeOf,
  type Part,
  routeOf,
  runAt,
  runOne,
  signal,
  skipped,
  stateOf,
  storeError,
  type Window,
  withCommits,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fakeBalance,
  fakeBatch,
  fakePages,
  NONE,
  SAVED,
} from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC, apply, booked, pending, plan, RULES } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { EMPTY_STATE, winter } from "../../tests/helpers/schedule.js";
import type { ImportRepository } from "../store/index.js";
import { type IngestRecord, runImport, storedRecords } from "./index.js";

installGuards();

const MORNING = winter(DAY, "06:05");
const AFTERNOON = winter(DAY, "16:00");
const FIRST_WINDOW: Window = { from: "2025-12-10", to: DAY };
const LAST = { at: { day: DAY, time: "06:05" }, countThatDay: 1 };

const freshImports = async (): Promise<ImportRepository> => (await freshStore()).store.imports;

describe("F8 the attempt is committed before the request", () => {
  it("at the request the store holds the attempt, and nothing else has changed", async () => {
    const imports = await freshImports();
    const seen: unknown[] = [];
    const { route } = routeOf(async (_, window) => {
      seen.push(await stateOf(imports));
      return answer(window);
    });
    await runOne(imports, MORNING, route);
    await runOne(imports, AFTERNOON, route);
    await runOne(imports, winter(NEXT, "06:00"), route);
    expect(seen[0]).toStrictEqual({ ...EMPTY_STATE, attempts: 1, lastAttempt: LAST });
    expect(seen[1]).toMatchObject({
      attempts: 2,
      lastAttempt: { at: { day: DAY, time: "16:00" }, countThatDay: 2 },
    });
    // The count starts again on a new day.
    expect(seen[2]).toMatchObject({
      attempts: 3,
      lastAttempt: { at: { day: NEXT, time: "06:00" }, countThatDay: 1 },
    });
  });

  it("a request that never answers counts: the sync time is not fetched again, the next one is", async () => {
    const imports = await freshImports();
    const asked = signal();
    const hanging = routeOf(() => {
      asked.resolve();
      return never();
    });
    const lost = runImport(
      { imports, now: () => MORNING },
      inputOf([bankOf(hanging.route, [ACC, ACC_2])]),
    );
    await Promise.race([asked.promise, lost]);

    const { route, requests } = routeOf();
    expect(await runOne(imports, winter(DAY, "06:06"), route)).toStrictEqual(skipped("not-due"));
    expect(await runOne(imports, winter(DAY, "15:59"), route)).toStrictEqual(skipped("not-due"));
    expect(requests).toEqual([]);
    expect(await stateOf(imports)).toStrictEqual({
      ...EMPTY_STATE,
      attempts: 1,
      lastAttempt: LAST,
    });
    expect((await runOne(imports, AFTERNOON, route)).fetch).toStrictEqual(FETCHED);
    expect((await stateOf(imports)).attempts).toBe(2);
    expect(hanging.accounts()).toEqual([ACC]);
  });

  const failures: readonly [
    string,
    ReturnType<typeof skipped>,
    () => ReturnType<typeof storeError>,
  ][] = [
    ["revision-conflict: busy", skipped("busy"), () => storeError("revision-conflict")],
    ["storage: error", outcomeOf(errorOf("storage")), () => storeError("storage")],
    [
      "already-exists: error storage",
      outcomeOf(errorOf("storage")),
      () => storeError("already-exists"),
    ],
    [
      "a rejection: error storage",
      outcomeOf(errorOf("storage")),
      () => Promise.reject(new Error("x")),
    ],
  ];
  it.each(failures)("the commit fails with %s; one try, no request", async (_, expected, fail) => {
    const imports = await freshImports();
    const hooked = withCommits(imports, ACC, fail);
    const { route, accounts } = routeOf();
    const outcomes = await runAt(hooked.imports, MORNING, [bankOf(route, [ACC, ACC_2])]);
    expect(outcomes).toStrictEqual([
      expected,
      outcomeOf(FETCHED, { accountId: ACC_2, imported: both(1) }),
    ]);
    expect(accounts()).toEqual([ACC_2]);
    expect(hooked.seen).toHaveLength(1);
    expect(await stateOf(imports)).toBeNull();
  });
});

describe("F9 the raw response is committed before any parser is called for it", () => {
  it("each parser is called only after the commit with the raw response is done", async () => {
    const imports = await freshImports();
    const log: string[] = [];
    const hooked = withCommits(imports, ACC, async (_, real, changes) => {
      const result = okOf(await real());
      if (changes.putRaw !== undefined) log.push(`stored ${String(changes.putRaw.number)}`);
      return { ok: true, value: result };
    });
    const fake = routeOf();
    const { route } = routeOf(undefined, {
      parseTransactions: (...args) => {
        log.push(`parse ${args[2]}`);
        return fake.route.parseTransactions(...args);
      },
      parseBalance: (...args) => {
        log.push(`parse ${args[2]}`);
        return fake.route.parseBalance(...args);
      },
    });
    await runOne(hooked.imports, MORNING, route);
    expect(log).toEqual(["stored 1", "parse raw:acc-001:1", "parse raw:acc-001:1"]);
  });

  it("the stored response has the day of the attempt and both parts as the route gave them", async () => {
    const imports = await freshImports();
    await runOne(imports, MORNING, routeOf().route);
    expect(okOf(await imports.raw(ACC, 1))).toStrictEqual({
      day: DAY,
      transactions: fakePages([COFFEE], FIRST_WINDOW),
      balances: "120000",
    });
  });

  it.each([
    ["storage", () => storeError("storage"), 1],
    ["storage", () => storeError("already-exists"), 1],
    ["storage", () => Promise.reject(new Error("x")), 1],
    ["conflict", () => storeError("revision-conflict"), 3],
  ] as const)(
    "the commit fails with %s: no parser, imported null (%#)",
    async (code, fail, tries) => {
      const imports = await freshImports();
      const hooked = withCommits(imports, ACC, (n, real) => (n === ATTEMPT ? real() : fail()));
      const { route, requests, parsed } = routeOf();
      expect(await runOne(hooked.imports, MORNING, route)).toStrictEqual(outcomeOf(errorOf(code)));
      expect(requests).toHaveLength(1);
      expect(parsed()).toEqual([]);
      expect(hooked.seen).toHaveLength(ATTEMPT + tries);
      expect(await stateOf(imports)).toStrictEqual({
        ...EMPTY_STATE,
        attempts: 1,
        lastAttempt: LAST,
      });
    },
  );
});

describe("F10 a successful fetch is stored and imported", () => {
  // The first response has a pending item; the second has its booking, a new item and COFFEE 1.
  const HOLD = pending("2026-03-08", -20000, "FUEL 1");
  const FIRST = [COFFEE, HOLD];
  const SECOND = [COFFEE, booked(DAY, -18550, "FUEL 1"), booked(DAY, -9900, "BOOKS 1")];

  /** The records and events after `items` are planned against `records`, by planImport and applyPlan alone. */
  function reference(
    records: readonly IngestRecord[],
    items: typeof FIRST,
    window: Window,
    number: number,
    day: string,
  ) {
    const batch = fakeBatch(ACC, fakePages(items, window), `raw:acc-001:${String(number)}`);
    const p = plan(records, batch, RULES, day);
    return { records: apply(records, p), events: p.events.map((event) => ({ day, event })), p };
  }

  it("records, events, balance, importedTo, pointers and counts are those of the plan", async () => {
    const imports = await freshImports();
    const { route } = routeOf((_, window, call) =>
      answer(window, { items: call === 1 ? FIRST : SECOND, balance: call === 1 ? 120000 : 90000 }),
    );
    expect(await runOne(imports, MORNING, route)).toStrictEqual(
      outcomeOf(FETCHED, { imported: both(2) }),
    );
    const one = reference([], FIRST, FIRST_WINDOW, 1, DAY);
    expect(await storedRecords(imports, ACC)).toStrictEqual({ ok: true, value: one.records });

    const outcome = await runOne(imports, winter(NEXT, "06:00"), route);
    const window = { from: "2026-02-28", to: NEXT };
    const two = reference(one.records, SECOND, window, 2, NEXT);
    expect(two.p.events).toHaveLength(1); // the booking: the setup is not empty
    expect(outcome).toStrictEqual(outcomeOf(FETCHED, { imported: both(1, 1, 1) }));
    expect(await storedRecords(imports, ACC)).toStrictEqual({ ok: true, value: two.records });
    expect(await holds(imports)).toStrictEqual({
      records: two.records,
      events: two.events,
      balances: [
        { day: DAY, document: fakeBalance(ACC, "120000", "raw:acc-001:1") },
        { day: NEXT, document: fakeBalance(ACC, "90000", "raw:acc-001:2") },
      ],
      state: {
        ...EMPTY_STATE,
        attempts: 2,
        lastAttempt: { at: { day: NEXT, time: "06:00" }, countThatDay: 1 },
        importedTo: NEXT,
        raws: [
          { number: 1, day: DAY },
          { number: 2, day: NEXT },
        ],
      },
    });
  });

  it("an answer after midnight: the balance and the window have the day of the attempt, events the new day", async () => {
    const imports = await freshImports();
    await runOne(imports, MORNING, routeOf((_, w) => answer(w, { items: FIRST })).route);
    const clock = clockAt(winter(DAY, "23:59"));
    const { route, requests } = routeOf((_, window) => {
      clock.at = winter(NEXT, "00:01");
      return answer(window, { items: SECOND, balance: 90000 });
    });
    const outcome = await runOne(imports, MORNING, route, { deps: { now: clock.now } });
    expect(outcome).toStrictEqual(outcomeOf(FETCHED, { imported: both(1, 1, 1) }));
    expect(requests.map((r) => r.window.to)).toEqual([DAY]);
    const after = await holds(imports);
    expect(after.balances).toStrictEqual([
      { day: DAY, document: fakeBalance(ACC, "90000", "raw:acc-001:2") },
    ]);
    expect(after.state.importedTo).toBe(DAY);
    expect(after.state.raws.at(-1)).toStrictEqual({ number: 2, day: DAY });
    expect(after.events).toMatchObject([{ day: NEXT, event: { kind: "booked" } }]);
  });

  it("the same data at the next sync time add no record, update or event", async () => {
    const imports = await freshImports();
    const { route } = routeOf((_, window) => answer(window, { items: FIRST }));
    await runOne(imports, MORNING, route);
    const before = await holds(imports);
    const outcome = await runOne(imports, AFTERNOON, route);
    expect(outcome).toStrictEqual(outcomeOf(FETCHED, { imported: both(0) }));
    const after = await holds(imports);
    expect(after.records).toStrictEqual(before.records);
    expect(after.events).toStrictEqual([]);
    expect(after.balances).toHaveLength(1);
  });

  it("leftOut of the parser is in the outcome", async () => {
    const { route } = routeOf((_, window) => ({
      ...answer(window),
      transactions: { ok: true, value: fakePages([COFFEE], window, { leftOut: 3 }) },
    }));
    const { imported } = await runOne(await freshImports(), MORNING, route);
    expect(imported?.transactions).toMatchObject({ kind: "imported", inserted: 1, leftOut: 3 });
  });
});

describe("F12 a fetch of which a part fails", () => {
  const TIMEOUT = failure("timeout");
  const NEW = booked(DAY, -9900, "BOOKS 1");

  /** `acc-001` after the first run, then a fetch at 16:00 with new data in which some parts fail. */
  async function failingAt16(parts: { transactions?: Part; balances?: Part }) {
    const imports = await freshImports();
    await firstRun(imports);
    const before = await holds(imports);
    const hooked = withCommits(imports, ACC, (_, real) => real());
    const { route } = routeOf((_, w) =>
      answer(w, { items: [COFFEE, NEW], balance: 90000, ...parts }),
    );
    // On the next day, so that importedTo and the day of the balance would move.
    const outcome = await runOne(hooked.imports, winter(NEXT, "06:00"), route);
    return { imports, before, outcome, after: await holds(imports), commits: hooked.seen.length };
  }

  it("only the transactions fail: the balance is stored and saved", async () => {
    const { imports, before, outcome, after } = await failingAt16({ transactions: TIMEOUT });
    expect(outcome).toStrictEqual(
      outcomeOf(attempted("timeout", "ok"), { imported: { transactions: NONE, balance: SAVED } }),
    );
    expect(okOf(await imports.raw(ACC, 2))).toStrictEqual({
      day: NEXT,
      transactions: null,
      balances: "90000",
    });
    expect(after.records).toStrictEqual(before.records);
    expect(after.balances.map((b) => b.day)).toEqual([DAY, NEXT]);
    expect(after.state).toMatchObject({ importedTo: DAY, pendingTransactions: null });
  });

  it("only the balance fails: the transactions are stored and imported", async () => {
    const { imports, before, outcome, after } = await failingAt16({ balances: TIMEOUT });
    expect(outcome).toStrictEqual(
      outcomeOf(attempted("ok", "timeout"), {
        imported: { ...both(1), balance: NONE },
      }),
    );
    expect(okOf(await imports.raw(ACC, 2))).toMatchObject({ day: NEXT, balances: null });
    expect(after.records).toHaveLength(2);
    expect(after.balances).toStrictEqual(before.balances);
    expect(after.state).toMatchObject({ importedTo: NEXT, pendingBalance: null });
  });

  it("both fail: no raw response, imported null, and only the attempt is saved", async () => {
    const { imports, before, outcome, after, commits } = await failingAt16({
      transactions: TIMEOUT,
      balances: failure("server-error"),
    });
    expect(outcome).toStrictEqual(outcomeOf(attempted("timeout", "server-error")));
    expect(okOf(await imports.state(ACC)).state).toStrictEqual({
      ...before.state,
      attempts: 2,
      lastAttempt: { at: { day: NEXT, time: "06:00" }, countThatDay: 1 },
    });
    expect(await imports.raw(ACC, 2)).toStrictEqual({ ok: false, error: { kind: "not-found" } });
    expect(after).toStrictEqual({ ...before, state: after.state });
    expect(commits).toBe(ATTEMPT);
  });

  it("a failed part keeps its pointer, and the earlier response is tried once more in step 7", async () => {
    const imports = await freshImports();
    const parseTransactions = () => ({ ok: false, error: "bad-page" }) as const;
    const { route } = routeOf(
      (_, w, call) => answer(w, call === 1 ? {} : { transactions: TIMEOUT, balance: 90000 }),
      { parseTransactions },
    );
    const broken = { kind: "failed", code: "bad-page" } as const;
    await runOne(imports, MORNING, route);
    expect(await runOne(imports, AFTERNOON, route)).toStrictEqual(
      outcomeOf(attempted("timeout", "ok"), {
        retried: { transactions: broken, balance: NONE },
        imported: { transactions: broken, balance: SAVED },
      }),
    );
    expect(await stateOf(imports)).toMatchObject({ pendingTransactions: 1, pendingBalance: null });
  });
});
