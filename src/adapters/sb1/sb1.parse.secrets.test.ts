// T180 SB1 adapter, parsing: nothing of an answer in an error or in an entry of `skipped`, and nothing sent or
// printed (acceptance criterion SP11). Every text of a stored answer is a marker. The exports, the imports and the
// fixtures of the whole module are in sb1.wiring.test.ts, and the types in sb1.parse.types.test.ts.
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  DEFAULT_PROFILE,
  item,
  ITEM,
  type Members,
  objectText,
  parseBody,
  parseItems,
  parseText,
  RAW_REF,
  RULES,
  stored,
  storedAnswer,
} from "../../../tests/helpers/sb1-parse.js";
import { checkBank, parseTransactions } from "./index.js";

const MARK = "MARKER";
const text = (name: string): string => JSON.stringify(`${MARK}-${name}`);

/** `ITEM` with a marker in every text that the parser does not need, and in the name and value of another member. */
const MARKED: Members = {
  id: text("ID"),
  nonUniqueId: text("NU"),
  description: text("DESCRIPTION"),
  transactionTitle: text("TITLE"),
  remoteAccountName: text("NAME"),
  remoteAccountNumber: text("NUMBER"),
  typeCode: text("TYPE"),
  [`${MARK}-KEY`]: text("VALUE"),
};

/** Fails when JSON.stringify or util.inspect, hidden properties included, shows a marker of `value`. */
function expectNoMarker(value: unknown) {
  const shown = `${JSON.stringify(value)}\n${inspect(value, { showHidden: true, depth: Infinity })}`;
  expect(shown).not.toContain(MARK);
}

describe("SP11 secrecy: skipped items", () => {
  it.each([
    { reason: "status", over: { bookingStatus: text("STATUS") } },
    { reason: "amount", over: { amount: text("AMOUNT") } },
    { reason: "currency", over: { currencyCode: text("CURRENCY") } },
    { reason: "currency", over: { accountCurrency: text("CURRENCY") } },
    { reason: "date", over: { date: text("DATE") } },
  ])("an entry with the reason $reason has only its index and its reason: $over", (row) => {
    const { skipped } = parseItems([item({ ...MARKED, ...row.over })]);
    // toStrictEqual: exactly the two keys.
    expect(skipped).toStrictEqual([{ index: 0, reason: row.reason }]);
    expectNoMarker(skipped);
  });

  it("incomplete holds nothing of the errors of an answer", () => {
    const result = parseText(stored([item(MARKED)], { more: { errors: `[${text("ERROR")}]` } }));
    if (!result.ok) throw new Error("expected a value");
    expect(result.value.incomplete).toStrictEqual(["errors"]);
    expectNoMarker(result.value.incomplete);
  });
});

describe("SP11 secrecy: errors", () => {
  it.each([
    { what: "a text that is not JSON", page: `<${MARK}>`, detail: "json" },
    { what: "a text that is cut off", page: stored([item(MARKED)]).slice(0, -3), detail: "json" },
    { what: "a text", page: text("TEXT"), detail: "shape" },
    {
      what: "a longer",
      page: stored([item(MARKED)], { longer: text("LONGER") }),
      detail: "shape",
    },
    {
      what: "an others",
      page: stored([item(MARKED)], { others: text("OTHERS") }),
      detail: "shape",
    },
    { what: "an as", page: stored([item(MARKED)], { as: text("AS") }), detail: "shape" },
    { what: "a from", page: stored([item(MARKED)], { from: text("FROM") }), detail: "shape" },
    { what: "an answer", page: storedAnswer(text("ANSWER")), detail: "shape" },
    { what: "an item", page: stored([item(MARKED), text("ITEM")]), detail: "shape" },
  ])("transactions: $what", ({ page, detail }) => {
    const result = parseText(page);
    expect(result).toStrictEqual({ ok: false, error: { kind: "invalid-response", detail } });
    expectNoMarker(result);
  });

  it.each([
    { kind: "invalid-response", body: `<${MARK}>` },
    { kind: "invalid-response", body: text("TEXT") },
    {
      kind: "unsupported-currency",
      body: objectText({ ...MARKED, balance: "1", currencyCode: text("CURRENCY") }),
    },
    {
      kind: "missing-balance-type",
      body: objectText({ ...MARKED, balance: text("BALANCE"), currencyCode: '"NOK"' }),
    },
    {
      kind: "invalid-amount",
      body: objectText({ ...MARKED, balance: "1.234", currencyCode: '"NOK"' }),
    },
  ])("balance: $kind for $body", ({ kind, body }) => {
    const result = parseBody(body);
    expect(result).toMatchObject({ ok: false, error: { kind } });
    expectNoMarker(result);
  });

  it("the amount and the date of an answer are in no error and in no entry of skipped", () => {
    const { skipped } = parseItems([item({ amount: "7654.321" }), item({ date: "7654321" })]);
    const { error } = parseBody('{"balance":7654.321,"currencyCode":"NOK"}') as { error: unknown };
    expect(skipped).toHaveLength(2);
    expect(error).toStrictEqual({ kind: "invalid-amount" });
    expect(inspect([skipped, error], { showHidden: true, depth: Infinity })).not.toContain("7654");
  });
});

describe("SP11 at run time", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("the three functions send nothing and print nothing", () => {
    const globalFetch = vi.fn(() => Promise.reject(new Error("must not be used")));
    vi.stubGlobal("fetch", globalFetch);
    const printed = [
      ...(["log", "info", "warn", "error", "debug"] as const).map((name) =>
        vi.spyOn(console, name).mockImplementation(() => undefined),
      ),
      vi.spyOn(process.stdout, "write").mockReturnValue(true),
      vi.spyOn(process.stderr, "write").mockReturnValue(true),
    ];
    const good = parseItems([item(), item({ amount: "null" }), objectText(ITEM)]);
    const bad = parseTransactions(
      { accountId: "acc-001", window: { from: "2026-03-01", to: "2026-03-31" }, pages: ["<"] },
      RAW_REF,
      DEFAULT_PROFILE,
      RULES,
    );
    const balances = [parseBody("<"), parseBody('{"balance":1,"currencyCode":"NOK"}')];
    const bank = {
      id: "bank-x",
      adapter: "sb1",
      institution: "Example Bank",
      profile: "p9",
      credentials_ref: "env:SYNTHETIC_REF",
    } as unknown as Parameters<typeof checkBank>[0];
    const banks = [checkBank(bank, {}, 20), checkBank({ ...bank, profile: null }, {}, 20)];
    const calls = printed.map((spy) => spy.mock.calls.length);
    vi.restoreAllMocks();

    expect(calls).toEqual(printed.map(() => 0));
    expect(globalFetch).not.toHaveBeenCalled();
    expect(good.batch.transactions).toHaveLength(2);
    expect([bad, ...balances, ...banks].map(({ ok }) => ok)).toEqual([
      ...[false, false, true, false, true],
    ]);
  });
});
