// T001 Money: accounting helpers (SPEC.md § Money; acceptance criteria 17–19).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  add,
  applyCredit,
  fromDebitCredit,
  ore,
  runningBalance,
  sum,
  toDebitCredit,
  ZERO,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectValidMoney,
  MAX,
  nonNegativeSafeIntArb,
  orRangeError,
  safeIntArb,
} from "../../tests/helpers/money.js";

describe("applyCredit(o, c): o − c when 0 ≤ c ≤ o, over-credit with the excess when c > o, negative-amount for negative inputs", () => {
  it("applyCredit(ore(50000), ore(20000)) is ok 30000 (synthetic example)", () => {
    expect(applyCredit(ore(50000), ore(20000))).toEqual({ ok: true, value: 30000 });
  });

  it("a full credit leaves 0, not -0", () => {
    const r = applyCredit(ore(50000), ore(50000));
    expect(r).toEqual({ ok: true, value: 0 });
    if (r.ok) expect(Object.is(r.value, 0)).toBe(true);
  });

  it("applyCredit(ore(50000), ore(60000)) is over-credit with excess 10000", () => {
    expect(applyCredit(ore(50000), ore(60000))).toEqual({
      ok: false,
      error: { kind: "over-credit", excess: 10000 },
    });
  });

  it.each([
    [-100, 50],
    [100, -50],
    [-100, -50],
    [-100, -200],
  ])("applyCredit(ore(%i), ore(%i)) is negative-amount", (o, c) => {
    expect(applyCredit(ore(o), ore(c))).toEqual({ ok: false, error: { kind: "negative-amount" } });
  });

  it("a zero credit leaves the original; a credit on a zero original is over-credit", () => {
    expect(applyCredit(ore(700), ZERO)).toEqual({ ok: true, value: 700 });
    expect(applyCredit(ZERO, ore(1))).toEqual({
      ok: false,
      error: { kind: "over-credit", excess: 1 },
    });
  });

  it("for non-negative inputs: ok with value + c = o and value ≥ 0, or over-credit with excess c − o (property)", () => {
    fc.assert(
      fc.property(nonNegativeSafeIntArb, nonNegativeSafeIntArb, (o, c) => {
        const r = applyCredit(ore(o), ore(c));
        if (c <= o) {
          expect(r.ok).toBe(true);
          if (r.ok) {
            expectValidMoney(r.value);
            expect(r.value).toBeGreaterThanOrEqual(0);
            expect(add(r.value, ore(c))).toBe(o);
          }
        } else {
          expect(r).toEqual({ ok: false, error: { kind: "over-credit", excess: c - o } });
        }
      }),
    );
  });
});

describe("toDebitCredit and fromDebitCredit split and combine signed amounts and are inverse", () => {
  it("toDebitCredit(ore(-2500)) is { debit: 2500, credit: 0 } (synthetic example)", () => {
    expect(toDebitCredit(ore(-2500))).toEqual({ debit: 2500, credit: 0 });
  });

  it("toDebitCredit(ore(2500)) is { debit: 0, credit: 2500 }", () => {
    expect(toDebitCredit(ore(2500))).toEqual({ debit: 0, credit: 2500 });
  });

  it("toDebitCredit(ZERO) has both columns ZERO, not -0", () => {
    const cols = toDebitCredit(ZERO);
    expect(Object.is(cols.debit, 0)).toBe(true);
    expect(Object.is(cols.credit, 0)).toBe(true);
  });

  it("fromDebitCredit({ debit: 2500, credit: 1000 }) is ok -1500 (synthetic example)", () => {
    expect(fromDebitCredit({ debit: ore(2500), credit: ore(1000) })).toEqual({
      ok: true,
      value: -1500,
    });
  });

  it.each([
    [-1, 0],
    [0, -1],
    [-5, -5],
  ])("fromDebitCredit({ debit: %i, credit: %i }) is negative-amount", (debit, credit) => {
    expect(fromDebitCredit({ debit: ore(debit), credit: ore(credit) })).toEqual({
      ok: false,
      error: { kind: "negative-amount" },
    });
  });

  it("fromDebitCredit of equal columns is 0, not -0", () => {
    const r = fromDebitCredit({ debit: ore(300), credit: ore(300) });
    expect(r.ok && Object.is(r.value, 0)).toBe(true);
  });

  it("toDebitCredit gives non-negative columns with at most one non-zero, and fromDebitCredit inverts it (property)", () => {
    fc.assert(
      fc.property(safeIntArb, (n) => {
        const m = ore(n);
        const cols = toDebitCredit(m);
        expectValidMoney(cols.debit);
        expectValidMoney(cols.credit);
        expect(cols).toEqual(
          n < 0 ? { debit: -n, credit: 0 } : { debit: 0, credit: n === 0 ? 0 : n },
        );
        expect(Math.min(cols.debit, cols.credit)).toBe(0);
        expect(fromDebitCredit(cols)).toEqual({ ok: true, value: m });
      }),
    );
  });

  it("fromDebitCredit is credit − debit for any non-negative columns (property)", () => {
    fc.assert(
      fc.property(nonNegativeSafeIntArb, nonNegativeSafeIntArb, (debit, credit) => {
        const r = fromDebitCredit({ debit: ore(debit), credit: ore(credit) });
        expect(r).toEqual({ ok: true, value: credit - debit });
        if (r.ok) expectValidMoney(r.value);
      }),
    );
  });
});

describe("runningBalance(o, ds) has ds.length elements and element i is o + ds[0] + … + ds[i]", () => {
  it("runningBalance(ore(1000), [-200, 500]) is [800, 1300] (synthetic example)", () => {
    expect(runningBalance(ore(1000), [ore(-200), ore(500)])).toEqual([800, 1300]);
  });

  it("is empty for no deltas", () => {
    expect(runningBalance(ore(1000), [])).toEqual([]);
  });

  it("element i is the opening plus the first i + 1 deltas, and the last is add(o, sum(ds)) (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1e12, max: 1e12 }),
        fc.array(fc.integer({ min: -1e12, max: 1e12 }), { maxLength: 30 }),
        (o, ds) => {
          const balances = runningBalance(ore(o), ds.map(ore));
          expect(balances).toHaveLength(ds.length);
          let expected = o;
          ds.forEach((d, i) => {
            expected += d;
            expect(balances[i]).toBe(expected === 0 ? 0 : expected);
            expectValidMoney(balances[i]);
          });
          if (ds.length > 0) expect(balances.at(-1)).toBe(add(ore(o), sum(ds.map(ore))));
        },
      ),
    );
  });

  it("throws RangeError when a balance leaves the safe range", () => {
    expect(() => runningBalance(ore(MAX), [ore(1)])).toThrow(RangeError);
    expect(orRangeError(() => runningBalance(ore(-MAX), [ore(-1), ore(5)]))).toBe("RangeError");
  });

  it("reaches the limit exactly", () => {
    expect(runningBalance(ore(MAX - 2), [ore(1), ore(1)])).toEqual([MAX - 1, MAX]);
  });
});
