// T068 ingest: the invariants of the import of stored responses (src/ingest/SPEC.md § Invariants, T064 and
// T068). For any sequence of responses, each stored as step 6 of a run does and then imported: the records
// and events are those of planImport and applyPlan alone, a repeated call changes nothing, and the written
// state passes "Checks on read". A real store in a temporary directory; all data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  contents,
  fakeBalance,
  fakeBatch,
  fakePages,
  fakeRoute,
  imported,
  importStored,
  NONE,
  SAVED,
  storeResponse,
} from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC,
  apply,
  booked,
  mar,
  pending,
  plan,
  RULES,
  STABLE_RULES,
} from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { EMPTY_STATE } from "../../tests/helpers/schedule.js";
import type { IngestRecord } from "./index.js";
import { storedRecords } from "./index.js";

installGuards();

const itemArb = fc
  .record({
    isPending: fc.boolean(),
    day: fc.integer({ min: 1, max: 20 }),
    amount: fc.constantFrom(-10000, -9800, -5000, 0, 2000),
    text: fc.constantFrom("SHOP A", "SHOP B"),
    entryReference: fc.constantFrom(null, null, "SYN-1", "SYN-2"),
  })
  .map(({ isPending, day, amount, text, entryReference }) =>
    isPending
      ? pending(mar(day), amount, text, { entryReference })
      : booked(mar(day), amount, text, { entryReference }),
  );

/** A response of a day in March, with a window that ends that day; at least one part is there. */
const responseArb = fc
  .record({
    day: fc.integer({ min: 10, max: 28 }),
    items: fc.option(fc.array(itemArb, { maxLength: 6 }), { freq: 4 }),
    pendingComplete: fc.boolean(),
    leftOut: fc.nat(3),
    balance: fc.option(fc.integer({ min: -1000000, max: 1000000 }), { freq: 4 }),
  })
  .filter(({ items, balance }) => items !== null || balance !== null)
  .map(({ day, items, pendingComplete, leftOut, balance }) => ({
    leftOut,
    response: {
      day: mar(day),
      transactions:
        items === null
          ? null
          : fakePages(items, { from: "2026-03-01", to: mar(day) }, { pendingComplete, leftOut }),
      balances: balance === null ? null : String(balance),
    },
  }));

describe("Invariant (T068): any responses in a row, each stored and then imported", () => {
  it("records, events, balances and importedTo are as expected, and a repeated call changes nothing", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(responseArb, { minLength: 1, maxLength: 4 }),
        fc.constantFrom(RULES, STABLE_RULES),
        async (responses, rules) => {
          const { path, store } = await freshStore();
          const { imports } = store;
          const { route } = fakeRoute({ rules });
          okOf(await imports.commit(ACC, 0, { state: EMPTY_STATE }));
          let records: IngestRecord[] = [];
          let importedTo: string | null = null;
          const events: unknown[] = [];
          const balances = new Map<string, unknown>();

          for (const [index, { response, leftOut }] of responses.entries()) {
            const { day, transactions } = response;
            const rawRef = `raw:acc-001:${String(index + 1)}`;
            await storeResponse(imports, index + 1, response);
            const outcome = await importStored(imports, route, ACC, day);

            if (transactions === null) expect(outcome.transactions).toStrictEqual(NONE);
            else {
              const p = plan(records, fakeBatch(ACC, transactions, rawRef), rules, day);
              records = apply(records, p);
              events.push(...p.events.map((event) => ({ day, event })));
              if (importedTo === null || importedTo < day) importedTo = day;
              expect(outcome.transactions).toStrictEqual(
                imported(p.inserts.length, p.updates.length, p.events.length, leftOut),
              );
            }
            if (response.balances !== null)
              balances.set(day, fakeBalance(ACC, response.balances, rawRef));
            expect(outcome.balance).toStrictEqual(response.balances === null ? NONE : SAVED);

            const after = await contents(imports);
            expect(await storedRecords(imports, ACC)).toStrictEqual({ ok: true, value: records });
            expect(after.events).toStrictEqual(events);
            expect(new Map(after.balances.map((b) => [b.day, b.document]))).toStrictEqual(balances);
            expect(after.state.importedTo).toBe(importedTo);

            // A state that did not pass its check would give stored-invalid here.
            const before = dumpStore(path);
            expect(await importStored(imports, route, ACC, day)).toStrictEqual({
              transactions: NONE,
              balance: NONE,
            });
            expect(dumpStore(path)).toEqual(before);
          }
        },
      ),
    );
  });
});
