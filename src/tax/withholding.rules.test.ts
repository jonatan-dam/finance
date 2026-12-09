// T003 withholding: resolving the rules for an income year (src/tax/SPEC.md § Acceptance criteria ›
// Withholding (T003) › Rules; § Rules › Rules resolution; synthetic examples 19, 20, 21).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fixtureDataDir } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  dataWithUnknownFacts,
  err,
  exampleText,
  ok,
  repoData,
  ruleFactIds,
  tablesOf,
  YEAR,
} from "../../tests/helpers/tax.js";
import { loadData } from "../facts/index.js";
import { withholdingRules } from "./index.js";

/** Synthetic tax years from fixtures/facts/data: 2030 adopted, 2031 proposal. */
function syntheticTaxYears() {
  const loaded = loadData(fixtureDataDir());
  if (!loaded.ok) throw new Error("test setup: fixture data does not load");
  return loaded.value.taxYears;
}

describe('Rules: withholdingRules(loadData("data"), 2026, tables) resolves', () => {
  it("returns ok: true with tables parsed for 2026", () => {
    const r = withholdingRules(repoData(), YEAR, tablesOf(exampleText()));
    expect(r.ok).toBe(true);
    expect(ok(r).year).toBe(YEAR);
  });

  it("returns ok: true with tables null", () => {
    const r = withholdingRules(repoData(), YEAR, null);
    expect(r.ok).toBe(true);
    expect(ok(r).year).toBe(YEAR);
  });
});

describe("Rules: a year with no tax file returns missing-year", () => {
  it('SPEC example 20: withholdingRules(data, 1999, null) → { kind: "missing-year", year: 1999 }', () => {
    expect(err(withholdingRules(repoData(), 1999, null))).toEqual({
      kind: "missing-year",
      year: 1999,
    });
  });

  it("missing-year is checked before the table year", () => {
    expect(err(withholdingRules(repoData(), 1999, tablesOf(exampleText(), YEAR)))).toEqual({
      kind: "missing-year",
      year: 1999,
    });
  });
});

describe("Rules: a year whose tax file has status proposal returns proposal-year", () => {
  it('synthetic 2031 (proposal) → { kind: "proposal-year", year: 2031 }', () => {
    const data = dataWithUnknownFacts([], syntheticTaxYears());
    expect(err(withholdingRules(data, 2031, null))).toEqual({ kind: "proposal-year", year: 2031 });
  });

  it("proposal-year is checked before the table year", () => {
    const data = dataWithUnknownFacts([], syntheticTaxYears());
    expect(err(withholdingRules(data, 2031, tablesOf(exampleText(), YEAR)))).toEqual({
      kind: "proposal-year",
      year: 2031,
    });
  });
});

describe("Rules: tables parsed for another year return table-year-mismatch", () => {
  it('SPEC example 21: tables for 2025, rules for 2026 → { kind: "table-year-mismatch", year: 2026, tablesYear: 2025 }', () => {
    expect(err(withholdingRules(repoData(), YEAR, tablesOf(exampleText(), 2025)))).toEqual({
      kind: "table-year-mismatch",
      year: 2026,
      tablesYear: 2025,
    });
  });

  it("table-year-mismatch is checked before the facts", () => {
    const data = dataWithUnknownFacts(["tax.withholding.rounding"]);
    expect(err(withholdingRules(data, YEAR, tablesOf(exampleText(), 2027)))).toEqual({
      kind: "table-year-mismatch",
      year: 2026,
      tablesYear: 2027,
    });
  });
});

describe("Rules: each of the eight rule facts made unknown returns unknown-value naming it", () => {
  const ids = ruleFactIds(YEAR);

  it("the list has eight ids, with 2026 substituted", () => {
    expect(ids).toHaveLength(8);
    expect(ids).toContain("tax.withholding.table_number_scheme.2026");
    expect(ids).toContain("tax.withholding.income_bands.2026");
  });

  for (const id of ids) {
    it(`${id} at ? → { kind: "unknown-value", source: "${id}" } (with tables)`, () => {
      const data = dataWithUnknownFacts([id]);
      expect(err(withholdingRules(data, YEAR, tablesOf(exampleText())))).toEqual({
        kind: "unknown-value",
        source: id,
      });
    });

    it(`${id} at ? → unknown-value also with tables null`, () => {
      const data = dataWithUnknownFacts([id]);
      expect(err(withholdingRules(data, YEAR, null))).toEqual({
        kind: "unknown-value",
        source: id,
      });
    });
  }

  it('SPEC example 19: tax.withholding.rounding at ? → { kind: "unknown-value", source: "tax.withholding.rounding" }', () => {
    const data = dataWithUnknownFacts(["tax.withholding.rounding"]);
    expect(err(withholdingRules(data, YEAR, tablesOf(exampleText())))).toEqual({
      kind: "unknown-value",
      source: "tax.withholding.rounding",
    });
  });

  it("with two unknown, the first in sorted order is named (every pair)", () => {
    for (const a of ids) {
      for (const b of ids) {
        if (a >= b) continue;
        const data = dataWithUnknownFacts([b, a]);
        expect(err(withholdingRules(data, YEAR, null)), `${a} + ${b}`).toEqual({
          kind: "unknown-value",
          source: a,
        });
      }
    }
  });

  it("the synthetic FactsData with no unknown fact still resolves (the setup itself is sound)", () => {
    expect(withholdingRules(dataWithUnknownFacts([]), YEAR, null).ok).toBe(true);
  });
});
