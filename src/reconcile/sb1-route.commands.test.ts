// T189 reconcile, SB1 route: the import command and then the check command on one store (src/reconcile/SPEC.md
// § Acceptance criteria on the SB1 route; criteria BV5 to BV8). Each command is called through its function and opens and
// closes the store itself. A day is a day with one import. The bank is a fake, the clock is fixed, and all data is
// synthetic. Every change of the balance is explained by an item, unless a test says otherwise.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { done, importLine } from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { AVAILABLE, ownProfile } from "../../tests/helpers/reconcile-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCOUNT,
  type Answer,
  CHAIN_LIMIT_MS,
  chainWith,
  checkLine,
  importOn,
  type Item,
  recordsOf,
  setProfile,
} from "../../tests/helpers/sb1-balance-chain.js";

afterEach(removeTempDirs);

const compared = (kind: string, balances: number, newer = 0, gaps = 0): string =>
  `${ACCOUNT}: ${kind}, compared ${String(balances)}, newer not compared ${String(newer)}, gaps ${String(gaps)}`;
const NOT_CONFIGURED = `${ACCOUNT}: unknown, not-configured`;
const TOO_FEW = `${ACCOUNT}: unknown, too-few-balances`;

const DAY_1 = "2026-03-10";
const DAY_2 = "2026-03-11";
const DAY_3 = "2026-03-12";
const DAY_4 = "2026-03-13";

const COFFEE: Item = { name: "COFFEE", day: "2026-03-09", ore: -4_500 };
const SHOP: Item = { name: "SHOP", day: "2026-03-10", ore: -12_000 };
const REFUND: Item = { name: "REFUND", day: "2026-03-11", ore: 30_000 };
const TICKET: Item = { name: "TICKET", day: "2026-03-11", ore: -8_050 };
const BOOK: Item = { name: "BOOK", day: "2026-03-12", ore: -6_000 };

/** The balance before the first of these items; COFFEE is in the balance and in the answer of the first day. */
const OPENING = 124_500;
const balanceWith = (...items: readonly Item[]): number =>
  items.reduce((total, { ore }) => total + ore, OPENING);
/** An answer that lists these items as booked, with a balance that has the same items. */
const agreeing = (...items: readonly Item[]): Answer => ({
  booked: items,
  balance: balanceWith(...items),
});

const FIRST = agreeing(COFFEE);
const SECOND = agreeing(COFFEE, SHOP);
const THIRD = agreeing(COFFEE, SHOP, REFUND, TICKET);
const FOURTH = agreeing(COFFEE, SHOP, REFUND, TICKET, BOOK);

const idsOf = async (w: Parameters<typeof recordsOf>[0]): Promise<unknown[]> =>
  (await recordsOf(w)).map(({ id }) => id);

describe("BV5 the default profile, then a profile of its own", () => {
  it(
    "two days with profile null are not-configured, and equal with compared 2 with the own profile, without a new import",
    async () => {
      const w = await chainWith(null);
      expect(await importOn(w, DAY_1, FIRST)).toBe(done(ACCOUNT, 1));
      expect(await importOn(w, DAY_2, SECOND)).toBe(done(ACCOUNT, 1));
      expect(await checkLine(w)).toBe(NOT_CONFIGURED);

      setProfile(w, ownProfile());
      expect(await checkLine(w)).toBe(compared("equal", 2));
    },
    CHAIN_LIMIT_MS,
  );

  it(
    "the import of a third day with the own profile adds only the new items, the stored ids stay the same, and the line has compared 3",
    async () => {
      const w = await chainWith(null);
      await importOn(w, DAY_1, FIRST);
      await importOn(w, DAY_2, SECOND);
      const before = await idsOf(w);
      expect(before).toHaveLength(2);

      setProfile(w, ownProfile());
      expect(await importOn(w, DAY_3, THIRD)).toBe(done(ACCOUNT, 2));
      const after = await idsOf(w);
      expect(after).toHaveLength(4);
      expect(after).toEqual(expect.arrayContaining(before));
      expect(await checkLine(w)).toBe(compared("equal", 3));
    },
    CHAIN_LIMIT_MS,
  );

  it(
    "with the own profile without balance_type it is not-configured",
    async () => {
      const w = await chainWith(null);
      await importOn(w, DAY_1, FIRST);
      await importOn(w, DAY_2, SECOND);
      setProfile(w, ownProfile({ balance_type: undefined }));
      expect(await checkLine(w)).toBe(NOT_CONFIGURED);
    },
    CHAIN_LIMIT_MS,
  );
});

describe("BV6 the other balance", () => {
  it.each([
    { title: "the same as balance", above: 0 },
    { title: "higher by a constant amount", above: 500_000 },
  ])(
    "after a change to availableBalance, $title: too-few-balances before and after the third day, and equal with compared 2 after the fourth",
    async ({ above }) => {
      const both = (answer: Answer): Answer => ({ ...answer, available: answer.balance + above });
      const w = await chainWith(ownProfile());
      await importOn(w, DAY_1, both(FIRST));
      await importOn(w, DAY_2, both(SECOND));
      expect(await checkLine(w)).toBe(compared("equal", 2));

      setProfile(w, ownProfile({ balance_type: AVAILABLE }));
      expect(await checkLine(w)).toBe(TOO_FEW);
      expect(await importOn(w, DAY_3, both(THIRD))).toBe(done(ACCOUNT, 2));
      expect(await checkLine(w)).toBe(TOO_FEW);
      expect(await importOn(w, DAY_4, both(FOURTH))).toBe(done(ACCOUNT, 1));
      expect(await checkLine(w)).toBe(compared("equal", 2));
    },
    CHAIN_LIMIT_MS,
  );
});

describe("BV7 an answer that was not complete", () => {
  it(
    "the third day has errors and lacks an item that the balance includes: that balance is not compared until the complete answer of the fourth day",
    async () => {
      const w = await chainWith(ownProfile());
      await importOn(w, DAY_1, FIRST);
      await importOn(w, DAY_2, SECOND);

      const incomplete: Answer = { ...THIRD, booked: [COFFEE, SHOP, REFUND], errors: true };
      expect(await importOn(w, DAY_3, incomplete)).toBe(
        `${ACCOUNT}: fetched, transactions ok, balance ok; import: ` +
          importLine(1).replace(", balance", " incomplete errors, balance"),
      );
      expect(await checkLine(w)).toBe(compared("equal", 2, 1));

      // TICKET, which the third answer lacked, and BOOK.
      expect(await importOn(w, DAY_4, FOURTH)).toBe(done(ACCOUNT, 2));
      expect(await checkLine(w)).toBe(compared("equal", 4));
    },
    CHAIN_LIMIT_MS,
  );
});

describe("BV8 pending, then booked with the same date", () => {
  /** SHOP is pending on the second day and booked on the third; REFUND comes on the third day in any case. */
  const run = async (balanceOnDay2: number) => {
    const w = await chainWith(ownProfile());
    await importOn(w, DAY_1, FIRST);
    await importOn(w, DAY_2, { booked: [COFFEE], pending: [SHOP], balance: balanceOnDay2 });
    const statuses = async () => (await recordsOf(w)).map(({ status }) => status).sort();
    expect(await statuses(), "the records after the second day").toEqual(["booked", "pending"]);
    const second = await checkLine(w);
    await importOn(w, DAY_3, agreeing(COFFEE, SHOP, REFUND));
    expect(await statuses(), "after the third day").toEqual(["booked", "booked", "booked"]);
    return [second, await checkLine(w)];
  };

  it(
    "when balance has the item from the third day on, the line is equal on both days",
    async () => {
      expect(await run(balanceWith(COFFEE))).toEqual([compared("equal", 2), compared("equal", 3)]);
    },
    CHAIN_LIMIT_MS,
  );

  it(
    "when balance has the item from the second day on, the line is unconfirmed with 1 gap, and then equal",
    async () => {
      expect(await run(balanceWith(COFFEE, SHOP))).toEqual([
        compared("unconfirmed", 2, 0, 1),
        compared("equal", 3),
      ]);
    },
    CHAIN_LIMIT_MS,
  );
});
