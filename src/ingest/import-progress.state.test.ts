// T105 ingest: storedImportProgress checks the whole stored state (src/ingest/SPEC.md § Import progress, and
// "Checks on read" in § Import of a stored response; acceptance criteria F44 and F45). The refused states are
// the cases of F31. Each is saved with a valid date and with null as `importedTo`, unless the case is about that
// field, so that a check before only one row of the table is not enough. Every state is saved in a real store
// in a temporary directory. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { storeWith } from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { EMPTY_STATE } from "../../tests/helpers/schedule.js";
import { type FetchState, storedImportProgress } from "./index.js";

installGuards();

const DAY = "2026-03-10";
const IMPORTED_TO = "2026-02-28";
const AT = { day: DAY, time: "06:05" };
/** A valid state with a value in every field, and a gap in `raws`: 3 is missing. */
const VALID: FetchState = {
  attempts: 5,
  lastAttempt: { at: AT, countThatDay: 2 },
  pausedUntil: "2026-03-10T15:30:00.000Z",
  expiredConsent: "c0",
  importedTo: IMPORTED_TO,
  raws: [
    { number: 2, day: "2026-03-09" },
    { number: 4, day: DAY },
  ],
  pendingTransactions: 4,
  pendingBalance: 2,
};
/** A valid state without attempts that has an imported day all the same: no rule forbids it. */
const NO_ATTEMPTS: FetchState = { ...EMPTY_STATE, importedTo: IMPORTED_TO };

async function readBack(state: unknown) {
  const { imports } = await storeWith({ state });
  return storedImportProgress(imports, ACC);
}

async function expectInvalid(state: unknown): Promise<void> {
  expect(await readBack(state), JSON.stringify(state)).toStrictEqual({
    ok: false,
    error: { kind: "stored-invalid" },
  });
}

/** `state` is refused both with a valid date and with null as its `importedTo`. */
async function expectInvalidWithBoth(state: object): Promise<void> {
  for (const importedTo of [IMPORTED_TO, null]) await expectInvalid({ ...state, importedTo });
}

const without = (value: object, key: string): object =>
  Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));

describe("F44 a state that keeps every rule gives its row, with a date and with null as importedTo", () => {
  const NEVER_TRIED = { kind: "never-tried" };
  const tried = (triedOnOtherDay: boolean) => ({
    kind: "never-imported",
    lastTried: DAY,
    triedOnOtherDay,
  });
  /** `value` is what each state gives when its `importedTo` is null. */
  const cases: readonly {
    readonly name: string;
    readonly states: readonly FetchState[];
    readonly value: object;
  }[] = [
    { name: "a value in every field, and a gap in raws", states: [VALID], value: tried(true) },
    { name: "no attempts", states: [NO_ATTEMPTS], value: NEVER_TRIED },
    {
      name: "no attempts, with a pause and an expired consent",
      states: [{ ...NO_ATTEMPTS, pausedUntil: VALID.pausedUntil, expiredConsent: "c0" }],
      value: NEVER_TRIED,
    },
    {
      name: "null where another field may be null",
      states: [
        {
          ...VALID,
          pausedUntil: null,
          expiredConsent: null,
          pendingTransactions: null,
          pendingBalance: null,
        },
      ],
      value: tried(true),
    },
    {
      name: "days of raws that are not ascending (the clock was put back)",
      states: [
        {
          ...VALID,
          raws: [
            { number: 2, day: "2026-03-12" },
            { number: 4, day: DAY },
          ],
        },
      ],
      value: tried(true),
    },
    {
      name: "the first and the last minute of a day",
      states: ["00:00", "23:59"].map((time) => ({
        ...VALID,
        lastAttempt: { at: { ...AT, time }, countThatDay: 2 },
      })),
      value: tried(true),
    },
    {
      name: "a count of the last day equal to attempts, although raws names another day",
      states: [{ ...VALID, lastAttempt: { at: AT, countThatDay: 5 } }],
      value: tried(false),
    },
    {
      name: "a number in raws of 1, and equal to attempts",
      states: [
        {
          ...VALID,
          raws: [
            { number: 1, day: DAY },
            { number: 5, day: DAY },
          ],
          pendingTransactions: 5,
          pendingBalance: 1,
        },
      ],
      value: tried(true),
    },
    {
      name: "the largest safe number of attempts",
      states: [{ ...VALID, attempts: Number.MAX_SAFE_INTEGER }],
      value: tried(true),
    },
    {
      name: "an empty consent id",
      states: [{ ...VALID, expiredConsent: "" }],
      value: tried(true),
    },
  ];
  for (const { name, states, value } of cases) {
    it(name, async () => {
      for (const state of states) {
        expect(await readBack(state)).toStrictEqual({
          ok: true,
          value: { kind: "imported", to: IMPORTED_TO },
        });
        expect(await readBack({ ...state, importedTo: null })).toStrictEqual({ ok: true, value });
      }
    });
  }
});

describe("F45 a state that breaks a rule gives exactly stored-invalid", () => {
  it("a saved null, and other values that are not an object", async () => {
    for (const state of [null, "text", DAY, 5, true, [], [VALID]]) await expectInvalid(state);
  });

  it("a missing key: importedTo", async () => {
    await expectInvalid(without(VALID, "importedTo"));
    await expectInvalid(without(NO_ATTEMPTS, "importedTo"));
  });

  for (const key of Object.keys(VALID).filter((name) => name !== "importedTo")) {
    it(`a missing key: ${key}`, async () => {
      await expectInvalidWithBoth(without(VALID, key));
      await expectInvalidWithBoth(without(NO_ATTEMPTS, key));
    });
  }

  it("an extra key, also in place of a missing one", async () => {
    await expectInvalidWithBoth({ ...VALID, note: null });
    await expectInvalidWithBoth({ ...NO_ATTEMPTS, note: null });
    await expectInvalidWithBoth({ ...without(VALID, "expiredConsent"), note: null });
  });

  it("no last attempt although there were attempts, or one although there were none", async () => {
    await expectInvalidWithBoth({ ...VALID, lastAttempt: null });
    await expectInvalidWithBoth({ ...NO_ATTEMPTS, lastAttempt: VALID.lastAttempt });
  });

  it("importedTo of a wrong type, or not a valid date", async () => {
    for (const importedTo of [
      20260310,
      false,
      [DAY],
      "",
      "2026-02-30",
      "2027-02-29",
      "2026-3-10",
      "2026-03-10T00:00:00.000Z",
      "2026-03-10\n",
    ])
      await expectInvalid({ ...VALID, importedTo });
  });

  /** Fields that replace those of VALID; none of the cases is about `importedTo`. */
  const cases: readonly { readonly name: string; readonly states: readonly object[] }[] = [
    {
      name: "attempts of a wrong type, not whole, negative or not safe",
      states: [null, "5", true, [5], 5.5, -1, 2 ** 53].map((attempts) => ({ attempts })),
    },
    {
      name: "attempts below the count of the last day, or below a number in raws",
      states: [
        { attempts: 1, raws: [], pendingTransactions: null, pendingBalance: null },
        { attempts: 3 },
      ],
    },
    {
      name: "a last attempt of a wrong type, or with a missing or an extra key",
      states: [
        "text",
        5,
        [],
        {},
        { at: AT },
        { countThatDay: 2 },
        { at: AT, countThatDay: 2, n: 1 },
      ].map((lastAttempt) => ({ lastAttempt })),
    },
    {
      name: "a count of the last day of a wrong type, or not from 1 to attempts",
      states: [null, "2", 1.5, 0, -1, 6].map((countThatDay) => ({
        lastAttempt: { at: AT, countThatDay },
      })),
    },
    {
      name: "the minute of the last attempt of a wrong type, or with a missing or an extra key",
      states: [
        null,
        "2026-03-10 06:05",
        [],
        { day: DAY },
        { time: "06:05" },
        { ...AT, zone: "x" },
      ].map((at) => ({ lastAttempt: { at, countThatDay: 2 } })),
    },
    {
      name: "a day of the last attempt that is not valid",
      states: [null, 20260310, "2026-02-30", "2026-3-10", ""].map((day) => ({
        lastAttempt: { at: { ...AT, day }, countThatDay: 2 },
      })),
    },
    {
      name: "a time of the last attempt that is not from 00:00 to 23:59",
      states: [null, 605, "24:00", "06:60", "6:05", "06:05:00", " 06:05", "06:05\n", ""].map(
        (time) => ({ lastAttempt: { at: { ...AT, time }, countThatDay: 2 } }),
      ),
    },
    {
      name: "pausedUntil of a wrong type, or not a time",
      states: [5, true, {}, "", "not a time"].map((pausedUntil) => ({ pausedUntil })),
    },
    { name: "pausedUntil without a zone", states: [{ pausedUntil: "2026-03-10T15:30:00.000" }] },
    { name: "pausedUntil without milliseconds", states: [{ pausedUntil: "2026-03-10T15:30:00Z" }] },
    {
      name: "pausedUntil with another offset",
      states: [
        { pausedUntil: "2026-03-10T16:30:00.000+01:00" },
        { pausedUntil: "2026-03-10T15:30:00.000+00:00" },
      ],
    },
    { name: "pausedUntil as a date only", states: [{ pausedUntil: DAY }] },
    {
      name: "pausedUntil that names no real day or hour",
      states: [
        { pausedUntil: "2026-02-30T15:30:00.000Z" },
        { pausedUntil: "2026-03-10T24:00:00.000Z" },
      ],
    },
    {
      name: "expiredConsent of a wrong type",
      states: [5, false, {}, ["c0"]].map((expiredConsent) => ({ expiredConsent })),
    },
    {
      name: "raws of a wrong type",
      states: [null, "text", {}, 4].map((raws) => ({
        raws,
        pendingTransactions: null,
        pendingBalance: null,
      })),
    },
    {
      name: "an entry of raws of a wrong type, or with a missing or an extra key",
      states: [
        null,
        2,
        "2",
        [],
        {},
        { number: 2 },
        { day: DAY },
        { number: 2, day: DAY, n: 1 },
      ].map((entry) => ({ raws: [entry, { number: 4, day: DAY }], pendingBalance: null })),
    },
    {
      name: "a number in raws that is not whole or below 1",
      states: [null, "2", 2.5, 0, -1].map((number) => ({
        raws: [
          { number, day: DAY },
          { number: 4, day: DAY },
        ],
        pendingBalance: null,
      })),
    },
    {
      name: "a number in raws above attempts",
      states: [{ raws: [...VALID.raws, { number: 6, day: DAY }] }],
    },
    {
      name: "raws that are not strictly ascending",
      states: [
        { raws: [...VALID.raws].reverse() },
        { raws: [...VALID.raws, ...VALID.raws.slice(1)] },
      ],
    },
    {
      name: "a day in raws that is not valid",
      states: [null, 20260310, "2026-02-30", ""].map((day) => ({
        raws: [
          { number: 2, day },
          { number: 4, day: DAY },
        ],
      })),
    },
    {
      name: "pendingTransactions of a wrong type, or not a number in raws",
      states: ["4", true, [4], 0, 3, 5, 4.5].map((pendingTransactions) => ({
        pendingTransactions,
      })),
    },
    {
      name: "pendingBalance of a wrong type, or not a number in raws",
      states: ["4", true, [4], 0, 3, 5, 4.5].map((pendingBalance) => ({ pendingBalance })),
    },
  ];
  for (const { name, states } of cases) {
    it(name, async () => {
      for (const over of states) await expectInvalidWithBoth({ ...VALID, ...over });
    });
  }
});
