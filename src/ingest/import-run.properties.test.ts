// T069 ingest: invariants of the import run over sequences of runs with crashes, clock steps and failing
// requests (src/ingest/SPEC.md § Invariants; the T064 and T069 lines about runs). A real store in a temporary
// directory; a crash is a store call or a request that never answers. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Answer,
  answer,
  bankOf,
  COFFEE,
  DAY,
  EXPIRED,
  failure,
  FETCHED,
  holds,
  inputOf,
  limited,
  never,
  type Part,
  routeOf,
  runOne,
  signal,
  type Window,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC, addDays, booked, pending } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentWith, osloMinute, winter } from "../../tests/helpers/schedule.js";
import type { ImportRepository } from "../store/index.js";
import { type BankRoute, type FetchState, type IngestRecord, runImport } from "./index.js";

installGuards();

/** Where the process ends: at this store call of the run, counted from 0, before or after it is done. */
type Crash = { readonly call: number; readonly done: boolean } | null;

const crashArb: fc.Arbitrary<Crash> = fc.option(
  fc.record({ call: fc.nat(14), done: fc.boolean() }),
  { freq: 1 },
);

/** One run that may end early: at the store call of `crash`, or at a request that never answers. */
async function runUntil(
  imports: ImportRepository,
  now: Date,
  route: BankRoute,
  crash: Crash,
  input: { readonly configMaxPerDay?: number; readonly times?: readonly string[] } = {},
  hung: Promise<void> = never(),
): Promise<void> {
  const ended = signal();
  let calls = 0;
  const step = async <T>(real: () => Promise<T>): Promise<T> => {
    const last = crash !== null && calls === crash.call;
    calls += 1;
    if (last && !crash.done) {
      ended.resolve();
      return never();
    }
    const result = await real();
    if (!last) return result;
    ended.resolve();
    return never();
  };
  const crashing: ImportRepository = {
    ...imports,
    state: (...args) => step(() => imports.state(...args)),
    records: (...args) => step(() => imports.records(...args)),
    raw: (...args) => step(() => imports.raw(...args)),
    commit: (...args) => step(() => imports.commit(...args)),
  };
  // The consent id changes with the day, so that an expired consent does not end the sequence.
  const consent = consentWith({ id: `c-${osloMinute(now).day}` });
  const run = runImport(
    { imports: crashing, now: () => now },
    inputOf([bankOf(route, [ACC], { consent })], input),
  );
  await Promise.race([run, ended.promise, hung]);
}

const numberOf = (rawRef: unknown): number => Number(String(rawRef).split(":").at(-1));

// Measured on 2026-12-29: under 1 s locally, up to 20 s on a CI runner. The default of 5 s fails on speed alone.
const PROPERTY_TIMEOUT_MS = 60_000;

describe("Invariants (T064): any runs, clock steps, crashes and answers", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  const partArb = fc.constantFrom<Part>(
    "ok",
    "ok",
    "ok",
    failure("timeout"),
    limited(0),
    limited(1800),
    EXPIRED,
  );
  const stepArb = fc.record({
    // Any order: the clock may be put back.
    minutes: fc.integer({ min: 0, max: 3 * 24 * 60 }),
    transactions: partArb,
    balances: partArb,
    hangs: fc.boolean(),
    throws: fc.integer({ min: 0, max: 5 }).map((n) => n === 0),
    crash: crashArb,
  });
  const limitArb = fc.constantFrom(
    { times: ["06:00"], configMaxPerDay: 1 },
    { times: ["06:00", "16:00"], configMaxPerDay: 2 },
    { times: ["00:00", "06:00", "16:00"], configMaxPerDay: 4 },
  );

  it("at most maxPerDay attempts a day, one request for each saved attempt, no day uncovered, no older data", async () => {
    await fc.assert(
      fc.asyncProperty(
        limitArb,
        fc.array(stepArb, { minLength: 2, maxLength: 12 }),
        async (limits, steps) => {
          const { imports } = (await freshStore()).store;
          const perDay = new Map<string, number>();
          let requests = 0;
          let attempts = 0;
          let importedTo: string | null = null;
          for (const o of steps) {
            const now = new Date(winter(DAY, "00:00").getTime() + o.minutes * 60_000);
            const hung = signal();
            const windows: Window[] = [];
            const { route, parsed } = routeOf((_, window): Answer | Promise<Answer> => {
              requests += 1;
              windows.push(window);
              const { day } = osloMinute(now);
              perDay.set(day, (perDay.get(day) ?? 0) + 1);
              if (o.throws) throw new Error("synthetic");
              if (o.hangs && o.crash === null) {
                hung.resolve();
                return never();
              }
              return answer(window, { transactions: o.transactions, balances: o.balances });
            });
            const requestsBefore: number = requests;
            await runUntil(imports, now, route, o.crash, limits, hung.promise);
            const state = (await holds(imports)).state as FetchState | null;

            const saved: number = (state?.attempts ?? 0) - attempts;
            attempts += saved;
            expect(saved).toBeLessThanOrEqual(1);
            expect(requests - requestsBefore).toBeLessThanOrEqual(saved);
            for (const count of perDay.values())
              expect(count).toBeLessThanOrEqual(limits.configMaxPerDay);

            // importedTo never moves back; it moves only to the end of a window that starts early enough.
            const to = state?.importedTo ?? null;
            if (to !== importedTo) {
              const ends = parsed().flatMap(([method, , raw]) =>
                method === "parseTransactions" ? [(raw as { window: Window }).window] : [],
              );
              expect(ends.map((w) => w.to)).toContain(to);
              if (importedTo !== null) {
                expect((to ?? "") > importedTo).toBe(true);
                for (const w of ends) expect(w.from <= importedTo).toBe(true);
              }
              importedTo = to;
            }
            // Within one run, a response is never parsed after a newer one, for either part.
            for (const method of ["parseTransactions", "parseBalance"]) {
              const numbers = parsed()
                .filter(([name]) => name === method)
                .map(([, , , rawRef]) => numberOf(rawRef));
              expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
            }
          }
          expect(requests).toBeLessThanOrEqual(attempts);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("Invariant (T064, T069): crashes do not change the records", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  // The bank's data stay the same, and lie inside every window asked for.
  const ITEMS = [
    COFFEE,
    COFFEE, // a look-alike: a real second purchase
    booked("2026-03-08", -9900, "BOOKS 1"),
    pending("2026-03-10", -3000, "SHOP 1"),
    pending("2026-03-05", -8000, "HOLD 1"),
  ];
  const withoutRef = (records: readonly unknown[]) =>
    records.map((r) => ({ ...(r as IngestRecord), rawRef: "" }));

  it("after the next successful fetch the records are those of the same runs without crashes", async () => {
    const runsArb = fc.array(
      fc.record({
        minutes: fc.integer({ min: 0, max: 4 * 24 * 60 }),
        crash: crashArb,
        hangs: fc.boolean(),
      }),
      { minLength: 1, maxLength: 6 },
    );
    await fc.assert(
      fc.asyncProperty(runsArb, async (unsorted) => {
        const runs = [...unsorted].sort((a, b) => a.minutes - b.minutes);
        const ends = [];
        for (const crashes of [false, true]) {
          const { imports } = (await freshStore()).store;
          for (const { minutes, crash, hangs } of runs) {
            const hung = signal();
            const { route } = routeOf((_, window) => {
              if (!crashes || !hangs) return answer(window, { items: ITEMS });
              hung.resolve();
              return never();
            });
            const now = new Date(winter(DAY, "00:00").getTime() + minutes * 60_000);
            await runUntil(imports, now, route, crashes ? crash : null, {}, hung.promise);
          }
          const { route } = routeOf((_, window) => answer(window, { items: ITEMS }));
          const last = await runOne(imports, winter(addDays(DAY, 5), "06:00"), route);
          expect(last.fetch).toStrictEqual(FETCHED);
          ends.push(await holds(imports));
        }
        const [expected, actual] = ends.map((end) => withoutRef(end.records));
        expect(actual).toStrictEqual(expected);
        expect(actual).toHaveLength(ITEMS.length);
      }),
      { numRuns: 60 },
    );
  });
});
