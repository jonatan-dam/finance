// T069 ingest: the order of accounts, report, stopped and a clock that fails during the run
// (src/ingest/SPEC.md § Order of a run; acceptance criterion F21). A real store in a temporary directory.
// All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_2,
  answer,
  attempted,
  bankOf,
  both,
  clockAt,
  DAY,
  FETCHED,
  holds,
  inputOf,
  limited,
  outcomeOf,
  routeOf,
  runAt,
  runOne,
  skipped,
  stateOf,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { watch } from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { winter } from "../../tests/helpers/schedule.js";
import type { ImportRepository } from "../store/index.js";
import { type AccountOutcome, runImport } from "./index.js";

installGuards();

const MORNING = winter(DAY, "06:05");
const ACC_3 = "acc-003";
/** Not in the order of the ids, and spread over two banks. */
const ORDER = [ACC_2, ACC, ACC_3];

const freshImports = async (): Promise<ImportRepository> => (await freshStore()).store.imports;
const done = (accountId: string) => outcomeOf(FETCHED, { accountId, imported: both(1) });

/** Two banks with the accounts of ORDER, one route, and a log of requests, parsers and outcomes. */
function logged(during: (accountId: string) => void = () => undefined) {
  const log: string[] = [];
  const inner = routeOf().route;
  const { route } = routeOf(
    async (accountId, window) => {
      log.push(`${accountId} asked`);
      await new Promise((resolve) => setTimeout(resolve, 2));
      during(accountId);
      log.push(`${accountId} answered`);
      return answer(window);
    },
    {
      parseBalance: (accountId, raw, rawRef) => {
        log.push(`${accountId} parsed`);
        return inner.parseBalance(accountId, raw, rawRef);
      },
    },
  );
  const banks = [bankOf(route, [ACC_2, ACC]), bankOf(route, [ACC_3], { bankId: "bank-2" })];
  const report = (o: AccountOutcome) => void log.push(`${o.accountId} reported`);
  return { log, route, banks, report };
}

const steps = (accountId: string) =>
  ["asked", "answered", "parsed", "reported"].map((step) => `${accountId} ${step}`);

describe("F21 accounts are handled in the order given, never at the same time", () => {
  it("each account is asked, imported and reported before the next one starts", async () => {
    const { log, banks, report } = logged();
    const outcomes = await runAt(await freshImports(), MORNING, banks, { deps: { report } });
    expect(log).toEqual(ORDER.flatMap(steps));
    expect(outcomes).toStrictEqual(ORDER.map(done));
  });

  it("report gets each outcome once, in order, and the list that is returned is the same", async () => {
    const { banks } = logged();
    const reported: AccountOutcome[] = [];
    const outcomes = await runAt(await freshImports(), MORNING, banks, {
      deps: { report: (o) => void reported.push(o) },
    });
    expect(reported).toStrictEqual(ORDER.map(done));
    expect(outcomes).toStrictEqual(reported);
  });

  it("a report that throws is ignored", async () => {
    const { banks } = logged();
    const seen: string[] = [];
    const report = (o: AccountOutcome) => {
      seen.push(o.accountId);
      throw new Error("synthetic");
    };
    const outcomes = await runAt(await freshImports(), MORNING, banks, { deps: { report } });
    expect(outcomes).toStrictEqual(ORDER.map(done));
    expect(seen).toEqual(ORDER);
  });
});

describe("F21 stopped", () => {
  it.each([
    ["turns true", () => true],
    [
      "throws",
      () => {
        throw new Error("synthetic");
      },
    ],
  ])("%s during a request: that account is finished, and the rest are stopped", async (_, stop) => {
    const imports = await freshImports();
    let stopping = false;
    const { log, banks, report } = logged((accountId) => {
      stopping = accountId === ACC_2;
    });
    const outcomes = await runAt(imports, MORNING, banks, {
      deps: { report, stopped: () => stopping && stop() },
    });
    expect(outcomes).toStrictEqual([
      done(ACC_2),
      skipped("stopped"),
      skipped("stopped", { accountId: ACC_3 }),
    ]);
    expect(log).toEqual([...steps(ACC_2), "acc-001 reported", "acc-003 reported"]);
    expect((await holds(imports, ACC_2)).records).toHaveLength(1);
    expect(await stateOf(imports)).toBeNull();
  });

  it("a stopped that is true once stops all later accounts", async () => {
    const answers = [false, true, false];
    const { banks } = logged();
    const outcomes = await runAt(await freshImports(), MORNING, banks, {
      deps: { stopped: () => answers.shift() ?? false },
    });
    expect(outcomes.map((o) => o.fetch)).toStrictEqual([
      FETCHED,
      { kind: "skipped", reason: "stopped" },
      { kind: "skipped", reason: "stopped" },
    ]);
  });

  it("true from the start: every account is stopped, and nothing is read, stored or requested", async () => {
    const calls: string[] = [];
    const real = await freshImports();
    const refuse = (name: string) => () => {
      calls.push(name);
      return Promise.reject(new Error("must not be called"));
    };
    const { imports, commits } = watch(real, {
      state: refuse("state"),
      records: refuse("records"),
      raw: refuse("raw"),
    });
    const { log, banks } = logged();
    const outcomes = await runAt(imports, MORNING, banks, { deps: { stopped: () => true } });
    expect(outcomes).toStrictEqual(ORDER.map((accountId) => skipped("stopped", { accountId })));
    expect([calls, commits(), log]).toEqual([[], 0, []]);
  });
});

describe("F21 a now() that fails during the run", () => {
  const broken = [
    ["throws", null],
    ["gives an invalid Date", new Date(NaN)],
    ["gives a year after 9999", new Date("+010000-06-01T00:00:00Z")],
  ] as const;

  it.each(broken)(
    "%s at the start of a later account: skipped, clock, with no step done; the next one goes on",
    async (_, value) => {
      const imports = await freshImports();
      const clock = clockAt(MORNING);
      const { log, banks } = logged();
      const report = (o: AccountOutcome) => {
        clock.at = o.accountId === ACC_2 ? value : MORNING;
      };
      const run = await runImport({ imports, now: clock.now, report }, inputOf(banks));
      expect(run).toStrictEqual({ ok: true, value: [done(ACC_2), skipped("clock"), done(ACC_3)] });
      expect(log.filter((line) => line.startsWith(ACC))).toEqual([]);
      expect(await stateOf(imports)).toBeNull();
    },
  );

  it.each(broken)(
    "%s after the route has answered: the response is stored and imported",
    async (_, value) => {
      const imports = await freshImports();
      const clock = clockAt(MORNING);
      const { route } = routeOf((_id, window) => {
        clock.at = value;
        return answer(window);
      });
      const outcome = await runOne(imports, MORNING, route, { deps: { now: clock.now } });
      expect(outcome).toStrictEqual(done(ACC));
      const after = await holds(imports);
      expect(after.state).toMatchObject({ raws: [{ number: 1, day: DAY }], importedTo: DAY });
      expect(after.records).toHaveLength(1);
    },
  );

  it.each(broken)("%s after a rate limit: the pause counts from the start", async (_, value) => {
    const imports = await freshImports();
    const clock = clockAt(MORNING);
    const { route } = routeOf((_id, window) => {
      clock.at = value;
      return answer(window, { transactions: limited(90), balances: limited(90) });
    });
    const outcome = await runOne(imports, MORNING, route, { deps: { now: clock.now } });
    expect(outcome).toStrictEqual(outcomeOf(attempted("rate-limited", "rate-limited")));
    const until = new Date(MORNING.getTime() + 90_000).toISOString();
    expect((await stateOf(imports)).pausedUntil).toBe(until);
  });
});
