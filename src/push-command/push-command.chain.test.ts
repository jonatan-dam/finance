// T101 the chain: import, balance check and push one after the other on one config and one store file (criteria CH1 to
// CH8 of the task; the rules are those of src/import-command/SPEC.md, src/check-command/SPEC.md with
// src/reconcile/SPEC.md, and src/push-command/SPEC.md). Each command is called through its function and opens and closes
// the store itself. The bank and the Actual server are fakes, the clock is fixed, and all data is synthetic
// (fixtures/push-command/chain.json). A round is import, check and push without arguments, at 06:05 of day 0, 1 or 2.
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { isWriteOrSync } from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCOUNTS,
  ALL_MARKS,
  AMOUNT_MARKS,
  bookedAs,
  bookedUpTo,
  CHAIN,
  type Chain,
  chainOf,
  check,
  codesOf,
  dateOf,
  entriesOf,
  failsOnce,
  importOn,
  itemOf,
  leavesOut,
  push,
  type PushRan,
  round,
  rowsOf,
  storedFor,
  TEXT_MARKS,
  valuesOf,
  withoutActualId,
  withReconcile,
} from "../../tests/helpers/chain.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { NO_CARD_INTEREST, SHOW, SHOW_TRANSFERS } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { skipped } from "../../tests/helpers/import-command.js";

afterEach(removeTempDirs);

/** Up to four rounds of three commands: longer than the limit of a small test on a busy machine. */
const LIMIT_MS = 30_000;

const compared = (id: string, kind: string, balances: number, newer = 0, gaps = 0): string =>
  `${id}: ${kind}, compared ${String(balances)}, newer not compared ${String(newer)}, gaps ${String(gaps)}`;
const TOO_FEW = "unknown, too-few-balances";
const NO_TRANSFERS = "transfers: not-configured";

/** The calls of a push that change the budget or send it to the server, by method. */
const writesOf = ({ calls }: PushRan): string[] =>
  calls.map(({ method }) => method).filter(isWriteOrSync);
/** The record ids that a push created an entry for. */
const createdBy = ({ calls }: PushRan): string[] =>
  calls.flatMap((c) => (c.method === "create" ? c.creates.map((x) => x.importedId) : []));

/** Each booked item that the bank delivered up to `day` has exactly one entry, in its own Actual account. */
function expectBookedEntries(chain: Chain, day: 0 | 1 | 2): void {
  for (const id of ACCOUNTS) {
    const delivered = bookedUpTo(id, day).map(bookedAs) as Parameters<typeof valuesOf>[0];
    expect(delivered.length).toBeGreaterThan(0);
    expect(valuesOf(entriesOf(chain, id)), id).toEqual(valuesOf(delivered));
  }
}

describe("CH1 everything agrees", () => {
  it(
    "two days: every command gives 0, both accounts are equal, and each booked transaction has one entry of its amount in its own Actual account",
    async () => {
      const chain = await chainOf();
      const first = await round(chain, 0);
      expect(codesOf(first)).toEqual([0, 0, 0]);
      expect(first.checked.out).toEqual([
        `acc-003: ${TOO_FEW}`,
        `acc-004: ${TOO_FEW}`,
        NO_TRANSFERS,
        NO_CARD_INTEREST,
      ]);

      const second = await round(chain, 1);
      expect(codesOf(second)).toEqual([0, 0, 0]);
      expect(second.checked.out).toEqual([
        compared("acc-003", "equal", 2),
        compared("acc-004", "equal", 2),
        NO_TRANSFERS,
        NO_CARD_INTEREST,
      ]);
      expectBookedEntries(chain, 1);
      for (const id of ACCOUNTS)
        for (const { amount } of entriesOf(chain, id))
          expect(amount).toSatisfy(Number.isSafeInteger);
    },
    LIMIT_MS,
  );
});

describe("CH2 pending, then booked", () => {
  it(
    "one entry after each round, with the same record id; the second push updates it and creates no second one",
    async () => {
      const chain = await chainOf();
      const cafe = itemOf("cafe, booked");
      const cafeEntries = () =>
        entriesOf(chain, "acc-003").filter(({ amount }) => amount === cafe.ore);

      await round(chain, 0);
      const [pending, ...others] = cafeEntries();
      expect(others).toEqual([]);
      expect(pending).toMatchObject({ date: cafe.item.transaction_date, cleared: false });
      const recordId = pending?.importedId ?? "";
      expect((await storedFor(chain, "acc-003")).records).toContainEqual(
        expect.objectContaining({ id: recordId, status: "pending" }),
      );

      const { pushed } = await round(chain, 1);
      expect(cafeEntries()).toEqual([{ ...pending, date: cafe.item.booking_date, cleared: true }]);
      expect((await storedFor(chain, "acc-003")).records).toContainEqual(
        expect.objectContaining({ id: recordId, status: "booked" }),
      );
      expect(createdBy(pushed)).not.toEqual([]);
      expect(createdBy(pushed)).not.toContain(recordId);
    },
    LIMIT_MS,
  );
});

describe("CH3 repeated round", () => {
  it(
    "at the same time: no request, no write in Actual, the same stored data and entries, and the same lines of the check",
    async () => {
      const chain = await chainOf();
      await round(chain, 0);
      const before = await round(chain, 1);
      const stored = await Promise.all(ACCOUNTS.map((id) => storedFor(chain, id)));
      for (const { records, pushed } of stored) {
        expect(records.length).toBeGreaterThan(0);
        expect(pushed.length).toBeGreaterThan(0);
      }
      expect(stored[0]?.events.length).toBeGreaterThan(0);
      const entries = chain.fake.snapshot();

      const again = await round(chain, 1);
      expect(codesOf(again)).toEqual([0, 0, 0]);
      expect(again.imported.requests).toEqual([]);
      expect(again.imported.out).toEqual(ACCOUNTS.map((id) => skipped(id, "not-due")));
      expect(again.checked.out).toEqual(before.checked.out);
      expect(writesOf(before.pushed)).toContain("sync");
      expect(writesOf(again.pushed)).toEqual([]);
      expect(await Promise.all(ACCOUNTS.map((id) => storedFor(chain, id)))).toEqual(stored);
      expect(chain.fake.snapshot()).toEqual(entries);
    },
    LIMIT_MS,
  );
});

describe("CH4 a transaction that the bank leaves out", () => {
  it(
    "the third balance confirms the gap: mismatch for that account only and 2, the exact missing amount on a terminal, and the push gives 2 too, but 0 in the round before",
    async () => {
      const chain = await chainOf();
      const id = CHAIN.left_out.account;
      expect(codesOf(await round(chain, 0, leavesOut))).toEqual([0, 0, 0]);
      const second = await round(chain, 1, leavesOut);
      expect(codesOf(second)).toEqual([0, 0, 0]);
      expect(second.checked.out).toEqual([
        compared(id, "unconfirmed", 2, 0, 1),
        compared("acc-004", "equal", 2),
        NO_TRANSFERS,
        NO_CARD_INTEREST,
      ]);

      const third = await round(chain, 2, leavesOut);
      expect(codesOf(third)).toEqual([0, 2, 2]);
      expect(third.checked.out).toEqual([
        compared(id, "mismatch", 3, 0, 1),
        compared("acc-004", "equal", 3),
        NO_TRANSFERS,
        NO_CARD_INTEREST,
      ]);
      expectBookedEntries(chain, 2);

      const shown = await check(chain, SHOW);
      const [d0, d1, d2] = [dateOf(0), dateOf(1), dateOf(2)];
      const missing = `difference ${CHAIN.left_out.amount} kr`;
      expect(shown.code).toBe(2);
      expect(shown.out).toEqual([
        `${compared(id, "mismatch", 3, 0, 1)}, from ${d0} to ${d2}, ${missing}`,
        `${id}: gap from ${d0} to ${d1}, ${missing}, confirmed`,
        `${compared("acc-004", "equal", 3)}, from ${d0} to ${d2}, difference 0.00 kr`,
        NO_TRANSFERS,
        NO_CARD_INTEREST,
      ]);
    },
    LIMIT_MS,
  );
});

describe("CH5 a failed fetch", () => {
  it(
    "the import gives 2; the push leaves the entries of that account as they are and pushes the new records of the other",
    async () => {
      const chain = await chainOf();
      await round(chain, 0);
      const before = entriesOf(chain, "acc-003");
      // One of them is pending: a fetch that failed does not tell that it is gone.
      expect(before.map(({ cleared }) => cleared).sort()).toEqual([false, true]);

      const { imported, checked, pushed } = await round(chain, 1, failsOnce);
      expect(imported.code).toBe(2);
      expect(imported.out[0]).toMatch(/^acc-003: fetched, transactions server-error, balance ok; /);
      expect(checked.out).toEqual([
        // The balance of a day whose transactions are not imported is not compared yet.
        `acc-003: ${TOO_FEW}`,
        compared("acc-004", "equal", 2),
        NO_TRANSFERS,
        NO_CARD_INTEREST,
      ]);
      expect(pushed.code).toBe(0);
      expect(entriesOf(chain, "acc-003")).toEqual(before);
      const delivered = bookedUpTo("acc-004", 1).map(bookedAs) as Parameters<typeof valuesOf>[0];
      expect(createdBy(pushed)).toHaveLength(delivered.length - bookedUpTo("acc-004", 0).length);
      expect(valuesOf(entriesOf(chain, "acc-004"))).toEqual(valuesOf(delivered));
    },
    LIMIT_MS,
  );

  it(
    "after a third round without failures the entries are the same as when no fetch had failed",
    async () => {
      const [failed, usual] = [await chainOf(), await chainOf()];
      await round(failed, 0);
      await round(failed, 1, failsOnce);
      const last = await round(failed, 2);
      expect(codesOf(last)).toEqual([0, 0, 0]);
      expect(last.checked.out).toEqual([
        compared("acc-003", "equal", 3),
        compared("acc-004", "equal", 3),
        NO_TRANSFERS,
        NO_CARD_INTEREST,
      ]);
      for (const day of [0, 1, 2] as const) await round(usual, day);

      expectBookedEntries(failed, 2);
      for (const id of ACCOUNTS)
        expect(withoutActualId(entriesOf(failed, id)), id).toEqual(
          withoutActualId(entriesOf(usual, id)),
        );
    },
    LIMIT_MS,
  );
});

describe("CH6 transfer", () => {
  it(
    "the check finds the pair that the import stored, and the push creates both entries, each in its own Actual account",
    async () => {
      const chain = await chainOf(withReconcile);
      const first = await round(chain, 0);
      expect(first.checked.out.slice(-2)).toEqual([
        "transfers: matched, pairs 0, ambiguous groups 0",
        NO_CARD_INTEREST,
      ]);

      const second = await round(chain, 1);
      expect(codesOf(second)).toEqual([0, 0, 0]);
      expect(second.checked.out.slice(-2)).toEqual([
        "transfers: matched, pairs 1, ambiguous groups 0",
        NO_CARD_INTEREST,
      ]);
      const [out, into] = [itemOf("transfer out"), itemOf("transfer in")];
      const sides = (id: "acc-003" | "acc-004") =>
        entriesOf(chain, id).filter(({ amount }) => Math.abs(amount) === into.ore);
      expect(sides("acc-003")).toEqual([expect.objectContaining(bookedAs(out))]);
      expect(sides("acc-004")).toEqual([expect.objectContaining(bookedAs(into))]);
      const created = createdBy(second.pushed);
      for (const { importedId } of [...sides("acc-003"), ...sides("acc-004")])
        expect(created).toContain(importedId);
    },
    LIMIT_MS,
  );
});

describe("CH7 who writes what", () => {
  it(
    "the import changes no saved list, the check no row, a preview nothing at all, and a push only the saved lists",
    async () => {
      const chain = await chainOf();
      await round(chain, 0);
      const start = rowsOf(chain);
      expect(start.lists).toHaveLength(ACCOUNTS.length);

      await importOn(chain, 1);
      const imported = rowsOf(chain);
      expect(imported.lists).toEqual(start.lists);
      expect(imported.others).not.toEqual(start.others);

      await check(chain);
      await check(chain, SHOW, SHOW_TRANSFERS);
      expect(rowsOf(chain)).toEqual(imported);

      const entries = chain.fake.snapshot();
      const preview = await push(chain, "--preview");
      expect(preview.code).toBe(0);
      expect(preview.out).toContain("acc-003: planned, create 2, update 1, delete 0, kept 0");
      expect(writesOf(preview)).toEqual([]);
      expect(rowsOf(chain)).toEqual(imported);
      expect(chain.fake.snapshot()).toEqual(entries);

      expect((await push(chain)).code).toBe(0);
      const pushed = rowsOf(chain);
      expect(pushed.others).toEqual(imported.others);
      expect(pushed.lists).toHaveLength(ACCOUNTS.length);
      expect(pushed.lists).not.toEqual(imported.lists);
      expect(chain.fake.snapshot()).not.toEqual(entries);
    },
    LIMIT_MS,
  );
});

describe("CH8 nothing private in the output", () => {
  it(
    "no line of the three commands holds a marker, whatever happened; the fixture is synthetic and the directories are removed",
    async () => {
      const chain = await chainOf(withReconcile);
      const { imported } = await round(chain, 0, leavesOut);
      await push(chain, "--preview");
      await round(chain, 1, (...asked) => failsOnce(...asked) ?? leavesOut(...asked));
      const { checked } = await round(chain, 2, leavesOut);
      await round(chain, 2, leavesOut);

      // The markers are really in the chain: in the requests and the client's options, in the store, on the server, and
      // in what the option shows.
      expect(imported.requests[0]?.url).toContain(TEXT_MARKS.bankAccounts[0]);
      expect(chain.created.at(-1)).toMatchObject({
        budgetId: CHAIN.secrets.budget,
        apiKey: CHAIN.secrets.api_key,
        serverUrl: expect.stringContaining(CHAIN.secrets.server) as string,
      });
      const stored = await storedFor(chain, "acc-003");
      expect(JSON.stringify(stored.records)).toContain(TEXT_MARKS.descriptions[0]);
      expect(JSON.stringify(stored.records)).toContain(TEXT_MARKS.transactions[0]);
      expect(JSON.stringify(chain.fake.snapshot())).toContain(TEXT_MARKS.actualAccounts[0]);
      const shown = (await check(chain, SHOW)).out.join("\n");
      expect(AMOUNT_MARKS.some((mark) => shown.includes(mark))).toBe(true);

      // Every kind of line was printed: a failed fetch, a mismatch, a pair, a preview and a push.
      const { lines } = chain;
      expect(lines.import.join("\n")).toContain("transactions server-error");
      expect(checked.out[0]).toContain("acc-003: mismatch");
      expect(lines.check).toContain("transfers: matched, pairs 1, ambiguous groups 0");
      expect(lines.push.join("\n")).toMatch(/: planned, [^]*: done, /);
      for (const line of [...lines.import, ...lines.check, ...lines.push])
        for (const mark of ALL_MARKS) expect(line).not.toContain(mark);

      expect(CHAIN._synthetic).toBe(true);
      const { dataDir } = chain.world.setup;
      expect(existsSync(dataDir)).toBe(true);
      removeTempDirs();
      expect(existsSync(dataDir)).toBe(false);
    },
    LIMIT_MS,
  );
});
