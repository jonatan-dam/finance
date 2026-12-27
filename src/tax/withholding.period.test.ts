// T003 withholding: period withholding with synthetic tables (src/tax/SPEC.md § Acceptance criteria ›
// Withholding (T003) › Period withholding (unit, synthetic tables); § Rules › Period withholding and
// Sources; synthetic examples 1–11).
import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  err,
  exampleText,
  expectedSources,
  floorKrone,
  line,
  m,
  ok,
  PERIODS,
  percentAmount,
  percentCard,
  repoData,
  rulesOf,
  tableCard,
  YEAR,
} from "../../tests/helpers/tax.js";
import { getFact } from "../facts/index.js";
import { periodWithholding, type Withholding } from "./index.js";

const r = rulesOf(exampleText());
const T = tableCard("1234");
const P = percentCard("30");

/** Table basis for SPEC examples on table card T or card 5678, period month. */
function tableBasis(
  tableNumber: string,
  appliedTo: number,
  lineBasis: number,
  capped: boolean,
): Withholding["basis"] {
  return {
    year: YEAR,
    method: "table",
    tableNumber,
    period: "month",
    monthRule: null,
    appliedTo: m(appliedTo),
    lineBasis: m(lineBasis),
    capped,
    sources: expectedSources("table", null),
  };
}

describe("SPEC synthetic examples 1–11 (period withholding)", () => {
  it('1: periodWithholding(r, T, "month", 20_000) → amount 1_500, lineBasis 20_000, capped false', () => {
    expect(ok(periodWithholding(r, T, "month", m(20_000)))).toEqual({
      amount: 1_500,
      basis: tableBasis("1234", 20_000, 20_000, false),
    });
  });

  it("2: gross 15_000 → amount 1_500 (line at or above: 200 NOK)", () => {
    expect(ok(periodWithholding(r, T, "month", m(15_000)))).toEqual({
      amount: 1_500,
      basis: tableBasis("1234", 15_000, 20_000, false),
    });
  });

  it("3: gross 5_000 → amount 0 (below the first line: first line)", () => {
    expect(ok(periodWithholding(r, T, "month", m(5_000)))).toEqual({
      amount: 0,
      basis: tableBasis("1234", 5_000, 10_000, false),
    });
  });

  it("4: gross 30_001 → above-table with highestBasis 30_000", () => {
    expect(err(periodWithholding(r, T, "month", m(30_001)))).toEqual({
      kind: "above-table",
      tableNumber: "1234",
      period: "month",
      highestBasis: 30_000,
    });
  });

  it("5: card 5678, gross 5_050 → amount 5_000, lineBasis 10_000, capped true", () => {
    expect(ok(periodWithholding(r, tableCard("5678"), "month", m(5_050)))).toEqual({
      amount: 5_000,
      basis: tableBasis("5678", 5_050, 10_000, true),
    });
  });

  it("6: card 5678, gross 0 → amount 0, capped true", () => {
    expect(ok(periodWithholding(r, tableCard("5678"), "month", m(0)))).toEqual({
      amount: 0,
      basis: tableBasis("5678", 0, 10_000, true),
    });
  });

  it('7: periodWithholding(r, T, "1-day", 1_000) → no-period-in-table', () => {
    expect(err(periodWithholding(r, T, "1-day", m(1_000)))).toEqual({
      kind: "no-period-in-table",
      tableNumber: "1234",
      period: "1-day",
    });
  });

  it('8: table card "4321" → { kind: "unknown-table", tableNumber: "4321" }', () => {
    expect(err(periodWithholding(r, tableCard("4321"), "month", m(1_000)))).toEqual({
      kind: "unknown-table",
      tableNumber: "4321",
    });
  });

  it('9: gross -100 → { kind: "negative-amount", field: "gross" }', () => {
    expect(err(periodWithholding(r, T, "month", m(-100)))).toEqual({
      kind: "negative-amount",
      field: "gross",
    });
  });

  it('10: periodWithholding(r, P, "month", 4_000_000) → amount 1_200_000, lineBasis null', () => {
    expect(ok(periodWithholding(r, P, "month", m(4_000_000)))).toEqual({
      amount: 1_200_000,
      basis: {
        year: YEAR,
        method: "percent",
        tableNumber: null,
        period: "month",
        monthRule: null,
        appliedTo: 4_000_000,
        lineBasis: null,
        capped: false,
        sources: expectedSources("percent", null),
      },
    });
  });

  it('11: percent "33", week, gross 1_050 → basis 10 NOK; 3.30 NOK rounded down: amount 300', () => {
    const result = ok(periodWithholding(r, percentCard("33"), "week", m(1_050)));
    expect(result.amount).toBe(300);
    expect(result.basis.appliedTo).toBe(1_050);
    expect(result.basis.period).toBe("week");
    expect(result.basis.lineBasis).toBeNull();
  });
});

describe("Period: gross 0 gives amount 0 for every period of a valid synthetic table", () => {
  // Table 2468 has all seven periods starting at amount 0; table 9990 has all seven starting above 0.
  const text = [
    ...PERIODS.flatMap((p) => [line("2468", p, 100, 0), line("2468", p, 200, 30)]),
    ...PERIODS.flatMap((p) => [line("9990", p, 50, 25), line("9990", p, 100, 60)]),
  ].join("\n");
  const rules = rulesOf(text);

  for (const period of PERIODS) {
    it(`${period}: a series starting at amount 0 → amount 0`, () => {
      const result = ok(periodWithholding(rules, tableCard("2468"), period, m(0)));
      expect(result.amount).toBe(0);
      expect(result.basis.lineBasis).toBe(10_000);
    });

    it(`${period}: a series whose first line has an amount above 0 → amount 0, capped`, () => {
      const result = ok(periodWithholding(rules, tableCard("9990"), period, m(0)));
      expect(result.amount).toBe(0);
      expect(result.basis.capped).toBe(true);
      expect(result.basis.lineBasis).toBe(5_000);
    });
  }
});

describe("Period: a negative gross returns negative-amount for gross", () => {
  for (const gross of [-1, -100, -1_000_000]) {
    it(`table card, gross ${String(gross)}`, () => {
      expect(err(periodWithholding(r, T, "month", m(gross)))).toEqual({
        kind: "negative-amount",
        field: "gross",
      });
    });

    it(`percentage card, gross ${String(gross)}`, () => {
      expect(err(periodWithholding(r, P, "week", m(gross)))).toEqual({
        kind: "negative-amount",
        field: "gross",
      });
    });
  }

  it("negative-amount is checked before no-tables, unknown-table and no-period-in-table", () => {
    expect(err(periodWithholding(rulesOf(null), T, "month", m(-1)))).toEqual({
      kind: "negative-amount",
      field: "gross",
    });
    expect(err(periodWithholding(r, tableCard("4321"), "month", m(-1)))).toEqual({
      kind: "negative-amount",
      field: "gross",
    });
    expect(err(periodWithholding(r, T, "1-day", m(-1)))).toEqual({
      kind: "negative-amount",
      field: "gross",
    });
  });
});

describe("Period: between two lines the higher line is used; below the first line the first", () => {
  const cases: [number, number, number][] = [
    // gross, expected lineBasis, expected amount (table 1234, month)
    [1, 10_000, 0],
    [9_999, 10_000, 0],
    [10_000, 10_000, 0],
    [10_001, 20_000, 1_500],
    [19_999, 20_000, 1_500],
    [20_001, 30_000, 4_000],
    [29_999, 30_000, 4_000],
    [30_000, 30_000, 4_000],
  ];
  for (const [gross, lineBasis, amount] of cases) {
    it(`month, gross ${String(gross)} → line ${String(lineBasis)}, amount ${String(amount)}`, () => {
      const result = ok(periodWithholding(r, T, "month", m(gross)));
      expect(result.basis.lineBasis).toBe(lineBasis);
      expect(result.amount).toBe(amount);
      expect(result.basis.capped).toBe(false);
    });
  }

  it("1 øre above a line uses the next line (gross is not rounded first)", () => {
    expect(ok(periodWithholding(r, T, "month", m(20_001))).basis.lineBasis).toBe(30_000);
    expect(ok(periodWithholding(r, T, "week", m(2_001))).basis.lineBasis).toBe(4_000);
  });

  it("week: gross 1_000 (below the first line) → first line 2_000, amount 0", () => {
    const result = ok(periodWithholding(r, T, "week", m(1_000)));
    expect(result.basis.lineBasis).toBe(2_000);
    expect(result.amount).toBe(0);
  });
});

describe("Period: a line amount above gross is capped at gross rounded down to whole krone", () => {
  const card = tableCard("5678");
  const cases: [number, number, boolean][] = [
    // gross, amount, capped (table 5678, month: 100 NOK → 100 NOK, 200 NOK → 150 NOK)
    [5_050, 5_000, true],
    [99, 0, true],
    [9_999, 9_900, true],
    [10_000, 10_000, false],
    [10_001, 10_000, true],
    [14_999, 14_900, true],
    [15_000, 15_000, false],
    [20_000, 15_000, false],
  ];
  for (const [gross, amount, capped] of cases) {
    it(`gross ${String(gross)} → amount ${String(amount)}, capped ${String(capped)}`, () => {
      const result = ok(periodWithholding(r, card, "month", m(gross)));
      expect(result.amount).toBe(amount);
      expect(result.basis.capped).toBe(capped);
      expect(result.basis.appliedTo).toBe(gross);
    });
  }
});

describe("Period: table card with rules built from tables null returns no-tables", () => {
  it('every period → { kind: "no-tables" }', () => {
    const rules = rulesOf(null);
    for (const period of PERIODS)
      expect(err(periodWithholding(rules, T, period, m(10_000))), period).toEqual({
        kind: "no-tables",
      });
  });
});

describe("Period: unknown-table, no-period-in-table and above-table", () => {
  it("a table number not in the tables → unknown-table, for every period", () => {
    for (const period of PERIODS)
      expect(err(periodWithholding(r, tableCard("0000"), period, m(100))), period).toEqual({
        kind: "unknown-table",
        tableNumber: "0000",
      });
  });

  it("a period without lines in the table → no-period-in-table, for each missing period", () => {
    for (const period of ["14-days", "4-days", "3-days", "2-days", "1-day"] as const)
      expect(err(periodWithholding(r, T, period, m(100))), period).toEqual({
        kind: "no-period-in-table",
        tableNumber: "1234",
        period,
      });
    expect(err(periodWithholding(r, tableCard("5678"), "week", m(100)))).toEqual({
      kind: "no-period-in-table",
      tableNumber: "5678",
      period: "week",
    });
  });

  it("gross above the highest basis → above-table with that highestBasis", () => {
    expect(err(periodWithholding(r, T, "week", m(4_001)))).toEqual({
      kind: "above-table",
      tableNumber: "1234",
      period: "week",
      highestBasis: 4_000,
    });
    expect(err(periodWithholding(r, tableCard("5678"), "month", m(1_000_000)))).toEqual({
      kind: "above-table",
      tableNumber: "5678",
      period: "month",
      highestBasis: 20_000,
    });
  });
});

describe("Period: a percentage card", () => {
  it("returns (gross rounded down to whole krone) × percent, rounded down, for every period", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000_000 }),
        fc.integer({ min: 0, max: 10_000 }),
        fc.constantFrom(...PERIODS),
        (gross, hundredths, period) => {
          const percent = `${String(Math.floor(hundredths / 100))}.${String(hundredths % 100).padStart(2, "0")}`;
          const result = ok(periodWithholding(r, percentCard(percent), period, m(gross)));
          expect(result.amount).toBe(percentAmount(gross, percent));
          expect(result.basis.lineBasis).toBeNull();
          expect(result.basis.tableNumber).toBeNull();
          expect(result.basis.capped).toBe(false);
          expect(result.basis.appliedTo).toBe(gross);
          expect(result.basis.method).toBe("percent");
          expect(result.basis.period).toBe(period);
        },
      ),
    );
  });

  it("boundaries: gross 0, 99 øre and 100 øre at 30 %", () => {
    expect(ok(periodWithholding(r, P, "month", m(0))).amount).toBe(0);
    expect(ok(periodWithholding(r, P, "month", m(99))).amount).toBe(0);
    expect(ok(periodWithholding(r, P, "month", m(1_000))).amount).toBe(300);
    expect(ok(periodWithholding(r, P, "month", m(1_099))).amount).toBe(300);
    expect(ok(periodWithholding(r, P, "month", m(400))).amount).toBe(100);
  });

  it("percent 0 gives 0 and percent 100 gives the gross rounded down to whole krone", () => {
    expect(ok(periodWithholding(r, percentCard("0"), "month", m(123_456))).amount).toBe(0);
    expect(ok(periodWithholding(r, percentCard("100"), "month", m(123_456))).amount).toBe(
      floorKrone(123_456),
    );
  });

  it("works with rules built from tables null", () => {
    const rules = rulesOf(null);
    for (const period of PERIODS)
      expect(ok(periodWithholding(rules, P, period, m(4_000_000))).amount, period).toBe(1_200_000);
  });
});

describe("Period: basis.sources equals the SPEC's Sources list", () => {
  it("table card: always-sources plus the four table facts, sorted and unique", () => {
    const sources = ok(periodWithholding(r, T, "month", m(20_000))).basis.sources;
    expect(sources).toEqual(expectedSources("table", null));
    expect([...sources]).toEqual([...new Set(sources)].sort());
  });

  it("percentage card: always-sources only", () => {
    const sources = ok(periodWithholding(r, P, "week", m(20_000))).basis.sources;
    expect(sources).toEqual(["data/tax/2026.json#status", "tax.withholding.rounding"]);
  });

  it("every source names a fact id present in the data or an existing data/tax/<year>.json#<path>", () => {
    const all = [
      ...expectedSources("table", "holiday-pay-month"),
      ...expectedSources("percent", "half-tax-month"),
    ];
    const seen = new Set<string>();
    for (const result of [
      ok(periodWithholding(r, T, "month", m(20_000))),
      ok(periodWithholding(r, P, "month", m(20_000))),
    ])
      for (const s of result.basis.sources) seen.add(s);
    for (const s of [...all, ...seen]) {
      const taxPath = /^data\/tax\/(\d{4})\.json#(.+)$/.exec(s);
      if (taxPath) {
        const doc = JSON.parse(
          readFileSync(repoPath(`data/tax/${taxPath[1] ?? ""}.json`), "utf8"),
        ) as Record<string, unknown>;
        expect(Object.keys(doc), s).toContain(taxPath[2]);
      } else {
        expect(() => getFact(repoData().facts, s), s).not.toThrow();
      }
    }
  });
});
