// T088 ingest: the two invariants of storedImportedTo (src/ingest/SPEC.md § Invariants; acceptance criterion
// F43). After each import in any sequence of responses it gives the latest `window.to` imported so far, and
// for any valid saved state exactly its `importedTo`, but stored-invalid when a key is missing or added. A real
// store in a temporary directory; the seed is fixed in tests/helpers/scenarios.ts. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fakePages,
  fakeRoute,
  importStored,
  storeResponse,
} from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC, addDays, booked, mar, pending } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { EMPTY_STATE } from "../../tests/helpers/schedule.js";
import { type FetchState, storedImportedTo } from "./index.js";

installGuards();

const INVALID = { ok: false, error: { kind: "stored-invalid" } };

describe("Invariant (T088): after each import, the latest window.to imported so far", () => {
  const FROM = "2026-03-01";
  const itemArb = fc
    .record({
      isPending: fc.boolean(),
      day: fc.integer({ min: 1, max: 20 }),
      amount: fc.constantFrom(-10000, -5000, 0, 2000),
      text: fc.constantFrom("SHOP A", "SHOP B"),
    })
    .map(({ isPending, day, amount, text }) =>
      isPending ? pending(mar(day), amount, text) : booked(mar(day), amount, text),
    );
  /** A response; its window ends on any day from its first, whatever the day of the attempt. */
  const responseArb = fc
    .record({
      day: fc.integer({ min: 10, max: 28 }).map(mar),
      to: fc.integer({ min: 0, max: 400 }).map((days) => addDays(FROM, days)),
      items: fc.option(fc.array(itemArb, { maxLength: 4 }), { freq: 4 }),
      hasBalance: fc.boolean(),
    })
    .filter(({ items, hasBalance }) => items !== null || hasBalance);

  it("for any responses in a row, each stored and then imported", { timeout: 30_000 }, async () => {
    const seen = { first: 0, later: 0, earlier: 0, noneYet: 0 };
    await fc.assert(
      fc.asyncProperty(fc.array(responseArb, { minLength: 1, maxLength: 4 }), async (responses) => {
        const { store } = await freshStore();
        const { imports } = store;
        const { route } = fakeRoute();
        okOf(await imports.commit(ACC, 0, { state: EMPTY_STATE }));
        let latest: string | null = null;

        for (const [index, { day, to, items, hasBalance }] of responses.entries()) {
          await storeResponse(imports, index + 1, {
            day,
            transactions: items === null ? null : fakePages(items, { from: FROM, to }),
            balances: hasBalance ? "120000" : null,
          });
          // Stored but not imported yet: the day is still the old one.
          expect(await storedImportedTo(imports, ACC)).toStrictEqual({ ok: true, value: latest });

          const outcome = await importStored(imports, route, ACC, day);
          expect(outcome.transactions.kind).toBe(items === null ? "none" : "imported");
          if (items === null) seen.noneYet += latest === null ? 1 : 0;
          else if (latest === null) {
            seen.first += 1;
            latest = to;
          } else if (latest < to) {
            seen.later += 1;
            latest = to;
          } else if (to < latest) seen.earlier += 1;
          expect(await storedImportedTo(imports, ACC)).toStrictEqual({ ok: true, value: latest });
        }
      }),
    );
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
  });
});

describe("Invariant (T088): for any valid saved state, exactly its importedTo", () => {
  const KEYS = Object.keys(EMPTY_STATE);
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
    .map((n) =>
      [Math.floor(n / 60), n % 60].map((part) => String(part).padStart(2, "0")).join(":"),
    );

  /** The fields that depend on the number of attempts. */
  type AttemptFields = Pick<FetchState, "attempts" | "lastAttempt" | "raws">;
  const attemptsArb = fc
    .oneof(fc.constant(0), fc.integer({ min: 1, max: 6 }), fc.maxSafeNat())
    .chain((attempts): fc.Arbitrary<AttemptFields> => {
      if (attempts === 0) return fc.constant({ attempts, lastAttempt: null, raws: [] });
      const numberArb = fc.integer({ min: 1, max: attempts });
      return fc.record({
        attempts: fc.constant(attempts),
        lastAttempt: fc.record({
          at: fc.record({ day: dateArb, time: timeArb }),
          countThatDay: numberArb,
        }),
        raws: fc
          .uniqueArray(fc.record({ number: numberArb, day: dateArb }), {
            maxLength: 4,
            selector: ({ number }) => number,
          })
          .map((raws) => raws.sort((a, b) => a.number - b.number)),
      });
    });
  const stateArb: fc.Arbitrary<FetchState> = attemptsArb.chain((fields) => {
    const pointerArb = fc.constantFrom(null, ...fields.raws.map(({ number }) => number));
    return fc.record({
      attempts: fc.constant(fields.attempts),
      lastAttempt: fc.constant(fields.lastAttempt),
      pausedUntil: fc.option(instantArb),
      expiredConsent: fc.option(fc.string()),
      importedTo: fc.option(dateArb),
      raws: fc.constant(fields.raws),
      pendingTransactions: pointerArb,
      pendingBalance: pointerArb,
    });
  });
  const extraKeyArb = fc
    .oneof(fc.constantFrom("note", "__proto__", "constructor", "ImportedTo", ""), fc.string())
    .filter((key) => !KEYS.includes(key));

  it("and stored-invalid for the same state without a key, or with one more", async () => {
    const seen = { date: 0, null: 0, attempts: 0, noAttempts: 0, pointer: 0 };
    const removed = new Set<string>();
    await fc.assert(
      fc.asyncProperty(
        stateArb,
        fc.constantFrom(...KEYS),
        extraKeyArb,
        fc.jsonValue(),
        async (state, missing, extra, value) => {
          const { store } = await freshStore();
          const { imports } = store;
          okOf(await imports.commit(ACC, 0, { state }));
          expect(await storedImportedTo(imports, ACC)).toStrictEqual({
            ok: true,
            value: state.importedTo,
          });

          const entries = Object.entries(state);
          const less = Object.fromEntries(entries.filter(([key]) => key !== missing));
          okOf(await imports.commit(ACC, 1, { state: less }));
          expect(await storedImportedTo(imports, ACC), missing).toStrictEqual(INVALID);

          const more: unknown = Object.fromEntries([...entries, [extra, value]]);
          okOf(await imports.commit(ACC, 2, { state: more }));
          expect(await storedImportedTo(imports, ACC), extra).toStrictEqual(INVALID);

          seen[state.importedTo === null ? "null" : "date"] += 1;
          seen[state.attempts === 0 ? "noAttempts" : "attempts"] += 1;
          if (state.pendingTransactions !== null || state.pendingBalance !== null)
            seen.pointer += 1;
          removed.add(missing);
        },
      ),
    );
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    expect([...removed].sort()).toEqual([...KEYS].sort());
  });
});
