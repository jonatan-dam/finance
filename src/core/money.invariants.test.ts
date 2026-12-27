// T001 Money: no module function returns -0 or a non-safe-integer Money
// (SPEC.md § Money, acceptance criterion 20 and the property-test invariants).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Money } from "./index.js";
import {
  abs,
  add,
  addPercent,
  allocate,
  allocateByWeights,
  applyCredit,
  fromDebitCredit,
  kroner,
  max,
  min,
  multiply,
  negate,
  ore,
  parseMoney,
  parsePercent,
  parseRate,
  removePercent,
  reverse,
  roundTo,
  runningBalance,
  subtract,
  sum,
  toDebitCredit,
  toOre,
  ZERO,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  decimalLikeStringArb,
  expectValidMoney,
  modeArb,
  orRangeError,
  rateStringArb,
  safeIntArb,
  unwrap,
} from "../../tests/helpers/money.js";

/** Every Money in a result (a Money, a list of Money, or a result object) is a safe integer and not -0. */
function expectOnlyValidMoney(result: unknown): void {
  if (result === "RangeError") return;
  if (Array.isArray(result)) {
    for (const x of result) expectValidMoney(x);
  } else {
    expectValidMoney(result);
  }
}

// Plain safe integers; each property turns them into Money with ore().
const moneyArb = safeIntArb;
const moneyListArb = fc.array(moneyArb, { maxLength: 8 });
const stepArb = fc.oneof(
  fc.integer({ min: 1, max: 1000 }),
  fc.maxSafeInteger().map((n) => Math.abs(n) || 1),
);
const countArb = fc.integer({ min: 1, max: 20 });
const weightsArb = fc
  .array(
    fc.oneof(
      fc.integer({ min: 0, max: 5 }),
      fc.maxSafeInteger().map((n) => Math.abs(n)),
    ),
    {
      minLength: 1,
      maxLength: 8,
    },
  )
  .filter((ws) => ws.some((w) => w > 0));

describe("no module function returns -0 or a non-safe-integer Money (property over all functions)", () => {
  it("ZERO is a valid Money", () => {
    expectValidMoney(ZERO);
  });

  it("construction: ore, kroner, parseMoney, toOre", () => {
    fc.assert(
      fc.property(safeIntArb, decimalLikeStringArb, (n, s) => {
        expectOnlyValidMoney(orRangeError(() => ore(n)));
        expectOnlyValidMoney(orRangeError(() => ore(-n)));
        expectOnlyValidMoney(orRangeError(() => kroner(n)));
        expectOnlyValidMoney(orRangeError(() => kroner(-n)));
        expectOnlyValidMoney(toOre(ore(n)));
        const parsed = parseMoney(s);
        if (parsed.ok) expectValidMoney(parsed.value);
      }),
    );
  });

  it("arithmetic: add, subtract, sum, negate, reverse, abs, min, max", () => {
    fc.assert(
      fc.property(moneyArb, moneyArb, moneyListArb, (x, y, zs) => {
        const [a, b] = [ore(x), ore(y)];
        const cs = zs.map(ore);
        expectOnlyValidMoney(orRangeError(() => add(a, b)));
        expectOnlyValidMoney(orRangeError(() => add(a, negate(a))));
        expectOnlyValidMoney(orRangeError(() => subtract(a, b)));
        expectOnlyValidMoney(orRangeError(() => subtract(a, a)));
        expectOnlyValidMoney(orRangeError(() => sum(cs)));
        expectOnlyValidMoney(negate(a));
        expectOnlyValidMoney(reverse(a));
        expectOnlyValidMoney(abs(a));
        expectOnlyValidMoney(min(a, b, ...cs));
        expectOnlyValidMoney(max(a, b, ...cs));
      }),
    );
  });

  it("rates and rounding: multiply, addPercent, removePercent, roundTo", () => {
    fc.assert(
      fc.property(moneyArb, rateStringArb, modeArb, stepArb, (n, s, mode, step) => {
        const m = ore(n);
        for (const rate of [unwrap(parseRate(s)), unwrap(parsePercent(s))]) {
          expectOnlyValidMoney(orRangeError(() => multiply(m, rate, mode)));
          expectOnlyValidMoney(orRangeError(() => multiply(negate(m), rate, mode)));
          expectOnlyValidMoney(orRangeError(() => addPercent(m, rate, mode)));
          expectOnlyValidMoney(orRangeError(() => removePercent(m, rate, mode)));
        }
        expectOnlyValidMoney(orRangeError(() => roundTo(m, step, mode)));
        expectOnlyValidMoney(orRangeError(() => roundTo(negate(m), step, mode)));
      }),
    );
  });

  it("small negative amounts that round to zero give 0, not -0", () => {
    const tenth = unwrap(parseRate("0.1"));
    const minusNinety = unwrap(parsePercent("-90"));
    const ninehundred = unwrap(parsePercent("900"));
    for (const mode of ["toward-zero", "ceil", "half-even", "half-away-from-zero"] as const) {
      expect(Object.is(multiply(ore(-1), tenth, mode), 0)).toBe(true);
      expect(Object.is(addPercent(ore(-1), minusNinety, mode), 0)).toBe(true);
      expect(Object.is(removePercent(ore(-1), ninehundred, mode), 0)).toBe(true);
      expect(Object.is(roundTo(ore(-1), 100, mode), 0)).toBe(true);
    }
    expect(Object.is(multiply(ZERO, unwrap(parseRate("-1")), "floor"), 0)).toBe(true);
    expect(Object.is(multiply(ore(5), unwrap(parseRate("-0")), "floor"), 0)).toBe(true);
  });

  it("allocation: allocate, allocateByWeights", () => {
    fc.assert(
      fc.property(moneyArb, countArb, weightsArb, (n, count, weights) => {
        expectOnlyValidMoney(allocate(ore(n), count));
        expectOnlyValidMoney(allocateByWeights(ore(n), weights));
      }),
    );
  });

  it("accounting: applyCredit, toDebitCredit, fromDebitCredit, runningBalance", () => {
    fc.assert(
      fc.property(moneyArb, moneyArb, moneyListArb, (x, y, ds) => {
        const [a, b] = [ore(x), ore(y)];
        const credit = applyCredit(a, b);
        if (credit.ok) expectValidMoney(credit.value);
        else if (credit.error.kind === "over-credit") expectValidMoney(credit.error.excess);
        const cols = toDebitCredit(a);
        expectOnlyValidMoney(cols.debit);
        expectOnlyValidMoney(cols.credit);
        const combined = fromDebitCredit({ debit: abs(a), credit: abs(b) });
        if (combined.ok) expectValidMoney(combined.value);
        expectOnlyValidMoney(orRangeError(() => runningBalance(a, ds.map(ore))));
      }),
    );
  });
});

describe("Money is a branded type", () => {
  it("a plain number is not assignable to Money (checked by tsc)", () => {
    // Compiled by `pnpm typecheck` but never called.
    const plainNumber = (): Money => {
      // @ts-expect-error a plain number is not a Money; use ore() or kroner()
      return 5;
    };
    expect(typeof plainNumber).toBe("function");
    expect(ore(5)).toBe(5);
  });
});
