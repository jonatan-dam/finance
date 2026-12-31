// T182 ingest: import runs whose answers are not complete (src/ingest/SPEC.md § Incomplete answer; acceptance
// criteria PA7, PA8 and PA10, examples PX6 to PX8). The route answers from a script, a crash is a run that never
// hears of its last commit, and every test uses a real store in a temporary directory. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  answer,
  bankOf,
  both,
  clockAt,
  COFFEE,
  crashAfterCommit,
  DAY,
  FETCHED,
  firstRun,
  holds,
  inputOf,
  NEXT,
  outcomeOf,
  RESPONSE,
  routeOf,
  runOne,
  signal,
  skipped,
  stateOf,
  type Window,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fakeBalance, fakePages, NONE, partly, SAVED } from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC, booked } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { WINDOW_RULES, winter } from "../../tests/helpers/schedule.js";
import type { ImportRepository } from "../store/index.js";
import { type ImportOutcome, runImport, storedImportProgress } from "./index.js";

installGuards();

const THIRD = "2026-03-12";
const FOURTH = "2026-03-13";
const REASONS = ["errors", "skipped"];
const BOOKS = booked(DAY, -9900, "BOOKS 1");

type AnswerOptions = NonNullable<Parameters<typeof answer>[1]>;

const freshImports = async (): Promise<ImportRepository> => (await freshStore()).store.imports;

/** The store after X1 for `acc-001`: 03-10 06:05, "COFFEE 1", balance 120000, `importedTo` 03-10. */
async function afterX1(): Promise<ImportRepository> {
  const imports = await freshImports();
  await firstRun(imports);
  expect((await stateOf(imports)).importedTo).toBe(DAY);
  return imports;
}

/** One run whose fetch gets `o`; returns the window that it asked for, and its outcome. */
async function fetchOnce(
  imports: ImportRepository,
  at: Date,
  o: AnswerOptions,
  over: Parameters<typeof runOne>[3] = {},
) {
  const { route, requests } = routeOf((_, window) => answer(window, o));
  const outcome = await runOne(imports, at, route, over);
  expect(outcome.fetch).toStrictEqual(FETCHED);
  expect(requests).toHaveLength(1);
  return { window: requests[0]?.window, outcome };
}

const incompleteBoth = (inserted: number): ImportOutcome => ({
  transactions: partly(REASONS, inserted),
  balance: SAVED,
});

describe("PA7 PX8 an incomplete answer that a crash left is imported by the next run", () => {
  /** Runs at `crash`, whose process ends after the raw commit, and then at `next` and `last`. */
  async function crashed(incomplete: readonly string[] | null, [crash, next, last]: Date[]) {
    if (crash === undefined || next === undefined || last === undefined)
      return expect.fail("three instants are needed");
    const imports = await afterX1();
    const { route, requests } = routeOf((_, window) =>
      answer(window, {
        items: [COFFEE, BOOKS],
        balance: 110100,
        ...(incomplete === null ? {} : { incomplete }),
      }),
    );
    await crashAfterCommit(imports, RESPONSE, crash, [bankOf(route)]);
    expect(await stateOf(imports)).toMatchObject({
      importedTo: DAY,
      pendingTransactions: 2,
      pendingBalance: 2,
    });
    const first = await runOne(imports, next, route);
    const after = await holds(imports);
    const second = await runOne(imports, last, route);
    expect(requests).toHaveLength(1);
    return { first, second, after, window: requests[0]?.window };
  }
  const balances = (day: string) => [
    { day, document: fakeBalance(ACC, "110100", "raw:acc-001:2") },
  ];

  it("on the day of importedTo: retried has the reasons, no request is sent, and at 16:30 retried is null", async () => {
    const { first, second, after } = await crashed(
      REASONS,
      ["16:00", "16:15", "16:30"].map((time) => winter(DAY, time)),
    );
    expect(first).toStrictEqual(skipped("not-due", { retried: incompleteBoth(1) }));
    expect(second).toStrictEqual(skipped("not-due"));
    expect(after.records).toHaveLength(2);
    expect(after.balances).toStrictEqual(balances(DAY));
    expect(after.state).toMatchObject({
      importedTo: DAY,
      pendingTransactions: null,
      pendingBalance: null,
    });
  });

  it("with a window that ends after importedTo: importedTo stays 03-10, and without the reasons it moves to 03-11", async () => {
    const instants = ["06:05", "06:20", "06:35"].map((time) => winter(NEXT, time));
    for (const { incomplete, retried, importedTo } of [
      { incomplete: REASONS, retried: incompleteBoth(1), importedTo: DAY },
      { incomplete: null, retried: both(1), importedTo: NEXT },
    ]) {
      const { first, second, after, window } = await crashed(incomplete, instants);
      expect(window).toStrictEqual({ from: "2026-02-28", to: NEXT });
      expect(first).toStrictEqual(skipped("not-due", { retried }));
      expect(second).toStrictEqual(skipped("not-due"));
      expect(after.balances).toStrictEqual([
        { day: DAY, document: fakeBalance(ACC, "120000", "raw:acc-001:1") },
        ...balances(NEXT),
      ]);
      expect(after.state).toMatchObject({
        importedTo,
        pendingTransactions: null,
        pendingBalance: null,
      });
    }
  });
});

describe("PA8 the window of the fetch after an incomplete answer", () => {
  it("PX6 with an imported day: the same first day until a complete answer, each to its own day", async () => {
    const imports = await afterX1();
    const windows: (Window | undefined)[] = [];
    for (const { day, o, importedTo } of [
      { day: NEXT, o: { incomplete: REASONS }, importedTo: DAY },
      { day: THIRD, o: { incomplete: REASONS }, importedTo: DAY },
      { day: FOURTH, o: {}, importedTo: FOURTH },
    ]) {
      const { window, outcome } = await fetchOnce(imports, winter(day, "06:05"), o);
      windows.push(window);
      expect(outcome.imported).toStrictEqual(day === FOURTH ? both(0) : incompleteBoth(0));
      expect((await stateOf(imports)).importedTo).toBe(importedTo);
    }
    expect(windows).toStrictEqual([
      { from: "2026-02-28", to: NEXT },
      { from: "2026-02-28", to: THIRD },
      { from: "2026-02-28", to: FOURTH },
    ]);
  });

  it("PX7 without an imported day: 90 days before the day of the fetch", async () => {
    const imports = await freshImports();
    const windows: (Window | undefined)[] = [];
    for (const at of [winter(DAY, "06:05"), winter(DAY, "16:00"), winter(NEXT, "06:05")]) {
      windows.push((await fetchOnce(imports, at, { incomplete: REASONS })).window);
      expect((await stateOf(imports)).importedTo).toBeNull();
    }
    expect(windows).toStrictEqual([
      { from: "2025-12-10", to: DAY },
      { from: "2025-12-10", to: DAY },
      { from: "2025-12-11", to: NEXT },
    ]);
  });

  it("PX7 with firstFetchDays 1 and three days between two fetches, no fetch asks for 03-11", async () => {
    const imports = await freshImports();
    const over = { input: { window: { ...WINDOW_RULES, firstFetchDays: 1 } } };
    const o = { incomplete: REASONS };
    const first = await fetchOnce(imports, winter(DAY, "06:05"), o, over);
    const second = await fetchOnce(imports, winter(FOURTH, "06:05"), o, over);
    expect([first.window, second.window]).toStrictEqual([
      { from: "2026-03-09", to: DAY },
      { from: THIRD, to: FOURTH },
    ]);
    expect((await stateOf(imports)).importedTo).toBeNull();
  });
});

describe("PA10 a late response is stored and not imported", () => {
  /**
   * The request of a run at `lateAt` is still open when a run at `newerAt` fetches and imports; then it gets its
   * answer. Checks that the late response only adds its raw response to what the newer run left.
   */
  async function lateAnswer(
    imports: ImportRepository,
    late: { readonly at: Date; readonly day: string; readonly o: AnswerOptions },
    newer: { readonly at: Date; readonly day: string; readonly o: AnswerOptions },
  ) {
    const asked = signal();
    const release = signal();
    const slow = routeOf(async (_, window) => {
      asked.resolve();
      await release.promise;
      return answer(window, late.o);
    });
    const clock = clockAt(late.at);
    const run = runImport({ imports, now: clock.now }, inputOf([bankOf(slow.route)]));
    await Promise.race([asked.promise, run]);

    const { window } = await fetchOnce(imports, newer.at, newer.o);
    const before = await holds(imports);
    clock.at = new Date(newer.at.getTime() + 60_000);
    release.resolve();
    expect(okOf(await run)).toStrictEqual([
      outcomeOf(FETCHED, { imported: { transactions: NONE, balance: NONE } }),
    ]);

    expect(slow.parsed()).toEqual([]);
    const after = await holds(imports);
    const number = before.state.attempts - 1;
    expect(after).toStrictEqual({
      ...before,
      state: {
        ...before.state,
        raws: [
          ...before.state.raws.filter((r) => r.number < number),
          { number, day: late.day },
          { number: number + 1, day: newer.day },
        ],
      },
    });
    expect([after.state.pendingTransactions, after.state.pendingBalance]).toEqual([null, null]);
    const lateWindow = slow.requests[0]?.window;
    if (lateWindow === undefined) return expect.fail("the late run sent no request");
    const { items = [], ...reasons } = late.o;
    expect(okOf(await imports.raw(ACC, number))).toStrictEqual({
      day: late.day,
      transactions: fakePages(items, lateWindow, reasons),
      balances: "120000",
    });
    return { importedTo: after.state.importedTo, records: after.records, lateWindow, window };
  }

  const LATE = { at: winter(DAY, "16:00"), day: DAY };
  const NEWER = { at: winter(NEXT, "06:05"), day: NEXT };
  const incomplete = { items: [COFFEE], incomplete: REASONS };
  const complete = { items: [COFFEE] };

  it("an incomplete late one after a complete newer one: importedTo is that of the newer one", async () => {
    const { importedTo, records } = await lateAnswer(
      await afterX1(),
      { ...LATE, o: { ...incomplete, items: [COFFEE, BOOKS] } },
      { ...NEWER, o: complete },
    );
    expect(importedTo).toBe(NEXT);
    expect(records).toHaveLength(1);
  });

  it("after an incomplete newer one, importedTo stays, and the next fetch covers the days of both", async () => {
    for (const o of [complete, incomplete]) {
      const imports = await afterX1();
      const { importedTo, records, lateWindow, window } = await lateAnswer(
        imports,
        { ...LATE, o: { ...o, items: [COFFEE, BOOKS] } },
        { ...NEWER, o: incomplete },
      );
      expect(importedTo).toBe(DAY);
      expect(records).toHaveLength(1);
      expect([lateWindow, window]).toStrictEqual([
        { from: "2026-02-28", to: DAY },
        { from: "2026-02-28", to: NEXT },
      ]);
      const next = await fetchOnce(imports, winter(THIRD, "06:05"), { items: [COFFEE, BOOKS] });
      expect(next.window).toStrictEqual({ from: "2026-02-28", to: THIRD });
      expect(next.outcome.imported).toStrictEqual(both(1));
    }
  });

  it("while importedTo is null it stays null, and the next fetch starts 90 days before its own day", async () => {
    for (const o of [complete, incomplete]) {
      const imports = await freshImports();
      const { importedTo } = await lateAnswer(
        imports,
        { at: winter(DAY, "06:05"), day: DAY, o },
        { at: winter(DAY, "16:00"), day: DAY, o: incomplete },
      );
      expect(importedTo).toBeNull();
      expect(await storedImportProgress(imports, ACC)).toStrictEqual({
        ok: true,
        value: { kind: "never-imported", lastTried: DAY, triedOnOtherDay: false },
      });
      const next = await fetchOnce(imports, winter(NEXT, "06:05"), incomplete);
      expect(next.window).toStrictEqual({ from: "2025-12-11", to: NEXT });
    }
  });
});
