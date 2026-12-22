// T068 ingest: import of a stored response while another run commits (src/ingest/SPEC.md § Import of a
// stored response, Conflicts; acceptance criterion F33). Tests use a real store in a temporary directory.
// The other run is a commit on the same store, made just before the import's own commit or its read of the
// records, so the store itself reports the conflict. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  afterResponse,
  bothFailed,
  contents,
  docOf,
  failed,
  fakePages,
  fakeRoute,
  imported,
  importStored,
  NONE,
  type RawResponse,
  SAVED,
  SHARED_STATE,
  storeWith,
  watch,
} from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC, booked, mar, pending, pendingRecord } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, okOf } from "../../tests/helpers/scenarios.js";
import type { ImportChanges, ImportRepository } from "../store/index.js";
import type { BankRoute, FetchState } from "./index.js";

installGuards();

const DAY = "2026-03-10";
const RAW: RawResponse = {
  day: DAY,
  transactions: fakePages([booked(mar(9), -4500, "COFFEE 1")], { from: "2026-03-01", to: DAY }),
  balances: "120000",
};
const BOTH_DONE = { pendingTransactions: null, pendingBalance: null };

/** What the other run commits: the newest state with some fields replaced, and other changes. */
type OtherRun = {
  readonly state: Partial<FetchState>;
  readonly changes?: Omit<ImportChanges, "state">;
};

async function commitOther(imports: ImportRepository, { state, changes }: OtherRun) {
  const newest = okOf(await imports.state(ACC));
  okOf(
    await imports.commit(ACC, newest.revision, {
      ...changes,
      state: { ...(newest.state as FetchState), ...state },
    }),
  );
}

/**
 * Imports `acc-001` while another run makes its commits, one before each `at` call of the import, until
 * there are none left. Returns the outcome, the number of the import's own commits, and the store.
 */
async function importDuring(
  at: "commit" | "records",
  others: readonly OtherRun[],
  o: { readonly state?: FetchState; readonly route?: BankRoute } = {},
) {
  const { imports, path } = await storeWith({ state: o.state ?? SHARED_STATE, raws: { 1: RAW } });
  const left = [...others];
  const next = async () => {
    const other = left.shift();
    if (other !== undefined) await commitOther(imports, other);
  };
  const over: Partial<ImportRepository> =
    at === "commit"
      ? {
          commit: async (...args) => {
            await next();
            return imports.commit(...args);
          },
        }
      : {
          records: async (...args) => {
            await next();
            return imports.records(...args);
          },
        };
  const watched = watch(imports, over);
  const outcome = await importStored(watched.imports, o.route ?? fakeRoute().route, ACC, DAY);
  return { outcome, commits: watched.commits(), left: left.length, imports, path };
}

const pause = (minute: number): OtherRun => ({
  state: { pausedUntil: `2026-03-10T15:0${String(minute)}:00.000Z` },
});
/** The other run stores a pending record that the import's booked item settles. */
const SETTLED = pendingRecord(pending(mar(8), -4400, "COFFEE 1"));
const addsRecord: OtherRun = {
  state: { importedTo: "2026-03-09" },
  changes: { insertRecords: [docOf(SETTLED)] },
};

describe("F33 after one or two conflicts, the import succeeds on the newest state and records", () => {
  for (const { name, others } of [
    { name: "one conflict", others: [addsRecord] },
    { name: "two conflicts", others: [pause(1), addsRecord] },
    { name: "two conflicts, the records in the first", others: [addsRecord, pause(2)] },
  ]) {
    it(`${name}: the new record is settled, and nothing is stored twice`, async () => {
      const { outcome, commits, imports } = await importDuring("commit", others);
      expect(outcome).toStrictEqual({ transactions: imported(0, 1, 1), balance: SAVED });
      expect(commits).toBe(others.length + 1);
      const after = await contents(imports);
      expect(after.records.map((r) => [r.id, r.status, r.amount])).toEqual([
        [SETTLED.id, "booked", -4500],
      ]);
      expect(after.events).toStrictEqual([
        {
          day: DAY,
          event: { kind: "booked", id: SETTLED.id, from: "pending", amountDiff: -100 },
        },
      ]);
      expect(after.balances).toHaveLength(1);
      const states = others.map((other) => other.state);
      expect(after.state).toStrictEqual({
        ...Object.assign({}, SHARED_STATE, ...states),
        ...BOTH_DONE,
        importedTo: DAY,
      });
    });
  }

  it("records read at another revision than the state are a conflict: that try makes no commit", async () => {
    for (const others of [[addsRecord], [pause(1), addsRecord]]) {
      const { outcome, commits, imports } = await importDuring("records", others);
      expect(outcome).toStrictEqual({ transactions: imported(0, 1, 1), balance: SAVED });
      expect(commits).toBe(1);
      expect((await contents(imports)).records).toHaveLength(1);
    }
  });
});

describe("F33 after three conflicts, each part that is not none is failed with conflict", () => {
  const four = [pause(1), pause(2), pause(3), pause(4)];

  it("both parts, and there is no fourth commit", async () => {
    const { outcome, commits, left, imports } = await importDuring("commit", four);
    expect(outcome).toStrictEqual(bothFailed("conflict"));
    expect(commits).toBe(3);
    expect(left).toBe(1);
    const after = await contents(imports);
    expect(after.records).toEqual([]);
    expect(after.balances).toEqual([]);
    expect(after.state).toStrictEqual({ ...SHARED_STATE, ...pause(3).state });
  });

  it("records read at another revision three times: no commit at all", async () => {
    const { outcome, commits, left } = await importDuring("records", four);
    expect(outcome).toStrictEqual(bothFailed("conflict"));
    expect(commits).toBe(0);
    expect(left).toBe(1);
  });

  it("a part that is none stays none", async () => {
    const onlyTransactions = { ...SHARED_STATE, pendingBalance: null };
    const first = await importDuring("commit", four, { state: onlyTransactions });
    expect(first.outcome).toStrictEqual({ transactions: failed("conflict"), balance: NONE });
    const onlyBalance = { ...SHARED_STATE, pendingTransactions: null };
    const second = await importDuring("commit", four, { state: onlyBalance });
    expect(second.outcome).toStrictEqual({ transactions: NONE, balance: failed("conflict") });
  });

  it("a part that failed in each try is conflict too", async () => {
    const { route } = fakeRoute({
      parseTransactions: () => ({ ok: false, error: "invalid-amount" }),
    });
    const { outcome, commits } = await importDuring("commit", four, { route });
    expect(outcome).toStrictEqual(bothFailed("conflict"));
    expect(commits).toBe(3);
  });
});

describe("F33 a part whose pointer changed between two tries was handled by another run: none", () => {
  it("the other run imported the transactions: only the balance is saved", async () => {
    const done: OtherRun = {
      state: { pendingTransactions: null, importedTo: DAY },
      changes: { insertRecords: [docOf(SETTLED)] },
    };
    const { outcome, commits, imports } = await importDuring("commit", [done]);
    expect(outcome).toStrictEqual({ transactions: NONE, balance: SAVED });
    expect(commits).toBe(2);
    const after = await contents(imports);
    expect(after.records).toStrictEqual([SETTLED]);
    expect(after.events).toEqual([]);
    expect(after.balances).toHaveLength(1);
  });

  it("the other run saved the balance: only the transactions are imported", async () => {
    const other = { state: { pendingBalance: null } };
    const { outcome, commits, imports } = await importDuring("commit", [other]);
    expect(outcome).toStrictEqual({ transactions: imported(1, 0, 0), balance: NONE });
    expect(commits).toBe(2);
    expect((await contents(imports)).balances).toEqual([]);
  });

  it("the other run imported both: none, none, and no second commit", async () => {
    const { outcome, commits, imports, path } = await importDuring("commit", [
      { state: BOTH_DONE },
    ]);
    expect(outcome).toStrictEqual({ transactions: NONE, balance: NONE });
    expect(commits).toBe(1);
    expect((await contents(imports)).state).toStrictEqual({ ...SHARED_STATE, ...BOTH_DONE });
    const before = dumpStore(path);
    await importStored(imports, fakeRoute().route, ACC, DAY);
    expect(dumpStore(path)).toEqual(before);
  });

  it("the other run stored a newer response: its parts are left to that run", async () => {
    const newer: RawResponse = { ...RAW, balances: null };
    const stored: OtherRun = {
      state: afterResponse(SHARED_STATE, 2, newer),
      changes: { putRaw: { number: 2, document: newer } },
    };
    const { outcome, imports } = await importDuring("commit", [stored]);
    expect(outcome).toStrictEqual({ transactions: NONE, balance: SAVED });
    const after = await contents(imports);
    expect(after.records).toEqual([]);
    expect(after.state).toStrictEqual({ ...stored.state, pendingBalance: null });
  });

  it("a pointer that was null in the first try and is set in the second: none", async () => {
    const newer: RawResponse = { ...RAW, transactions: null };
    const first = { ...SHARED_STATE, pendingBalance: null };
    const stored: OtherRun = {
      state: afterResponse(first, 2, newer),
      changes: { putRaw: { number: 2, document: newer } },
    };
    const { outcome, imports } = await importDuring("commit", [stored], { state: first });
    expect(outcome).toStrictEqual({ transactions: imported(1, 0, 0), balance: NONE });
    const after = await contents(imports);
    expect(after.balances).toEqual([]);
    expect(after.state.pendingBalance).toBe(2);
  });

  it("it stays none when the other part ends with a third conflict", async () => {
    const others = [{ state: { pendingTransactions: null } }, pause(1), pause(2)];
    const { outcome, commits } = await importDuring("commit", others);
    expect(outcome).toStrictEqual({ transactions: NONE, balance: failed("conflict") });
    expect(commits).toBe(3);
  });
});
