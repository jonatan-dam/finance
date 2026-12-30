// T182 ingest: the invariants of answers that are not complete (src/ingest/SPEC.md § Invariants of an incomplete
// answer, and the lines of § Invariants with the mark T182; acceptance criterion PA12). Each answer is stored as step 6
// of a run does and then imported, in a real store in a temporary directory. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  contents,
  fakeBalance,
  fakeBatch,
  fakePages,
  fakeRoute,
  imported,
  importStored,
  partly,
  type RawResponse,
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
import type { ImportRepository } from "../store/index.js";
import {
  type FetchedTransaction,
  type IngestRecord,
  type IngestRules,
  storedImportedTo,
  storedRecords,
} from "./index.js";

installGuards();

/** For a slow machine: the default of 5 s could fail on speed alone. */
const PROPERTY_TIMEOUT_MS = 60_000;

// ---- Answers ----

type Answer = {
  readonly day: string;
  readonly items: readonly FetchedTransaction[];
  readonly pendingComplete: boolean;
  readonly leftOut: number;
  /** Null: the route gives no key `incomplete`. An empty list is a complete answer too. */
  readonly reasons: readonly string[] | null;
  readonly balance: number;
};

const isIncomplete = ({ reasons }: Answer): boolean => reasons !== null && reasons.length > 0;

/** An item of one of the first days of March, all of them inside every window. */
const itemArb = fc
  .record({
    isPending: fc.boolean(),
    day: fc.integer({ min: 1, max: 10 }),
    amount: fc.constantFrom(-10000, -9800, -5000, 0, 2000),
    text: fc.constantFrom("SHOP A", "SHOP B"),
    entryReference: fc.constantFrom(null, null, "SYN-1", "SYN-2"),
  })
  .map(({ isPending, day, amount, text, entryReference }) =>
    isPending
      ? pending(mar(day), amount, text, { entryReference })
      : booked(mar(day), amount, text, { entryReference }),
  );
/** At least one reason, in any order. */
const someReasonsArb = fc.shuffledSubarray(["errors", "row-limit", "skipped"], { minLength: 1 });
const noReasonsArb = fc.constantFrom(null, []);

const answerArb = (reasons: fc.Arbitrary<readonly string[] | null>): fc.Arbitrary<Answer> =>
  fc.record({
    // Any order: the clock may be put back.
    day: fc.integer({ min: 10, max: 28 }).map(mar),
    items: fc.array(itemArb, { maxLength: 6 }),
    pendingComplete: fc.boolean(),
    leftOut: fc.nat(3),
    reasons,
    balance: fc.integer({ min: -1000000, max: 1000000 }),
  });
const incompleteArb = answerArb(someReasonsArb);
const completeArb = answerArb(noReasonsArb);
const rulesArb = fc.constantFrom(RULES, STABLE_RULES);

const responseOf = (a: Answer): RawResponse => ({
  day: a.day,
  transactions: fakePages(
    a.items,
    { from: "2026-03-01", to: a.day },
    {
      pendingComplete: a.pendingComplete,
      leftOut: a.leftOut,
      ...(a.reasons === null ? {} : { incomplete: a.reasons }),
    },
  ),
  balances: String(a.balance),
});

// ---- One account ----

/** An account with a saved state and no attempt; `give` stores the next answer and imports it. */
async function account(rules: IngestRules) {
  const { imports } = (await freshStore()).store;
  okOf(await imports.commit(ACC, 0, { state: EMPTY_STATE }));
  const { route } = fakeRoute({ rules });
  let number = 0;
  const give = async (a: Answer) => {
    number += 1;
    await storeResponse(imports, number, responseOf(a));
    return importStored(imports, route, ACC, a.day);
  };
  return { imports, give };
}

/** What `answers` should leave, from `planImport` and `applyPlan` alone. */
function model(rules: IngestRules) {
  let records: readonly IngestRecord[] = [];
  let importedTo: string | null = null;
  const events: unknown[] = [];
  const balances = new Map<string, unknown>();
  let number = 0;
  /** The outcome that the answer should have; `vanishing` tells whether a complete one would make an item vanish. */
  const give = (a: Answer) => {
    number += 1;
    const rawRef = `raw:acc-001:${String(number)}`;
    const batch = {
      ...fakeBatch(ACC, fakePages(a.items, { from: "2026-03-01", to: a.day }), rawRef),
      pendingComplete: a.pendingComplete,
    };
    const asGiven = plan(records, batch, rules, a.day);
    const p = isIncomplete(a)
      ? plan(records, { ...batch, pendingComplete: false }, rules, a.day)
      : asGiven;
    records = apply(records, p);
    events.push(...p.events.map((event) => ({ day: a.day, event })));
    balances.set(a.day, fakeBalance(ACC, String(a.balance), rawRef));
    if (!isIncomplete(a) && (importedTo === null || importedTo < a.day)) importedTo = a.day;
    const counts = [p.inserts.length, p.updates.length, p.events.length, a.leftOut] as const;
    return {
      outcome: {
        transactions: isIncomplete(a) ? partly(a.reasons ?? [], ...counts) : imported(...counts),
        balance: SAVED,
      },
      vanishing: asGiven.events.some((e) => e.kind === "pending-vanished"),
    };
  };
  return { give, holds: () => ({ records, importedTo, events, balances }) };
}

/** The store holds exactly what the model says. */
async function expectHolds(
  imports: ImportRepository,
  expected: ReturnType<ReturnType<typeof model>["holds"]>,
): Promise<void> {
  const { events, balances, state } = await contents(imports);
  expect(await storedRecords(imports, ACC)).toStrictEqual({ ok: true, value: expected.records });
  expect(events).toStrictEqual(expected.events);
  expect(new Map(balances.map((b) => [b.day, b.document]))).toStrictEqual(expected.balances);
  expect(state).toMatchObject({ pendingTransactions: null, pendingBalance: null });
  expect(await storedImportedTo(imports, ACC)).toStrictEqual({
    ok: true,
    value: expected.importedTo,
  });
}

const expectEachSeen = (seen: Readonly<Record<string, number>>): void => {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
};

describe("PA12 invariants of an incomplete answer", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("any answers in a row: importedTo is the latest window.to of the complete ones or null, and the records are those of the plans", async () => {
    const seen = { complete: 0, incomplete: 0, emptyList: 0, noneComplete: 0, stays: 0 };
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.oneof(incompleteArb, completeArb), { minLength: 1, maxLength: 4 }),
        rulesArb,
        async (answers, rules) => {
          const { imports, give } = await account(rules);
          const expected = model(rules);
          for (const a of answers) {
            const earlier = expected.holds().importedTo;
            expect(await give(a)).toStrictEqual(expected.give(a).outcome);
            await expectHolds(imports, expected.holds());
            seen[isIncomplete(a) ? "incomplete" : "complete"] += 1;
            if (a.reasons?.length === 0) seen.emptyList += 1;
            if (isIncomplete(a) && earlier !== null && earlier < a.day) seen.stays += 1;
          }
          if (!answers.some((a) => !isIncomplete(a))) seen.noneComplete += 1;
        },
      ),
    );
    expectEachSeen(seen);
  });

  it("an incomplete answer never gives an event pending-vanished, and no record becomes vanished", async () => {
    const seen = { wouldVanish: 0, nothingVanishes: 0 };
    await fc.assert(
      fc.asyncProperty(
        fc.array(completeArb, { minLength: 1, maxLength: 2 }),
        incompleteArb,
        rulesArb,
        async (earlier, last, rules) => {
          const { imports, give } = await account(rules);
          const expected = model(rules);
          for (const a of earlier) {
            await give(a);
            expected.give(a);
          }
          const before = await contents(imports);
          await give(last);
          const after = await contents(imports);

          const added = after.events.slice(before.events.length) as { event: { kind: string } }[];
          expect(added.map(({ event }) => event.kind)).not.toContain("pending-vanished");
          const vanished = (records: readonly IngestRecord[]) =>
            records.filter((r) => r.status === "vanished").map((r) => r.id);
          const already = vanished(before.records);
          for (const id of vanished(after.records)) expect(already).toContain(id);
          seen[expected.give(last).vanishing ? "wouldVanish" : "nothingVanishes"] += 1;
        },
      ),
    );
    expectEachSeen(seen);
  });

  it("incomplete answers with some booked items each, then a complete one with all: the keys and amounts of the complete one alone", async () => {
    const bookedArb = fc
      .record({
        day: fc.integer({ min: 1, max: 3 }),
        amount: fc.constantFrom(-5000, -2500, 0, 2000),
        text: fc.constantFrom("SHOP A", "SHOP B", "SHOP C"),
      })
      .map(({ day, amount, text }) => booked(mar(day), amount, text));
    /** All items, and the items of each incomplete answer. */
    const partsArb = fc.array(bookedArb, { minLength: 1, maxLength: 7 }).chain((all) =>
      fc.record({
        all: fc.constant(all),
        parts: fc.array(fc.shuffledSubarray(all), { minLength: 1, maxLength: 3 }),
      }),
    );
    const dedupArb = fc.constantFrom(RULES, { ...RULES, dedupFields: ["amount"] });
    const given = (
      items: readonly FetchedTransaction[],
      day: number,
      reasons: string[] | null,
    ) => ({
      day: mar(day),
      items,
      pendingComplete: true,
      leftOut: 0,
      reasons,
      balance: 0,
    });
    const keysAndAmounts = async (imports: ImportRepository) =>
      (await contents(imports)).records.map((r) => [r.bookedKey, r.amount]);
    const seen = { twins: 0, otherText: 0, missing: 0, emptyPart: 0 };

    await fc.assert(
      fc.asyncProperty(partsArb, dedupArb, async ({ all, parts }, rules) => {
        const alone = await account(rules);
        await alone.give(given(all, 20, null));
        const { imports, give } = await account(rules);
        for (const [i, part] of parts.entries()) await give(given(part, 10 + i, ["row-limit"]));
        const before = await contents(imports);
        expect(before.state.importedTo).toBeNull();
        await give(given(all, 20, null));

        expect(await keysAndAmounts(imports)).toStrictEqual(await keysAndAmounts(alone.imports));
        const after = await contents(imports);
        expect(after.records).toHaveLength(all.length);
        expect(after.state.importedTo).toBe(mar(20));

        const groups = new Set(all.map((t) => JSON.stringify([t.bookingDate, t.amount])));
        if (groups.size < all.length) seen.twins += 1;
        if (after.events.length > 0) seen.otherText += 1;
        if (before.records.length < all.length) seen.missing += 1;
        if (parts.some((part) => part.length === 0)) seen.emptyPart += 1;
      }),
    );
    expectEachSeen(seen);
  });

  it("the same incomplete answer twice on one day: the second import has counts 0 and changes no record", async () => {
    const seen = { inserted: 0, updated: 0, withEarlier: 0 };
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.oneof(incompleteArb, completeArb), { maxLength: 2 }),
        incompleteArb,
        rulesArb,
        async (earlier, twice, rules) => {
          const { imports, give } = await account(rules);
          for (const a of earlier) await give(a);
          const first = await give(twice);
          const before = await contents(imports);
          expect(await give(twice)).toStrictEqual({
            transactions: partly(twice.reasons ?? [], 0, 0, 0, twice.leftOut),
            balance: SAVED,
          });
          const after = await contents(imports);
          expect(after.records).toStrictEqual(before.records);
          expect(after.events).toStrictEqual(before.events);
          expect(after.state.importedTo).toBe(before.state.importedTo);

          if (first.transactions.kind !== "imported") return expect.fail("not imported");
          if (first.transactions.inserted > 0) seen.inserted += 1;
          if (first.transactions.updated > 0) seen.updated += 1;
          if (earlier.length > 0) seen.withEarlier += 1;
        },
      ),
    );
    expectEachSeen(seen);
  });

  it("complete answers only, without the key or with an empty list: stored data and outcomes are as before T182", async () => {
    const seen = { noKey: 0, emptyList: 0, vanishing: 0 };
    await fc.assert(
      fc.asyncProperty(
        fc.array(completeArb, { minLength: 1, maxLength: 4 }),
        rulesArb,
        async (answers, rules) => {
          const { imports, give } = await account(rules);
          const expected = model(rules);
          for (const a of answers) {
            const { outcome, vanishing } = expected.give(a);
            // Strict: a key `incomplete` in the outcome would fail here.
            expect(await give(a)).toStrictEqual(outcome);
            seen[a.reasons === null ? "noKey" : "emptyList"] += 1;
            if (vanishing) seen.vanishing += 1;
          }
          await expectHolds(imports, expected.holds());
        },
      ),
    );
    expectEachSeen(seen);
  });
});
