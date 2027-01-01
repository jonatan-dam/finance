// T204 ingest: the last two invariants of src/ingest/SPEC.md § Invariants of other accounts (acceptance criterion OM10):
// the route with the real reader and the real parser, on a fake bank with a limit, several accounts, and items that
// arrive or disappear between the requests. The first three are in sb1-route.properties.test.ts. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC_2 } from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply, type Reply } from "../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { answersOf, type FakeItem, numbersOf } from "../../tests/helpers/sb1-cut-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectSeen } from "../../tests/helpers/sb1-parse.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { accountsBody, readerHarness } from "../../tests/helpers/sb1-reader.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC_3, SB1, sb1Input, THREE_LINKS } from "../../tests/helpers/sb1-route.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, okOf } from "../../tests/helpers/scenarios.js";
import { createSb1Route } from "./index.js";

installGuards();

// ---- The fake bank ----

const ACCOUNTS = [ACC, ACC_2, ACC_3] as const;
const MAX_ITEMS = 6;
/** Each of the at most four calls sends two requests for transactions, and one more when the bank fails once. */
const LAST_REQUEST = 9;

/** An item of an account, and the requests for transactions, counted over all accounts, at which the bank holds it. */
type Living = FakeItem & { readonly first: number; readonly last: number; readonly rank: number };

/** Days of the window 2026-02-28 to 2026-03-10, more often close ones, and some that only the longer period has. */
const dayArb = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom("2026-03-07", "2026-03-08", "2026-03-09") },
  { weight: 2, arbitrary: fc.constantFrom("2026-02-28", "2026-03-01", "2026-03-04", "2026-03-10") },
  { weight: 1, arbitrary: fc.constantFrom("2025-02-27", "2025-09-15", "2026-02-27", "2026-03-11") },
);
const livingArb = fc.record({
  day: dayArb,
  first: fc.oneof(
    { weight: 4, arbitrary: fc.constant(1) },
    { weight: 1, arbitrary: fc.integer({ min: 2, max: LAST_REQUEST }) },
  ),
  last: fc.oneof(
    { weight: 4, arbitrary: fc.constant(LAST_REQUEST) },
    { weight: 1, arbitrary: fc.integer({ min: 1, max: LAST_REQUEST }) },
  ),
  /** The order in which the bank cuts. */
  rank: fc.nat(99),
});
/** The items of one account; each has its own amount, so that it can be found again. */
const itemsArb: fc.Arbitrary<readonly Living[]> = fc
  .array(livingArb, { maxLength: MAX_ITEMS })
  .map((items) => items.map((i, n) => ({ ...i, kroner: n + 1 })));

const worldArb = fc.record({
  items: fc.tuple(itemsArb, itemsArb, itemsArb),
  /** Any order, also one in which an account comes again or not at all. */
  order: fc.oneof(
    { weight: 3, arbitrary: fc.shuffledSubarray([...ACCOUNTS], { minLength: 3 }) },
    {
      weight: 1,
      arbitrary: fc.array(fc.constantFrom(...ACCOUNTS), { minLength: 1, maxLength: 4 }),
    },
  ),
  /** One request for transactions that the bank does not answer with a list. */
  fault: fc.option(
    fc.record({
      n: fc.integer({ min: 1, max: LAST_REQUEST - 1 }),
      answer: fc.constantFrom<Reply>(
        reply(401),
        reply(429),
        reply(503),
        reply(200, '{"errors":["E"]}'),
      ),
    }),
    { nil: null, freq: 4 },
  ),
});
type World = typeof worldArb extends fc.Arbitrary<infer T> ? T : never;
type Limits = Readonly<Record<string, number>>;

const limitArb = fc.integer({ min: 1, max: MAX_ITEMS });

const keyOf = (accountId: string): string =>
  THREE_LINKS.find((link) => link.accountId === accountId)?.accountKey ?? "";
const isInWindow = ({ day }: FakeItem): boolean => SB1.window.from <= day && day <= SB1.window.to;
const entryOf = (key: string): string =>
  `{"key":${JSON.stringify(key)},"owner":{"name":"HOLDER-SYNTH"},"name":"Example Account","currencyCode":"NOK","balance":1.00,"availableBalance":1.00}`;

/** What one account of the order gave, when its list arrived. */
type Fetched = {
  readonly isComplete: boolean;
  readonly longer: number | null;
  readonly others: number | null;
  /** The items of the window that the bank held when it gave the list. */
  readonly held: readonly Living[];
  /** Those of them that the batch does not have. */
  readonly lacking: readonly Living[];
  readonly days: readonly string[];
  readonly isCut: boolean;
};

/** Asks for the accounts in order, on one route; `limits` has the most items in one answer, by account key. */
async function fetchWorld(world: World, limits: Limits): Promise<readonly Fetched[]> {
  /** What the bank held in the window of the account at its last first list. */
  let held: readonly Living[] = [];
  const itemsOf = (key: string): readonly Living[] =>
    world.items[THREE_LINKS.findIndex((link) => link.accountKey === key)] ?? [];
  const bank = readerHarness({
    accounts: [reply(200, accountsBody(...THREE_LINKS.map((l) => entryOf(l.accountKey))))],
    transactions: (query, n) => {
      const key = query.get("account") ?? "";
      const now = itemsOf(key)
        .filter((i) => i.first <= n && n <= i.last)
        .sort((a, b) => a.rank - b.rank);
      if (query.get("from") === SB1.window.from) held = now.filter(isInWindow);
      if (world.fault?.n === n) return world.fault.answer;
      return answersOf({ limit: limits[key] ?? 0, holds: () => now })(query, n);
    },
  });
  const route = okOf(
    createSb1Route({ ...sb1Input({ input: { links: THREE_LINKS } }).input, reader: bank.reader }),
  );
  const fetched: Fetched[] = [];
  for (const accountId of world.order) {
    const { transactions } = await route.fetchAccount(accountId, SB1.window);
    if (!transactions.ok) continue;
    const parsed = route.parseTransactions(accountId, transactions.value, "raw:acc:1");
    if (!parsed.ok) continue; // the answer with errors has no list
    const { batch, incomplete } = parsed.value;
    const given = batch.transactions.map(({ amount }) => 0 - amount / 100);
    fetched.push({
      isComplete: incomplete === undefined,
      ...numbersOf(transactions.value.pages[0] ?? ""),
      held,
      lacking: held.filter(({ kroner }) => !given.includes(kroner)),
      days: held.filter(({ kroner }) => given.includes(kroner)).map(({ day }) => day),
      isCut: held.length > (limits[keyOf(accountId)] ?? 0),
    });
  }
  return fetched;
}

/** Whether these days are three in a row at most; they all lie in the window, in which no clock changes. */
function isClose(days: readonly string[]): boolean {
  const numbers = days.map((day) => Date.parse(day) / (24 * 60 * 60 * 1000));
  return days.length > 0 && Math.max(...numbers) - Math.min(...numbers) <= 2;
}

const hasShorterLife = (world: World): boolean =>
  world.items.flat().some((i) => i.first > 1 || i.last < LAST_REQUEST);

const RUNS = { numRuns: 1_000 };
const LIMIT_MS = 60_000;

describe("OM10 the numbers of other accounts, with the real reader and parser on a fake bank", () => {
  it(
    "one limit for all accounts: a list that counts as complete has every item of its window that the bank held when it gave that list",
    async () => {
      const seen = { empty: 0, byLonger: 0, byOthers: 0, changed: 0, cut: 0, cutWithOthers: 0 };
      await fc.assert(
        fc.asyncProperty(worldArb, limitArb, async (world, limit) => {
          const limits = Object.fromEntries(THREE_LINKS.map((l) => [l.accountKey, limit]));
          for (const f of await fetchWorld(world, limits)) {
            if (f.isComplete) {
              expect(f.lacking).toEqual([]);
              seen[f.held.length === 0 ? "empty" : f.longer === null ? "byOthers" : "byLonger"] +=
                1;
              if (hasShorterLife(world)) seen.changed += 1;
            }
            if (f.isCut) {
              expect(f.isComplete).toBe(false);
              seen.cut += 1;
              if (f.others !== null) seen.cutWithOthers += 1;
            }
          }
        }),
        RUNS,
      );
      expectSeen(seen);
    },
    LIMIT_MS,
  );

  it(
    "a limit of its own for each account: a list that counts as complete and lacks such an item is close",
    async () => {
      const seen = { completeAndLacking: 0, notCloseAndCut: 0, otherIsLonger: 0 };
      await fc.assert(
        fc.asyncProperty(worldArb, fc.tuple(limitArb, limitArb, limitArb), async (world, each) => {
          const limits = Object.fromEntries(
            THREE_LINKS.map((l, i) => [l.accountKey, each[i] ?? 0]),
          );
          for (const f of await fetchWorld(world, limits)) {
            if (f.isComplete && f.lacking.length > 0) {
              expect(isClose(f.days)).toBe(true);
              seen.completeAndLacking += 1;
            }
            if (f.isCut && !isClose(f.days)) {
              expect(f.isComplete).toBe(false);
              seen.notCloseAndCut += 1;
              // Judged by `others` alone, this one would count as complete.
              if ((f.others ?? 0) > f.days.length) seen.otherIsLonger += 1;
            }
          }
        }),
        RUNS,
      );
      expectSeen(seen);
    },
    LIMIT_MS,
  );
});
