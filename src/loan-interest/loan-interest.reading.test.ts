// T213 loan interest: `readLoanInterestData` (src/loan-interest/SPEC.md § Reading) on a store that notes its calls.
// Criteria YR2 to YR5 with the examples R1 and R2, and the invariants. YR6 and the real store are in
// loan-interest.reading-store.test.ts. Console is spied in every test. Every value is synthetic.
import { inspect } from "node:util";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Call,
  fakeStore,
  loanDocument,
  storedBooked,
  type StoredData,
} from "../../tests/helpers/baseline-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACC_1,
  ACC_2,
  byId,
  CALLS_R1,
  DATA_R2,
  LOAN_A,
  LOAN_B,
  LOAN_E,
  LOANS,
  loanWith,
  P,
  RESULT_R2,
} from "../../tests/helpers/loan-interest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { NOTHING_STORED, stateOf, storedUnbooked } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, okOf } from "../../tests/helpers/scenarios.js";
import type { LoanConfig } from "../config/index.js";
import { storedImportedTo, storedRecords } from "../ingest/index.js";
import { readLoanBalances } from "../loans/index.js";
import { readLoanInterestData } from "./index.js";

installGuards();

type Answers = NonNullable<Parameters<typeof fakeStore>[1]>;
type StoredAccount = StoredData["accounts"][string];

/** Reads `data`, where the calls at the places of `answers` get those answers. The arguments cannot be changed. */
async function read(data: StoredData, loans: readonly LoanConfig[] = LOANS, answers: Answers = {}) {
  const { store, calls, overlaps } = fakeStore(deepFreeze(data), answers);
  const result = await readLoanInterestData(store, deepFreeze(loans));
  return { result, calls, overlaps };
}

// ---- Both accounts imported, and entries for every loan ----

/** Records of every status, also dated after the imported day, as the store gives them: ascending by id. */
const RECORDS_1 = byId([
  storedBooked(ACC_1, "2029-10-01", 5_000, 1),
  P,
  storedBooked(ACC_1, "2030-02-15", -111_000, 2),
  storedUnbooked(ACC_1, "pending", -300, "synthetic-raw"),
  storedUnbooked(ACC_1, "vanished", -400, "synthetic-raw"),
]);
const RECORDS_2 = byId([
  storedBooked(ACC_2, "2030-01-15", -112_000, 3),
  storedBooked(ACC_2, "2030-01-16", -1, 4),
]);

const DATA: StoredData = {
  accounts: {
    [ACC_1]: { state: stateOf("2030-01-20"), records: RECORDS_1, balances: [] },
    [ACC_2]: { state: stateOf("2030-01-19"), records: RECORDS_2, balances: [] },
  },
  loans: {
    "loan-a": [
      loanDocument("loan-a", "2029-12-31", 1_300_000),
      loanDocument("loan-a", "2029-11-30", 1_300_000),
      loanDocument("loan-a", "2029-12-31", 1_200_000),
      loanDocument("loan-a", "2029-10-31", 1_400_000),
      loanDocument("loan-a", "2029-10-31", null),
    ],
    "loan-e": [loanDocument("loan-e", "2039-12-31", 0)],
    "loan-b": [loanDocument("loan-b", "2030-01-31", 7)],
  },
};

const documents = (records: StoredAccount["records"]) => records.map(({ document }) => document);

/** What is read of `DATA`, by its account or loan. */
const WHOLE = {
  accounts: [
    { kind: "read", accountId: ACC_1, importedTo: "2030-01-20", records: documents(RECORDS_1) },
    { kind: "read", accountId: ACC_2, importedTo: "2030-01-19", records: documents(RECORDS_2) },
  ],
  loans: [
    {
      kind: "read",
      loanId: "loan-a",
      // The entry added last counts for its day, and a withdrawn day has none.
      balances: [
        { loanId: "loan-a", day: "2029-11-30", balance: 1_300_000 },
        { loanId: "loan-a", day: "2029-12-31", balance: 1_200_000 },
      ],
    },
    {
      kind: "read",
      loanId: "loan-e",
      balances: [{ loanId: "loan-e", day: "2039-12-31", balance: 0 }],
    },
    {
      kind: "read",
      loanId: "loan-b",
      balances: [{ loanId: "loan-b", day: "2030-01-31", balance: 7 }],
    },
  ],
};

type ReadErrorName = "storage" | "stored-invalid";

/** `WHOLE`, but the account or loan `id` could not be read. */
const wholeWithout = (id: string, error: ReadErrorName) => ({
  accounts: WHOLE.accounts.map((a) =>
    a.accountId === id ? { kind: "not-read", accountId: id, error } : a,
  ),
  loans: WHOLE.loans.map((l) => (l.loanId === id ? { kind: "not-read", loanId: id, error } : l)),
});

/** The calls of R1, without the records of an account whose imported day could not be read. */
const callsAfterFailureOf = (failed: Call): readonly Call[] =>
  CALLS_R1.filter((call) => call !== failed.replace("state ", "records ") || call === failed);

describe("YR2 the store calls are exactly those of R1, one at a time and in order", () => {
  it("R1: the day and the records of each account once, then the entries of each loan; nothing else", async () => {
    const { calls, overlaps } = await read(DATA);
    expect(calls).toEqual(CALLS_R1);
    expect(overlaps).toEqual([]);
  });

  it("the next call waits for an answer that is an error too", async () => {
    const settled: number[] = [];
    const { store, calls } = fakeStore(
      DATA,
      Object.fromEntries(
        CALLS_R1.map((_call, place) => [
          place,
          () =>
            new Promise((resolve) => {
              setImmediate(() => {
                settled.push(calls.length);
                resolve({ ok: false, error: { kind: "storage" } });
              });
            }),
        ]),
      ),
    );
    await readLoanInterestData(store, LOANS);
    expect(calls).toEqual(CALLS_R1.filter((call) => !call.startsWith("records")));
    // When a call gets its answer, it is still the newest call.
    expect(settled).toEqual([1, 2, 3, 4, 5]);
  });

  it("the accounts come in the order in which the loans name them first, and the loans in their own order", async () => {
    const { result, calls } = await read(DATA, [LOAN_E, LOAN_B, LOAN_A]);
    expect(calls).toEqual([
      ...[`state ${ACC_2}`, `records ${ACC_2}`, `state ${ACC_1}`, `records ${ACC_1}`],
      ...["list loan-e", "list loan-b", "list loan-a"],
    ]);
    expect(result.accounts).toStrictEqual(WHOLE.accounts.toReversed());
    const [a, e, b] = WHOLE.loans;
    expect(result.loans).toStrictEqual([e, b, a]);
  });

  it("an account that every loan names is read once", async () => {
    const { result, calls } = await read(DATA, [LOAN_A, LOAN_B]);
    expect(calls).toEqual([
      ...[`state ${ACC_1}`, `records ${ACC_1}`, "list loan-a", "list loan-b"],
    ]);
    expect(result.accounts).toStrictEqual([WHOLE.accounts[0]]);
  });

  it("without a loan no call is made, and both lists are empty", async () => {
    const { result, calls } = await read(DATA, []);
    expect(result).toStrictEqual({ accounts: [], loans: [] });
    expect(calls).toEqual([]);
  });
});

describe("YR3 the result holds what the three functions give", () => {
  it("records of every status and date, whole and in the order of the store, and the balance that counts for each day", async () => {
    const { result } = await read(DATA);
    expect(result).toStrictEqual(WHOLE);
    // The order of the ids is not that of the dates, so sorting by date would be seen.
    const dates = RECORDS_1.map(({ document }) => (document as Dated).transactionDate);
    expect(dates).not.toEqual(dates.toSorted());
  });

  type Dated = { readonly transactionDate: string };

  it("the same as storedImportedTo, storedRecords and readLoanBalances on the same store", async () => {
    const { result } = await read(DATA);
    const { imports } = fakeStore(DATA).store;
    for (const [i, accountId] of [ACC_1, ACC_2].entries())
      expect(result.accounts[i]).toStrictEqual({
        kind: "read",
        accountId,
        importedTo: okOf(await storedImportedTo(imports, accountId)),
        records: okOf(await storedRecords(imports, accountId)),
      });
    for (const [i, loan] of LOANS.entries())
      expect(result.loans[i]).toStrictEqual({
        kind: "read",
        loanId: loan.id,
        balances: okOf(readLoanBalances(loan, DATA.loans[loan.id] ?? [])),
      });
  });

  it.each<[string, StoredAccount]>([
    ["never imported", NOTHING_STORED],
    ["only incomplete answers", { state: stateOf(null), records: RECORDS_2, balances: [] }],
  ])(
    "an account without an imported day (%s): no records, and they are not read",
    async (_name, stored) => {
      const data = { ...DATA, accounts: { ...DATA.accounts, [ACC_2]: stored } };
      const { result, calls } = await read(data);
      expect(result).toStrictEqual({
        ...WHOLE,
        accounts: [
          WHOLE.accounts[0],
          { kind: "read", accountId: ACC_2, importedTo: null, records: [] },
        ],
      });
      expect(calls).toEqual(CALLS_R1.filter((call) => call !== `records ${ACC_2}`));
    },
  );

  it("an account with an imported day and no records, and a loan without entries", async () => {
    const empty = { state: stateOf("2030-01-20"), records: [], balances: [] };
    const { result, calls } = await read({ accounts: { [ACC_1]: empty }, loans: {} }, [LOAN_A]);
    expect(result).toStrictEqual({
      accounts: [{ kind: "read", accountId: ACC_1, importedTo: "2030-01-20", records: [] }],
      loans: [{ kind: "read", loanId: "loan-a", balances: [] }],
    });
    expect(calls).toEqual([`state ${ACC_1}`, `records ${ACC_1}`, "list loan-a"]);
  });
});

// ---- Failures ----

const MARKER = "SYNTHETIC-MARKER";

/** The whole value as text, also what JSON leaves out: messages, causes and hidden keys. */
const shown = (value: unknown): string =>
  inspect(value, { depth: null, showHidden: true, maxArrayLength: null, maxStringLength: null });

describe("YR4 a store call that fails makes only its account or loan not-read, with storage", () => {
  const PLACES = CALLS_R1.map((call, place) => ({ call, place, id: call.split(" ")[1] ?? "" }));

  /** Reads `DATA` with one answer replaced, and checks the whole result and the later calls. */
  async function expectStorage(
    { call, place, id }: (typeof PLACES)[number],
    answer: () => Promise<unknown>,
    name: string,
  ): Promise<void> {
    const { result, calls } = await read(DATA, LOANS, { [place]: answer });
    expect(result, name).toStrictEqual(wholeWithout(id, "storage"));
    expect(calls, name).toEqual(callsAfterFailureOf(call));
    expect(shown(result), name).not.toContain(MARKER);
  }

  it.each(PLACES)("$call gives an error", async (at) => {
    for (const kind of ["storage", "not-found", "already-exists", "revision-conflict"]) {
      const error = { kind, message: MARKER, cause: new Error(MARKER) };
      await expectStorage(at, () => Promise.resolve({ ok: false, error }), kind);
    }
  });

  it.each(PLACES)("$call throws", async (at) => {
    const answer = (): never => {
      throw new RangeError(MARKER);
    };
    await expectStorage(at, answer, "RangeError");
  });

  it.each(PLACES)("$call rejects, whatever it rejects with", async (at) => {
    // What is rejected is never an answer, also when it looks like one.
    const lookalike = { kind: "stored-invalid", message: MARKER };
    for (const reason of [new Error(MARKER), MARKER, undefined, null, lookalike]) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store must not be trusted
      const answer = () => Promise.reject(reason);
      await expectStorage(at, answer, inspect(reason));
    }
  });

  it("every call fails: every account and every loan is not-read, in its place", async () => {
    const answer = () => Promise.reject(new Error(MARKER));
    const { result } = await read(
      DATA,
      LOANS,
      Object.fromEntries(CALLS_R1.map((_call, place) => [place, answer])),
    );
    const error = "storage";
    expect(result).toStrictEqual({
      accounts: [ACC_1, ACC_2].map((accountId) => ({ kind: "not-read", accountId, error })),
      loans: ["loan-a", "loan-e", "loan-b"].map((loanId) => ({ kind: "not-read", loanId, error })),
    });
  });
});

describe("YR5 stored data that opens but is not valid gives stored-invalid for its account or loan only", () => {
  it("R2: the whole result and its calls", async () => {
    const { result, calls } = await read(DATA_R2);
    expect(result).toStrictEqual(RESULT_R2);
    expect(calls).toEqual(CALLS_R1.filter((call) => call !== `records ${ACC_2}`));
  });

  it("R2 when the state of acc-001 gives an error, throws or rejects: only that account changes", async () => {
    const failures: readonly (() => Promise<unknown>)[] = [
      () => Promise.resolve({ ok: false, error: { kind: "storage" } }),
      () => {
        throw new Error(MARKER);
      },
      () => Promise.reject(new Error(MARKER)),
    ];
    for (const answer of failures) {
      const { result, calls } = await read(DATA_R2, LOANS, { 0: answer });
      expect(result).toStrictEqual({
        ...RESULT_R2,
        accounts: [{ kind: "not-read", accountId: ACC_1, error: "storage" }, RESULT_R2.accounts[1]],
      });
      expect(calls).toEqual([`state ${ACC_1}`, `state ${ACC_2}`, ...CALLS_R1.slice(4)]);
    }
  });

  const WRONG = { note: MARKER };
  const withAccount = (id: string, over: Partial<StoredAccount>): StoredData => ({
    ...DATA,
    accounts: { ...DATA.accounts, [id]: { ...(DATA.accounts[id] ?? NOTHING_STORED), ...over } },
  });
  const withLoan = (id: string, ...added: readonly unknown[]): StoredData => ({
    ...DATA,
    loans: { ...DATA.loans, [id]: [...(DATA.loans[id] ?? []), ...added] },
  });

  const CASES: readonly (readonly [string, StoredData, Call])[] = [
    ["a state", withAccount(ACC_1, { state: WRONG }), `state ${ACC_1}`],
    [
      "a state whose imported day does not exist",
      withAccount(ACC_2, { state: { ...stateOf(null), importedTo: "2030-02-30" } }),
      `state ${ACC_2}`,
    ],
    [
      "a record, after valid ones",
      withAccount(ACC_1, { records: [...RECORDS_1, { id: "synthetic-id", document: WRONG }] }),
      `records ${ACC_1}`,
    ],
    [
      "a record with a key too many",
      withAccount(ACC_2, {
        records: [
          { id: P.id, document: { ...(P.document as object), accountId: ACC_2, ...WRONG } },
        ],
      }),
      `records ${ACC_2}`,
    ],
    ["records of another account", withAccount(ACC_2, { records: [P] }), `records ${ACC_2}`],
    ["a loan document, after valid ones", withLoan("loan-a", WRONG), "list loan-a"],
    [
      "a loan document of another loan",
      withLoan("loan-e", loanDocument(MARKER, "2030-01-31", 1)),
      "list loan-e",
    ],
    [
      "a loan document with a debt below 0",
      withLoan("loan-b", loanDocument("loan-b", "2030-01-31", -1)),
      "list loan-b",
    ],
  ];

  it.each(CASES)("%s", async (_name, data, call) => {
    const { result, calls } = await read(data);
    expect(result).toStrictEqual(wholeWithout(call.split(" ")[1] ?? "", "stored-invalid"));
    expect(calls).toEqual(callsAfterFailureOf(call));
    expect(shown(result)).not.toContain(MARKER);
  });

  it("a not-read element has exactly its three keys, hidden ones included", async () => {
    const wrongState = withAccount(ACC_1, { state: WRONG });
    const error = { kind: "storage", message: MARKER };
    // Place 1 is the state of acc-002, because the records of acc-001 are not read.
    const { result } = await read({ ...wrongState, loans: { "loan-a": [WRONG] } }, LOANS, {
      1: () => Promise.resolve({ ok: false, error }),
      3: () => Promise.reject(new Error(MARKER)),
    });
    const notRead = [...result.accounts, ...result.loans].filter(({ kind }) => kind === "not-read");
    expect(notRead).toStrictEqual([
      { kind: "not-read", accountId: ACC_1, error: "stored-invalid" },
      { kind: "not-read", accountId: ACC_2, error: "storage" },
      { kind: "not-read", loanId: "loan-a", error: "stored-invalid" },
      { kind: "not-read", loanId: "loan-e", error: "storage" },
    ]);
    for (const element of notRead) expect(Reflect.ownKeys(element)).toHaveLength(3);
    expect(shown(result)).not.toContain(MARKER);
  });
});

// ---- Invariants ----

const LIMIT_MS = 60_000;
/** The largest amount that src/ingest accepts (src/ingest/SPEC.md § Amounts). */
const MAX_RECORD = Math.floor(Number.MAX_SAFE_INTEGER / 2);

type Failure = "error" | "throws" | "rejects";
const ANSWER_OF: Readonly<Record<Failure, () => Promise<unknown>>> = {
  error: () => Promise.resolve({ ok: false, error: { kind: "storage" } }),
  throws: () => {
    throw new Error(MARKER);
  },
  rejects: () => Promise.reject(new Error(MARKER)),
};

type World = {
  readonly loans: readonly LoanConfig[];
  readonly data: StoredData;
  /** The calls that fail when they are made, and how. */
  readonly failures: ReadonlyMap<Call, Failure>;
};

// "20" and "3" are valid ids, and an object that is used as a map would give them in another order.
const ACCOUNT_IDS = [ACC_1, "20", "3"] as const;
const LOAN_IDS = ["loan-b", "20", "loan-a", "3"] as const;

/** Most calls do not fail, and most documents are valid. */
const failureArb = fc.option(fc.constantFrom<Failure>("error", "throws", "rejects"), { freq: 4 });
const validArb = fc.integer({ min: 0, max: 4 }).map((n) => n > 0);

const storedAccountArb = fc.record({
  state: fc.oneof(
    { weight: 1, arbitrary: fc.constantFrom("never", "incomplete", "invalid") },
    { weight: 3, arbitrary: fc.constantFrom("2029-12-31", "2030-01-20", "9999-12-31") },
  ),
  amounts: fc.array(
    fc.oneof(fc.constantFrom(-MAX_RECORD, 0, MAX_RECORD), fc.integer({ min: -9_999, max: 9_999 })),
    { maxLength: 3 },
  ),
  valid: validArb,
  stateFailure: failureArb,
  recordsFailure: failureArb,
});

const storedLoanArb = fc.record({
  entries: fc.array(
    fc.record({
      day: fc.constantFrom("2029-11-30", "2029-12-31", "9999-12-31"),
      balance: fc.option(fc.oneof(fc.constantFrom(0, Number.MAX_SAFE_INTEGER), fc.nat(1_000_000))),
    }),
    { maxLength: 4 },
  ),
  valid: validArb,
  failure: failureArb,
});

const worldArb: fc.Arbitrary<World> = fc
  .record({
    loans: fc.uniqueArray(
      fc.record({ id: fc.constantFrom(...LOAN_IDS), account: fc.constantFrom(...ACCOUNT_IDS) }),
      { selector: ({ id }) => id, maxLength: LOAN_IDS.length },
    ),
    accounts: fc.tuple(storedAccountArb, storedAccountArb, storedAccountArb),
    entries: fc.tuple(storedLoanArb, storedLoanArb, storedLoanArb, storedLoanArb),
  })
  .map(({ loans, accounts, entries }) => {
    const failures = new Map<Call, Failure>();
    const fails = (call: Call, failure: Failure | null) => {
      if (failure !== null) failures.set(call, failure);
    };
    const storedAccounts: Record<string, StoredAccount> = {};
    for (const [i, { state, amounts, valid, stateFailure, recordsFailure }] of accounts.entries()) {
      const id = ACCOUNT_IDS[i] ?? expect.fail("more accounts than ids");
      fails(`state ${id}`, stateFailure);
      fails(`records ${id}`, recordsFailure);
      if (state === "never") continue;
      const records = amounts.map((amount, k) => storedBooked(id, "2030-01-15", amount, k));
      storedAccounts[id] = {
        state:
          state === "invalid" ? { note: MARKER } : stateOf(state === "incomplete" ? null : state),
        records: byId(valid ? records : [...records, { id: "x", document: { note: MARKER } }]),
        balances: [],
      };
    }
    const storedLoans: Record<string, readonly unknown[]> = {};
    for (const [i, { entries: added, valid, failure }] of entries.entries()) {
      const id = LOAN_IDS[i] ?? expect.fail("more loans than ids");
      fails(`list ${id}`, failure);
      const valids = added.map(({ day, balance }) => loanDocument(id, day, balance));
      storedLoans[id] = valid ? valids : [...valids, { note: MARKER }];
    }
    return {
      loans: loans.map(({ id, account }) => loanWith(id, account)),
      data: { accounts: storedAccounts, loans: storedLoans },
      failures,
    };
  });

/** The calls and the result by the table and the rules of § Reading, from the three functions themselves. */
async function expectedOf({ loans, data, failures }: World) {
  const calls: Call[] = [];
  /** Notes the call, and tells whether it fails. */
  const failsAt = (call: Call): boolean => {
    calls.push(call);
    return failures.has(call);
  };
  const { imports } = fakeStore(data).store;
  const notRead = (key: "accountId" | "loanId", id: string, error: ReadErrorName) => ({
    kind: "not-read",
    [key]: id,
    error,
  });
  const accounts: unknown[] = [];
  for (const id of new Set(loans.map(({ detection }) => detection.from_account))) {
    if (failsAt(`state ${id}`)) {
      accounts.push(notRead("accountId", id, "storage"));
      continue;
    }
    const day = await storedImportedTo(imports, id);
    if (!day.ok) {
      accounts.push(notRead("accountId", id, "stored-invalid"));
      continue;
    }
    const element = { kind: "read", accountId: id, importedTo: day.value };
    if (day.value === null) {
      accounts.push({ ...element, records: [] });
      continue;
    }
    if (failsAt(`records ${id}`)) {
      accounts.push(notRead("accountId", id, "storage"));
      continue;
    }
    const records = await storedRecords(imports, id);
    accounts.push(
      records.ok
        ? { ...element, records: records.value }
        : notRead("accountId", id, "stored-invalid"),
    );
  }
  const balancesOf: unknown[] = [];
  for (const loan of loans) {
    if (failsAt(`list ${loan.id}`)) {
      balancesOf.push(notRead("loanId", loan.id, "storage"));
      continue;
    }
    const balances = readLoanBalances(loan, data.loans[loan.id] ?? []);
    balancesOf.push(
      balances.ok
        ? { kind: "read", loanId: loan.id, balances: balances.value }
        : notRead("loanId", loan.id, "stored-invalid"),
    );
  }
  return { calls, result: { accounts, loans: balancesOf } };
}

describe("§ Invariants", () => {
  it(
    "it only reads, never rejects and changes no argument; every account and loan has its one place, and a failure changes only its own",
    async () => {
      const seen = {
        ...{ "account with a day": 0, "account without a day": 0, "loan read": 0 },
        ...{ "account storage": 0, "account stored-invalid": 0 },
        ...{ "loan storage": 0, "loan stored-invalid": 0 },
        ...{ "account of two loans": 0, "no loan": 0 },
      };
      await fc.assert(
        fc.asyncProperty(worldArb, async (world) => {
          const { loans, data, failures } = world;
          const expected = await expectedOf(world);
          const answers: Answers = Object.fromEntries(
            expected.calls.flatMap((call, place) => {
              const failure = failures.get(call);
              return failure === undefined ? [] : [[place, ANSWER_OF[failure]]];
            }),
          );
          // `read` freezes the loans and the stored data, so a change of either would throw.
          const { result, calls, overlaps } = await read(data, loans, answers);
          expect(calls).toEqual(expected.calls);
          expect(overlaps).toEqual([]);
          expect(result).toStrictEqual(expected.result);

          const named = loans.map(({ detection }) => detection.from_account);
          expect(result.accounts.map(({ accountId }) => accountId)).toEqual([...new Set(named)]);
          expect(result.loans.map(({ loanId }) => loanId)).toEqual(loans.map(({ id }) => id));
          expect(shown(result)).not.toContain(MARKER);

          if (loans.length === 0) seen["no loan"] += 1;
          if (new Set(named).size < named.length) seen["account of two loans"] += 1;
          for (const a of result.accounts) {
            if (a.kind === "not-read") seen[`account ${a.error}`] += 1;
            else seen[a.importedTo === null ? "account without a day" : "account with a day"] += 1;
          }
          for (const l of result.loans)
            if (l.kind === "not-read") seen[`loan ${l.error}`] += 1;
            else seen["loan read"] += 1;
        }),
        { seed: 2_131, numRuns: 300 },
      );
      for (const [name, count] of Object.entries(seen)) expect(count, name).toBeGreaterThan(0);
    },
    LIMIT_MS,
  );
});
