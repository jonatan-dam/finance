// T069 ingest: wiring errors and error values of the import run, and the exported types (src/ingest/SPEC.md
// § Order of a run, "Before any account"; acceptance criteria F7 and F37). All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_2,
  bankOf,
  DAY,
  inputOf,
  routeOf,
  skipped,
  stateOf,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { winter } from "../../tests/helpers/schedule.js";
import type { ImportRepository } from "../store/index.js";
// Type-only imports: these fail `pnpm typecheck` if a SPEC type is not exported from index.ts.
import type {
  AccountOutcome,
  FetchOutcome,
  ImportBank,
  ImportDeps,
  ImportOutcome,
  ImportRunError,
  ImportRunInput,
} from "./index.js";
import { runImport } from "./index.js";

installGuards();

const NOW = winter(DAY, "06:05");

/** A run over a store and a route that must not be called; `calls` holds the calls made anyway. */
function unused(banks: (bank: ImportBank) => readonly ImportBank[]) {
  const calls: string[] = [];
  const refuse = (name: string) => () => {
    calls.push(name);
    return Promise.reject(new Error("must not be called"));
  };
  const imports: ImportRepository = {
    state: refuse("state"),
    records: refuse("records"),
    raw: refuse("raw"),
    events: refuse("events"),
    balances: refuse("balances"),
    commit: refuse("commit"),
  };
  const { route, requests } = routeOf();
  return { calls, requests, imports, banks: banks(bankOf(route, [ACC, ACC_2])) };
}

const BANKS = {
  "two accounts": (bank: ImportBank) => [bank],
  "no banks": () => [],
};

/** The run rejects with a `RangeError` that names `name`, before any call to the store or the route. */
async function expectWiringError(
  over: Partial<ImportRunInput>,
  name: string,
  values: readonly string[] = [],
  deps: Partial<ImportDeps> = {},
): Promise<void> {
  for (const banks of over.banks === undefined ? Object.values(BANKS) : [() => over.banks ?? []]) {
    const run = unused(banks);
    const reported: unknown[] = [];
    const promise = runImport(
      {
        imports: run.imports,
        now: () => NOW,
        report: (o) => {
          reported.push(o);
        },
        ...deps,
      },
      inputOf(run.banks, { ...over, banks: run.banks }),
    );
    const error: unknown = await promise.then(
      () => expect.fail("the run did not reject"),
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(RangeError);
    const { message, cause } = error as RangeError;
    expect(message).toContain(name);
    for (const value of values) {
      expect(message).not.toContain(value);
      expect(String(cause)).not.toContain(value);
    }
    expect([run.calls, run.requests, reported]).toEqual([[], [], []]);
  }
}

describe("F7 a wiring error rejects with RangeError before any call to the store or a route", () => {
  const { route } = routeOf();

  it("an account id that occurs twice, in one bank or in two", async () => {
    await expectWiringError({ banks: [bankOf(route, [ACC, ACC])] }, "", [ACC]);
    const two = [bankOf(route), bankOf(route, [ACC], { bankId: "bank-2" })];
    await expectWiringError({ banks: two }, "", [ACC]);
  });

  it("a bankId that occurs twice, also when one of the banks has no accounts", async () => {
    await expectWiringError({ banks: [bankOf(route), bankOf(route, [ACC_2])] }, "", ["bank-1"]);
    await expectWiringError({ banks: [bankOf(route), bankOf(route, [])] }, "", ["bank-1"]);
  });

  it("a time zone that the runtime does not accept", async () => {
    await expectWiringError({ timezone: "Mars/Base" }, "timezone", ["Mars"]);
  });

  it.each([
    ["empty", []],
    ["not HH:MM", ["6:00"]],
    ["24:00", ["06:00", "24:00"]],
    ["descending", ["16:00", "06:00"]],
    ["the same time twice", ["06:00", "06:00"]],
  ])("times: %s", async (_, times) => {
    await expectWiringError({ times }, "times", times);
  });

  const numbers: readonly [string, number, (n: number) => Partial<ImportRunInput>][] = [
    ["factMaxPerDay", 1, (n) => ({ factMaxPerDay: n })],
    ["configMaxPerDay", 1, (n) => ({ configMaxPerDay: n })],
    ["overlapDays", 0, (n) => ({ window: { overlapDays: n, firstFetchDays: 90 } })],
    ["firstFetchDays", 1, (n) => ({ window: { overlapDays: 10, firstFetchDays: n } })],
    ["rawRetentionDays", 1, (n) => ({ rawRetentionDays: n })],
    ["rateLimitPauseMinutes", 1, (n) => ({ rateLimitPauseMinutes: n })],
  ];
  it.each(numbers)("%s below %i, or not a safe integer", async (name, least, over) => {
    for (const n of [least - 1, -7, least + 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
      await expectWiringError(over(n), name);
  });

  it("a first now() that is invalid, outside the years 1970 to 9999, or that throws", async () => {
    for (const now of [
      () => new Date(NaN),
      () => new Date("1969-06-01T00:00:00Z"),
      () => new Date("+010000-06-01T00:00:00Z"),
      () => {
        throw new Error("clockmarker-7");
      },
    ])
      await expectWiringError({}, "now", ["clockmarker-7"], { now });
  });

  // From 0000-01-01 to the day of the run.
  const DAYS = (Date.parse(DAY) - Date.parse("0000-01-01")) / 86_400_000;
  const backwards: readonly [string, (n: number) => Partial<ImportRunInput>][] = [
    ["overlapDays", (n) => ({ window: { overlapDays: n, firstFetchDays: 90 } })],
    ["firstFetchDays", (n) => ({ window: { overlapDays: 10, firstFetchDays: n } })],
    ["rawRetentionDays", (n) => ({ rawRetentionDays: n })],
  ];
  it.each(backwards)(
    "%s that goes back before the year 0000, and not one less",
    async (name, over) => {
      await expectWiringError(over(DAYS + 1), name);
      const { imports } = (await freshStore()).store;
      const run = await runImport({ imports, now: () => NOW }, inputOf([], over(DAYS)));
      expect(run).toStrictEqual({ ok: true, value: [] });
    },
  );
});

describe("F7 an error value is returned before any call to the store or a route", () => {
  const cases: readonly [string, Partial<ImportRunInput>, ImportRunError][] = [
    ["limit-above-fact", { configMaxPerDay: 5 }, { kind: "limit-above-fact" }],
    [
      "too-many-sync-times against the fact",
      { times: ["01:00", "02:00", "03:00", "04:00", "05:00"] },
      { kind: "too-many-sync-times", times: 5, maxPerDay: 4 },
    ],
    [
      "too-many-sync-times against the config",
      { configMaxPerDay: 1 },
      { kind: "too-many-sync-times", times: 2, maxPerDay: 1 },
    ],
    [
      "limit-above-fact before too-many-sync-times",
      { factMaxPerDay: 1, configMaxPerDay: 2, times: ["01:00", "02:00", "03:00"] },
      { kind: "limit-above-fact" },
    ],
  ];
  it.each(cases)("%s, also without banks", async (_, over, error) => {
    for (const banks of Object.values(BANKS)) {
      const run = unused(banks);
      const deps = { imports: run.imports, now: () => NOW };
      expect(await runImport(deps, inputOf(run.banks, over))).toStrictEqual({ ok: false, error });
      expect([run.calls, run.requests]).toEqual([[], []]);
    }
  });

  it("a RangeError goes before both error values", async () => {
    await expectWiringError({ configMaxPerDay: 5, timezone: "Mars/Base" }, "timezone");
    await expectWiringError({ configMaxPerDay: 1, rawRetentionDays: 0 }, "rawRetentionDays");
    await expectWiringError({ configMaxPerDay: 5 }, "now", [], { now: () => new Date(NaN) });
  });
});

describe("F7 input that is accepted", () => {
  it("as many sync times as maxPerDay, from the fact or from the config", async () => {
    const { imports } = (await freshStore()).store;
    const deps = { imports, now: () => NOW };
    const times = ["01:00", "02:00", "03:00", "04:00"];
    for (const over of [{ times }, { configMaxPerDay: 2 }, { configMaxPerDay: 4 }])
      expect(await runImport(deps, inputOf([], over))).toStrictEqual({ ok: true, value: [] });
  });

  it("overlapDays 0, and a bank without accounts", async () => {
    const { imports } = (await freshStore()).store;
    const { route } = routeOf();
    const banks = [bankOf(route, []), bankOf(route, [ACC], { bankId: "bank-2", consent: null })];
    const input = inputOf(banks, { window: { overlapDays: 0, firstFetchDays: 1 } });
    expect(await runImport({ imports, now: () => NOW }, input)).toStrictEqual({
      ok: true,
      value: [skipped("no-consent")],
    });
    expect(await stateOf(imports)).toBeNull();
  });
});

describe("F37 index.ts exports the types of the run (checked by the type checker)", () => {
  it("ImportBank, ImportRunInput, ImportDeps, ImportOutcome, FetchOutcome, AccountOutcome and ImportRunError", () => {
    type All = [
      ImportBank,
      ImportRunInput,
      ImportDeps,
      ImportOutcome,
      FetchOutcome,
      AccountOutcome,
      ImportRunError,
    ];
    const count: All["length"] = 7;
    expect(count).toBe(7);
  });
});
