// T003 withholding: property tests for the SPEC's invariants over generated synthetic tables and
// random non-negative gross (src/tax/SPEC.md § Invariants › Withholding (property tests)).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  linesOfSeries,
  m,
  ok,
  PERIODS,
  percentCard,
  repoData,
  type Series,
  tableCard,
  tablesArb,
  YEAR,
} from "../../tests/helpers/tax.js";
import { isMoney } from "../core/index.js";
import {
  type Month,
  monthWithholding,
  parseWithholdingTables,
  periodWithholding,
  type WithholdingRules,
  withholdingRules,
} from "./index.js";

function rulesFromLines(lines: readonly string[]): WithholdingRules {
  return ok(withholdingRules(repoData(), YEAR, ok(parseWithholdingTables(lines.join("\n"), YEAR))));
}

/** Generated tables, one of their series, and a gross from 0 to 1 øre above its highest basis. */
const caseArb = tablesArb.chain((series) =>
  fc.integer({ min: 0, max: series.length - 1 }).chain((i) => {
    const s = series[i] as Series;
    const top = (s.lines[s.lines.length - 1]?.basisNok ?? 0) * 100;
    return fc.record({
      series: fc.constant(series),
      s: fc.constant(s),
      gross: fc.oneof(
        fc.integer({ min: 0, max: top }),
        fc.constantFrom(0, top, Math.max(top - 1, 0)),
        fc.constantFrom(...s.lines.map((l) => l.basisNok * 100)),
        fc.constantFrom(...s.lines.map((l) => l.basisNok * 100 + 1)),
      ),
    });
  }),
);

/** A percent string with up to two decimals, 0 to 100. */
const percentArb = fc
  .integer({ min: 0, max: 10_000 })
  .map((h) => `${String(Math.floor(h / 100))}.${String(h % 100).padStart(2, "0")}`);

describe("Invariant: every amount is a safe integer ≥ 0 in whole kroner, and never above gross", () => {
  it("table card, period withholding (up to the highest basis)", () => {
    fc.assert(
      fc.property(caseArb, ({ series, s, gross }) => {
        const top = (s.lines[s.lines.length - 1]?.basisNok ?? 0) * 100;
        fc.pre(gross <= top);
        const result = ok(
          periodWithholding(
            rulesFromLines(linesOfSeries(series)),
            tableCard(s.table),
            s.period,
            m(gross),
          ),
        );
        expect(isMoney(result.amount)).toBe(true);
        expect(result.amount).toBeGreaterThanOrEqual(0);
        expect(result.amount % 100).toBe(0);
        expect(result.amount).toBeLessThanOrEqual(gross);
      }),
    );
  });

  it("percentage card, period withholding, every period", () => {
    const rules = ok(withholdingRules(repoData(), YEAR, null));
    fc.assert(
      fc.property(
        fc.maxSafeNat(),
        percentArb,
        fc.constantFrom(...PERIODS),
        (gross, pct, period) => {
          const result = ok(periodWithholding(rules, percentCard(pct), period, m(gross)));
          expect(isMoney(result.amount)).toBe(true);
          expect(result.amount).toBeGreaterThanOrEqual(0);
          expect(result.amount % 100).toBe(0);
          expect(result.amount).toBeLessThanOrEqual(gross);
        },
      ),
    );
  });

  it("month withholding: whole kroner and never above appliedTo, every month rule", () => {
    const text = [
      "777710000100000010",
      "777710000200000030",
      "777710000400000090",
      "777710001000000300",
    ];
    const rules = rulesFromLines(text);
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.constantFrom<Month>(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12),
        fc.constantFrom("holiday-pay-exempt" as const, "month-pay-exempt" as const),
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 0, max: 100_000 }),
        (table, month, holidayPayRule, wages, holidayPay) => {
          const card = table
            ? tableCard("7777", { holidayPayRule })
            : percentCard("45.5", { holidayPayRule });
          const result = ok(
            monthWithholding(rules, card, {
              month,
              wages: m(wages),
              holidayPay: m(month === card.holidayPayMonth ? holidayPay : 0),
            }),
          );
          expect(isMoney(result.amount)).toBe(true);
          expect(result.amount).toBeGreaterThanOrEqual(0);
          expect(result.amount % 100).toBe(0);
          expect(result.amount).toBeLessThanOrEqual(result.basis.appliedTo);
        },
      ),
    );
  });
});

describe("Invariant: monotone up to the highest basis", () => {
  it("for one table and period, a higher gross never gives a lower amount", () => {
    fc.assert(
      fc.property(caseArb, fc.nat(), ({ series, s, gross }, delta) => {
        const top = (s.lines[s.lines.length - 1]?.basisNok ?? 0) * 100;
        fc.pre(gross <= top);
        const higher = Math.min(top, gross + (delta % (top + 1)));
        const rules = rulesFromLines(linesOfSeries(series));
        const card = tableCard(s.table);
        const a = ok(periodWithholding(rules, card, s.period, m(gross))).amount;
        const b = ok(periodWithholding(rules, card, s.period, m(higher))).amount;
        expect(b).toBeGreaterThanOrEqual(a);
      }),
    );
  });
});

describe("Invariant: lookup at or above", () => {
  it("lineBasis ≥ gross, lineBasis is a basis of the series, and no basis lies in [gross, lineBasis)", () => {
    fc.assert(
      fc.property(caseArb, ({ series, s, gross }) => {
        const top = (s.lines[s.lines.length - 1]?.basisNok ?? 0) * 100;
        fc.pre(gross <= top);
        const result = ok(
          periodWithholding(
            rulesFromLines(linesOfSeries(series)),
            tableCard(s.table),
            s.period,
            m(gross),
          ),
        );
        const lineBasis = result.basis.lineBasis ?? -1;
        const bases = s.lines.map((l) => l.basisNok * 100);
        expect(lineBasis).toBeGreaterThanOrEqual(gross);
        expect(bases).toContain(lineBasis);
        expect(bases.filter((b) => b >= gross && b < lineBasis)).toEqual([]);
        const used = s.lines.find((l) => l.basisNok * 100 === lineBasis);
        const lineAmount = (used?.amountNok ?? 0) * 100;
        expect(result.amount).toBe(lineAmount > gross ? Math.floor(gross / 100) * 100 : lineAmount);
        expect(result.basis.capped).toBe(lineAmount > gross);
      }),
    );
  });

  it("gross 1 øre above the highest basis gives above-table with that highestBasis", () => {
    fc.assert(
      fc.property(caseArb, ({ series, s }) => {
        const top = (s.lines[s.lines.length - 1]?.basisNok ?? 0) * 100;
        const result = periodWithholding(
          rulesFromLines(linesOfSeries(series)),
          tableCard(s.table),
          s.period,
          m(top + 1),
        );
        expect(result).toEqual({
          ok: false,
          error: { kind: "above-table", tableNumber: s.table, period: s.period, highestBasis: top },
        });
      }),
    );
  });
});

describe("Invariant: line order of the text does not change any result", () => {
  it("a shuffled text gives the same result for every gross probed", () => {
    fc.assert(
      fc.property(
        caseArb.chain((c) => {
          const lines = linesOfSeries(c.series);
          return fc.record({
            c: fc.constant(c),
            shuffled: fc.shuffledSubarray(lines, {
              minLength: lines.length,
              maxLength: lines.length,
            }),
          });
        }),
        ({ c, shuffled }) => {
          const a = periodWithholding(
            rulesFromLines(linesOfSeries(c.series)),
            tableCard(c.s.table),
            c.s.period,
            m(c.gross),
          );
          const b = periodWithholding(
            rulesFromLines(shuffled),
            tableCard(c.s.table),
            c.s.period,
            m(c.gross),
          );
          expect(b).toEqual(a);
        },
      ),
    );
  });
});

describe("Invariant: pure and deterministic; the arguments are not mutated", () => {
  it("the same arguments give the same result; frozen cards and inputs are accepted and unchanged", () => {
    fc.assert(
      fc.property(caseArb, ({ series, s, gross }) => {
        const lines = linesOfSeries(series);
        const text = lines.join("\n");
        const filter = Object.freeze([s.table]);
        const t1 = parseWithholdingTables(text, YEAR, Object.freeze({ tables: filter }));
        const t2 = parseWithholdingTables(text, YEAR, Object.freeze({ tables: filter }));
        expect(t2).toEqual(t1);
        expect(filter).toEqual([s.table]);
        const rules = ok(withholdingRules(repoData(), YEAR, ok(t1)));
        const card = Object.freeze(tableCard(s.table));
        const before = JSON.stringify(card);
        const a = periodWithholding(rules, card, s.period, m(gross));
        const b = periodWithholding(rules, card, s.period, m(gross));
        expect(b).toEqual(a);
        expect(JSON.stringify(card)).toBe(before);
        const input = Object.freeze({ month: 3 as const, wages: m(gross), holidayPay: m(0) });
        const ma = monthWithholding(rules, card, input);
        const mb = monthWithholding(rules, card, input);
        expect(mb).toEqual(ma);
        expect(input).toEqual({ month: 3, wages: gross, holidayPay: 0 });
      }),
      { numRuns: 50 },
    );
  });
});
