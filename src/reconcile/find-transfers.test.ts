// T092 reconcile: findTransfers reads the booked records of every configured account and matches them
// (src/reconcile/SPEC.md § Reading the stored records; acceptance criteria TM9 and TM10). A real store in a temporary
// directory, or a repository that notes its calls and refuses `commit`. Console is spied in every test (TM12). The
// failures are in find-transfers.failures.test.ts. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fakeImports, loaded, save, stateOf } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A,
  B,
  C,
  dataOf,
  groupOf,
  holding,
  into,
  matches,
  NONE,
  out,
  pair,
  storedTransfer,
  tr,
  TRANSFER_EXAMPLES,
  transferConfig,
  unbooked,
} from "../../tests/helpers/transfers.js";
import type { ImportDocument, ImportRepository } from "../store/index.js";
import type { TransferCheck, TransferMatches, TransferRecord } from "./index.js";
import { findTransfers, matchTransfers } from "./index.js";

installGuards();

const matched = (result: TransferMatches): TransferCheck => ({ kind: "matched", matches: result });

const a1 = out("a1", mar(2));
const b1 = into("b1", mar(4));

/** Saves these documents in a real store, each list for its account. */
async function saveAll(
  imports: ImportRepository,
  documents: Readonly<Record<string, readonly ImportDocument[]>>,
): Promise<void> {
  for (const [accountId, records] of Object.entries(documents))
    await save(imports, accountId, { ...holding(records), state: stateOf(mar(28)) });
}

describe("TM9 without the section `reconcile`", () => {
  it("the result is not-configured, and the store is not called", async () => {
    const { imports, calls } = fakeImports(dataOf([a1, b1]));
    const config = loaded();
    expect(config.accounts).toHaveLength(2);
    expect(await findTransfers(imports, config)).toStrictEqual({ kind: "not-configured" });
    expect(await findTransfers(imports, { ...config, accounts: [] })).toStrictEqual({
      kind: "not-configured",
    });
    expect(calls).toEqual([]);
  });
});

describe("TM9 what findTransfers reads", () => {
  it("the records of each configured account once, in config order, and nothing else", async () => {
    const { imports, calls } = fakeImports(dataOf([a1, b1]));
    expect(await findTransfers(imports, transferConfig(3, [C, A, B]))).toStrictEqual(
      matched(matches([pair(a1, b1)])),
    );
    expect(calls).toEqual([`records ${C}`, `records ${A}`, `records ${B}`]);
  });

  it("one account at a time", async () => {
    const { imports } = fakeImports(dataOf([a1, b1]));
    let [open, most] = [0, 0];
    const watched: ImportRepository = {
      ...imports,
      records: async (accountId) => {
        open += 1;
        most = Math.max(most, open);
        const result = await imports.records(accountId);
        open -= 1;
        return result;
      },
    };
    await findTransfers(watched, transferConfig(3));
    expect(most).toBe(1);
  });

  it("nothing without accounts: matched, with two empty lists", async () => {
    const { imports, calls } = fakeImports(dataOf([a1, b1]));
    expect(await findTransfers(imports, transferConfig(3, []))).toStrictEqual(matched(NONE));
    expect(calls).toEqual([]);
  });

  it("the stored data is the same before and after", async () => {
    const { path, store } = await freshStore();
    await saveAll(store.imports, { [A]: [storedTransfer(a1)], [B]: [storedTransfer(b1)] });
    const before = dumpStore(path);
    expect(before.length).toBeGreaterThan(0);
    expect(await findTransfers(store.imports, transferConfig(3))).toStrictEqual(
      matched(matches([pair(a1, b1)])),
    );
    expect(dumpStore(path)).toEqual(before);
  });
});

describe("TM9 the result is that of matchTransfers for the booked records of all accounts", () => {
  it.each(TRANSFER_EXAMPLES)("in a real store: $name", async ({ records, maxDays, expected }) => {
    const { store } = await freshStore();
    await saveAll(
      store.imports,
      Object.fromEntries(
        [A, B, C].map((id) => [
          id,
          records.filter(({ accountId }) => accountId === id).map((r) => storedTransfer(r)),
        ]),
      ),
    );
    const result = await findTransfers(store.imports, transferConfig(maxDays));
    expect(result).toStrictEqual(matched(expected));
    expect(result).toStrictEqual(matched(matchTransfers(records, maxDays)));
  });

  it("every record in a pair or group has exactly the four keys of TransferRecord", async () => {
    const group = [out("a2", mar(9), 700), into("b2", mar(9), 700), into("c2", mar(9), 700)];
    const { imports } = fakeImports(dataOf([a1, b1, ...group]));
    const result = await findTransfers(imports, transferConfig(3));
    if (result.kind !== "matched") throw new Error(`expected matched, got ${result.kind}`);
    const { pairs, ambiguous } = result.matches;
    const records = [...pairs.flatMap(({ from, to }) => [from, to]), ...ambiguous.flat()];
    expect(records).toHaveLength(5);
    for (const record of records)
      expect(Object.keys(record).sort()).toEqual(["accountId", "amount", "bookingDate", "id"]);
  });

  it("the days come from transfer_match_days: that many are paired, one more is not", async () => {
    for (const [days, last, next] of [
      [0, "2026-03-01", "2026-03-02"],
      [1, "2026-03-02", "2026-03-03"],
      [31, "2026-04-01", "2026-04-02"],
    ] as const) {
      const from = out("a1", "2026-03-01");
      const find = (to: TransferRecord) =>
        findTransfers(fakeImports(dataOf([from, to])).imports, transferConfig(days));
      const to = into("b1", last);
      expect(await find(to), last).toStrictEqual(matched(matches([pair(from, to)])));
      expect(await find(into("b1", next)), next).toStrictEqual(matched(NONE));
    }
  });

  it("the booking date counts, not the transaction date", async () => {
    const { imports } = fakeImports({
      [A]: holding([storedTransfer(a1, { transactionDate: "2026-01-01" })]),
      [B]: holding([storedTransfer(b1, { transactionDate: "2026-02-01" })]),
    });
    expect(await findTransfers(imports, transferConfig(3))).toStrictEqual(
      matched(matches([pair(a1, b1)])),
    );
  });

  it("every configured account counts, whatever its kind, on_budget and actual", async () => {
    const config = loaded(["reconcile", { transfer_match_days: 3 }]);
    expect(config.accounts.map(({ actual }) => actual === undefined)).toEqual([false, true]);
    for (const kind of ["checking", "savings", "credit_card", "other"] as const)
      for (const on_budget of [true, false]) {
        const accounts = config.accounts.map((account) => ({ ...account, kind, on_budget }));
        const { imports } = fakeImports(dataOf([a1, b1]));
        expect(
          await findTransfers(imports, { ...config, accounts }),
          `${kind} ${String(on_budget)}`,
        ).toStrictEqual(matched(matches([pair(a1, b1)])));
      }
  });

  it("the same id in two accounts is no fault", async () => {
    const [from, to] = [tr(A, "same", mar(2), -500), tr(B, "same", mar(2), 500)];
    const { imports } = fakeImports(dataOf([from, to]));
    expect(await findTransfers(imports, transferConfig(3))).toStrictEqual(
      matched(matches([pair(from, to)])),
    );
  });
});

describe("TM10 records that have no effect", () => {
  const STATUSES = ["pending", "vanished"] as const;
  /** With the booking date of the booked one, and without any. */
  const DATES = ["its date", "no date"] as const;
  const CASES = STATUSES.flatMap((status) => DATES.map((dates) => ({ status, dates })));

  it.each(CASES)(
    "a $status record with $dates completes no pair and makes no tie",
    async ({ status, dates }) => {
      const unbookedOf = (record: TransferRecord) =>
        storedTransfer(record, {
          ...unbooked(status),
          ...(dates === "no date" ? { bookingDate: null } : {}),
        });
      const alone = fakeImports({
        [A]: holding([storedTransfer(a1)]),
        [B]: holding([unbookedOf(b1)]),
      });
      expect(await findTransfers(alone.imports, transferConfig(3))).toStrictEqual(matched(NONE));
      // Booked, c1 would be as near to a1 as b1 is.
      const tie = fakeImports({
        ...dataOf([a1, b1]),
        [C]: holding([unbookedOf(into("c1", mar(4)))]),
      });
      expect(await findTransfers(tie.imports, transferConfig(3))).toStrictEqual(
        matched(matches([pair(a1, b1)])),
      );
    },
  );

  it("records of an account that is not in the config complete no pair and make no tie", async () => {
    const { store } = await freshStore();
    const c1 = into("c1", mar(4));
    await saveAll(store.imports, {
      [A]: [storedTransfer(a1)],
      [B]: [storedTransfer(b1)],
      [C]: [storedTransfer(c1)],
    });
    const find = (...ids: readonly string[]) =>
      findTransfers(store.imports, transferConfig(3, ids));
    expect(await find(A)).toStrictEqual(matched(NONE));
    expect(await find(A, B)).toStrictEqual(matched(matches([pair(a1, b1)])));
    expect(await find(A, C)).toStrictEqual(matched(matches([pair(a1, c1)])));
    // With all three in the config, b1 and c1 are a tie.
    expect(await find(A, B, C)).toStrictEqual(matched(groupOf(a1, b1, c1)));
  });

  it("a pending record completes the pair once it is stored as booked", async () => {
    const { store } = await freshStore();
    await saveAll(store.imports, {
      [A]: [storedTransfer(a1)],
      [B]: [storedTransfer(b1, { ...unbooked("pending"), bookingDate: null })],
    });
    expect(await findTransfers(store.imports, transferConfig(3))).toStrictEqual(matched(NONE));
    const { revision } = okOf(await store.imports.records(B));
    const booked = storedTransfer(b1, { pendingKey: unbooked("pending").pendingKey });
    okOf(
      await store.imports.commit(B, revision, {
        state: stateOf(mar(28)),
        updateRecords: [booked],
      }),
    );
    expect(await findTransfers(store.imports, transferConfig(3))).toStrictEqual(
      matched(matches([pair(a1, b1)])),
    );
  });
});
