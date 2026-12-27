// T003 withholding: month and year withholding (src/tax/SPEC.md § Acceptance criteria › Withholding
// (T003) › Month and year withholding; § Rules › Month withholding, Year withholding, Sources;
// synthetic examples 12–18).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type CardChoices,
  err,
  exampleText,
  expectedSources,
  floorKrone,
  m,
  ok,
  percentAmount,
  percentCard,
  rulesOf,
  tableCard,
} from "../../tests/helpers/tax.js";
import {
  type Month,
  type MonthWithholding,
  monthWithholding,
  periodWithholding,
  type WithholdingCard,
  yearWithholding,
} from "./index.js";

const r = rulesOf(exampleText());
const T = tableCard("1234");
const P = percentCard("30");
const MONTHS: readonly Month[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** The month amount on `x` (periodWithholding, period month) for a card; fails the test on an error. */
const monthAmount = (card: WithholdingCard, x: number): number =>
  ok(periodWithholding(r, card, "month", m(x))).amount;

/** Card choices with a holiday-pay month and a half-tax month that differ. */
const choicesArb: fc.Arbitrary<CardChoices> = fc
  .tuple(
    fc.constantFrom<Month>(...MONTHS),
    fc.constantFrom<11 | 12>(11, 12),
    fc.constantFrom("holiday-pay-exempt" as const, "month-pay-exempt" as const),
  )
  .filter(([hpm, htm]) => hpm !== htm)
  .map(([holidayPayMonth, halfTaxMonth, holidayPayRule]) => ({
    holidayPayMonth,
    halfTaxMonth,
    holidayPayRule,
  }));

/** Cards on table 1234 or at 30 %, with the given choices. */
const cardArb: fc.Arbitrary<WithholdingCard> = fc
  .tuple(fc.boolean(), choicesArb)
  .map(([table, choices]) => (table ? tableCard("1234", choices) : percentCard("30", choices)));

describe("SPEC synthetic examples 12–18 (month and year withholding)", () => {
  it("12: T, month 12, wages 20_000 → 15 NOK ÷ 2 = 7.50 rounded down: amount 700, half-tax-month", () => {
    const result = ok(monthWithholding(r, T, { month: 12, wages: m(20_000), holidayPay: m(0) }));
    expect(result.amount).toBe(700);
    expect(result.month).toBe(12);
    expect(result.basis.monthRule).toBe("half-tax-month");
    expect(result.basis.appliedTo).toBe(20_000);
    expect(result.basis.period).toBe("month");
    expect(result.basis.sources).toEqual(expectedSources("table", "half-tax-month"));
  });

  it("13: P, month 12, wages 4_000_100 → appliedTo 2_000_000, amount 600_000", () => {
    const result = ok(monthWithholding(r, P, { month: 12, wages: m(4_000_100), holidayPay: m(0) }));
    expect(result.basis.appliedTo).toBe(2_000_000);
    expect(result.amount).toBe(600_000);
    expect(result.basis.monthRule).toBe("half-tax-month");
    expect(result.basis.sources).toEqual(expectedSources("percent", "half-tax-month"));
  });

  it("14: T, month 6, wages 30_000, holidayPay 20_000 → amount 4_000 (holiday pay exempt)", () => {
    const result = ok(
      monthWithholding(r, T, { month: 6, wages: m(30_000), holidayPay: m(20_000) }),
    );
    expect(result.amount).toBe(4_000);
    expect(result.basis.monthRule).toBe("holiday-pay-month");
    expect(result.basis.appliedTo).toBe(30_000);
    expect(result.basis.sources).toEqual(expectedSources("table", "holiday-pay-month"));
  });

  it('15: as 14 with "month-pay-exempt" → amount 1_500 (table on 20_000)', () => {
    const card = tableCard("1234", { holidayPayRule: "month-pay-exempt" });
    const result = ok(
      monthWithholding(r, card, { month: 6, wages: m(30_000), holidayPay: m(20_000) }),
    );
    expect(result.amount).toBe(1_500);
    expect(result.basis.monthRule).toBe("holiday-pay-month");
    expect(result.basis.appliedTo).toBe(20_000);
    expect(result.basis.lineBasis).toBe(20_000);
  });

  it('16: T, month 4, holidayPay 100 → { kind: "holiday-pay-outside-month", month: 4 }', () => {
    expect(err(monthWithholding(r, T, { month: 4, wages: m(20_000), holidayPay: m(100) }))).toEqual(
      {
        kind: "holiday-pay-outside-month",
        month: 4,
      },
    );
  });

  it("17: yearWithholding(r, T, { monthlyWages 20_000, holidayPay 30_000 }) → 10 × 1_500 + June 1_500 + December 700; total 17_200", () => {
    const year = ok(yearWithholding(r, T, { monthlyWages: m(20_000), holidayPay: m(30_000) }));
    expect(year.months.map((x) => x.amount)).toEqual([
      1_500, 1_500, 1_500, 1_500, 1_500, 1_500, 1_500, 1_500, 1_500, 1_500, 1_500, 700,
    ]);
    expect(year.total).toBe(17_200);
  });

  it('18: as 17 with "month-pay-exempt" → June 4_000; total 19_700', () => {
    const card = tableCard("1234", { holidayPayRule: "month-pay-exempt" });
    const year = ok(yearWithholding(r, card, { monthlyWages: m(20_000), holidayPay: m(30_000) }));
    expect(year.months[5]?.amount).toBe(4_000);
    expect(year.total).toBe(19_700);
  });
});

describe('Month: an ordinary month equals periodWithholding(..., "month", wages) with monthRule ordinary', () => {
  it("for table and percentage cards, any choices, any ordinary month and wages (errors too)", () => {
    fc.assert(
      fc.property(
        cardArb,
        fc.constantFrom(...MONTHS),
        fc.integer({ min: 0, max: 40_000 }),
        (card, month, wages) => {
          fc.pre(month !== card.holidayPayMonth && month !== card.halfTaxMonth);
          const period = periodWithholding(r, card, "month", m(wages));
          const monthly = monthWithholding(r, card, { month, wages: m(wages), holidayPay: m(0) });
          if (!period.ok) {
            expect(monthly).toEqual(period);
            return;
          }
          expect(ok(monthly)).toEqual({
            ...period.value,
            basis: { ...period.value.basis, monthRule: "ordinary" },
            month,
          });
        },
      ),
    );
  });

  it("table card, month 3, wages 20_000 → amount 1_500, sources as for a period", () => {
    const result = ok(monthWithholding(r, T, { month: 3, wages: m(20_000), holidayPay: m(0) }));
    expect(result.amount).toBe(1_500);
    expect(result.basis.monthRule).toBe("ordinary");
    expect(result.basis.sources).toEqual(expectedSources("table", "ordinary"));
  });

  it("with halfTaxMonth 11, month 12 is ordinary and month 11 is the half-tax month", () => {
    const card = tableCard("1234", { halfTaxMonth: 11 });
    const dec = ok(monthWithholding(r, card, { month: 12, wages: m(20_000), holidayPay: m(0) }));
    const nov = ok(monthWithholding(r, card, { month: 11, wages: m(20_000), holidayPay: m(0) }));
    expect(dec.amount).toBe(1_500);
    expect(dec.basis.monthRule).toBe("ordinary");
    expect(nov.amount).toBe(700);
    expect(nov.basis.monthRule).toBe("half-tax-month");
  });

  it("errors from the period rules pass through unchanged (above-table on wages)", () => {
    expect(err(monthWithholding(r, T, { month: 3, wages: m(30_001), holidayPay: m(0) }))).toEqual({
      kind: "above-table",
      tableNumber: "1234",
      period: "month",
      highestBasis: 30_000,
    });
  });
});

describe("Month: half-tax month, table card: the month amount on wages ÷ 2, rounded down to whole krone", () => {
  const cases: [string, number, number][] = [
    // table, wages, expected amount
    ["1234", 20_000, 700], // 15 NOK: an odd number of kroner loses 50 øre
    ["1234", 30_000, 2_000], // 40 NOK ÷ 2 = 20 NOK
    ["1234", 5_000, 0],
    ["1234", 0, 0],
    ["5678", 20_000, 7_500], // 150 NOK ÷ 2 = 75 NOK
    ["5678", 10_000, 5_000], // 100 NOK ÷ 2 = 50 NOK
    ["5678", 5_050, 2_500], // capped month amount 50 NOK ÷ 2 = 25 NOK
    ["5678", 5_150, 2_500], // capped month amount 51 NOK ÷ 2 = 25.50 → 25 NOK
  ];
  for (const [table, wages, amount] of cases) {
    it(`table ${table}, wages ${String(wages)} → ${String(amount)}`, () => {
      const card = tableCard(table);
      const result = ok(
        monthWithholding(r, card, { month: 12, wages: m(wages), holidayPay: m(0) }),
      );
      expect(result.amount).toBe(amount);
      expect(result.amount).toBe(floorKrone(monthAmount(card, wages) / 2));
      expect(result.basis.monthRule).toBe("half-tax-month");
      expect(result.basis.appliedTo).toBe(wages);
    });
  }

  it("wages above the table in the half-tax month → above-table", () => {
    expect(err(monthWithholding(r, T, { month: 12, wages: m(30_001), holidayPay: m(0) }))).toEqual({
      kind: "above-table",
      tableNumber: "1234",
      period: "month",
      highestBasis: 30_000,
    });
  });
});

describe("Month: half-tax month, percentage card: (wages ÷ 2 rounded down to whole krone) × percent, rounded down", () => {
  it("for any wages and percent", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000_000 }),
        fc.integer({ min: 0, max: 100 }),
        (wages, pct) => {
          const card = percentCard(String(pct));
          const result = ok(
            monthWithholding(r, card, { month: 12, wages: m(wages), holidayPay: m(0) }),
          );
          const half = floorKrone(Math.floor(wages / 2));
          expect(result.basis.appliedTo).toBe(half);
          expect(result.amount).toBe(percentAmount(half, String(pct)));
          expect(result.basis.monthRule).toBe("half-tax-month");
        },
      ),
    );
  });

  it("wages 1_000_199 at 30 % → appliedTo 500_000, amount 150_000", () => {
    const result = ok(monthWithholding(r, P, { month: 12, wages: m(1_000_199), holidayPay: m(0) }));
    expect(result.basis.appliedTo).toBe(500_000);
    expect(result.amount).toBe(150_000);
  });
});

describe("Month: the holiday-pay month", () => {
  it('"holiday-pay-exempt": amount equals the month amount on wages, for any holidayPay (table and percent)', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.integer({ min: 0, max: 30_000 }),
        fc.integer({ min: 0, max: 10_000_000 }),
        (table, wages, holidayPay) => {
          const card = table ? T : P;
          const result = ok(
            monthWithholding(r, card, { month: 6, wages: m(wages), holidayPay: m(holidayPay) }),
          );
          expect(result.amount).toBe(monthAmount(card, wages));
          expect(result.basis.monthRule).toBe("holiday-pay-month");
          expect(result.basis.sources).toEqual(
            expectedSources(table ? "table" : "percent", "holiday-pay-month"),
          );
        },
      ),
    );
  });

  it('"month-pay-exempt": amount equals the month amount on holidayPay, for any wages (table and percent)', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.integer({ min: 0, max: 10_000_000 }),
        fc.integer({ min: 0, max: 30_000 }),
        (table, wages, holidayPay) => {
          const choices = { holidayPayRule: "month-pay-exempt" } as const;
          const card = table ? tableCard("1234", choices) : percentCard("30", choices);
          const result = ok(
            monthWithholding(r, card, { month: 6, wages: m(wages), holidayPay: m(holidayPay) }),
          );
          expect(result.amount).toBe(monthAmount(card, holidayPay));
          expect(result.basis.monthRule).toBe("holiday-pay-month");
          expect(result.basis.appliedTo).toBe(holidayPay);
          expect(result.basis.sources).toEqual(
            expectedSources(table ? "table" : "percent", "holiday-pay-month"),
          );
        },
      ),
    );
  });

  it('"month-pay-exempt": wages above the table do not matter; the table is applied to holidayPay', () => {
    const card = tableCard("1234", { holidayPayRule: "month-pay-exempt" });
    const result = ok(
      monthWithholding(r, card, { month: 6, wages: m(1_000_000), holidayPay: m(20_000) }),
    );
    expect(result.amount).toBe(1_500);
  });

  it("the holiday-pay month follows the card's holidayPayMonth", () => {
    const card = tableCard("1234", { holidayPayMonth: 8 });
    const aug = ok(
      monthWithholding(r, card, { month: 8, wages: m(30_000), holidayPay: m(20_000) }),
    );
    expect(aug.basis.monthRule).toBe("holiday-pay-month");
    expect(aug.amount).toBe(4_000);
    expect(
      err(monthWithholding(r, card, { month: 6, wages: m(30_000), holidayPay: m(20_000) })),
    ).toEqual({
      kind: "holiday-pay-outside-month",
      month: 6,
    });
  });

  it("holidayPay 0 in the holiday-pay month still applies the holiday-pay-month rule", () => {
    const result = ok(monthWithholding(r, T, { month: 6, wages: m(20_000), holidayPay: m(0) }));
    expect(result.basis.monthRule).toBe("holiday-pay-month");
    expect(result.amount).toBe(1_500);
  });
});

describe("Month: holidayPay outside its month and negative amounts", () => {
  for (const month of MONTHS.filter((x) => x !== 6)) {
    it(`holidayPay 1 øre in month ${String(month)} → holiday-pay-outside-month`, () => {
      expect(err(monthWithholding(r, T, { month, wages: m(20_000), holidayPay: m(1) }))).toEqual({
        kind: "holiday-pay-outside-month",
        month,
      });
    });
  }

  it("negative wages → negative-amount wages; negative holidayPay → negative-amount holidayPay", () => {
    expect(err(monthWithholding(r, T, { month: 3, wages: m(-1), holidayPay: m(0) }))).toEqual({
      kind: "negative-amount",
      field: "wages",
    });
    expect(err(monthWithholding(r, T, { month: 6, wages: m(0), holidayPay: m(-1) }))).toEqual({
      kind: "negative-amount",
      field: "holidayPay",
    });
  });

  it("both negative → wages first", () => {
    expect(err(monthWithholding(r, P, { month: 6, wages: m(-100), holidayPay: m(-100) }))).toEqual({
      kind: "negative-amount",
      field: "wages",
    });
  });

  it("negative holidayPay outside its month → negative-amount, checked before holiday-pay-outside-month", () => {
    expect(err(monthWithholding(r, T, { month: 3, wages: m(0), holidayPay: m(-1) }))).toEqual({
      kind: "negative-amount",
      field: "holidayPay",
    });
  });

  it("negative wages are checked before the table (no-tables, unknown-table)", () => {
    expect(
      err(monthWithholding(rulesOf(null), T, { month: 3, wages: m(-1), holidayPay: m(0) })),
    ).toEqual({
      kind: "negative-amount",
      field: "wages",
    });
  });
});

describe("Year: twelve entries, each the month withholding, and their total", () => {
  it("entries are months 1–12 in order, entry m equals monthWithholding for m, total is their sum", () => {
    fc.assert(
      fc.property(
        cardArb,
        fc.integer({ min: 0, max: 30_000 }),
        fc.integer({ min: 0, max: 30_000 }),
        (card, monthlyWages, holidayPay) => {
          const year = ok(
            yearWithholding(r, card, { monthlyWages: m(monthlyWages), holidayPay: m(holidayPay) }),
          );
          expect(year.months.map((x) => x.month)).toEqual(MONTHS);
          const expected: MonthWithholding[] = MONTHS.map((month) =>
            ok(
              monthWithholding(r, card, {
                month,
                wages: m(monthlyWages),
                holidayPay: m(month === card.holidayPayMonth ? holidayPay : 0),
              }),
            ),
          );
          expect(year.months).toEqual(expected);
          expect(year.total).toBe(expected.reduce((s, x) => s + x.amount, 0));
        },
      ),
    );
  });

  it("an error only in the holiday-pay month is returned as the result", () => {
    const card = tableCard("1234", { holidayPayMonth: 3, holidayPayRule: "month-pay-exempt" });
    expect(
      err(yearWithholding(r, card, { monthlyWages: m(20_000), holidayPay: m(30_001) })),
    ).toEqual({
      kind: "above-table",
      tableNumber: "1234",
      period: "month",
      highestBasis: 30_000,
    });
  });

  it("errors in several months: the lowest month's error is returned", () => {
    // Month 1 fails with above-table on wages; month 2 (holiday pay, negative) with negative-amount.
    const febHoliday = tableCard("1234", { holidayPayMonth: 2 });
    expect(
      err(yearWithholding(r, febHoliday, { monthlyWages: m(30_001), holidayPay: m(-100) })),
    ).toEqual({
      kind: "above-table",
      tableNumber: "1234",
      period: "month",
      highestBasis: 30_000,
    });
    // Month 1 is now the holiday-pay month and fails first with negative-amount on holidayPay.
    const janHoliday = tableCard("1234", { holidayPayMonth: 1 });
    expect(
      err(yearWithholding(r, janHoliday, { monthlyWages: m(30_001), holidayPay: m(-100) })),
    ).toEqual({
      kind: "negative-amount",
      field: "holidayPay",
    });
  });

  it("a table card with rules built from tables null → no-tables", () => {
    expect(
      err(yearWithholding(rulesOf(null), T, { monthlyWages: m(20_000), holidayPay: m(0) })),
    ).toEqual({
      kind: "no-tables",
    });
  });
});

describe("Month: a month outside 1–12 at runtime throws RangeError", () => {
  for (const month of [0, 13, -1, 6.5, Number.NaN]) {
    it(`month ${String(month)} → RangeError`, () => {
      expect(() =>
        monthWithholding(r, T, { month: month as Month, wages: m(20_000), holidayPay: m(0) }),
      ).toThrow(RangeError);
    });
  }
});
