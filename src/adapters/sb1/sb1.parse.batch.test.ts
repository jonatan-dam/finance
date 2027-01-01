// T180 SB1 adapter, parsing: why an answer is not complete, and the batch as a whole (SPEC.md § What the parser
// says of an incomplete answer and § Parsing, Batch; acceptance criteria SP7 with the examples P7, and SP8).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  DEBIT_POSITIVE,
  DEFAULT_PROFILE,
  deepFreeze,
  expectSkipped,
  item,
  type Members,
  parsed,
  parseText,
  rawTransactions,
  RULES,
  stored,
} from "../../../tests/helpers/sb1-parse.js";
import { parseTransactions } from "./index.js";
import type { Sb1Incomplete, SkippedItem } from "./index.js";

type Case = {
  readonly what: string;
  readonly text: string;
  readonly incomplete: readonly Sb1Incomplete[];
  readonly skipped?: readonly SkippedItem[];
  /** How many transactions there are. */
  readonly count: number;
};

const NO_AMOUNT_NO_DATE = item({ amount: undefined, date: undefined });
const errors = (value: string | undefined) => ({ more: { errors: value } });

const CASES: readonly Case[] = [
  { what: "P7: one item", text: stored([item()]), incomplete: [], count: 1 },
  { what: "P7: errors []", text: stored([item()], errors("[]")), incomplete: [], count: 1 },
  { what: "errors null", text: stored([item()], errors("null")), incomplete: [], count: 1 },
  {
    what: 'P7: errors "E"',
    text: stored([item()], errors('"E"')),
    incomplete: ["errors"],
    count: 1,
  },
  ...['["E"]', '""', "{}", "0", "false", "[null]"].map((value) => ({
    what: `errors ${value}`,
    text: stored([item()], errors(value)),
    incomplete: ["errors"] as const,
    count: 1,
  })),
  {
    what: "errors and no item",
    text: stored([], errors('["E"]')),
    incomplete: ["errors"],
    count: 0,
  },
  {
    what: "longer 2 and one item",
    text: stored([item()], { longer: "2" }),
    incomplete: [],
    count: 1,
  },
  {
    what: "P7: longer 2 and two items",
    text: stored([item(), item()], { longer: "2" }),
    incomplete: ["not-shown"],
    count: 2,
  },
  {
    what: "P7: longer 2 and three items",
    text: stored([item(), item(), item()], { longer: "2" }),
    incomplete: ["not-shown"],
    count: 3,
  },
  {
    what: "longer null and one item",
    text: stored([item()], { longer: "null" }),
    incomplete: ["not-shown"],
    count: 1,
  },
  {
    what: "longer null and no item",
    text: stored([], { longer: "null" }),
    incomplete: [],
    count: 0,
  },
  {
    what: "longer 0 and no item",
    text: stored([], { longer: "0" }),
    incomplete: [],
    count: 0,
  },
  {
    what: "P7: an item without amount and date",
    text: stored([NO_AMOUNT_NO_DATE]),
    incomplete: ["skipped"],
    skipped: [{ index: 0, reason: "amount" }],
    count: 0,
  },
  {
    what: "two skipped items around a good one: named once, both listed",
    text: stored([item({ bookingStatus: "7" }), item(), item({ date: "7" })]),
    incomplete: ["skipped"],
    skipped: [
      { index: 0, reason: "status" },
      { index: 2, reason: "date" },
    ],
    count: 1,
  },
  {
    what: "longer 2 and two items, one of them skipped: every item of the list counts",
    text: stored([item(), item({ amount: "null" })], { longer: "2" }),
    incomplete: ["not-shown", "skipped"],
    skipped: [{ index: 1, reason: "amount" }],
    count: 1,
  },
  {
    what: "P7: errors and an item with the status X, in the order of the type",
    text: stored([item({ bookingStatus: '"X"' })], errors('["E"]')),
    incomplete: ["errors", "skipped"],
    skipped: [{ index: 0, reason: "status" }],
    count: 0,
  },
  {
    what: "P7: longer 1 and an item with the status X, in the order of the type",
    text: stored([item({ bookingStatus: '"X"' })], { longer: "1" }),
    incomplete: ["not-shown", "skipped"],
    skipped: [{ index: 0, reason: "status" }],
    count: 0,
  },
  {
    what: "errors and longer null: an answer with errors is not judged for a cut",
    text: stored([item()], { longer: "null", ...errors('["E"]') }),
    incomplete: ["errors"],
    count: 1,
  },
];

describe("SP7 incomplete", () => {
  it.each(CASES)("$what gives $incomplete", ({ text, incomplete, skipped = [], count }) => {
    const result = parsed(parseText(text));
    expect(result.incomplete).toStrictEqual(incomplete);
    expect(result.skipped).toStrictEqual(skipped);
    expect(result.batch.transactions).toHaveLength(count);
    expect(result.batch.pendingComplete).toBe(incomplete.length === 0);
  });

  it("pendingComplete is false for every answer when the rule is false, and nothing else changes", () => {
    for (const { what, text } of CASES) {
      const known = parsed(parseText(text));
      const unknown = parsed(parseText(text, DEFAULT_PROFILE, { pendingComplete: false }));
      expect(unknown, what).toStrictEqual({
        ...known,
        batch: { ...known.batch, pendingComplete: false },
      });
    }
  });
});

describe("SP7 an item with several faults is skipped once, with the first reason", () => {
  const BAD = {
    status: { bookingStatus: '"X"' },
    amount: { amount: "12.345" },
    currency: { currencyCode: '"EUR"' },
    date: { date: "null" },
  } as const satisfies Record<SkippedItem["reason"], Members>;

  it.each([
    { faults: ["status", "amount", "currency", "date"], reason: "status" },
    { faults: ["status", "amount"], reason: "status" },
    { faults: ["status", "currency"], reason: "status" },
    { faults: ["status", "date"], reason: "status" },
    { faults: ["amount", "currency", "date"], reason: "amount" },
    { faults: ["amount", "currency"], reason: "amount" },
    { faults: ["amount", "date"], reason: "amount" },
    { faults: ["currency", "date"], reason: "currency" },
  ] as const)("$faults gives $reason", ({ faults, reason }) => {
    const over = Object.assign({}, ...faults.map((fault) => BAD[fault])) as Members;
    expectSkipped(item(over), reason);
  });
});

describe("SP8 the batch", () => {
  const day = (instant: string): Members => ({ date: String(Date.parse(instant)) });
  /** Not in the order of the days or the amounts; the first and the last are outside the window. */
  const ITEMS = [
    item({ ...day("2026-04-02T10:00:00Z"), amount: "3" }),
    item({ ...day("2026-03-20T10:00:00Z"), amount: "-1", bookingStatus: '"PENDING"' }),
    item({ amount: "null" }),
    item({ ...day("2026-03-25T10:00:00Z"), amount: "2" }),
    item({ ...day("2026-03-25T10:00:00Z"), amount: "2" }),
    item({ date: "null" }),
    item({ ...day("2026-02-27T10:00:00Z"), amount: "-4" }),
  ];
  const RAW = {
    accountId: "acc-other",
    window: { from: "2026-03-02", to: "2026-03-30" },
    pages: [stored(ITEMS, { from: '"2026-03-02"', to: '"2026-03-30"' })],
  };

  it("window, accountId and rawRef are those passed in, in the batch and in every transaction", () => {
    const { batch } = parsed(parseTransactions(RAW, "raw-other", DEFAULT_PROFILE, RULES));
    expect(batch.accountId).toBe("acc-other");
    expect(batch.window).toStrictEqual({ from: "2026-03-02", to: "2026-03-30" });
    expect(Object.keys(batch).sort()).toEqual([
      ...["accountId", "pendingComplete", "transactions", "window"],
    ]);
    expect(batch.transactions.map((t) => [t.accountId, t.rawRef])).toEqual(
      Array.from({ length: 5 }, () => ["acc-other", "raw-other"]),
    );
  });

  it("the transactions are in the order of the answer, also those outside the window, and equal ones stay", () => {
    const { batch, skipped } = parsed(parseTransactions(RAW, "raw-1", DEFAULT_PROFILE, RULES));
    expect(batch.transactions.map((t) => [t.transactionDate, t.status, t.amount])).toEqual([
      ["2026-04-02", "booked", 300],
      ["2026-03-20", "pending", -100],
      ["2026-03-25", "booked", 200],
      ["2026-03-25", "booked", 200],
      ["2026-02-27", "booked", -400],
    ]);
    expect(skipped).toStrictEqual([
      { index: 2, reason: "amount" },
      { index: 5, reason: "date" },
    ]);
  });

  it("the same input gives a deep-equal result, and the input is not changed", () => {
    const raw = deepFreeze(structuredClone(RAW));
    const profile = deepFreeze(structuredClone(DEBIT_POSITIVE));
    const rules = Object.freeze({ pendingComplete: true });
    const first = parseTransactions(raw, "raw-1", profile, rules);
    expect(first.ok).toBe(true);
    expect(parseTransactions(raw, "raw-1", profile, rules)).toStrictEqual(first);
    expect(raw).toStrictEqual(RAW);
    expect(profile).toStrictEqual(DEBIT_POSITIVE);
  });

  it("of the profile only amount_sign is read", () => {
    const other = {
      consent_days: 1,
      dedup_fields: ["description"],
      pending_has_stable_id: true,
      stable_id_field: "title",
      amount_sign: "debit_negative",
      booking_date_field: "value_date",
      balance_type: "availableBalance",
    } as const;
    const raw = rawTransactions(stored(ITEMS));
    expect(parsed(parseTransactions(raw, "raw-1", other, RULES))).toStrictEqual(
      parsed(parseTransactions(raw, "raw-1", DEFAULT_PROFILE, RULES)),
    );
  });
});
