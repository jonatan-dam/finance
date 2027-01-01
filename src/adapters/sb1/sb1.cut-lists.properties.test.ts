// T201 SB1 adapter, cut lists: the four invariants, on a fake server with any limit, history, order of cutting and
// changes between requests (SPEC.md § Invariants of cut lists; acceptance criterion CL10). All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, reply, type Reply } from "../../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { answersOf, type FakeItem, fetchAndParse } from "../../../tests/helpers/sb1-cut-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectSeen } from "../../../tests/helpers/sb1-parse.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { READER, readerHarness } from "../../../tests/helpers/sb1-reader.js";

// ---- Any world: what the server holds at each request, and how it answers ----

/** A day of the window, more often one of three close ones. */
const windowDay = fc.oneof(
  fc.constantFrom("2026-03-09", "2026-03-10", "2026-03-11"),
  fc.integer({ min: 1, max: 31 }).map((d) => `2026-03-${String(d).padStart(2, "0")}`),
);
/** Also days outside the window; the longer period starts on 2025-02-28. */
const anyDay = fc.oneof(
  { weight: 3, arbitrary: windowDay },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      "2025-02-27",
      "2025-02-28",
      "2025-09-15",
      "2026-02-28",
      "2026-04-01",
    ),
  },
);

/** The day of an item at the first list and at the longer period; null when the server does not hold it then. */
const placeArb = fc.oneof(
  { weight: 4, arbitrary: anyDay.map((day) => ({ before: day, after: day })) },
  { weight: 1, arbitrary: fc.record({ before: anyDay, after: anyDay }) },
  { weight: 1, arbitrary: anyDay.map((day) => ({ before: null, after: day })) },
  { weight: 1, arbitrary: anyDay.map((day) => ({ before: day, after: null })) },
);

/** An error of a GET that is tried again. */
const retried = fc.constantFrom<Reply>(reply(503), failure("network"), failure("timeout"));
/** What can come in place of the longer list; undefined for that list itself. */
const insteadArb = fc.oneof(
  { weight: 5, arbitrary: fc.constant(undefined) },
  {
    weight: 1,
    arbitrary: fc.constantFrom<Reply>(
      reply(503),
      failure("timeout"),
      reply(401),
      reply(404),
      reply(429),
      reply(200, "<html>"),
      reply(200, "{}"),
    ),
  },
);

/** One sort key for each item: the order in which the server cuts. */
const ranksArb = fc.array(fc.nat(99), { minLength: 9, maxLength: 9 });

const worldArb = fc
  .record({
    limit: fc.integer({ min: 1, max: 6 }),
    places: fc.array(placeArb, { maxLength: 9 }),
    /** For the first list and for the longer period. */
    ranks: fc.tuple(ranksArb, ranksArb),
    /** Items with a status that cannot be read, by their number. */
    unreadable: fc.oneof(
      { weight: 3, arbitrary: fc.constant<number[]>([]) },
      { weight: 1, arbitrary: fc.array(fc.nat(8), { maxLength: 2 }) },
    ),
    ignoresDays: fc.oneof(
      { weight: 3, arbitrary: fc.constant(false) },
      { weight: 1, arbitrary: fc.constant(true) },
    ),
    /** The errors before the first list; `maxRetries` is at least their number, so that the list arrives. */
    faults: fc.array(retried, { maxLength: 2 }),
    sparedRetries: fc.nat(2),
    instead: insteadArb,
    firstErrors: fc.oneof(
      { weight: 5, arbitrary: fc.constant(undefined) },
      { weight: 1, arbitrary: fc.constant('["E"]') },
    ),
    longerErrors: fc.oneof(
      { weight: 5, arbitrary: fc.constant(undefined) },
      { weight: 1, arbitrary: fc.constant('"E"') },
    ),
    others: fc.option(fc.integer({ min: 0, max: 6 }), { nil: null }),
  })
  .map((world) => ({
    ...world,
    /** By A1, an answer for another account never has more than `limit` items. */
    others: world.others === null ? null : Math.min(world.others, world.limit),
    maxRetries: world.faults.length + world.sparedRetries,
  }));
type World = typeof worldArb extends fc.Arbitrary<infer T> ? T : never;

/** What the server of this world holds at the first list, or at the longer period. */
const heldAt = (world: World, when: "before" | "after"): FakeItem[] =>
  world.places.flatMap((place, i) => {
    const day = place[when];
    const over = world.unreadable.includes(i) ? { over: { bookingStatus: '"X"' } } : {};
    return day === null ? [] : [{ kroner: i + 1, day, ...over }];
  });

const isInWindow = ({ day }: FakeItem): boolean =>
  READER.window.from <= day && day <= READER.window.to;

const orderBy = (ranks: readonly number[]) => (items: readonly FakeItem[]) =>
  [...items].sort((a, b) => (ranks[a.kroner - 1] ?? 0) - (ranks[b.kroner - 1] ?? 0));

/** An item of an answer, as far as these tests look at it. */
type Given = { readonly date: number; readonly amount: number; readonly bookingStatus: string };

/** Fetches once in this world and parses the stored text. `first` has the items of the first list. */
async function runWorld(world: World) {
  const { limit, ignoresDays, ranks } = world;
  const firstAt = world.faults.length + 1;
  const atFirst = answersOf({
    limit,
    ignoresDays,
    holds: () => heldAt(world, "before"),
    order: orderBy(ranks[0]),
    instead: (n) => world.faults[n - 1],
    errors: () => world.firstErrors,
  });
  const atLonger = answersOf({
    limit,
    ignoresDays,
    holds: () => heldAt(world, "after"),
    order: orderBy(ranks[1]),
    instead: () => world.instead,
    errors: () => world.longerErrors,
  });
  let first: readonly Given[] = [];
  const h = readerHarness({
    options: { maxRetries: world.maxRetries },
    transactions: (query, n) => {
      if (n > firstAt) return atLonger(query, n);
      const answer = atFirst(query, n);
      if (n === firstAt && answer.ok)
        first = (JSON.parse(answer.response.body) as { transactions: Given[] }).transactions;
      return answer;
    },
  });
  const result = await fetchAndParse(h, { othersMost: world.others });
  return { h, firstAt, first, ...result };
}

const RUNS = { numRuns: 1_000 };

describe("CL10 the invariants of cut lists", () => {
  it("a list that counts as complete has every item of the window that the server held when it gave that list", async () => {
    const seen = { byLonger: 0, byOthers: 0, empty: 0, daysIgnored: 0, changed: 0 };
    const cuts = { cut: 0, cutAndDaysIgnored: 0, cutAndChanged: 0, cutWithOthers: 0 };
    await fc.assert(
      fc.asyncProperty(worldArb, async (world) => {
        const { incomplete, kroner, longer } = await runWorld(world);
        const before = heldAt(world, "before");
        const isChanged = world.places.some((place) => place.before !== place.after);
        if (incomplete.length === 0) {
          const wanted = before.filter(isInWindow).map((i) => i.kroner);
          expect(wanted.filter((n) => !kroner.includes(n))).toEqual([]);
          seen[kroner.length === 0 ? "empty" : longer === null ? "byOthers" : "byLonger"] += 1;
          if (world.ignoresDays) seen.daysIgnored += 1;
          if (isChanged) seen.changed += 1;
        }
        // The worlds in which the server left something out: none of these lists may be complete.
        const asked = world.ignoresDays ? before : before.filter(isInWindow);
        if (asked.length > world.limit) {
          expect(incomplete).not.toEqual([]);
          cuts.cut += 1;
          if (world.ignoresDays) cuts.cutAndDaysIgnored += 1;
          if (isChanged) cuts.cutAndChanged += 1;
          if (world.others !== null) cuts.cutWithOthers += 1;
        }
      }),
      RUNS,
    );
    expectSeen(seen);
    expectSeen(cuts);
  });

  it("an answer with errors, or a list that is not whole, never has an empty incomplete", async () => {
    const seen = { errors: 0, notWhole: 0, whole: 0 };
    await fc.assert(
      fc.asyncProperty(worldArb, async (world) => {
        const { incomplete, batch, first, longer } = await runWorld(world);
        // Every item is at noon in UTC, so these are its days in Norway too.
        const days = first.map(({ date }) => Math.floor(date / (24 * 60 * 60 * 1000)));
        const isClose = days.length > 0 && Math.max(...days) - Math.min(...days) <= 2;
        const isWhole =
          days.length < Math.max(1, longer ?? 0) || (isClose && days.length < (world.others ?? 0));
        const hasErrors = world.firstErrors !== undefined;
        expect(incomplete.includes("errors")).toBe(hasErrors);
        expect(incomplete.includes("not-shown")).toBe(!hasErrors && !isWhole);
        if (incomplete.length > 0) expect(batch.pendingComplete).toBe(false);
        seen[hasErrors ? "errors" : isWhole ? "whole" : "notWhole"] += 1;
      }),
      RUNS,
    );
    expectSeen(seen);
  });

  it("one call sends at most one extra request, and at most the higher of maxRetries + 1 and 2 for transactions", async () => {
    const seen = { extra: 0, none: 0, withoutRetries: 0, extraAfterFault: 0, stopped: 0 };
    await fc.assert(
      fc.asyncProperty(worldArb, async (world) => {
        const { h, firstAt, requests } = await runWorld(world);
        const sent = h.sentTo("transactions");
        expect(requests.sent).toBe(sent.length);
        expect(sent.length).toBeLessThanOrEqual(Math.max(world.maxRetries + 1, 2));
        const extra = sent.filter(({ url }) => url !== sent[0]?.url);
        expect(extra.length).toBeLessThanOrEqual(1);
        expect(sent.length).toBe(firstAt + extra.length);
        seen[extra.length === 1 ? "extra" : "none"] += 1;
        if (extra.length === 1 && world.maxRetries === 0) seen.withoutRetries += 1;
        if (extra.length === 1 && firstAt > 1) seen.extraAfterFault += 1;
        if (requests.stoppedBy !== null) seen.stopped += 1;
      }),
      RUNS,
    );
    expectSeen(seen);
  });

  it("the batch has exactly the readable items of the first list, whatever the longer period gave", async () => {
    const seen = { items: 0, skipped: 0, moreInLonger: 0, longerFailed: 0 };
    await fc.assert(
      fc.asyncProperty(worldArb, async (world) => {
        const { first, kroner, skipped, longer, requests } = await runWorld(world);
        const readable = first.filter(({ bookingStatus }) => bookingStatus !== "X");
        expect(kroner).toEqual(readable.map(({ amount }) => -amount));
        expect(skipped).toHaveLength(first.length - readable.length);
        if (readable.length > 0) seen.items += 1;
        if (skipped.length > 0) seen.skipped += 1;
        if ((longer ?? 0) > first.length) seen.moreInLonger += 1;
        if (requests.stoppedBy !== null) seen.longerFailed += 1;
      }),
      RUNS,
    );
    expectSeen(seen);
  });
});
