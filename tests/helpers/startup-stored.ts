// Helpers for the planner-web Startup tests with a baseline from stored data (src/planner-web/SPEC.md § Startup and
// reading, T132, T174): example E2 of src/planner-baseline/SPEC.md as an instance config, a baseline file and a filled
// store, a second connection to that store, and the functions of `day.ts`. Test code only. Every value is invented.
//
// `day.ts` does not exist before the implementation, so its functions are loaded by path, as `run.ts` is.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import { openStore, type Store } from "../../src/store/index.js";
import { loanDocument } from "./baseline-data.js";
import { fact } from "./facts.js";
import { writeWithMode } from "./files.js";
import { clone, type Json, type JsonObject, setAt } from "./json.js";
import { type SourceBlock, sourceBlock } from "./planner-web-stored.js";
import { save, stateOf } from "./reconcile.js";
import { okOf } from "./scenarios.js";
import {
  editBaseline,
  editConfig,
  getPage,
  load,
  logIn,
  newestLink,
  type Running,
  type Setup,
  setUpStartup,
  startReady,
  type Visitor,
} from "./startup.js";
import {
  A1,
  A2,
  configE2,
  E2_RECORDS,
  IMPORTED,
  inputOf,
  LOAN_ACCOUNT,
  type TestRecord,
} from "./stored-baseline.js";

// ---- day.ts ----

const DAY_FILE = "src/planner-web/day.ts";

export async function dayIn(now: number, timezone: string): Promise<IsoDate> {
  const call = (await load(DAY_FILE, "dayIn")) as (now: number, timezone: string) => IsoDate;
  return call(now, timezone);
}

export async function daysBefore(day: IsoDate, days: number): Promise<IsoDate> {
  const call = (await load(DAY_FILE, "daysBefore")) as (day: IsoDate, days: number) => IsoDate;
  return call(day, days);
}

// ---- The setup of example E2 ----

export const LOAN = "loan-001";
/** Noon in UTC on the day of view V, 2026-05-10. */
export const NOW_V = Date.UTC(2026, 4, 10, 12);

/** Paths from the root of the config; null for `stored_baseline` or `planner_baseline` leaves it out. */
export type SetupEdits = Readonly<Record<string, Json>>;

/**
 * The valid setup with the config sections of E2, `stored_baseline: {}` and a baseline file with what E2 has by hand.
 * The store is still empty: its file does not exist.
 */
export async function setUpE2(edits: SetupEdits = {}): Promise<Setup> {
  const setup = await setUpStartup();
  const { accounts, planner_baseline: rules, reconcile } = configE2();
  const values: SetupEdits = {
    accounts: accounts as unknown as Json,
    loans: [
      {
        id: LOAN,
        nickname: "example loan",
        kind: "other",
        amortisation: "annuity",
        rate: { source: "config", value: "6" },
        monthly_payment_ore: 250_000,
        payment_day: 15,
        detection: { from_account: A1, payee_account: LOAN_ACCOUNT },
        balance_entry: "monthly_manual",
      },
    ],
    "tax.holiday_pay_month": 6,
    "tax.half_tax_month": 12,
    "planner.past_spending_months": 3,
    reconcile: reconcile as unknown as Json,
    planner_baseline: rules as unknown as Json,
    "planner_web.stored_baseline": {},
    ...edits,
  };
  editConfig(setup, (doc) => {
    for (const [path, value] of Object.entries(values))
      if (value !== null) setAt(doc, path, clone(value));
  });
  editBaseline(setup, (doc) => {
    Object.assign(doc, {
      incomes: [],
      debts: [],
      fixed_costs: [{ id: "fc-club", label: "club", monthly_ore: 20_000 }],
      categories: [],
      borrowers: [{ id: "b1", gross_yearly_ore: 60_000_000, other_debt_ore: 0 }],
    } satisfies JsonObject);
  });
  return setup;
}

// ---- The store ----

/** Runs `use` with its own connection to the store of the setup, also while the page runs. */
export async function withStore<T>(setup: Setup, use: (store: Store) => Promise<T>): Promise<T> {
  const store = okOf(
    await openStore({
      path: setup.storePath,
      key: Uint8Array.from(setup.storeKey),
      busyTimeoutMs: 1_000,
      maxScenarioBytes: 262_144,
    }),
  );
  try {
    return await use(store);
  } finally {
    store.close();
  }
}

/** As src/ingest stores a booked record: with its key. */
const documentOf = (record: TestRecord, id: string) => ({
  id,
  document: { ...record, id, bookedKey: `key-${id}` },
});

/** What the store holds after an import up to `importedTo`, and after the loan command. */
export type Filling = {
  readonly records?: readonly TestRecord[];
  readonly importedTo?: IsoDate;
  /** Entered balances of the loan in øre. */
  readonly balances?: readonly (readonly [day: IsoDate, balance: number])[];
};

/** Fills the store of the setup; the defaults are those of E2, with the balance of 2026-04-30. */
export function fill(setup: Setup, over: Filling = {}): Promise<void> {
  const { records } = { records: E2_RECORDS, ...over };
  return withStore(setup, async (store) => {
    for (const account of inputOf(configE2(), { records }).accounts)
      await save(store.imports, account.accountId, {
        state: stateOf(over.importedTo ?? IMPORTED),
        records: account.records.map((record) => documentOf(record, record.id)),
        balances: [],
      });
    for (const [day, balance] of over.balances ?? [["2026-04-30", 12_000_000]])
      okOf(await store.loanBalances.add(LOAN, loanDocument(LOAN, day, balance)));
  });
}

/** Saves one more record of an account, as an import does. */
export const addRecord = (setup: Setup, record: TestRecord, id: string): Promise<void> =>
  withStore(setup, async ({ imports }) => {
    const { revision, state } = okOf(await imports.state(record.accountId));
    okOf(
      await imports.commit(record.accountId, revision, {
        state,
        insertRecords: [documentOf(record, id)],
      }),
    );
  });

/** Adds a document of the loan as it is, also one that is not valid. */
export const addLoanDocument = (setup: Setup, document: unknown): Promise<void> =>
  withStore(setup, async ({ loanBalances }) => {
    okOf(await loanBalances.add(LOAN, document));
  });

/** A loan balance below zero, which the loan command never stores. */
export const INVALID_BALANCE = loanDocument(LOAN, "2026-04-30", -1);

/** Takes an exclusive lock on the store through another connection; the result ends it. */
export function lockStore(setup: Setup): () => void {
  const other = new DatabaseSync(setup.storePath);
  other.exec("BEGIN EXCLUSIVE");
  return () => {
    other.exec("ROLLBACK");
    other.close();
  };
}

/** Everything the baseline could be made of: all import data of both accounts, and the balances of the loan. */
export const storedData = (setup: Setup): Promise<unknown> =>
  withStore(setup, async ({ imports, loanBalances }) => {
    const accounts: unknown[] = [];
    for (const id of [A1, A2])
      accounts.push({
        state: okOf(await imports.state(id)),
        records: okOf(await imports.records(id)),
        balances: okOf(await imports.balances(id)),
        events: okOf(await imports.events(id, 0)),
      });
    return { accounts, loan: okOf(await loanBalances.list(LOAN)) };
  });

// ---- A rate from a fact ----

/** For the path `loans[0].rate` of the config. */
export const FACT_RATE: Json = { source: "fact", fact_prefix: "synthetic.rate" };

/** Adds the series of `FACT_RATE`: 4 % [V] up to and with `until`, and 5.25 % [U] from the day `from`. */
export function addRateFacts(setup: Setup, until: IsoDate, from: IsoDate): void {
  const path = join(setup.dataDir, "facts.json");
  const doc = JSON.parse(readFileSync(path, "utf8")) as { facts: JsonObject[] };
  const unit = "percent_per_year";
  doc.facts.push(
    fact("synthetic.rate.p1", {
      ...{ value: "4.0", unit, label: "V", applies_from: "2026-01-01", applies_to: until },
    }),
    fact("synthetic.rate.p2", { value: "5.25", unit, label: "U", applies_from: from }),
  );
  writeWithMode(path, JSON.stringify(doc));
}

// ---- Runs ----

/** Starts the page with the clock at `clock.now`, which a test can move, and signs in. */
export async function visit(
  setup: Setup,
  clock: { readonly now: number } = { now: NOW_V },
): Promise<{ run: Running; visitor: Visitor }> {
  const run = await startReady(setup, { now: () => clock.now });
  return { run, visitor: await logIn(newestLink(run)) };
}

/** The source block of the list page, loaded again. */
export const sourcesOf = async (visitor: Visitor): Promise<SourceBlock> =>
  sourceBlock(await getPage(visitor, "/"));

/**
 * `store` that also writes down each call of a repository in `calls`, as "<repository>.<method>". Nothing else changes,
 * so a test can see what the page asks of its store.
 */
export function noted(store: Store, calls: string[]): Store {
  const watch = (name: string, repository: object): object =>
    new Proxy(repository, {
      get(target, key) {
        const found: unknown = Reflect.get(target, key, target);
        if (typeof found !== "function") return found;
        return (...args: unknown[]): unknown => {
          calls.push(`${name}.${String(key)}`);
          return Reflect.apply(found, target, args);
        };
      },
    });
  const parts = Object.entries(store).map(([name, part]: [string, unknown]) => [
    name,
    typeof part === "object" && part !== null ? watch(name, part) : part,
  ]);
  return Object.fromEntries(parts) as Store;
}

/** The last request in the log. */
export function lastLogged({ err }: Running): unknown {
  const line = err.at(-1);
  expect(line, "a log line").toMatch(/^\{/);
  return JSON.parse(line ?? "") as unknown;
}
