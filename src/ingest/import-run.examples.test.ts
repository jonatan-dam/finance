// T069 ingest: the import run on the examples X1 to X9 (src/ingest/SPEC.md § Synthetic examples › Schedule;
// the run's part of acceptance criterion F25). The bank has the aggregator's route over a fake adapter, and
// every test uses a real store in a temporary directory. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_2,
  attempted,
  bankOf,
  BOOKS,
  both,
  clockAt,
  crashAfterCommit,
  DAY,
  FETCHED,
  holds,
  inputOf,
  NEXT,
  outcomeOf,
  RESPONSE,
  runAt,
  signal,
  skipped,
  stateOf,
  type Window,
} from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ebBalances,
  ebPage,
  failed,
  INGEST,
  ITEMS,
  LINKS,
  NONE,
  PROFILE,
  SAVED,
} from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { summer, winter } from "../../tests/helpers/schedule.js";
// eslint-disable-next-line no-restricted-imports -- the public API of the adapter, which src/ingest may import
import type { AccountFetch } from "../adapters/enable-banking/index.js";
import type { ImportRepository } from "../store/index.js";
import { createEnableBankingRoute, runImport } from "./index.js";

installGuards();

type Reply = (window: Window) => AccountFetch | Promise<AccountFetch>;

const ok = (accountId: string, window: Window, page: string, amount: string): AccountFetch => ({
  accountId,
  transactions: { ok: true, value: { accountId, window, pages: [page] } },
  balances: { ok: true, value: { accountId, body: ebBalances(amount) } },
});
/** `acc-001` in X1: "COFFEE 1" and balance 120000. */
const coffee: Reply = (w) => ok(ACC, w, ebPage(ITEMS.coffee), "1200.00");
/** `acc-002` in every example: no items, balance 0. */
const nothing: Reply = (w) => ok(ACC_2, w, ebPage(), "0.00");
/** `acc-001` with "BOOKS 1" as well, as in X5. */
const withBooks: Reply = (w) => ok(ACC, w, ebPage(ITEMS.coffee, BOOKS), "1101.00");
/** `acc-001` when both parts fail in the same way. */
const failing =
  (error: { kind: "consent-expired" } | { kind: "rate-limited"; retryAfterSeconds: null }): Reply =>
  () => ({
    accountId: ACC,
    transactions: { ok: false, error },
    balances: { ok: false, error },
  });

/** The bank of the examples; `requests` holds `[account id, window]` of each request. */
function bank(first: Reply = coffee) {
  const requests: [string, Window][] = [];
  const route = createEnableBankingRoute({
    adapter: {
      fetchAccounts: async (links, window) => {
        const results: AccountFetch[] = [];
        for (const { accountId } of links) {
          requests.push([accountId, window]);
          results.push(await (accountId === ACC ? first : nothing)(window));
        }
        return results;
      },
    },
    profile: PROFILE,
    ingest: INGEST,
    links: LINKS,
  });
  return { banks: [bankOf(route, [ACC, ACC_2])], requests };
}

const of2 = { accountId: ACC_2 };

/** The store after X1. */
async function afterX1(): Promise<ImportRepository> {
  const { imports } = (await freshStore()).store;
  await runAt(imports, winter(DAY, "06:05"), bank().banks);
  expect((await stateOf(imports)).importedTo).toBe(DAY);
  return imports;
}

/** The store after the crash of X5: X1, then a run that ends after the raw commit of 16:00. */
async function afterCrash(): Promise<ImportRepository> {
  const imports = await afterX1();
  await crashAfterCommit(imports, RESPONSE, winter(DAY, "16:00"), bank(withBooks).banks);
  return imports;
}

const amounts = (records: readonly unknown[]) =>
  records.map((r) => (r as { readonly amount: number }).amount);
const balance = (day: string, amount: number, number: number) => ({
  day,
  document: {
    accountId: ACC,
    amount,
    balanceType: "ITAV",
    referenceDate: null,
    rawRef: `raw:acc-001:${String(number)}`,
  },
});

describe("F25 runImport gives the results of examples X1 to X9", () => {
  it("X1 first fetch: both accounts are fetched from 2025-12-10 and imported", async () => {
    const { imports } = (await freshStore()).store;
    const { banks, requests } = bank();
    expect(await runAt(imports, winter(DAY, "06:05"), banks)).toStrictEqual([
      outcomeOf(FETCHED, { imported: both(1) }),
      outcomeOf(FETCHED, { ...of2, imported: both(0) }),
    ]);
    const window = { from: "2025-12-10", to: DAY };
    expect(requests).toStrictEqual([
      [ACC, window],
      [ACC_2, window],
    ]);
    expect((await stateOf(imports)).importedTo).toBe(DAY);
    expect((await stateOf(imports, ACC_2)).importedTo).toBe(DAY);
    expect((await holds(imports)).balances).toStrictEqual([balance(DAY, 120000, 1)]);
  });

  it("X2 the same again at 06:20: both not-due, no request", async () => {
    const imports = await afterX1();
    const { banks, requests } = bank();
    expect(await runAt(imports, winter(DAY, "06:20"), banks)).toStrictEqual([
      skipped("not-due"),
      skipped("not-due", of2),
    ]);
    expect(requests).toEqual([]);
  });

  it("X3 rate limit: acc-001 is paused until 17:00, acc-002 is fetched", async () => {
    const imports = await afterX1();
    const { banks, requests } = bank(failing({ kind: "rate-limited", retryAfterSeconds: null }));
    expect(await runAt(imports, winter(DAY, "16:00"), banks)).toStrictEqual([
      outcomeOf(attempted("rate-limited", "rate-limited")),
      outcomeOf(FETCHED, { ...of2, imported: both(0) }),
    ]);
    expect((await stateOf(imports)).pausedUntil).toBe("2026-03-10T16:00:00.000Z"); // 17:00 in Oslo
    expect(await runAt(imports, winter(DAY, "16:15"), banks)).toStrictEqual([
      skipped("paused"),
      skipped("not-due", of2),
    ]);
    expect(requests).toHaveLength(2);
  });

  it("X4 consent expired: one request, and acc-002 is skipped", async () => {
    const imports = await afterX1();
    const { banks, requests } = bank(failing({ kind: "consent-expired" }));
    expect(await runAt(imports, winter(DAY, "16:00"), banks)).toStrictEqual([
      outcomeOf(attempted("consent-expired", "consent-expired")),
      skipped("consent-expired", of2),
    ]);
    expect(requests.map(([accountId]) => accountId)).toEqual([ACC]);
  });

  it("X5 crash after the raw commit: the next run imports the response without a request", async () => {
    const imports = await afterCrash();
    expect(amounts((await holds(imports)).records)).toEqual([-4500]);
    const { banks, requests } = bank(withBooks);
    expect(await runAt(imports, winter(DAY, "16:15"), banks)).toStrictEqual([
      skipped("not-due", { retried: both(1) }),
      outcomeOf(FETCHED, { ...of2, imported: both(0) }),
    ]);
    expect(requests.map(([accountId]) => accountId)).toEqual([ACC_2]);
    const after = await holds(imports);
    expect(amounts(after.records).sort()).toEqual([-4500, -9900].sort());
    expect(after.balances).toStrictEqual([balance(DAY, 110100, 2)]);
  });

  it("X6 parse error: the balance is saved, records and importedTo stay", async () => {
    const imports = await afterX1();
    const before = await holds(imports);
    const { banks } = bank((w) => ok(ACC, w, ebPage(ITEMS.coffeeInEuro), "900.00"));
    const [outcome] = await runAt(imports, winter(DAY, "16:00"), banks);
    expect(outcome).toStrictEqual(
      outcomeOf(FETCHED, {
        imported: { transactions: failed("unsupported-currency"), balance: SAVED },
      }),
    );
    const after = await holds(imports);
    expect(after.records).toStrictEqual(before.records);
    expect(after.state.importedTo).toBe(DAY);
    expect(after.state.pendingTransactions).toBe(2);
    expect(after.balances).toStrictEqual([balance(DAY, 90000, 2)]);
  });

  it("X7 late response: stored in its place, not imported, and the newer data stay", async () => {
    const imports = await afterX1();
    const asked = signal();
    const release = signal();
    const slow = bank(async (w) => {
      asked.resolve();
      await release.promise;
      return ok(ACC, w, ebPage(ITEMS.coffee, BOOKS), "1.00");
    });
    const clock = clockAt(winter(DAY, "16:00"));
    const first = runImport({ imports, now: clock.now }, inputOf(slow.banks));
    await Promise.race([asked.promise, first]);

    const second = await runAt(imports, winter(NEXT, "06:05"), bank().banks);
    expect(second.map((o) => o.fetch)).toStrictEqual([FETCHED, FETCHED]);
    const before = await holds(imports);

    clock.at = winter(NEXT, "06:06");
    release.resolve();
    const [outcome] = okOf(await first);
    expect(outcome).toStrictEqual(
      outcomeOf(FETCHED, { imported: { transactions: NONE, balance: NONE } }),
    );
    const after = await holds(imports);
    expect(after).toStrictEqual({
      ...before,
      state: {
        ...before.state,
        raws: [
          { number: 1, day: DAY },
          { number: 2, day: DAY },
          { number: 3, day: NEXT },
        ],
      },
    });
    expect([after.state.pendingTransactions, after.state.pendingBalance]).toEqual([null, null]);
    expect(await imports.raw(ACC, 2)).toMatchObject({
      ok: true,
      value: { day: DAY, balances: ebBalances("1.00") },
    });
  });

  it("X8 old leftover: imported first, then deleted, then fetched with one long window", async () => {
    const imports = await afterCrash();
    const { banks, requests } = bank((w) => ok(ACC, w, ebPage(), "500.00"));
    const [outcome] = await runAt(imports, summer("2026-04-20", "10:00"), banks);
    expect(outcome).toStrictEqual(outcomeOf(FETCHED, { retried: both(1), imported: both(0) }));
    expect(requests[0]).toStrictEqual([ACC, { from: "2026-02-28", to: "2026-04-20" }]);
    const after = await holds(imports);
    expect(after.state.raws).toStrictEqual([{ number: 3, day: "2026-04-20" }]);
    for (const number of [1, 2])
      expect(await imports.raw(ACC, number)).toStrictEqual({
        ok: false,
        error: { kind: "not-found" },
      });
    expect(after.balances).toStrictEqual([
      balance(DAY, 110100, 2),
      balance("2026-04-20", 50000, 3),
    ]);
  });

  it("X9 damaged record: balances are still saved, and the account is still fetched when due", async () => {
    const imports = await afterX1();
    const { revision, records } = okOf(await imports.records(ACC));
    const [record] = records;
    if (record === undefined) return expect.fail("X1 stored no record");
    const { state } = okOf(await imports.state(ACC));
    const document = { ...(record.document as object), note: "synthetic" };
    okOf(await imports.commit(ACC, revision, { state, updateRecords: [{ ...record, document }] }));

    const { banks, requests } = bank();
    const invalid = failed("stored-invalid");
    const [at16] = await runAt(imports, winter(DAY, "16:00"), banks);
    expect(at16).toStrictEqual(
      outcomeOf(FETCHED, { imported: { transactions: invalid, balance: SAVED } }),
    );
    const [at1615] = await runAt(imports, winter(DAY, "16:15"), banks);
    const retried = { transactions: invalid, balance: NONE };
    expect(at1615).toStrictEqual(skipped("not-due", { retried }));
    const [next] = await runAt(imports, winter(NEXT, "06:05"), banks);
    expect(next).toStrictEqual(
      outcomeOf(FETCHED, { retried, imported: { transactions: invalid, balance: SAVED } }),
    );
    expect(requests.filter(([accountId]) => accountId === ACC).at(-1)).toStrictEqual([
      ACC,
      { from: "2026-02-28", to: NEXT },
    ]);
    expect((await stateOf(imports)).pendingTransactions).toBe(3);
  });
});
