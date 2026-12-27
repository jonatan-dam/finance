// T021 Enable Banking adapter: property tests for the parsing invariants (SPEC.md § Invariants:
// parsing is pure and clock-independent; booked ⇔ bookingDate ≠ null; amount is an integer; fields has
// exactly the keys of ENABLE_BANKING_FIELDS; the sign rule; balances keep the delivered sign).
// fast-check runs with the fixed seed set in the shared helpers; every generated value is synthetic.
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ok,
  page,
  PROFILE,
  profileWith,
  RAW_REF,
  rawBal,
  rawTx,
  SPEC_FIELDS,
  type Item,
} from "../../../tests/helpers/enable-banking.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { formatScaled } from "../../../tests/helpers/money.js";
import { parseBalances, parseTransactions } from "./index.js";

/** Largest magnitude used: ten million kroner in øre, well inside the safe range. */
const MAX_ORE = 1_000_000_000;

const dateArb = fc.integer({ min: 1, max: 28 }).map((d) => `2026-03-${String(d).padStart(2, "0")}`);

type Generated = { item: Item; ore: number; indicator: "DBIT" | "CRDT" | null; booked: boolean };

/** A valid NOK item: BOOK with a booking_date, or PDNG with a value_date; amount with 2 decimals. */
const itemArb: fc.Arbitrary<Generated> = fc
  .record({
    booked: fc.boolean(),
    ore: fc.integer({ min: -MAX_ORE, max: MAX_ORE }),
    indicator: fc.constantFrom("DBIT" as const, "CRDT" as const, null),
    date: dateArb,
    transactionDate: fc.option(dateArb, { nil: null }),
    reference: fc.option(fc.stringMatching(/^[A-Za-z0-9-]{1,12}$/), { nil: null }),
  })
  .map(({ booked, ore, indicator, date, transactionDate, reference }) => {
    const item: Item = {
      status: booked ? "BOOK" : "PDNG",
      transaction_amount: { currency: "NOK", amount: formatScaled(BigInt(ore), 2) },
      ...(booked ? { booking_date: date } : { value_date: date }),
      ...(transactionDate === null ? {} : { transaction_date: transactionDate }),
      ...(indicator === null ? {} : { credit_debit_indicator: indicator }),
      ...(reference === null ? {} : { entry_reference: reference }),
    };
    return { item, ore, indicator, booked };
  });

/** Items split over 1–3 pages; the result keeps the flat order. */
const pagesArb = fc.array(itemArb, { maxLength: 12 }).chain((items) =>
  fc.integer({ min: 1, max: 3 }).map((pageCount) => {
    const size = Math.max(1, Math.ceil(items.length / pageCount));
    const pages: string[] = [];
    for (let i = 0; i < items.length; i += size)
      pages.push(
        page(
          items.slice(i, i + size).map((g) => g.item),
          `k${String(i)}`,
        ),
      );
    if (pages.length === 0) pages.push(page([], null));
    return { items, pages };
  }),
);

const profileArb = fc
  .constantFrom("debit_negative" as const, "debit_positive" as const)
  .map((amount_sign) => profileWith({ amount_sign }));

afterEach(() => {
  vi.useRealTimers();
});

describe("Invariant: every parsed transaction is well formed", () => {
  it("booked ⇔ bookingDate ≠ null; amount is an integer; fields has exactly the SPEC's keys; rawRef set", () => {
    fc.assert(
      fc.property(pagesArb, profileArb, ({ items, pages }, profile) => {
        const { batch, skipped } = ok(parseTransactions(rawTx(pages), RAW_REF, profile));
        expect(skipped).toEqual([]);
        expect(batch.transactions).toHaveLength(items.length);
        for (const t of batch.transactions) {
          expect(t.status === "booked").toBe(t.bookingDate !== null);
          expect(Number.isSafeInteger(t.amount)).toBe(true);
          expect(Object.keys(t.fields).sort()).toEqual([...SPEC_FIELDS].sort());
          expect(t.fields.amount).toBe(String(t.amount));
          expect(t.rawRef).toBe(RAW_REF);
          expect(t.transactionDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        }
      }),
    );
  });

  it("status and order follow the items: BOOK → booked, PDNG → pending, in page and item order", () => {
    fc.assert(
      fc.property(pagesArb, ({ items, pages }) => {
        const { batch } = ok(parseTransactions(rawTx(pages), RAW_REF, PROFILE));
        expect(batch.transactions.map((t) => t.status)).toEqual(
          items.map((g) => (g.booked ? "booked" : "pending")),
        );
      }),
    );
  });
});

describe("Invariant: the sign rule", () => {
  it("DBIT gives −|a| and CRDT +|a| whatever amount_sign says; without an indicator amount_sign decides", () => {
    fc.assert(
      fc.property(pagesArb, profileArb, ({ items, pages }, profile) => {
        const { batch } = ok(parseTransactions(rawTx(pages), RAW_REF, profile));
        items.forEach((g, i) => {
          const amount = batch.transactions[i]?.amount;
          const magnitude = Math.abs(g.ore);
          const expected =
            g.indicator === "DBIT"
              ? -magnitude
              : g.indicator === "CRDT"
                ? magnitude
                : profile.amount_sign === "debit_negative"
                  ? g.ore
                  : -g.ore;
          // Compared as numbers so that 0 and −0 count as the same zero.
          expect(
            amount === expected,
            `item ${String(i)}: ${String(amount)} vs ${String(expected)}`,
          ).toBe(true);
        });
      }),
    );
  });
});

describe("Invariant: parsing is pure and does not depend on the clock", () => {
  it("parseTransactions: repeated calls at different clock times are deep-equal", () => {
    fc.assert(
      fc.property(pagesArb, profileArb, ({ pages }, profile) => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-03-01T00:00:00Z"));
        const first = parseTransactions(rawTx(pages), RAW_REF, profile);
        vi.setSystemTime(new Date("2027-01-15T12:34:56Z"));
        const second = parseTransactions(rawTx(pages), RAW_REF, profile);
        vi.useRealTimers();
        expect(second).toEqual(first);
      }),
      { numRuns: 30 },
    );
  });

  it("parseTransactions does not change its input", () => {
    fc.assert(
      fc.property(pagesArb, ({ pages }) => {
        const raw = rawTx(pages);
        const before = structuredClone(raw);
        parseTransactions(raw, RAW_REF, PROFILE);
        expect(raw).toEqual(before);
      }),
      { numRuns: 30 },
    );
  });

  it("parseBalances: repeated calls at different clock times are deep-equal", () => {
    fc.assert(
      fc.property(fc.integer({ min: -MAX_ORE, max: MAX_ORE }), profileArb, (ore, profile) => {
        const raw = rawBal({
          balances: [
            {
              balance_type: "ITAV",
              balance_amount: { currency: "NOK", amount: formatScaled(BigInt(ore), 2) },
            },
          ],
        });
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-03-01T00:00:00Z"));
        const first = parseBalances(raw, RAW_REF, profile);
        vi.setSystemTime(new Date("2027-01-15T12:34:56Z"));
        const second = parseBalances(raw, RAW_REF, profile);
        vi.useRealTimers();
        expect(second).toEqual(first);
      }),
      { numRuns: 30 },
    );
  });
});

describe("Invariant: a balance is integer øre with the sign as delivered", () => {
  it("for any two-decimal amount and either amount_sign, the balance is the delivered øre value", () => {
    fc.assert(
      fc.property(fc.integer({ min: -MAX_ORE, max: MAX_ORE }), profileArb, (ore, profile) => {
        const raw = rawBal({
          balances: [
            {
              balance_type: "ITAV",
              balance_amount: { currency: "NOK", amount: formatScaled(BigInt(ore), 2) },
            },
          ],
        });
        const balance = ok(parseBalances(raw, RAW_REF, profile));
        expect(Number.isSafeInteger(balance.amount)).toBe(true);
        expect(balance.amount === ore, `${String(balance.amount)} vs ${String(ore)}`).toBe(true);
      }),
    );
  });
});
