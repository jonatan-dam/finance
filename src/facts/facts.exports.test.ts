// T002 facts: everything in the SPEC's public API is exported from src/facts/index.ts
// (src/facts/SPEC.md § Acceptance criteria › Facts (T002), AC22).
import { describe, expect, it } from "vitest";
import * as facts from "./index.js";
// Type-only imports: these fail `pnpm typecheck` if a SPEC type is not exported from index.ts.
import type {
  DueItem,
  Fact,
  FactIndex,
  FactLookupError,
  FactSource,
  FactStatus,
  FactsData,
  FactsIssue,
  FactsLoadError,
  FactsResult,
  FactUnit,
  FactValueError,
  IsoDate,
  Label,
  TaxBracket,
  TaxValue,
  TaxValueError,
  TaxYear,
  TaxYearError,
} from "./index.js";

const SPEC_FUNCTIONS = [
  "loadFacts",
  "parseFacts",
  "loadData",
  "formatFactsIssues",
  "getFact",
  "allFacts",
  "factOn",
  "asRate",
  "asDecimal",
  "asInteger",
  "asMoney",
  "asBoolean",
  "asDate",
  "asText",
  "loadTaxYear",
  "parseTaxYear",
  "taxYear",
  "known",
  "dueFacts",
  "runFactsDue",
];

describe("AC22: everything is exported from src/facts/index.ts", () => {
  for (const name of SPEC_FUNCTIONS) {
    it(`exports function ${name}`, () => {
      expect(typeof (facts as Record<string, unknown>)[name]).toBe("function");
    });
  }

  it("exports the UnknownFactError class, an Error subclass with an id", () => {
    const e = new facts.UnknownFactError("example.nothing");
    expect(e).toBeInstanceOf(Error);
    expect(e.id).toBe("example.nothing");
  });

  it("exports the SPEC types (checked by the type checker)", () => {
    type All = [
      DueItem,
      Fact,
      FactIndex,
      FactLookupError,
      FactSource,
      FactStatus,
      FactsData,
      FactsIssue,
      FactsLoadError,
      FactsResult<number>,
      FactUnit,
      FactValueError,
      IsoDate,
      Label,
      TaxBracket,
      TaxValue<number>,
      TaxValueError,
      TaxYear,
      TaxYearError,
    ];
    const count: All["length"] = 19;
    expect(count).toBe(19);
  });

  it("FactUnit is exactly the SPEC's closed list of twelve units (checked by the type checker)", () => {
    const units: Record<FactUnit, true> = {
      text: true,
      account_number: true,
      percent: true,
      percent_per_year: true,
      factor: true,
      months: true,
      days: true,
      minutes: true,
      fetches_per_day: true,
      NOK: true,
      boolean: true,
      date: true,
    };
    expect(Object.keys(units)).toHaveLength(12);
  });
});
