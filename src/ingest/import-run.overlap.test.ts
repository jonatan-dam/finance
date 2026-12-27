// T069 ingest: two runs at the same time, and commits of another run in between (src/ingest/SPEC.md § Order of
// a run, steps 3, 5 and 6; acceptance criterion F18). A real store in a temporary directory; fast-check
// chooses the order in which the store calls of two runs are done. All data is synthetic.
import * as fc from "fast-check";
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
  commitElsewhere,
  DAY,
  errorOf,
  failure,
  FETCHED,
  firstRun,
  holds,
  inputOf,
  NEXT,
  outcomeOf,
  routeOf,
  runAt,
  runOne,
  skipped,
  stateOf,
  withCommits,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fakePages, NONE, SAVED } from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC, booked } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { winter } from "../../tests/helpers/schedule.js";
import type { ImportRepository } from "../store/index.js";
import { runImport } from "./index.js";

installGuards();

const MORNING = winter(DAY, "06:05");
const AFTERNOON = winter(DAY, "16:00");
const LATER = "2026-03-10T14:00:00.000Z"; // before the afternoon run

const freshImports = async (): Promise<ImportRepository> => (await freshStore()).store.imports;

describe("F18 two runs at the same time on one store", () => {
  it("one attempt per account and sync time, and the records of one run, in any order of the store calls", async () => {
    const alone = await freshImports();
    await firstRun(alone, [ACC, ACC_2]);
    const expected = [await holds(alone), await holds(alone, ACC_2)];

    await fc.assert(
      fc.asyncProperty(fc.scheduler(), async (s) => {
        const imports = await freshImports();
        const scheduled: ImportRepository = {
          ...imports,
          state: s.scheduleFunction((id: string) => imports.state(id)),
          records: s.scheduleFunction((id: string) => imports.records(id)),
          raw: s.scheduleFunction((id: string, n: number) => imports.raw(id, n)),
          commit: s.scheduleFunction((...args: Parameters<ImportRepository["commit"]>) =>
            imports.commit(...args),
          ),
        };
        const routes = [routeOf(), routeOf()];
        const runs = routes.map(({ route }) =>
          runImport(
            { imports: scheduled, now: () => MORNING },
            inputOf([bankOf(route, [ACC, ACC_2])]),
          ),
        );
        const results = await s.waitFor(Promise.all(runs));

        const requests = routes.flatMap((r) => r.accounts());
        expect(requests.sort()).toEqual([ACC, ACC_2]);
        expect([await holds(imports), await holds(imports, ACC_2)]).toStrictEqual(expected);
        for (const index of [0, 1]) {
          const fetches = results.map((r) => okOf(r)[index]?.fetch);
          expect(fetches).toContainEqual(FETCHED);
          expect(fetches).toContainEqual({
            kind: "skipped",
            reason: expect.stringMatching(/^(?:busy|not-due)$/) as string,
          });
        }
      }),
      { numRuns: 30 },
    );
  });
});

describe("F18 another run commits during the request", () => {
  it("without a newer response: this response is stored and imported, and the other changes stay", async () => {
    const imports = await freshImports();
    await firstRun(imports);
    const clock = clockAt(AFTERNOON);
    const fails = routeOf((_, w) =>
      answer(w, { transactions: failure("timeout"), balances: failure("timeout") }),
    );
    const { route } = routeOf(async (_, window) => {
      clock.at = winter(NEXT, "06:00");
      const second = await runOne(imports, winter(NEXT, "06:00"), fails.route);
      expect(second).toStrictEqual(outcomeOf(attempted("timeout", "timeout")));
      return answer(window, { items: [booked(DAY, -9900, "BOOKS 1")], balance: 90000 });
    });
    const outcome = await runOne(imports, AFTERNOON, route, { deps: { now: clock.now } });
    expect(outcome).toStrictEqual(outcomeOf(FETCHED, { imported: both(1) }));
    const after = await holds(imports);
    expect(after.records).toHaveLength(2);
    expect(after.state).toMatchObject({
      attempts: 3,
      lastAttempt: { at: { day: NEXT, time: "06:00" }, countThatDay: 1 },
      raws: [
        { number: 1, day: DAY },
        { number: 2, day: DAY },
      ],
      importedTo: DAY,
      pendingTransactions: null,
      pendingBalance: null,
    });
  });

  it("with a newer response that is not imported yet: its pointers stay, and this one is not imported", async () => {
    const imports = await freshImports();
    const { route, parsed } = routeOf(async (_, window) => {
      const { revision, state } = okOf(await imports.state(ACC));
      const newer = {
        day: NEXT,
        transactions: null,
        balances: "90000",
      };
      okOf(
        await imports.commit(ACC, revision, {
          state: {
            ...(state as object),
            attempts: 2,
            raws: [{ number: 2, day: NEXT }],
            pendingBalance: 2,
          },
          putRaw: { number: 2, document: newer },
        }),
      );
      return answer(window);
    });
    expect(await runOne(imports, MORNING, route)).toStrictEqual(
      outcomeOf(FETCHED, { imported: { transactions: NONE, balance: NONE } }),
    );
    expect(parsed()).toEqual([]);
    expect(await stateOf(imports)).toMatchObject({
      raws: [
        { number: 1, day: DAY },
        { number: 2, day: NEXT },
      ],
      pendingTransactions: null,
      pendingBalance: 2,
      importedTo: null,
    });
    expect(okOf(await imports.raw(ACC, 1))).toMatchObject({ day: DAY, balances: "120000" });
  });
});

describe("F18 conflicts in step 6", () => {
  /** A run in which another run commits just before each of the first `conflicts` tries of step 6. */
  async function withConflicts(conflicts: number) {
    const imports = await freshImports();
    const hooked = withCommits(imports, ACC, async (n, real) => {
      if (n > ATTEMPT && n <= ATTEMPT + conflicts)
        await commitElsewhere(imports, { pausedUntil: LATER });
      return real();
    });
    const { route, requests, parsed } = routeOf();
    const outcome = await runOne(hooked.imports, MORNING, route);
    expect(requests).toHaveLength(1);
    return { imports, outcome, seen: hooked.seen, parsed };
  }

  it.each([1, 2])(
    "%i: the response is stored on the newest state and imported",
    async (conflicts) => {
      const { imports, outcome } = await withConflicts(conflicts);
      expect(outcome).toStrictEqual(outcomeOf(FETCHED, { imported: both(1) }));
      expect(await stateOf(imports)).toMatchObject({
        raws: [{ number: 1, day: DAY }],
        pausedUntil: LATER,
        importedTo: DAY,
      });
    },
  );

  it("3 in a row: conflict, no fourth commit, and nothing is parsed", async () => {
    const { imports, outcome, seen, parsed } = await withConflicts(3);
    expect(outcome).toStrictEqual(outcomeOf(errorOf("conflict")));
    expect(seen).toHaveLength(ATTEMPT + 3);
    expect(parsed()).toEqual([]);
    expect((await stateOf(imports)).raws).toEqual([]);
  });
});

describe("F18 conflicts in step 3", () => {
  const OLD = { number: 1, day: "2026-01-10" };

  /** An account with one old response; another run commits just before the first `conflicts` commits. */
  async function withConflicts(conflicts: number) {
    const imports = await freshImports();
    okOf(
      await imports.commit(ACC, 0, {
        state: {
          attempts: 1,
          lastAttempt: { at: { day: OLD.day, time: "06:00" }, countThatDay: 1 },
          pausedUntil: null,
          expiredConsent: null,
          importedTo: OLD.day,
          raws: [OLD],
          pendingTransactions: null,
          pendingBalance: null,
        },
        putRaw: {
          number: 1,
          document: {
            day: OLD.day,
            transactions: fakePages([], { from: OLD.day, to: OLD.day }),
            balances: null,
          },
        },
      }),
    );
    const hooked = withCommits(imports, ACC, async (n, real) => {
      if (n <= conflicts) await commitElsewhere(imports, { pausedUntil: LATER });
      return real();
    });
    const { route, accounts } = routeOf();
    const outcomes = await runAt(hooked.imports, AFTERNOON, [bankOf(route, [ACC, ACC_2])]);
    return { imports, outcomes, seen: hooked.seen, accounts };
  }

  it.each([1, 2])("%i: the response is deleted, and the account is fetched", async (conflicts) => {
    const { imports, outcomes, accounts } = await withConflicts(conflicts);
    expect(outcomes[0]).toStrictEqual(outcomeOf(FETCHED, { imported: both(1) }));
    expect(accounts()).toEqual([ACC, ACC_2]);
    expect(await stateOf(imports)).toMatchObject({
      raws: [{ number: 2, day: DAY }],
      pausedUntil: LATER,
    });
  });

  it("3 in a row: conflict, no fourth commit, no request; the next account goes on", async () => {
    const { imports, outcomes, seen, accounts } = await withConflicts(3);
    expect(outcomes[0]).toStrictEqual(outcomeOf(errorOf("conflict")));
    expect(outcomes[1]).toStrictEqual(outcomeOf(FETCHED, { accountId: ACC_2, imported: both(1) }));
    expect(accounts()).toEqual([ACC_2]);
    expect(seen).toHaveLength(3);
    expect((await stateOf(imports)).raws).toStrictEqual([OLD]);
  });
});

describe("F18 a conflict in step 5", () => {
  it("another run's commit before the attempt: busy after one try, and the later sync time is fetched", async () => {
    const imports = await freshImports();
    const hooked = withCommits(imports, ACC, async (_, real) => {
      await commitElsewhere(imports, { pausedUntil: LATER });
      return real();
    });
    const { route, requests } = routeOf();
    expect(await runOne(hooked.imports, MORNING, route)).toStrictEqual(skipped("busy"));
    expect(requests).toEqual([]);
    expect(hooked.seen).toHaveLength(1);
    expect((await stateOf(imports)).attempts).toBe(0);
    const outcome = await runOne(imports, AFTERNOON, route);
    expect(outcome.imported?.balance).toStrictEqual(SAVED);
  });
});
