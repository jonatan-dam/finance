// T173 planner baseline: `readBaselineData` (src/planner-baseline/SPEC.md § Reading). Criteria RD1 to RD4, RD6 with
// example E4, and the invariants of the second part about the reading. RD5 and the real store are in
// planner-baseline.reading-store.test.ts. Console is spied in every test. Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Call,
  CARD,
  CARD_WITHOUT_RULES,
  cardRow,
  CHECK,
  CHECKING,
  fakeStore,
  loanDocument,
  OTHER,
  PROFILE,
  readingConfig,
  SAVINGS,
  storedBooked,
  type StoredData,
} from "../../tests/helpers/baseline-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze, errorOf, unwrap } from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { NOTHING_STORED, stateOf, storedUnbooked } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards } from "../../tests/helpers/scenarios.js";
import type { AccountConfig, InstanceConfig, LoanConfig } from "../config/index.js";
import type { BaselineDataError, CardBalance } from "./index.js";
import { readBaselineData } from "./index.js";

installGuards();

const CONFIG = readingConfig();

const RECORDS = {
  [CHECKING]: [
    storedBooked(CHECKING, "2026-04-01", -10_000, 0),
    storedBooked(CHECKING, "2026-04-02", 20_000, 1),
    storedUnbooked(CHECKING, "pending", -300, "synthetic-raw"),
    storedUnbooked(CHECKING, "vanished", -400, "synthetic-raw"),
  ],
  [CARD]: [storedBooked(CARD, "2026-04-03", -30_000, 2)],
  [OTHER]: [storedBooked(OTHER, "2026-04-04", 40_000, 3)],
};

/** Nothing is stored for `SAVINGS` and for `loan-002`. */
const DATA: StoredData = {
  accounts: {
    [CHECKING]: { state: stateOf("2026-05-09"), records: RECORDS[CHECKING], balances: [] },
    [CARD]: {
      state: stateOf("2026-05-08"),
      records: RECORDS[CARD],
      balances: [cardRow(CARD, [1, "2026-05-08", "ITAV", -250_000])],
    },
    // A state without an imported day, next to records.
    [OTHER]: { state: stateOf(null), records: RECORDS[OTHER], balances: [] },
  },
  loans: {
    "loan-001": [
      loanDocument("loan-001", "2026-04-30", 13_000_000),
      loanDocument("loan-001", "2026-03-31", 14_000_000),
      loanDocument("loan-001", "2026-04-30", 12_000_000),
      loanDocument("loan-001", "2026-02-28", 15_000_000),
      loanDocument("loan-001", "2026-02-28", null),
    ],
  },
};

/** Every store call for `CONFIG`, in the order of the table in § Reading, with the `part` and `id` of its failure. */
const READS: readonly (readonly [Call, BaselineDataError["part"], string])[] = [
  [`state ${CHECKING}`, "imported-day", CHECKING],
  [`records ${CHECKING}`, "records", CHECKING],
  [`state ${SAVINGS}`, "imported-day", SAVINGS],
  [`records ${SAVINGS}`, "records", SAVINGS],
  [`state ${CARD}`, "imported-day", CARD],
  [`records ${CARD}`, "records", CARD],
  [`state ${OTHER}`, "imported-day", OTHER],
  [`records ${OTHER}`, "records", OTHER],
  [`state ${CARD_WITHOUT_RULES}`, "imported-day", CARD_WITHOUT_RULES],
  [`records ${CARD_WITHOUT_RULES}`, "records", CARD_WITHOUT_RULES],
  ["list loan-001", "loan-balances", "loan-001"],
  ["list loan-002", "loan-balances", "loan-002"],
  [`balances ${CARD}`, "card-balance", CARD],
  [`state ${CARD}`, "card-balance", CARD],
];
const CALLS = READS.map(([call]) => call);

/** Reads `data`, where the calls at the places of `answers` get those answers. */
async function read(
  data: StoredData,
  config: InstanceConfig = CONFIG,
  answers: Parameters<typeof fakeStore>[1] = {},
) {
  const { store, calls, overlaps } = fakeStore(data, answers);
  const result = await readBaselineData(store, deepFreeze(config));
  return { result, calls, overlaps };
}

const cardsOf = async (data: StoredData, config = CONFIG): Promise<readonly CardBalance[]> =>
  unwrap((await read(data, config)).result).cards;

describe("RD1 one entry per account, loan and card, in config order, as the stored data says", () => {
  it("accounts of every kind, on and off budget, also one that was never imported", async () => {
    const { accounts } = unwrap((await read(DATA)).result);
    const documents = (id: keyof typeof RECORDS) => RECORDS[id].map(({ document }) => document);
    expect(accounts).toStrictEqual([
      { accountId: CHECKING, importedTo: "2026-05-09", records: documents(CHECKING) },
      { accountId: SAVINGS, importedTo: null, records: [] },
      { accountId: CARD, importedTo: "2026-05-08", records: documents(CARD) },
      { accountId: OTHER, importedTo: null, records: documents(OTHER) },
      { accountId: CARD_WITHOUT_RULES, importedTo: null, records: [] },
    ]);
  });

  it("the balance that counts for each day of a loan, by day, and none for a loan without entries", async () => {
    const { loans } = unwrap((await read(DATA)).result);
    expect(loans).toStrictEqual([
      {
        loanId: "loan-001",
        balances: [
          { loanId: "loan-001", day: "2026-03-31", balance: 14_000_000 },
          { loanId: "loan-001", day: "2026-04-30", balance: 12_000_000 },
        ],
      },
      { loanId: "loan-002", balances: [] },
    ]);
  });

  it("one card per account of kind credit_card, on and off budget", async () => {
    expect(await cardsOf(DATA)).toStrictEqual([
      { kind: "balance", accountId: CARD, day: "2026-05-08", owed: 250_000 },
      { kind: "unknown", accountId: CARD_WITHOUT_RULES, reason: "not-configured" },
    ]);
  });

  it("another order in the config gives that order in each list", async () => {
    const config: InstanceConfig = {
      ...CONFIG,
      accounts: CONFIG.accounts.toReversed(),
      loans: CONFIG.loans.toReversed(),
    };
    const value = unwrap((await read(DATA, config)).result);
    expect(value.accounts.map(({ accountId }) => accountId)).toEqual([
      ...[CARD_WITHOUT_RULES, OTHER, CARD, SAVINGS, CHECKING],
    ]);
    expect(value.loans.map(({ loanId }) => loanId)).toEqual(["loan-002", "loan-001"]);
    expect(value.cards.map(({ accountId }) => accountId)).toEqual([CARD_WITHOUT_RULES, CARD]);
  });

  it("without accounts and loans the three lists are empty and nothing is read", async () => {
    const { result, calls } = await read(DATA, { ...CONFIG, accounts: [], loans: [] });
    expect(result).toStrictEqual({ ok: true, value: { accounts: [], loans: [], cards: [] } });
    expect(calls).toEqual([]);
  });
});

describe("RD2 the store calls come one at a time, in the order of § Reading", () => {
  it("the day and the records of each account, then each loan, then each card with rules; nothing else", async () => {
    const { result, calls, overlaps } = await read(DATA);
    expect(result.ok).toBe(true);
    expect(calls).toEqual(CALLS);
    expect(overlaps).toEqual([]);
  });

  it("the balances of a card without rules, and of an account that is no card, are not read", async () => {
    const { calls } = await read(DATA);
    expect(calls.filter((call) => call.startsWith("balances"))).toEqual([`balances ${CARD}`]);
    const pending = readingConfig({ [`${CHECK}.includes_pending`]: true });
    expect((await read(DATA, pending)).calls).toEqual(CALLS.slice(0, -2));
  });
});

const failed = (kind: BaselineDataError["kind"], place: number) => {
  const [, part, id] = READS[place] ?? expect.fail("no such call");
  return { ok: false, error: { kind, part, id } } as const;
};

describe("RD3 a store call that fails gives storage with its part and id, and ends the read", () => {
  const places = READS.map(([call, part], place) => ({ call, part, place }));

  it.each(places)("$call ($part) gives an error", async ({ place }) => {
    for (const kind of ["storage", "not-found", "already-exists", "revision-conflict"]) {
      const answer = () => Promise.resolve({ ok: false, error: { kind } });
      const { result, calls } = await read(DATA, CONFIG, { [place]: answer });
      expect(result, kind).toStrictEqual(failed("storage", place));
      expect(calls, kind).toEqual(CALLS.slice(0, place + 1));
    }
  });

  it.each(places)("$call ($part) throws", async ({ place }) => {
    const answer = (): never => {
      throw new RangeError("SYNTHETIC-MARKER");
    };
    const { result, calls } = await read(DATA, CONFIG, { [place]: answer });
    expect(result).toStrictEqual(failed("storage", place));
    expect(calls).toEqual(CALLS.slice(0, place + 1));
  });

  it.each(places)("$call ($part) rejects, whatever it rejects with", async ({ place }) => {
    for (const reason of [new Error("SYNTHETIC-MARKER"), "SYNTHETIC-MARKER", undefined]) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store must not be trusted
      const answer = () => Promise.reject(reason);
      const { result, calls } = await read(DATA, CONFIG, { [place]: answer });
      expect(result, String(reason)).toStrictEqual(failed("storage", place));
      expect(calls, String(reason)).toEqual(CALLS.slice(0, place + 1));
    }
  });
});

describe("RD4 stored data that is not valid gives stored-invalid with its part and id, and ends the read", () => {
  const placeOf = (call: Call) => CALLS.indexOf(call);
  const WRONG = { note: "synthetic, not a valid document" };
  const withAccount = (id: string, over: Partial<StoredData["accounts"][string]>): StoredData => ({
    ...DATA,
    accounts: { ...DATA.accounts, [id]: { ...(DATA.accounts[id] ?? NOTHING_STORED), ...over } },
  });
  const withLoan = (id: string, ...documents: readonly unknown[]): StoredData => ({
    ...DATA,
    loans: { ...DATA.loans, [id]: documents },
  });
  const otherDay = cardRow(CARD, [2, "2026-05-07", "OTHR", -1]);

  const CASES: readonly (readonly [string, StoredData, Call])[] = [
    [
      "a state of an account on budget",
      withAccount(CHECKING, { state: WRONG }),
      `state ${CHECKING}`,
    ],
    [
      "a state of an account off budget",
      withAccount(SAVINGS, { state: WRONG }),
      `state ${SAVINGS}`,
    ],
    [
      "a state with a day that does not exist",
      withAccount(OTHER, { state: { ...stateOf(null), importedTo: "2026-02-30" } }),
      `state ${OTHER}`,
    ],
    [
      "a record, after a valid one",
      withAccount(CHECKING, {
        records: [...RECORDS[CHECKING], { id: "synthetic-id", document: WRONG }],
      }),
      `records ${CHECKING}`,
    ],
    [
      "a record of another account",
      withAccount(OTHER, { records: RECORDS[CARD] }),
      `records ${OTHER}`,
    ],
    ["a loan document", withLoan("loan-001", WRONG), "list loan-001"],
    [
      "a loan document of another loan",
      withLoan("loan-002", loanDocument("loan-001", "2026-04-30", 1)),
      "list loan-002",
    ],
    [
      "a card balance",
      withAccount(CARD, { balances: [{ day: "2026-05-08", document: WRONG }] }),
      `balances ${CARD}`,
    ],
    [
      "a card balance of a type that is not used",
      withAccount(CARD, {
        balances: [{ ...otherDay, document: { ...otherDay.document, amount: 1.5 } }],
      }),
      `balances ${CARD}`,
    ],
  ];

  it.each(CASES)("%s", async (_name, data, call) => {
    const { result, calls } = await read(data);
    expect(result).toStrictEqual(failed("stored-invalid", placeOf(call)));
    expect(calls).toEqual(CALLS.slice(0, placeOf(call) + 1));
  });

  it("a state that is not valid at only the second read of a card's imported day has the part card-balance", async () => {
    const last = CALLS.length - 1;
    const answer = () => Promise.resolve({ ok: true, value: { revision: 3, state: WRONG } });
    const { result, calls } = await read(DATA, CONFIG, { [last]: answer });
    expect(result).toStrictEqual({
      ok: false,
      error: { kind: "stored-invalid", part: "card-balance", id: CARD },
    });
    expect(calls).toEqual(CALLS);
  });
});

describe("RD6 the balance of a card (example E4)", () => {
  type Row = Parameters<typeof cardRow>[1];
  const FIRST: readonly Row[] = [
    [1, "2026-04-01", "ITAV", -100_000],
    [2, "2026-05-09", "ITAV", -250_000],
  ];
  const dataOf = (
    rows: readonly Row[],
    {
      referenceDate = null,
      importedTo = "2026-05-09",
    }: { readonly referenceDate?: string | null; readonly importedTo?: string | null } = {},
  ): StoredData => ({
    accounts: {
      [CARD]: {
        state: stateOf(importedTo),
        records: [],
        balances: rows.map((row) => cardRow(CARD, row, referenceDate)),
      },
    },
    loans: {},
  });
  const cardOf = async (data: StoredData, config = CONFIG) =>
    (await cardsOf(data, config)).find(({ accountId }) => accountId === CARD);
  const balance = (day: string, owed: number) => ({ kind: "balance", accountId: CARD, day, owed });
  const unknown = (reason: string) => ({ kind: "unknown", accountId: CARD, reason });
  const POSITIVE = readingConfig({ [`${CHECK}.sign`]: "owed_positive" });

  it.each<[string, readonly Row[], InstanceConfig, ReturnType<typeof balance>]>([
    ["the newer of two", FIRST, CONFIG, balance("2026-05-09", 250_000)],
    [
      "owed_positive leaves the amount as it is",
      [
        [1, "2026-04-01", "ITAV", -100_000],
        [2, "2026-05-09", "ITAV", 250_000],
      ],
      POSITIVE,
      balance("2026-05-09", 250_000),
    ],
    [
      "the bank owes the user of the app",
      [[1, "2026-05-09", "ITAV", 3_000]],
      CONFIG,
      balance("2026-05-09", -3_000),
    ],
    [
      "the bank owes the user of the app, with owed_positive",
      [[1, "2026-05-09", "ITAV", -3_000]],
      POSITIVE,
      balance("2026-05-09", -3_000),
    ],
    ["0 is 0, never -0", [[1, "2026-05-09", "ITAV", 0]], CONFIG, balance("2026-05-09", 0)],
    [
      "another type does not count, although it is newer",
      [
        [1, "2026-05-08", "ITAV", -250_000],
        [2, "2026-05-09", "OTHR", -90_000],
      ],
      CONFIG,
      balance("2026-05-08", 250_000),
    ],
    [
      "the highest number counts, not the latest day",
      [
        [3, "2026-05-08", "ITAV", -250_000],
        [2, "2026-05-09", "ITAV", -100_000],
      ],
      CONFIG,
      balance("2026-05-08", 250_000),
    ],
    [
      "numbers are compared as numbers: 10 is higher than 9",
      [
        [10, "2026-05-08", "ITAV", -250_000],
        [9, "2026-05-09", "ITAV", -100_000],
      ],
      CONFIG,
      balance("2026-05-08", 250_000),
    ],
    [
      "the greatest amount",
      [[1, "2026-05-09", "ITAV", -Number.MAX_SAFE_INTEGER]],
      CONFIG,
      balance("2026-05-09", Number.MAX_SAFE_INTEGER),
    ],
  ])("%s", async (_name, rows, config, expected) => {
    expect(await cardOf(dataOf(rows), config)).toStrictEqual(expected);
  });

  it("a balance_check_from after both days, a tolerance, the reference date and the imported day change nothing", async () => {
    const expected = balance("2026-05-09", 250_000);
    const from = readingConfig({ "accounts[2].balance_check_from": "2026-06-01" });
    expect(from.accounts[2]?.balance_check_from).toBe("2026-06-01");
    expect(await cardOf(dataOf(FIRST), from)).toStrictEqual(expected);
    const tolerance = readingConfig({ "alerts.balance_mismatch_tolerance_ore": 999_999 });
    expect(await cardOf(dataOf(FIRST), tolerance)).toStrictEqual(expected);
    for (const referenceDate of ["2026-01-01", "2026-12-31"])
      expect(await cardOf(dataOf(FIRST, { referenceDate })), referenceDate).toStrictEqual(expected);
    for (const importedTo of [null, "2026-01-01", "2026-12-31"])
      expect(await cardOf(dataOf(FIRST, { importedTo })), String(importedTo)).toStrictEqual(
        expected,
      );
  });

  it("without a balance of the right type: no-balance", async () => {
    const rows: readonly (readonly Row[])[] = [[[1, "2026-05-09", "OTHR", -250_000]], []];
    for (const each of rows)
      expect(await cardOf(dataOf(each))).toStrictEqual(unknown("no-balance"));
    // The type is that of the profile, not a fixed one.
    const other = readingConfig({ [`${PROFILE}.balance_type`]: "OTHR" });
    expect(await cardOf(dataOf(FIRST), other)).toStrictEqual(unknown("no-balance"));
  });

  it("a profile without balance_check: not-configured", async () => {
    const { [CARD]: _card, ...rest } = DATA.accounts;
    expect(_card).toBeDefined();
    const profile = CONFIG.profiles["profile-b"] ?? expect.fail("no profile-b");
    const { balance_check: _check, ...without } = profile;
    expect(_check).toBeDefined();
    const config = { ...CONFIG, profiles: { ...CONFIG.profiles, "profile-b": without } };
    expect(await cardOf(dataOf(FIRST), config)).toStrictEqual(unknown("not-configured"));
    expect(await cardOf({ accounts: rest, loans: {} }, config)).toStrictEqual(
      unknown("not-configured"),
    );
  });

  it("a balance that includes pending items is not shown: balance-includes-pending", async () => {
    const config = readingConfig({ [`${CHECK}.includes_pending`]: true });
    expect(await cardOf(dataOf(FIRST), config)).toStrictEqual(unknown("balance-includes-pending"));
  });
});

// ---- Invariants ----

const LIMIT_MS = 60_000;
const DAYS = ["2026-04-01", "2026-05-08", "2026-05-09"] as const;

type World = {
  readonly config: InstanceConfig;
  readonly data: StoredData;
  /** Which of the calls fails, as a part of all calls; null for none. */
  readonly failAt: number | null;
  readonly rejects: boolean;
};

const worldArb: fc.Arbitrary<World> = fc
  .record({
    kinds: fc.array(
      fc.record({
        kind: fc.constantFrom<AccountConfig["kind"]>("checking", "savings", "credit_card", "other"),
        bank: fc.constantFrom("bank-a", "bank-b"),
        onBudget: fc.boolean(),
        importedTo: fc.option(fc.constantFrom(...DAYS)),
        amounts: fc.array(fc.integer({ min: -1_000_000, max: 1_000_000 }), { maxLength: 3 }),
        owed: fc.array(fc.integer({ min: -1_000_000, max: 1_000_000 }), { maxLength: 3 }),
      }),
      { maxLength: 4 },
    ),
    loans: fc.array(fc.array(fc.option(fc.nat(1_000_000)), { maxLength: 3 }), { maxLength: 3 }),
    failAt: fc.option(fc.nat(1_000)),
    rejects: fc.boolean(),
  })
  .map(({ kinds, loans, failAt, rejects }) => {
    const accounts = kinds.map(({ kind, bank, onBudget }, i) => ({
      id: `acc-${String(i)}`,
      bank,
      nickname: `nickname ${String(i)}`,
      kind,
      on_budget: onBudget,
    }));
    const loanIds = loans.map((_, i) => `loan-${String(i)}`);
    const [template] = CONFIG.loans;
    if (template === undefined) throw new Error("the config has no loan");
    return {
      config: {
        ...CONFIG,
        accounts,
        loans: loanIds.map((id): LoanConfig => ({ ...template, id })),
      },
      data: {
        accounts: Object.fromEntries(
          kinds.map(({ importedTo, amounts, owed }, i) => {
            const id = `acc-${String(i)}`;
            return [
              id,
              {
                state: stateOf(importedTo),
                records: amounts.map((amount, k) =>
                  storedBooked(id, "2026-04-01", amount === 0 ? 1 : amount, k),
                ),
                balances: owed.map((amount, k) =>
                  cardRow(id, [k + 1, DAYS[k] ?? "2026-05-09", "ITAV", amount]),
                ),
              },
            ];
          }),
        ),
        loans: Object.fromEntries(
          loans.map((balances, i) => {
            const id = `loan-${String(i)}`;
            return [id, balances.map((b, k) => loanDocument(id, DAYS[k] ?? "2026-05-09", b))];
          }),
        ),
      },
      failAt,
      rejects,
    };
  });

/** The calls that § Reading names for this config. */
const expectedCalls = ({ accounts, loans }: InstanceConfig): Call[] => [
  ...accounts.flatMap(({ id }) => [`state ${id}`, `records ${id}`]),
  ...loans.map(({ id }) => `list ${id}`),
  ...accounts
    .filter(({ kind, bank }) => kind === "credit_card" && bank === "bank-b")
    .flatMap(({ id }) => [`balances ${id}`, `state ${id}`]),
];

describe("§ Invariants of the second part: the reading", () => {
  it(
    "it only reads, never rejects, gives everything or nothing, and gives the same again",
    async () => {
      const seen = { whole: 0, storage: 0, card: 0, unknown: 0 };
      await fc.assert(
        fc.asyncProperty(worldArb, async ({ config, data, failAt, rejects }) => {
          const all = expectedCalls(config);
          const place = failAt === null || all.length === 0 ? null : failAt % all.length;
          const answer = () =>
            rejects
              ? Promise.reject(new Error("SYNTHETIC-MARKER"))
              : Promise.resolve({ ok: false, error: { kind: "storage" } });
          const answers = place === null ? {} : { [place]: answer };
          const { result, calls, overlaps } = await read(data, config, answers);
          expect(calls).toEqual(place === null ? all : all.slice(0, place + 1));
          expect(overlaps).toEqual([]);
          expect((await read(data, config, answers)).result).toStrictEqual(result);
          if (place !== null) {
            expect(errorOf(result)).toMatchObject({
              kind: "storage",
              id: all[place]?.split(" ")[1],
            });
            seen.storage += 1;
            return;
          }
          const { accounts, loans, cards } = unwrap(result);
          expect(accounts.map(({ accountId }) => accountId)).toEqual(
            config.accounts.map(({ id }) => id),
          );
          expect(loans.map(({ loanId }) => loanId)).toEqual(config.loans.map(({ id }) => id));
          expect(cards.map(({ accountId }) => accountId)).toEqual(
            config.accounts.filter(({ kind }) => kind === "credit_card").map(({ id }) => id),
          );
          seen.whole += 1;
          for (const { kind } of cards) seen[kind === "balance" ? "card" : "unknown"] += 1;
        }),
        { seed: 1_731, numRuns: 300 },
      );
      for (const [name, count] of Object.entries(seen)) expect(count, name).toBeGreaterThan(0);
    },
    LIMIT_MS,
  );

  it("a card balance changes only cards: accounts and loans are the same with any or none", async () => {
    const withBalances = (balances: StoredData["accounts"][string]["balances"]): StoredData => ({
      ...DATA,
      accounts: {
        ...DATA.accounts,
        [CARD]: { ...(DATA.accounts[CARD] ?? NOTHING_STORED), balances },
      },
    });
    const { cards: without, ...none } = unwrap((await read(withBalances([]))).result);
    expect(without[0]).toStrictEqual({ kind: "unknown", accountId: CARD, reason: "no-balance" });
    for (const amount of [-777_777, 0, 888_888]) {
      const data = withBalances([cardRow(CARD, [1, "2026-05-08", "ITAV", amount])]);
      const { cards, ...rest } = unwrap((await read(data)).result);
      expect(cards[0], String(amount)).toMatchObject({ kind: "balance" });
      expect(rest, String(amount)).toStrictEqual(none);
    }
  });
});
