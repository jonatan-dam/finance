// T003 withholding: src/tax/index.ts exports exactly the functions of the SPEC and the Withholding types, and
// nothing outside src/tax imports another file of the module (src/tax/SPEC.md § Acceptance criteria ›
// Withholding (T003) › Exports and boundaries, criterion 1). T100 added the function taxCardGap (TG1); its two
// types are checked in tax-card-gap.exports.test.ts.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { importSpecifiers } from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
import * as tax from "./index.js";
// Type-only imports: these fail `pnpm typecheck` if a SPEC type is not exported from index.ts.
import type {
  HolidayPayRule,
  Month,
  MonthRule,
  MonthWithholding,
  PayPeriod,
  TableParseError,
  Withholding,
  WithholdingBasis,
  WithholdingCard,
  WithholdingError,
  WithholdingRules,
  WithholdingTables,
} from "./index.js";

const SPEC_FUNCTIONS = [
  "cardFromConfig",
  "monthWithholding",
  "parseWithholdingTables",
  "periodWithholding",
  "taxCardGap",
  "withholdingRules",
  "yearWithholding",
];

describe("Exports: src/tax/index.ts exports exactly the functions of the SPEC, and the Withholding types", () => {
  it("the runtime exports are exactly the seven SPEC functions", () => {
    expect(Object.keys(tax).sort()).toEqual(SPEC_FUNCTIONS);
    for (const name of SPEC_FUNCTIONS)
      expect(typeof (tax as Record<string, unknown>)[name], name).toBe("function");
  });

  it("exports the twelve Withholding types (checked by the type checker)", () => {
    type All = [
      HolidayPayRule,
      Month,
      MonthRule,
      MonthWithholding,
      PayPeriod,
      TableParseError,
      Withholding,
      WithholdingBasis,
      WithholdingCard,
      WithholdingError,
      WithholdingRules,
      WithholdingTables,
    ];
    const count: All["length"] = 12;
    expect(count).toBe(12);
  });

  it("PayPeriod is exactly the seven SPEC periods (checked by the type checker)", () => {
    const periods: Record<PayPeriod, true> = {
      month: true,
      "14-days": true,
      week: true,
      "4-days": true,
      "3-days": true,
      "2-days": true,
      "1-day": true,
    };
    expect(Object.keys(periods)).toHaveLength(7);
  });
});

describe("Exports: nothing outside src/tax imports a file of src/tax other than its index", () => {
  /** Every TypeScript file under src/ and tests/ that is not inside src/tax. */
  function outsideFiles(): string[] {
    const files: string[] = [];
    for (const root of ["src", "tests"]) {
      for (const f of readdirSync(repoPath(root), { recursive: true, encoding: "utf8" })) {
        const rel = join(root, f);
        if (/\.(ts|mts)$/.test(rel) && !rel.startsWith(join("src", "tax"))) files.push(rel);
      }
    }
    return files;
  }

  it("every import of src/tax from another module or a test helper goes through index", () => {
    const files = outsideFiles();
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(repoPath(file), "utf8");
      for (const spec of importSpecifiers(text)) {
        if (!/(^|\/)tax\//.test(spec)) continue;
        expect(spec, `${file} imports "${spec}"`).toMatch(/(^|\/)tax\/index(\.js|\.ts)?$/);
      }
    }
  });
});
