// T105 ingest: the three invariants of storedImportProgress (src/ingest/SPEC.md § Invariants; acceptance
// criterion F49). It agrees with storedImportedTo for any saved state, valid or not, and for none; it tells an
// account tried on one day from one tried on several; and only importedTo, attempts and the day and count of
// the last attempt matter. A real store in a temporary directory; the seed is fixed in
// tests/helpers/scenarios.ts. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC, mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { afterAttempt, EMPTY_STATE } from "../../tests/helpers/schedule.js";
import { type FetchState, storedImportedTo, storedImportProgress } from "./index.js";

installGuards();

// ---- Valid states ----

const dateArb = fc
  .date({
    min: new Date("0001-01-01T00:00:00.000Z"),
    max: new Date("9999-12-31T00:00:00.000Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10));
/** Any instant that `Date` can hold. */
const instantArb = fc.date({ noInvalidDate: true }).map((date) => date.toISOString());
const timeArb = fc
  .integer({ min: 0, max: 1439 })
  .map((n) => [Math.floor(n / 60), n % 60].map((part) => String(part).padStart(2, "0")).join(":"));

/** The part of a state that the result depends on. */
type Core = {
  readonly attempts: number;
  readonly last: { readonly day: string; readonly countThatDay: number } | null;
  readonly importedTo: string | null;
};
const coreArb: fc.Arbitrary<Core> = fc
  .oneof(fc.constant(0), fc.integer({ min: 1, max: 6 }), fc.maxSafeNat())
  .chain((attempts) =>
    fc.record({
      attempts: fc.constant(attempts),
      last:
        attempts === 0
          ? fc.constant(null)
          : fc.record({
              day: dateArb,
              countThatDay: fc.oneof(fc.constant(attempts), fc.integer({ min: 1, max: attempts })),
            }),
      importedTo: fc.option(dateArb, { freq: 2 }),
    }),
  );

type Raws = FetchState["raws"];
function rawsUpTo(attempts: number): fc.Arbitrary<Raws> {
  if (attempts === 0) return fc.constant([]);
  const entryArb = fc.record({ number: fc.integer({ min: 1, max: attempts }), day: dateArb });
  return fc
    .uniqueArray(entryArb, { maxLength: 4, selector: ({ number }) => number })
    .map((raws) => raws.sort((a, b) => a.number - b.number));
}

/** A valid state with this core, and any valid value in all other fields. */
const stateWith = ({ attempts, last, importedTo }: Core): fc.Arbitrary<FetchState> =>
  rawsUpTo(attempts).chain((raws) => {
    const pointerArb = fc.constantFrom(null, ...raws.map(({ number }) => number));
    return fc.record({
      attempts: fc.constant(attempts),
      lastAttempt: timeArb.map(
        (time) => last && { at: { day: last.day, time }, countThatDay: last.countThatDay },
      ),
      pausedUntil: fc.option(instantArb, { freq: 2 }),
      expiredConsent: fc.option(fc.string(), { freq: 2 }),
      importedTo: fc.constant(importedTo),
      raws: fc.constant(raws),
      pendingTransactions: pointerArb,
      pendingBalance: pointerArb,
    });
  });
const stateArb = coreArb.chain(stateWith);

/** Every kind that a property counts occurred at least once. */
function expectAllSeen(seen: Readonly<Record<string, number>>): void {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
}

describe("Invariant (T105): storedImportProgress agrees with storedImportedTo", () => {
  const keyArb = fc.constantFrom(...(Object.keys(EMPTY_STATE) as (keyof FetchState)[]));
  /** Values that often break a rule, but not always: storedImportedTo says whether they do. */
  const changedArb: fc.Arbitrary<unknown> = fc.oneof(
    // Without one key.
    fc
      .tuple(stateArb, keyArb)
      .map(([state, key]) =>
        Object.fromEntries(Object.entries(state).filter(([name]) => name !== key)),
      ),
    // With one more key.
    fc
      .tuple(stateArb, fc.constantFrom("note", "ImportedTo", ""), fc.jsonValue())
      .map(([state, key, value]) => ({ ...state, [key]: value })),
    // With any value in one field.
    fc
      .tuple(stateArb, keyArb, fc.jsonValue())
      .map(([state, key, value]) => ({ ...state, [key]: value })),
    // With one field of another valid state, so that the fields may not fit each other.
    fc
      .tuple(stateArb, stateArb, keyArb)
      .map(([state, other, key]) => ({ ...state, [key]: other[key] })),
    // Any value, which is hardly ever a state.
    fc.jsonValue(),
  );
  /** What is saved for the account; null when nothing is. */
  const savedArb: fc.Arbitrary<{ readonly state: unknown } | null> = fc.oneof(
    { arbitrary: fc.constant(null), weight: 1 },
    { arbitrary: stateArb.map((state) => ({ state })), weight: 4 },
    { arbitrary: changedArb.map((state) => ({ state })), weight: 6 },
  );

  it("for any saved state, valid or not, and for none", { timeout: 30_000 }, async () => {
    const seen = { nothingSaved: 0, day: 0, noDay: 0, invalidWithDay: 0, invalidWithNull: 0 };
    await fc.assert(
      fc.asyncProperty(savedArb, async (saved) => {
        const { store } = await freshStore();
        const { imports } = store;
        if (saved !== null) okOf(await imports.commit(ACC, 0, { state: saved.state }));
        const day = await storedImportedTo(imports, ACC);
        const progress = await storedImportProgress(imports, ACC);

        if (!day.ok) {
          expect(progress).toStrictEqual(day);
          const importedTo = (saved?.state as { importedTo?: unknown } | null)?.importedTo;
          if (typeof importedTo === "string") seen.invalidWithDay += 1;
          if (importedTo === null) seen.invalidWithNull += 1;
        } else if (day.value !== null) {
          expect(progress).toStrictEqual({ ok: true, value: { kind: "imported", to: day.value } });
          seen.day += 1;
        } else {
          expect(okOf(progress).kind).not.toBe("imported");
          seen[saved === null ? "nothingSaved" : "noDay"] += 1;
        }
      }),
      { numRuns: 100 },
    );
    expectAllSeen(seen);
  });
});

describe("Invariant (T105): any list of attempts, none followed by an import", () => {
  const dayArb = fc.integer({ min: 9, max: 12 }).map(mar);
  /** Few days, in any order, since the clock can be put back; or all on one day. */
  const attemptsArb = fc.oneof(
    fc.array(fc.record({ day: dayArb, time: timeArb }), { maxLength: 5 }),
    fc
      .tuple(dayArb, fc.array(timeArb, { maxLength: 5 }))
      .map(([day, times]) => times.map((time) => ({ day, time }))),
  );

  it("never-tried for the empty list, else never-imported with the last day and whether there was another day", {
    timeout: 30_000,
  }, async () => {
    const seen = { none: 0, one: 0, severalOnOneDay: 0, otherDay: 0, backOnFirstDay: 0 };
    await fc.assert(
      fc.asyncProperty(attemptsArb, async (attempts) => {
        const { store } = await freshStore();
        const { imports } = store;
        let state: FetchState | null = null;
        for (const [revision, at] of attempts.entries()) {
          state = afterAttempt(state, at);
          okOf(await imports.commit(ACC, revision, { state }));
        }
        const progress = await storedImportProgress(imports, ACC);

        const last = attempts.at(-1);
        if (last === undefined) {
          expect(progress).toStrictEqual({ ok: true, value: { kind: "never-tried" } });
          seen.none += 1;
          return;
        }
        const triedOnOtherDay = attempts.some(({ day }) => day !== last.day);
        expect(progress).toStrictEqual({
          ok: true,
          value: { kind: "never-imported", lastTried: last.day, triedOnOtherDay },
        });
        if (!triedOnOtherDay) seen[attempts.length === 1 ? "one" : "severalOnOneDay"] += 1;
        else seen[attempts[0]?.day === last.day ? "backOnFirstDay" : "otherDay"] += 1;
      }),
    );
    expectAllSeen(seen);
  });
});

describe("Invariant (T105): a pause, a consent, raws, the pointers and the time of the last attempt do not matter", () => {
  const pairArb = coreArb.chain((core) => fc.tuple(stateWith(core), stateWith(core)));

  it("two valid states that differ only in these give the same result", {
    timeout: 30_000,
  }, async () => {
    const kinds = { imported: 0, "never-imported": 0, "never-tried": 0 };
    const differs = {
      pausedUntil: 0,
      expiredConsent: 0,
      raws: 0,
      pendingTransactions: 0,
      pendingBalance: 0,
      lastAttempt: 0,
    };
    await fc.assert(
      fc.asyncProperty(pairArb, async ([one, other]) => {
        const { store } = await freshStore();
        const { imports } = store;
        okOf(await imports.commit(ACC, 0, { state: one }));
        const first = await storedImportProgress(imports, ACC);
        okOf(await imports.commit(ACC, 1, { state: other }));
        expect(await storedImportProgress(imports, ACC)).toStrictEqual(first);

        kinds[okOf(first).kind] += 1;
        for (const key of Object.keys(differs) as (keyof typeof differs)[])
          if (JSON.stringify(one[key]) !== JSON.stringify(other[key])) differs[key] += 1;
      }),
    );
    expectAllSeen(kinds);
    expectAllSeen(differs);
  });
});
