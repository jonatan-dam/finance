// T213 loan interest: `readLoanInterestData` on a real store in a temporary directory (src/loan-interest/SPEC.md
// § Reading). Criterion YR6, example R2, what the store cannot open (YR4 and YR5), and the invariant that nothing is
// written. Console is spied in every test. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hookedStore,
  loanDocument,
  type ReadStore,
  storedBooked,
} from "../../tests/helpers/baseline-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, pending, pendingRecord, transitioned } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_1,
  ACC_2,
  byId,
  CALLS_R1,
  DATA_R2,
  LOANS,
  RESULT_R2,
} from "../../tests/helpers/loan-interest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { save, stateOf } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf, withRaw } from "../../tests/helpers/scenarios.js";
import type { ImportDocument } from "../store/index.js";
import { readLoanInterestData } from "./index.js";

installGuards();

const LIMIT_MS = 60_000;
const ACCOUNTS = [ACC_1, ACC_2] as const;

// ---- YR6 ----

/** The imported day that import `n` saves, from 0. */
const dayOf = (n: number): string => `2030-01-${String(10 + n)}`;

/** A record that every import changes: pending at import 0, booked from import 1 on. Its id stays the same. */
function changing(accountId: string, n: number): ImportDocument {
  const first = pendingRecord(pending(dayOf(0), -500, "SYNTHETIC HOLD", { accountId }));
  if (n === 0) return { id: first.id, document: first };
  const later = booked(dayOf(n), -500 - n, "SYNTHETIC HOLD", { accountId });
  return { id: first.id, document: transitioned(first, later) };
}

/** The record that import `n` adds. */
const added = (accountId: string, n: number): ImportDocument =>
  storedBooked(accountId, dayOf(n), -1_000 - n, n);

/** Every record of the account after import `n`, as the store gives them. */
const recordsAfter = (accountId: string, n: number): readonly ImportDocument[] =>
  byId([changing(accountId, n), ...Array.from({ length: n + 1 }, (_, i) => added(accountId, i))]);

/** Import 0 of one account. */
const firstImport = ({ imports }: ReadStore, accountId: string): Promise<void> =>
  save(imports, accountId, {
    state: stateOf(dayOf(0)),
    records: recordsAfter(accountId, 0),
    balances: [],
  });

/** Import `n` of one account, from 1: its state and its records in one commit, as an import saves them. */
async function laterImport({ imports }: ReadStore, accountId: string, n: number): Promise<void> {
  const { revision } = okOf(await imports.state(accountId));
  okOf(
    await imports.commit(accountId, revision, {
      state: stateOf(dayOf(n)),
      insertRecords: [added(accountId, n)],
      updateRecords: [changing(accountId, n)],
    }),
  );
}

describe("YR6 an import that is saved between two store calls", () => {
  /** The gaps in which both accounts are imported once more; gap `i` is ahead of call `i`. */
  const GAPS: readonly (readonly [string, readonly number[]])[] = [
    ...CALLS_R1.map((call, i) => [`ahead of "${call}"`, [i]] as const),
    ["ahead of every call", [...CALLS_R1.keys()]],
  ];

  it.each(GAPS)(
    "%s: the read succeeds with every record of the import that saved the day",
    async (_name, gaps) => {
      const { store } = await freshStore();
      for (const id of ACCOUNTS) await firstImport(store, id);
      let calls = 0;
      let imports = 0;
      const hooked = hookedStore(store, async (place) => {
        calls += 1;
        if (!gaps.includes(place)) return;
        imports += 1;
        for (const id of ACCOUNTS) await laterImport(store, id, imports);
      });
      const { accounts, loans } = await readLoanInterestData(hooked, LOANS);
      expect(calls).toBe(CALLS_R1.length);
      expect(imports).toBe(gaps.length);

      /** The number of the newest import that the call could see. */
      const seenBy = (call: string) => gaps.filter((gap) => gap <= CALLS_R1.indexOf(call)).length;
      expect(accounts).toHaveLength(ACCOUNTS.length);
      for (const [i, accountId] of ACCOUNTS.entries()) {
        const account = accounts[i];
        if (account?.kind !== "read") expect.fail(`${accountId} was not read`);
        const savedDay = seenBy(`state ${accountId}`);
        expect(account.importedTo).toBe(dayOf(savedDay));
        // By id: a later import can have changed a record.
        const ids = account.records.map(({ id }) => id);
        expect(ids).toEqual(
          expect.arrayContaining(recordsAfter(accountId, savedDay).map(({ id }) => id)),
        );
        const newest = recordsAfter(accountId, seenBy(`records ${accountId}`));
        expect(account.records).toStrictEqual(newest.map(({ document }) => document));
      }
      expect(loans).toStrictEqual(
        LOANS.map(({ id }) => ({ kind: "read", loanId: id, balances: [] })),
      );
    },
  );

  it(
    "the first import of an account: no day and no records, or the day with every record",
    async () => {
      /** The calls while acc-002 was never imported. */
      const callsBefore = CALLS_R1.filter((call) => call !== `records ${ACC_2}`);
      const seen = { without: 0, with: 0 };
      for (const [at, call] of callsBefore.entries()) {
        const { store } = await freshStore();
        await firstImport(store, ACC_1);
        const hooked = hookedStore(store, async (place) => {
          if (place === at) await firstImport(store, ACC_2);
        });
        const { accounts } = await readLoanInterestData(hooked, LOANS);
        const inTime = at <= callsBefore.indexOf(`state ${ACC_2}`);
        const stored = inTime ? recordsAfter(ACC_2, 0) : [];
        expect(accounts[1], `ahead of "${call}"`).toStrictEqual({
          kind: "read",
          accountId: ACC_2,
          importedTo: inTime ? dayOf(0) : null,
          records: stored.map(({ document }) => document),
        });
        seen[inTime ? "with" : "without"] += 1;
      }
      expect(seen).toEqual({ with: 3, without: 3 });
    },
    LIMIT_MS,
  );
});

describe("§ Reading: the whole is not one transaction", () => {
  it("a balance that is entered after the records were read, ahead of the entries of its loan, counts", async () => {
    const { store } = await freshStore();
    const at = CALLS_R1.indexOf("list loan-a");
    for (const id of ACCOUNTS) await firstImport(store, id);
    const hooked = hookedStore(store, async (place) => {
      if (place !== at) return;
      okOf(await store.loanBalances.add("loan-a", loanDocument("loan-a", "2030-01-31", 1_100_000)));
    });
    const { loans } = await readLoanInterestData(hooked, LOANS);
    expect(loans[0]).toStrictEqual({
      kind: "read",
      loanId: "loan-a",
      balances: [{ loanId: "loan-a", day: "2030-01-31", balance: 1_100_000 }],
    });
  });
});

// ---- R2 in a real store ----

async function storeR2() {
  const { path, store } = await freshStore();
  for (const [id, stored] of Object.entries(DATA_R2.accounts))
    await save(store.imports, id, stored);
  for (const [id, entries] of Object.entries(DATA_R2.loans))
    for (const entry of entries) okOf(await store.loanBalances.add(id, entry));
  return { path, store };
}

describe("YR5 example R2 from a real store", () => {
  it("the result of the SPEC, and the stored data is the same after the read", async () => {
    const { path, store } = await storeR2();
    const before = dumpStore(path);
    expect(await readLoanInterestData(store, LOANS)).toStrictEqual(RESULT_R2);
    expect(dumpStore(path)).toEqual(before);
  });
});

describe("YR4 what the store itself cannot read gives storage", () => {
  const [account1, account2] = RESULT_R2.accounts;
  const [loanA, loanE, loanB] = RESULT_R2.loans;
  const account1NotRead = { kind: "not-read", accountId: ACC_1, error: "storage" };
  const loanANotRead = { kind: "not-read", loanId: "loan-a", error: "storage" };

  it.each([
    [
      "the state of acc-001",
      "UPDATE import_accounts SET document = x'00' WHERE account_id = 'acc-001'",
      { accounts: [account1NotRead, account2], loans: [loanA, loanE, loanB] },
    ],
    [
      "a record of acc-001",
      "UPDATE import_records SET document = x'00' WHERE account_id = 'acc-001'",
      { accounts: [account1NotRead, account2], loans: [loanA, loanE, loanB] },
    ],
    [
      "one of the two entries of loan-a",
      "UPDATE loan_balances SET document = x'00' WHERE loan_id = 'loan-a' AND number = 2",
      { accounts: [account1, account2], loans: [loanANotRead, loanE, loanB] },
    ],
  ])("a document that does not open: %s", async (_name, sql, expected) => {
    const { path, store } = await storeR2();
    expect(withRaw(path, (db) => db.prepare(sql).run().changes)).toBe(1);
    expect(await readLoanInterestData(store, LOANS)).toStrictEqual(expected);
  });

  it("a closed store: every account and every loan, and no exception", async () => {
    const { store } = await storeR2();
    store.close();
    const error = "storage";
    expect(await readLoanInterestData(store, LOANS)).toStrictEqual({
      accounts: ACCOUNTS.map((accountId) => ({ kind: "not-read", accountId, error })),
      loans: LOANS.map(({ id }) => ({ kind: "not-read", loanId: id, error })),
    });
  });
});
