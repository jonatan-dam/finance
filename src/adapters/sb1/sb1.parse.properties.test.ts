// T180 SB1 adapter, parsing: the invariants, for generated answers (SPEC.md § Invariants of parsing; also SP3, SP7
// and SP8 for generated input). The last invariant, integer øre, is part of every test on an amount.
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney, formatScaled, safeIntArb } from "../../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  DEBIT_POSITIVE,
  DEFAULT_PROFILE,
  expectSeen,
  item,
  type Members,
  parseBody,
  parsed,
  parseText,
  SPEC_FIELDS,
  stored,
  transactionOf,
} from "../../../tests/helpers/sb1-parse.js";
import { parseMoney } from "../../core/index.js";
import type { SkippedItem } from "./index.js";

// ---- Generated answers ----

type Reason = SkippedItem["reason"];
type Generated = {
  readonly text: string;
  readonly booked: boolean;
  /** Why the item is skipped; null for one that can be read. */
  readonly reason: Reason | null;
};

/** An amount in øre as a JSON number, with as few decimals as it needs or with two. */
const amountText = (ore: number, short: boolean): string => {
  const text = formatScaled(BigInt(ore), 2);
  return short ? text.replace(/\.?0+$/, "") : text;
};
const amountArb = fc
  .tuple(safeIntArb, fc.boolean())
  .map(([ore, short]) => ({ ore, text: amountText(ore, short) }));

/** Any instant from the first to the last day that the SPEC accepts. */
const dateArb = fc
  .integer({ min: Date.parse("1999-12-31T23:00:00Z"), max: Date.parse("2099-12-31T22:59:59.999Z") })
  .map(String);

/** For each reason, members that cannot be read. */
const FAULTS: Readonly<Record<Reason, Members>> = {
  status: { bookingStatus: '"RESERVED"' },
  amount: { amount: "0.125" },
  currency: { currencyCode: '"EUR"' },
  date: { date: "null" },
};

const itemArb: fc.Arbitrary<Generated> = fc
  .record({
    booked: fc.boolean(),
    amount: amountArb,
    date: dateArb,
    interestDate: fc.option(dateArb, { nil: "null" }),
    description: fc.option(fc.string(), { nil: undefined }),
    reason: fc.oneof(
      { weight: 9, arbitrary: fc.constant(null) },
      { weight: 1, arbitrary: fc.constantFrom<Reason>("status", "amount", "currency", "date") },
    ),
  })
  .map(({ booked, amount, date, interestDate, description, reason }) => ({
    booked,
    reason,
    text: item({
      bookingStatus: booked ? '"BOOKED"' : '"PENDING"',
      amount: amount.text,
      date,
      interestDate,
      description: description === undefined ? undefined : JSON.stringify(description),
      ...(reason === null ? {} : FAULTS[reason]),
    }),
  }));

const answerArb = fc
  .record({
    items: fc.array(itemArb, { maxLength: 6 }),
    longer: fc.option(fc.integer({ min: 0, max: 9 }), { nil: null }),
    errors: fc.constantFrom(undefined, undefined, "null", "[]", '["E"]', '"E"'),
  })
  .map((answer) => ({
    ...answer,
    hasErrors: answer.errors?.includes("E") === true,
    text: stored(
      answer.items.map(({ text }) => text),
      { longer: String(answer.longer), more: { errors: answer.errors } },
    ),
  }));

const profileArb = fc.constantFrom(DEFAULT_PROFILE, DEBIT_POSITIVE);

// ---- The invariants ----

describe("invariant: an answer that may lack an item is never complete", () => {
  it("incomplete names errors, a list that is not whole and skipped items, and pendingComplete is then false", () => {
    const seen = { complete: 0, errors: 0, "not-shown": 0, skipped: 0, ruleFalse: 0 };
    fc.assert(
      fc.property(answerArb, fc.boolean(), ({ text, ...answer }, pendingComplete) => {
        // `others` is null here, so only the number of the longer period counts.
        const whole = answer.items.length < Math.max(1, answer.longer ?? 0);
        const expected = [
          ...(answer.hasErrors ? (["errors"] as const) : []),
          ...(!answer.hasErrors && !whole ? (["not-shown"] as const) : []),
          ...(answer.items.some(({ reason }) => reason !== null) ? (["skipped"] as const) : []),
        ];
        const result = parsed(parseText(text, DEFAULT_PROFILE, { pendingComplete }));
        expect(result.incomplete).toStrictEqual(expected);
        expect(result.batch.pendingComplete).toBe(pendingComplete && expected.length === 0);
        for (const why of expected) seen[why] += 1;
        if (expected.length === 0) seen[pendingComplete ? "complete" : "ruleFalse"] += 1;
      }),
    );
    expectSeen(seen);
  });
});

describe("invariant: no item is lost", () => {
  it("every item is a transaction or in skipped, both in the order of the answer", () => {
    const seen = { transactions: 0, skipped: 0 };
    fc.assert(
      fc.property(answerArb, ({ items, text }) => {
        const { batch, skipped } = parsed(parseText(text));
        expect(batch.transactions.length + skipped.length).toBe(items.length);
        expect(skipped).toStrictEqual(
          items.flatMap(({ reason }, index) => (reason === null ? [] : [{ index, reason }])),
        );
        expect(batch.transactions.map(({ status }) => status)).toEqual(
          items.flatMap(({ booked, reason }) =>
            reason === null ? [booked ? "booked" : "pending"] : [],
          ),
        );
        seen.transactions += batch.transactions.length;
        seen.skipped += skipped.length;
      }),
    );
    expectSeen(seen);
  });
});

describe("invariant: every transaction is well formed", () => {
  it("booked exactly when there is a booking date, the same day, a safe integer, and the keys of SB1_FIELDS", () => {
    const seen = { booked: 0, pending: 0 };
    fc.assert(
      fc.property(answerArb, profileArb, ({ text }, profile) => {
        for (const t of parsed(parseText(text, profile)).batch.transactions) {
          expect(t.transactionDate).toMatch(/^20\d\d-\d\d-\d\d$/);
          expect(t.bookingDate).toBe(t.status === "booked" ? t.transactionDate : null);
          expectValidMoney(t.amount);
          expect(Object.keys(t.fields)).toStrictEqual([...SPEC_FIELDS]);
          expect(t.fields.amount).toBe(String(t.amount));
          expect(t.fields.transaction_date).toBe(t.transactionDate);
          expect(t.description).toBe(t.fields.description ?? t.fields.title ?? "");
          seen[t.status] += 1;
        }
      }),
    );
    expectSeen(seen);
  });
});

describe("invariant: the øre are exact", () => {
  it("an amount is parseMoney of its text, with the sign of the profile; a balance keeps its sign", () => {
    const seen = { negative: 0, positive: 0, zero: 0, noDecimals: 0, twoDecimals: 0 };
    fc.assert(
      fc.property(amountArb, ({ ore, text }) => {
        expect(parseMoney(text)).toEqual({ ok: true, value: ore });
        const turned = ore === 0 ? 0 : -ore;
        expect(transactionOf(item({ amount: text })).amount).toBe(ore);
        expect(transactionOf(item({ amount: text }), DEBIT_POSITIVE).amount).toBe(turned);
        const body = `{"balance":${text},"availableBalance":null,"currencyCode":"NOK"}`;
        for (const profile of [DEFAULT_PROFILE, DEBIT_POSITIVE])
          expect(parsed(parseBody(body, profile)).amount).toBe(ore);
        seen[ore === 0 ? "zero" : ore < 0 ? "negative" : "positive"] += 1;
        if (!text.includes(".")) seen.noDecimals += 1;
        if (/\.\d\d$/.test(text)) seen.twoDecimals += 1;
      }),
    );
    expectSeen(seen);
  });
});

describe("invariant: the ids of the API change nothing", () => {
  it("answers that differ only in id and nonUniqueId give deep-equal results", () => {
    const idArb = fc.option(fc.json(), { nil: undefined });
    const idsArb = fc.record({ id: idArb, nonUniqueId: idArb });
    fc.assert(
      fc.property(
        fc.array(fc.tuple(amountArb, dateArb, idsArb, idsArb), { minLength: 1, maxLength: 4 }),
        (rows) => {
          const answer = (which: 2 | 3) =>
            stored(rows.map((row) => item({ amount: row[0].text, date: row[1], ...row[which] })));
          const first = parsed(parseText(answer(2)));
          expect(first.batch.transactions).toHaveLength(rows.length);
          expect(parsed(parseText(answer(3)))).toStrictEqual(first);
        },
      ),
    );
  });
});

describe("invariant: parsing is pure", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("the results do not depend on the clock or on TZ", () => {
    const seen = { transactions: 0 };
    const body = '{"balance":-20.5,"availableBalance":null,"currencyCode":"NOK"}';
    vi.useFakeTimers();
    fc.assert(
      fc.property(answerArb, profileArb, ({ text }, profile) => {
        const results = [
          { now: "2026-03-01T00:00:00Z", zone: "Pacific/Kiritimati" },
          { now: "2031-07-15T12:34:56Z", zone: "Pacific/Pago_Pago" },
        ].map(({ now, zone }) => {
          vi.setSystemTime(new Date(now));
          vi.stubEnv("TZ", zone);
          return [parseText(text, profile), parseBody(body, profile)];
        });
        expect(results[1]).toStrictEqual(results[0]);
        seen.transactions += parsed(parseText(text, profile)).batch.transactions.length;
      }),
    );
    expectSeen(seen);
  });
});
