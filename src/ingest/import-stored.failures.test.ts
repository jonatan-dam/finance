// T068 ingest: import of a stored response, when a part fails (src/ingest/SPEC.md § Import of a stored
// response, codes of a failed part and "Checks on read"; acceptance criteria F17, F32, F34 and the import's
// part of F35). Tests use a real store in a temporary directory; for a store error, one method of it is
// replaced. The route is a fake whose pages hold ready-made transactions. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bothFailed,
  contents,
  docOf,
  failed,
  fakeBalance,
  fakeBatch,
  fakePages,
  fakeRoute,
  imported,
  importStored,
  NONE,
  type RawResponse,
  SAVED,
  SHARED_STATE,
  stateWith,
  type Stored,
  storeWith,
  watch,
} from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC,
  batch,
  booked,
  bookedRecord,
  mar,
  pending,
  pendingRecord,
} from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards } from "../../tests/helpers/scenarios.js";
import type { FetchBatch } from "../core/index.js";
import type { ImportDocument, ImportRepository, RepositoryError } from "../store/index.js";
import type { BankRoute, FetchState } from "./index.js";

installGuards();

/** Placed in amounts' texts, descriptions, ids, raw responses and thrown errors; never in an outcome. */
const MARKER = "marker-Vq7";
const DAY = "2026-03-10";
const WINDOW = { from: "2026-03-01", to: DAY };

/** Imported from RAW: an update with an event, and an insert. */
const RECORD = pendingRecord(pending(mar(8), -12000, `GROCERY ${MARKER}`));
const OTHER = bookedRecord(booked(mar(2), -4500, "COFFEE 1"));
const RAW: RawResponse = {
  day: DAY,
  transactions: fakePages(
    [
      booked(mar(2), -4500, "COFFEE 1"),
      booked(mar(9), -12500, `GROCERY ${MARKER}`),
      pending(mar(10), -800, "SHOP 3"),
    ],
    WINDOW,
  ),
  balances: "-4200",
};
const STATE = stateWith({ importedTo: "2026-03-05", expiredConsent: "c0" });
const STORED = {
  state: STATE,
  raws: { 1: RAW },
  records: [docOf(RECORD), docOf(OTHER)],
} satisfies Stored;
/** The transactions of RAW, imported over the two records. */
const IMPORTED = imported(1, 1, 1);

/** The import with a repository that counts its commits; the outcome never holds the marker (F35). */
async function run(imports: ImportRepository, route: BankRoute, accountId = ACC) {
  const watched = watch(imports);
  const outcome = await importStored(watched.imports, route, accountId, DAY);
  expect(JSON.stringify(outcome)).not.toContain(MARKER);
  return { outcome, commits: watched.commits() };
}

/** The import fails as `outcome` says without a commit, and every stored byte is as before. */
async function expectUntouched(stored: Stored, outcome: unknown, route = fakeRoute().route) {
  const { imports, path } = await storeWith(stored);
  const before = dumpStore(path);
  expect(await run(imports, route)).toStrictEqual({ outcome, commits: 0 });
  expect(dumpStore(path)).toEqual(before);
}

/** The transactions fail with `code`, nothing of them is changed, and the balance is saved. */
async function expectOnlyBalance(stored: Stored, code: string, route = fakeRoute().route) {
  const { imports } = await storeWith(stored);
  const before = await contents(imports);
  expect(await run(imports, route)).toStrictEqual({
    outcome: { transactions: failed(code), balance: SAVED },
    commits: 1,
  });
  const after = await contents(imports);
  expect(after.records).toStrictEqual(before.records);
  expect(after.events).toStrictEqual(before.events);
  expect(after.balances).toHaveLength(1);
  expect(after.state).toStrictEqual({ ...before.state, pendingBalance: null });
}

/** The balance fails with `code` and is not saved, and the transactions are imported. */
async function expectOnlyTransactions(stored: Stored, code: string, route = fakeRoute().route) {
  const { imports } = await storeWith(stored);
  const before = await contents(imports);
  expect(await run(imports, route)).toStrictEqual({
    outcome: { transactions: IMPORTED, balance: failed(code) },
    commits: 1,
  });
  const after = await contents(imports);
  expect(after.records).toHaveLength(3);
  expect(after.events).toHaveLength(1);
  expect(after.balances).toEqual([]);
  expect(after.state).toStrictEqual({
    ...before.state,
    importedTo: DAY,
    pendingTransactions: null,
  });
}

// ---- F17: a parser or the plan fails ----

/** A route whose transactions parser gives this batch. */
const parsing = (b: FetchBatch): Partial<BankRoute> => ({
  parseTransactions: () => ({ ok: true, value: { batch: b, leftOut: 0 } }),
});
const throwing = (): never => {
  throw new Error(`cannot read ${MARKER}`);
};
const items = [booked(mar(9), -12500, "GROCERY 1")];

const TRANSACTIONS_FAIL: readonly {
  readonly name: string;
  readonly code: string;
  readonly over: Partial<BankRoute>;
}[] = [
  {
    name: "a parser error",
    code: "invalid-amount",
    over: { parseTransactions: () => ({ ok: false, error: "invalid-amount" }) },
  },
  { name: "a parser that throws", code: "unexpected", over: { parseTransactions: throwing } },
  {
    name: "a batch for another account",
    code: "account-mismatch",
    over: {
      parseTransactions: (_accountId, raw, rawRef) => ({
        ok: true,
        value: { batch: fakeBatch("acc-002", raw, rawRef), leftOut: 0 },
      }),
    },
  },
  {
    name: "an IngestError: a transaction of another account",
    code: "account-mismatch",
    over: parsing(batch([booked(mar(9), -100, "SHOP 1", { accountId: "acc-002" })])),
  },
  {
    name: "an IngestError: a booked item without a booking date",
    code: "missing-booking-date",
    over: parsing(batch([{ ...booked(mar(9), -100, "SHOP 1"), bookingDate: null }])),
  },
  {
    name: "an IngestError: a rule field that is missing",
    code: "missing-field",
    over: parsing(batch([booked(mar(9), -100, "SHOP 1", { fields: {} })])),
  },
  {
    name: "an IngestError: a window that ends before it starts",
    code: "invalid-window",
    over: parsing(batch(items, { window: { from: mar(10), to: mar(9) } })),
  },
  {
    name: "an IngestError: a date that is not valid",
    code: "invalid-date",
    over: parsing(batch([booked("2026-02-30", -100, "SHOP 1")])),
  },
  {
    name: "an IngestError: an amount out of range",
    code: "amount-out-of-range",
    over: parsing(batch([booked(mar(9), Number.MAX_SAFE_INTEGER, "BIG 1")])),
  },
];

const BALANCE_FAILS: typeof TRANSACTIONS_FAIL = [
  {
    name: "a parser error",
    code: "missing-balance-type",
    over: { parseBalance: () => ({ ok: false, error: "missing-balance-type" }) },
  },
  { name: "a parser that throws", code: "unexpected", over: { parseBalance: throwing } },
  {
    name: "a balance of another account",
    code: "account-mismatch",
    over: {
      parseBalance: (_accountId, raw, rawRef) => ({
        ok: true,
        value: fakeBalance("acc-002", raw, rawRef),
      }),
    },
  },
];

describe("F17 when the transactions fail, the balance is still saved and nothing else changes", () => {
  for (const { name, code, over } of TRANSACTIONS_FAIL) {
    it(`${name}: ${code}`, async () => {
      await expectOnlyBalance(STORED, code, fakeRoute(over).route);
    });
  }

  it("a batch for another account is refused also for an account without records", async () => {
    const over = TRANSACTIONS_FAIL.find((c) => c.name === "a batch for another account")?.over;
    await expectOnlyBalance({ ...STORED, records: [] }, "account-mismatch", fakeRoute(over).route);
  });
});

describe("F17 when the balance fails, the transactions are still imported and pendingBalance stays", () => {
  for (const { name, code, over } of BALANCE_FAILS) {
    it(`${name}: ${code}`, async () => {
      await expectOnlyTransactions(STORED, code, fakeRoute(over).route);
    });
  }
});

describe("F17 when both parts fail, there is no commit", () => {
  it("each part has its own code, and every stored byte is as before", async () => {
    for (const t of TRANSACTIONS_FAIL)
      for (const b of BALANCE_FAILS)
        await expectUntouched(
          STORED,
          { transactions: failed(t.code), balance: failed(b.code) },
          fakeRoute({ ...t.over, ...b.over }).route,
        );
  });

  it("one part fails and the other is none", async () => {
    const throws = fakeRoute({ parseTransactions: throwing, parseBalance: throwing }).route;
    await expectUntouched(
      { ...STORED, state: { ...STATE, pendingBalance: null } },
      { transactions: failed("unexpected"), balance: NONE },
      throws,
    );
    await expectUntouched(
      { ...STORED, state: { ...STATE, pendingTransactions: null } },
      { transactions: NONE, balance: failed("unexpected") },
      throws,
    );
  });

  it("a later call imports a part that failed before", async () => {
    const { imports } = await storeWith(STORED);
    await run(imports, fakeRoute({ parseTransactions: throwing }).route);
    expect(await run(imports, fakeRoute().route)).toStrictEqual({
      outcome: { transactions: IMPORTED, balance: NONE },
      commits: 1,
    });
  });
});

// ---- F32: raw responses and records that do not pass their check ----

const PAGES = RAW.transactions;
const without = (value: object | null, key: string): unknown =>
  Object.fromEntries(Object.entries(value ?? {}).filter(([name]) => name !== key));

const INVALID_RAWS: readonly { readonly name: string; readonly documents: readonly unknown[] }[] = [
  { name: "not an object", documents: [null, "text", 5, true, [], [RAW]] },
  {
    name: "a missing key",
    documents: ["day", "transactions", "balances"].map((key) => without(RAW, key)),
  },
  { name: "an extra key", documents: [{ ...RAW, note: null }] },
  {
    name: "a day that is not the day of its entry in raws, or not a day",
    documents: ["2026-03-09", "2026-03-11", "2026-3-10", null, 20260310].map((day) => ({
      ...RAW,
      day,
    })),
  },
  {
    name: "transactions of a wrong type",
    documents: ["text", 5, false, [], [PAGES], {}].map((transactions) => ({
      ...RAW,
      transactions,
    })),
  },
  {
    name: "transactions with a missing or an extra key",
    documents: [without(PAGES, "window"), without(PAGES, "pages"), { ...PAGES, note: 1 }].map(
      (transactions) => ({ ...RAW, transactions }),
    ),
  },
  {
    name: "a window of a wrong type, or with a missing or an extra key",
    documents: [null, "text", [], {}, { from: DAY }, { to: DAY }, { ...WINDOW, note: 1 }].map(
      (window) => ({ ...RAW, transactions: { ...PAGES, window } }),
    ),
  },
  {
    name: "a window with a date that is not valid",
    documents: ["2026-02-30", "2026-3-1", "", null, 20260301]
      .flatMap((date) => [
        { from: date, to: DAY },
        { from: "2026-01-01", to: date },
      ])
      .map((window) => ({ ...RAW, transactions: { ...PAGES, window } })),
  },
  {
    name: "a window that ends before it starts",
    documents: [{ ...RAW, transactions: { ...PAGES, window: { from: DAY, to: "2026-03-09" } } }],
  },
  {
    name: "no pages",
    documents: [{ ...RAW, transactions: { ...PAGES, pages: [] } }],
  },
  {
    name: "pages that are not a list of strings",
    documents: [null, "text", {}, [5], [null], [...(PAGES?.pages ?? []), 5]].map((pages) => ({
      ...RAW,
      transactions: { ...PAGES, pages },
    })),
  },
  {
    name: "balances of a wrong type",
    documents: [5, true, {}, ["-4200"]].map((balances) => ({ ...RAW, balances })),
  },
];

describe("F32 a raw response that is not valid gives stored-invalid, and nothing is overwritten", () => {
  for (const { name, documents } of INVALID_RAWS) {
    it(`${name}: both parts, when both name it`, async () => {
      for (const document of documents)
        await expectUntouched({ ...STORED, raws: { 1: document } }, bothFailed("stored-invalid"));
    });
  }

  it("transactions null, when the transactions pointer names it", async () => {
    await expectUntouched(
      {
        ...STORED,
        state: { ...STATE, pendingBalance: null },
        raws: { 1: { ...RAW, transactions: null } },
      },
      { transactions: failed("stored-invalid"), balance: NONE },
    );
  });

  it("balances null, when the balance pointer names it", async () => {
    await expectUntouched(
      {
        ...STORED,
        state: { ...STATE, pendingTransactions: null },
        raws: { 1: { ...RAW, balances: null } },
      },
      { transactions: NONE, balance: failed("stored-invalid") },
    );
  });

  it("a part that no pointer names may be null, and a window may be one day", async () => {
    const { imports } = await storeWith({
      ...STORED,
      state: { ...STATE, pendingBalance: null },
      raws: {
        1: { ...RAW, transactions: { ...PAGES, window: { from: DAY, to: DAY } }, balances: null },
      },
    });
    const { outcome } = await run(imports, fakeRoute().route);
    expect(outcome).toMatchObject({ transactions: { kind: "imported" }, balance: NONE });
  });
});

/** Two attempts; the pointers name different responses. */
const TWO: FetchState = {
  ...STATE,
  attempts: 2,
  lastAttempt: { at: { day: DAY, time: "16:05" }, countThatDay: 2 },
  raws: [
    { number: 1, day: DAY },
    { number: 2, day: DAY },
  ],
};

describe("F32 the other part still uses its own response", () => {
  for (const { name, raw, code } of [
    {
      name: "a response that is not valid",
      raw: { 2: { ...RAW, note: 1 } },
      code: "stored-invalid",
    },
    { name: "a response that is not in the store", raw: {}, code: "raw-missing" },
  ]) {
    it(`${name}: ${code} for the part that names it`, async () => {
      const raws = { 1: RAW, ...raw };
      await expectOnlyBalance(
        { ...STORED, state: { ...TWO, pendingTransactions: 2, pendingBalance: 1 }, raws },
        code,
      );
      await expectOnlyTransactions(
        { ...STORED, state: { ...TWO, pendingTransactions: 1, pendingBalance: 2 }, raws },
        code,
      );
    });
  }

  it("raw-missing for one part when the other is none", async () => {
    await expectUntouched(
      { ...STORED, state: { ...STATE, pendingBalance: null }, raws: {} },
      { transactions: failed("raw-missing"), balance: NONE },
    );
    await expectUntouched(
      { ...STORED, state: { ...STATE, pendingTransactions: null }, raws: {} },
      { transactions: NONE, balance: failed("raw-missing") },
    );
  });
});

describe("F32 a stored record that is not valid gives stored-invalid for the transactions only", () => {
  const invalid: readonly { readonly name: string; readonly document: ImportDocument }[] = [
    {
      name: "an extra key",
      document: { id: RECORD.id, document: { ...RECORD, note: MARKER } },
    },
    {
      name: "a date that is not valid",
      document: { id: RECORD.id, document: { ...RECORD, transactionDate: "2026-02-30" } },
    },
    { name: "stored under another id", document: { id: MARKER, document: RECORD } },
  ];
  for (const { name, document } of invalid) {
    it(name, async () => {
      await expectOnlyBalance({ ...STORED, records: [document, docOf(OTHER)] }, "stored-invalid");
    });
  }

  it("it does not matter when only the balance is imported", async () => {
    const { imports } = await storeWith({
      ...STORED,
      state: { ...STATE, pendingTransactions: null },
      records: [{ id: "x", document: null }],
    });
    expect(await run(imports, fakeRoute().route)).toStrictEqual({
      outcome: { transactions: NONE, balance: SAVED },
      commits: 1,
    });
  });
});

// ---- F34: the store fails ----

type Fails = () => Promise<{ readonly ok: false; readonly error: RepositoryError }>;
const answers =
  (kind: RepositoryError["kind"]): Fails =>
  () =>
    Promise.resolve({ ok: false, error: { kind } });
const rejects: Fails = () => Promise.reject(new Error(`the store failed at ${MARKER}`));

/** STORED in a real store of which some methods are replaced. */
async function failing(
  over: (real: ImportRepository) => Partial<ImportRepository>,
  stored: Stored = STORED,
) {
  const { imports, path } = await storeWith(stored);
  const watched = watch(imports, over(imports));
  return { real: imports, path, imports: watched.imports };
}

describe("F34 a store error or a rejection gives storage", () => {
  for (const { name, fails } of [
    { name: "the error storage", fails: answers("storage") },
    { name: "a rejection", fails: rejects },
  ]) {
    it(`${name} of the state: both parts, and no commit`, async () => {
      const { imports, path } = await failing(() => ({ state: fails }));
      const before = dumpStore(path);
      expect(await run(imports, fakeRoute().route)).toStrictEqual({
        outcome: bothFailed("storage"),
        commits: 0,
      });
      expect(dumpStore(path)).toEqual(before);
    });

    it(`${name} of the state: both parts, also when the pointers are null`, async () => {
      const state = { ...STATE, pendingTransactions: null, pendingBalance: null };
      const { imports } = await failing(() => ({ state: fails }), { ...STORED, state });
      const { outcome } = await run(imports, fakeRoute().route);
      expect(outcome).toStrictEqual(bothFailed("storage"));
    });

    it(`${name} of a raw response: the parts that name it`, async () => {
      const both = await failing(() => ({ raw: fails }));
      expect(await run(both.imports, fakeRoute().route)).toStrictEqual({
        outcome: bothFailed("storage"),
        commits: 0,
      });
      for (const { pointers, expected } of [
        {
          pointers: { pendingTransactions: 2, pendingBalance: 1 },
          expected: { transactions: failed("storage"), balance: SAVED },
        },
        {
          pointers: { pendingTransactions: 1, pendingBalance: 2 },
          expected: { transactions: IMPORTED, balance: failed("storage") },
        },
      ]) {
        const { imports } = await failing(
          (real) => ({
            raw: (accountId, number) => (number === 2 ? fails() : real.raw(accountId, number)),
          }),
          { ...STORED, state: { ...TWO, ...pointers }, raws: { 1: RAW, 2: RAW } },
        );
        expect(await run(imports, fakeRoute().route)).toStrictEqual({
          outcome: expected,
          commits: 1,
        });
      }
    });

    it(`${name} of the records: the transactions only`, async () => {
      const { imports, real } = await failing(() => ({ records: fails }));
      expect(await run(imports, fakeRoute().route)).toStrictEqual({
        outcome: { transactions: failed("storage"), balance: SAVED },
        commits: 1,
      });
      const after = await contents(real);
      expect(after.records).toHaveLength(2);
      expect(after.state).toStrictEqual({ ...STATE, pendingBalance: null });
    });
  }

  for (const { name, fails } of [
    { name: "storage", fails: answers("storage") },
    { name: "already-exists", fails: answers("already-exists") },
    { name: "not-found", fails: answers("not-found") },
    { name: "a rejection", fails: rejects },
  ]) {
    it(`the commit gives ${name}: storage for both parts, and the commit is not tried again`, async () => {
      const { imports } = await failing(() => ({ commit: fails }));
      expect(await run(imports, fakeRoute().route)).toStrictEqual({
        outcome: bothFailed("storage"),
        commits: 1,
      });
    });
  }

  it("the commit fails: only the parts that it would have saved are storage", async () => {
    const over = () => ({ commit: answers("storage") });
    const parserFails = await failing(over);
    expect(
      (await run(parserFails.imports, fakeRoute({ parseTransactions: throwing }).route)).outcome,
    ).toStrictEqual({ transactions: failed("unexpected"), balance: failed("storage") });
    const balanceFails = await failing(over);
    expect(
      (await run(balanceFails.imports, fakeRoute({ parseBalance: throwing }).route)).outcome,
    ).toStrictEqual({ transactions: failed("storage"), balance: failed("unexpected") });
    const noBalance = await failing(over, { ...STORED, state: { ...STATE, pendingBalance: null } });
    expect((await run(noBalance.imports, fakeRoute().route)).outcome).toStrictEqual({
      transactions: failed("storage"),
      balance: NONE,
    });
  });

  it("a closed store, and an account id that the store refuses: storage for both, never a rejection", async () => {
    const { store, imports } = await storeWith(STORED);
    for (const accountId of ["", `ACC ${MARKER}`])
      expect((await run(imports, fakeRoute().route, accountId)).outcome).toStrictEqual(
        bothFailed("storage"),
      );
    store.close();
    expect((await run(imports, fakeRoute().route)).outcome).toStrictEqual(bothFailed("storage"));
  });
});

describe("F35 no outcome of importStored holds text of the bank, a record or an error", () => {
  it("a success, invalid data of every kind and errors with the marker everywhere", async () => {
    const note = { ...RAW, transactions: { ...PAGES, pages: [MARKER] }, balances: MARKER };
    const parserError: Partial<BankRoute> = {
      parseTransactions: (_accountId, raw) => {
        throw new RangeError(raw.pages.join(""));
      },
      parseBalance: (_accountId, raw) => {
        throw new TypeError(raw);
      },
    };
    for (const { stored, route, expected } of [
      { stored: STORED, route: fakeRoute().route, expected: "imported" },
      {
        stored: { ...STORED, raws: { 1: note } },
        route: fakeRoute(parserError).route,
        expected: "unexpected",
      },
      {
        stored: { ...STORED, state: { ...SHARED_STATE, pausedUntil: MARKER } },
        route: fakeRoute().route,
        expected: "stored-invalid",
      },
      {
        stored: { ...STORED, raws: { 1: MARKER } },
        route: fakeRoute().route,
        expected: "stored-invalid",
      },
    ]) {
      const { imports } = await storeWith(stored);
      const { outcome } = await run(imports, route);
      expect(JSON.stringify(outcome)).toContain(expected);
    }
    const { store } = await freshStore();
    expect((await run(store.imports, fakeRoute().route)).outcome).toStrictEqual({
      transactions: NONE,
      balance: NONE,
    });
  });
});
