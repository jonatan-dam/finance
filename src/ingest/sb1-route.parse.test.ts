// T184 ingest: parsing on the SB1 route (src/ingest/SPEC.md § Parsing on the SB1 route; acceptance criterion SX9,
// example RX3 and the invariant on `incomplete` and `leftOut`). The parsers are the adapter's own, so its results are
// the expected ones. All data is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  DEBIT_POSITIVE,
  DEFAULT_PROFILE,
  expectSeen,
  item,
} from "../../tests/helpers/sb1-parse.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fetchFrom,
  NO_LINK,
  noAccess,
  SB1,
  sb1Route,
  type Setup,
  storedFor as stored,
} from "../../tests/helpers/sb1-route.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards, okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { parseBalance, parseTransactions } from "../adapters/sb1/index.js";
import type { BankProfile } from "../config/index.js";
import type { BankRoute } from "./index.js";

installGuards();

const REF = "raw:acc-001:7";
const UNREADABLE = item({ bookingStatus: '"X"' });
const RULES = { pendingComplete: true };

const rawOf = (...pages: readonly string[]) => ({ window: SB1.window, pages });
/** What the adapter gives for the same text. */
const adapterValue = (text: string, accountId = ACC, profile = DEFAULT_PROFILE, rules = RULES) =>
  okOf(parseTransactions({ accountId, ...rawOf(text) }, REF, profile, rules));

/** The answers of RX3 that can be read. */
const READABLE = [
  { name: "one item", text: stored([item()]), leftOut: 0, reasons: null },
  {
    name: 'one item with "errors":["E"]',
    text: stored([item()], { more: { errors: '["E"]' } }),
    leftOut: 0,
    reasons: ["errors"],
  },
  {
    name: "longer 1 and one item",
    text: stored([item()], { longer: "1" }),
    leftOut: 0,
    reasons: ["not-shown"],
  },
  {
    name: "one item and one with the status X",
    text: stored([item(), UNREADABLE]),
    leftOut: 1,
    reasons: ["skipped"],
  },
  {
    name: "errors and skipped items, in the order of the adapter",
    text: stored([UNREADABLE, item(), item({ amount: "null" })], {
      longer: "3",
      more: { errors: '["E"]' },
    }),
    leftOut: 2,
    reasons: ["errors", "skipped"],
  },
  {
    name: "longer 3, three items and two of them skipped, in the order of the adapter",
    text: stored([UNREADABLE, item(), item({ amount: "null" })], { longer: "3" }),
    leftOut: 2,
    reasons: ["not-shown", "skipped"],
  },
] as const;

/** Fails unless `route` parses the answers of RX3 and a balance for `accountId` as the SPEC says. */
function expectParses(route: BankRoute, accountId: string): void {
  for (const { text, leftOut, reasons } of READABLE)
    expect(route.parseTransactions(accountId, rawOf(text), REF)).toStrictEqual({
      ok: true,
      value: {
        batch: adapterValue(text, accountId).batch,
        leftOut,
        ...(reasons === null ? {} : { incomplete: reasons }),
      },
    });
  expect(route.parseTransactions(accountId, rawOf("<html>"), REF)).toStrictEqual({
    ok: false,
    error: "invalid-response",
  });
  expect(route.parseBalance(accountId, SB1.balance, REF)).toStrictEqual({
    ok: true,
    value: { accountId, amount: 150000, balanceType: "balance", referenceDate: null, rawRef: REF },
  });
}

describe("SX9 RX3 parseTransactions", () => {
  for (const { name, text, leftOut, reasons } of READABLE)
    it(`${name}: leftOut ${String(leftOut)}, ${reasons?.join(", ") ?? "no key incomplete"}, and the batch of the adapter`, () => {
      const value = okOf(sb1Route().route.parseTransactions(ACC, rawOf(text), REF));
      expect(Object.keys(value).sort()).toEqual(
        reasons === null ? ["batch", "leftOut"] : ["batch", "incomplete", "leftOut"],
      );
      expect(value.leftOut).toBe(leftOut);
      expect(value.incomplete ?? null).toEqual(reasons);
      expect(value.batch).toStrictEqual(adapterValue(text).batch);
      expect(value.batch.accountId).toBe(ACC);
      expect(value.batch.transactions[0]).toMatchObject({ amount: -12550, rawRef: REF });
    });

  it("<html>, a shape that is not known and two pages: the error is the kind alone", () => {
    const { route } = sb1Route();
    for (const raw of [rawOf("<html>"), rawOf('{"rowLimit":100}'), rawOf(), rawOf("{}", "{}")])
      expect(route.parseTransactions(ACC, raw, REF)).toStrictEqual({
        ok: false,
        error: "invalid-response",
      });
  });

  it("the profile and parseRules are used", () => {
    const text = stored([item()]);
    for (const [profile, pendingComplete, amount] of [
      [DEFAULT_PROFILE, true, -12550],
      [DEFAULT_PROFILE, false, -12550],
      [DEBIT_POSITIVE, true, 12550],
    ] as const) {
      const { route } = sb1Route({ input: { profile, parseRules: { pendingComplete } } });
      const { batch } = okOf(route.parseTransactions(ACC, rawOf(text), REF));
      expect(batch).toStrictEqual(adapterValue(text, ACC, profile, { pendingComplete }).batch);
      expect(batch).toMatchObject({ pendingComplete, transactions: [{ amount }] });
    }
  });
});

describe("SX9 parseBalance", () => {
  it("gives the balance that the profile names, as the adapter does", () => {
    const available: BankProfile = { ...DEFAULT_PROFILE, balance_type: "availableBalance" };
    for (const [profile, amount] of [
      [DEFAULT_PROFILE, 150000],
      [available, -2050],
    ] as const) {
      const { route } = sb1Route({ input: { profile } });
      const result = route.parseBalance(ACC, SB1.balance, REF);
      expect(result).toStrictEqual(
        parseBalance({ accountId: ACC, body: SB1.balance }, REF, profile),
      );
      expect(result).toMatchObject({ ok: true, value: { accountId: ACC, amount, rawRef: REF } });
    }
  });

  it("each error is the kind alone", () => {
    const { route } = sb1Route();
    for (const [body, error] of [
      ["<html>", "invalid-response"],
      ["[]", "invalid-response"],
      ['{"currencyCode":"EUR","balance":1.00}', "unsupported-currency"],
      ['{"currencyCode":"NOK","balance":1e3}', "invalid-amount"],
      ['{"currencyCode":"NOK"}', "missing-balance-type"],
    ] as const)
      expect(route.parseBalance(ACC, body, REF)).toStrictEqual({ ok: false, error });
  });
});

describe("SX9 parsing needs no link, no consent and no route that still sends", () => {
  it("an account without a link", () => {
    expectParses(sb1Route().route, NO_LINK);
    expectParses(sb1Route({ input: { links: [] } }).route, ACC);
  });

  it("with consentId null", () => {
    expectParses(sb1Route({ input: { consentId: null } }).route, ACC);
  });

  it("after the route has stopped", async () => {
    const access: Setup["access"] = () => noAccess({ kind: "consent-expired" });
    const { route, calls } = sb1Route({ access });
    expect((await fetchFrom(route)).transactions.ok).toBe(false);
    expectParses(route, ACC);
    expect(calls()).toEqual([1, 0]);
  });
});

describe("invariant: incomplete and leftOut follow the adapter for any text that it can parse", () => {
  const items = fc.array(
    fc.constantFrom(
      item(),
      item({ bookingStatus: '"PENDING"' }),
      UNREADABLE,
      item({ amount: "null" }),
      item({ currencyCode: '"EUR"' }),
      item({ date: "null" }),
    ),
    { maxLength: 5 },
  );
  const errors = fc.constantFrom(undefined, "[]", '["E"]');

  it("incomplete is there and not empty exactly when the adapter's is not empty; leftOut is the length of skipped", () => {
    const seen = { complete: 0, errors: 0, "not-shown": 0, skipped: 0 };
    /** The same object, for a reason as any text. */
    const counts: Record<string, number> = seen;
    fc.assert(
      fc.property(items, fc.integer({ min: 1, max: 7 }), errors, fc.boolean(), (list, n, e, p) => {
        const text = stored(list, { longer: String(n), more: { errors: e } });
        const rules = { pendingComplete: p };
        const { route } = sb1Route({ input: { parseRules: rules } });
        const value = okOf(route.parseTransactions(ACC, rawOf(text), REF));
        const expected = adapterValue(text, ACC, DEFAULT_PROFILE, rules);
        expect(value).toStrictEqual({
          batch: expected.batch,
          leftOut: expected.skipped.length,
          ...(expected.incomplete.length === 0 ? {} : { incomplete: expected.incomplete }),
        });
        if (expected.incomplete.length === 0) seen.complete += 1;
        for (const reason of expected.incomplete) counts[reason] = (counts[reason] ?? 0) + 1;
      }),
    );
    expectSeen(seen);
  });
});
