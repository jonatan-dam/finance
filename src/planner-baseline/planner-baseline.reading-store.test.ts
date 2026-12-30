// T173 planner baseline: `readBaselineData` on a real store in a temporary directory (src/planner-baseline/SPEC.md
// § Reading and debts). Criterion RD5, and RD12 with example E7: from the store, the three functions in a row give the
// baseline of E2. Console is spied in every test. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CARD,
  cardRow,
  CHECK,
  CHECKING,
  hookedStore,
  loanDocument,
  PROFILE,
  readingConfig,
  type ReadStore,
  storedBooked,
} from "../../tests/helpers/baseline-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze, evaluate } from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { save, stateOf, type StoredBalance } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyIndex } from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A1,
  A2,
  build,
  configE2,
  E2_DEBT,
  IMPORTED,
  inputE2,
  TODAY,
} from "../../tests/helpers/stored-baseline.js";
import type { InstanceConfig } from "../config/index.js";
import type { ImportDocument } from "../store/index.js";
import { baselineDebts, readBaselineData } from "./index.js";

installGuards();

const LIMIT_MS = 60_000;
const LOAN = "loan-001";

describe("RD5 an import, or an entry of a balance, between two store calls", () => {
  const OLD = "2026-05-08";
  const NEW = "2026-05-09";
  const WHOLE = readingConfig();
  const CONFIG: InstanceConfig = {
    ...WHOLE,
    accounts: WHOLE.accounts.filter(({ id }) => id === CHECKING || id === CARD),
    loans: WHOLE.loans.filter(({ id }) => id === LOAN),
  };
  /** The calls of one read. The second `state` of the card is only a check, so no result shows it. */
  const CALLS = [
    ...[`state ${CHECKING}`, `records ${CHECKING}`, `state ${CARD}`, `records ${CARD}`],
    ...[`list ${LOAN}`, `balances ${CARD}`, "the second state of the card"],
  ];

  const old = (id: string) => storedBooked(id, "2026-05-01", -10_000, 0);
  const added = (id: string) => [
    storedBooked(id, "2026-05-08", -20_000, 1),
    storedBooked(id, "2026-05-09", -30_000, 2),
  ];
  /** The documents as the store gives them: ascending by id. */
  const documents = (records: readonly ImportDocument[]) =>
    records.toSorted((a, b) => (a.id < b.id ? -1 : 1)).map(({ document }) => document);

  async function storeBefore() {
    const { store } = await freshStore();
    for (const id of [CHECKING, CARD])
      await save(store.imports, id, {
        state: stateOf(OLD),
        records: [old(id)],
        balances: [cardRow(id, [1, OLD, "ITAV", -100])],
      });
    okOf(await store.loanBalances.add(LOAN, loanDocument(LOAN, "2026-03-31", 500)));
    return store;
  }

  /** What an import saves for each account in one commit, and one entry of the loan command. */
  async function importNow({ imports, loanBalances }: ReadStore): Promise<void> {
    for (const id of [CHECKING, CARD]) {
      const { revision } = okOf(await imports.state(id));
      okOf(
        await imports.commit(id, revision, {
          state: stateOf(NEW),
          insertRecords: added(id),
          putBalance: cardRow(id, [2, NEW, "ITAV", -200]),
        }),
      );
    }
    okOf(await loanBalances.add(LOAN, loanDocument(LOAN, "2026-04-30", 400)));
  }

  /** The whole result when all of that is saved ahead of the call at place `at`. */
  function expected(at: number) {
    const isNew = (call: string) => at <= CALLS.indexOf(call);
    const account = (id: string) => ({
      accountId: id,
      importedTo: isNew(`state ${id}`) ? NEW : OLD,
      records: documents(isNew(`records ${id}`) ? [old(id), ...added(id)] : [old(id)]),
    });
    const march = { loanId: LOAN, day: "2026-03-31", balance: 500 };
    const april = { loanId: LOAN, day: "2026-04-30", balance: 400 };
    const [day, owed] = isNew(`balances ${CARD}`) ? [NEW, 200] : [OLD, 100];
    return {
      ok: true,
      value: {
        accounts: [account(CHECKING), account(CARD)],
        loans: [{ loanId: LOAN, balances: isNew(`list ${LOAN}`) ? [march, april] : [march] }],
        cards: [{ kind: "balance", accountId: CARD, day, owed }],
      },
    };
  }

  it(
    "ahead of any call the read succeeds, with every record of the import that saved its imported day; the next call gives the new data",
    async () => {
      let onlyRecordsNew = 0;
      for (const at of CALLS.keys()) {
        const store = await storeBefore();
        let calls = 0;
        const hooked = hookedStore(store, async (place) => {
          calls += 1;
          if (place === at) await importNow(store);
        });
        const result = await readBaselineData(hooked, CONFIG);
        expect(result, `ahead of call ${String(at)}`).toStrictEqual(expected(at));
        expect(calls).toBe(CALLS.length);
        for (const { importedTo, records } of okOf(result).accounts) {
          if (importedTo === NEW) expect(records).toHaveLength(3);
          else if (records.length === 3) onlyRecordsNew += 1;
        }
        expect(await readBaselineData(store, CONFIG)).toStrictEqual(expected(0));
        store.close();
      }
      // Once for each account, the import came between its imported day and its records.
      expect(onlyRecordsNew).toBe(2);
    },
    LIMIT_MS,
  );
});

// ---- Example E7 ----

/** A store with the imported day and the records of E2 for both accounts, and the two documents of the loan. */
async function storeE7(balances: readonly StoredBalance[] = []) {
  const { path, store } = await freshStore();
  for (const { accountId, records } of inputE2().accounts)
    await save(store.imports, accountId, {
      state: stateOf(IMPORTED),
      // As src/ingest stores a booked record: with its key.
      records: records.map((r) => ({ id: r.id, document: { ...r, bookedKey: `key-${r.id}` } })),
      balances: accountId === A2 ? balances : [],
    });
  for (const balance of [13_000_000, 12_000_000])
    okOf(await store.loanBalances.add(LOAN, loanDocument(LOAN, "2026-04-30", balance)));
  return { path, store };
}

/** The three functions in a row, as § Reading and debts says, with the entries by hand of E2. */
async function threeInARow({ imports, loanBalances }: ReadStore, config: InstanceConfig) {
  const calls: string[] = [];
  const noted =
    <R>(name: string, call: (id: string) => R) =>
    (id: string): R => {
      calls.push(`${name} ${id}`);
      return call(id);
    };
  const watched: ReadStore = {
    imports: {
      ...imports,
      state: noted("state", (id) => imports.state(id)),
      records: noted("records", (id) => imports.records(id)),
      balances: noted("balances", (id) => imports.balances(id)),
    },
    loanBalances: { ...loanBalances, list: noted("list", (id) => loanBalances.list(id)) },
  };
  const data = okOf(await readBaselineData(watched, config));
  const debts = baselineDebts(config.loans, deepFreeze(data.loans), emptyIndex(), TODAY);
  const { manual } = inputE2();
  const baseline = build({ config, accounts: data.accounts, debts, manual, today: TODAY });
  return { calls, data, debts, baseline };
}

const READS = [`state ${A1}`, `records ${A1}`, `state ${A2}`, `records ${A2}`, `list ${LOAN}`];

describe("RD12 example E7: from a store, the three functions give the baseline of E2", () => {
  it("the calls, the loans and the cards of the read, the debts, and the whole baseline", async () => {
    const { store } = await storeE7();
    const { calls, data, debts, baseline } = await threeInARow(store, configE2());
    expect(calls).toEqual(READS);
    expect(data.cards).toEqual([]);
    expect(data.loans).toStrictEqual([
      { loanId: LOAN, balances: [{ loanId: LOAN, day: "2026-04-30", balance: 12_000_000 }] },
    ]);
    expect(debts).toStrictEqual({ debts: [E2_DEBT], absent: [] });
    expect(baseline).toStrictEqual(build(inputE2()));
  });

  it("evaluateScenario accepts the plan", async () => {
    const { store } = await storeE7();
    const { plan } = (await threeInARow(store, configE2())).baseline;
    const { baseline } = evaluate([], { plan });
    expect(baseline.debts.map(({ id, balance }) => [id, balance])).toEqual([[LOAN, 12_000_000]]);
    expect(baseline.netIncome).toBe(3_033_333);
  });

  it("with acc-002 as a card with rules: its balances and state are read last, and the baseline is the same", async () => {
    const config = configE2({
      "accounts[1].kind": "credit_card",
      "accounts[1].bank": "bank-b",
      [`${PROFILE}.balance_type`]: "ITAV",
      [CHECK]: { includes_pending: false, sign: "owed_negative" },
    });
    const { store } = await storeE7([cardRow(A2, [1, IMPORTED, "ITAV", -250_000])]);
    const { calls, data, baseline } = await threeInARow(store, config);
    expect(calls).toEqual([...READS, `balances ${A2}`, `state ${A2}`]);
    expect(data.cards).toStrictEqual([
      { kind: "balance", accountId: A2, day: IMPORTED, owed: 250_000 },
    ]);
    expect(baseline).toStrictEqual(build(inputE2()));
  });
});

describe("§ Invariants of the second part: the reading of a real store", () => {
  it("the stored data is the same after a read", async () => {
    const { path, store } = await storeE7([cardRow(A2, [1, IMPORTED, "ITAV", -250_000])]);
    const before = dumpStore(path);
    expect((await readBaselineData(store, configE2())).ok).toBe(true);
    expect(dumpStore(path)).toEqual(before);
  });

  it("a closed store gives storage for the first read, and no exception", async () => {
    const { store } = await storeE7();
    store.close();
    expect(await readBaselineData(store, configE2())).toStrictEqual({
      ok: false,
      error: { kind: "storage", part: "imported-day", id: A1 },
    });
  });
});
