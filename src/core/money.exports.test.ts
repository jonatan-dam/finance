// T001 Money: the public API goes through src/core/index.ts (SPEC.md § Money, acceptance criterion 22).
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as core from "./index.js";
// Type-only imports: these fail `pnpm typecheck` if a SPEC type is not exported from index.ts.
import type {
  CreditError,
  DebitCreditError,
  Money,
  MoneyParseError,
  MoneyResult,
  PercentOfError,
  Rate,
  RateParseError,
  RoundingMode,
} from "./index.js";

const SPEC_FUNCTIONS = [
  "ore",
  "kroner",
  "isMoney",
  "parseMoney",
  "toDecimalString",
  "toOre",
  "add",
  "subtract",
  "sum",
  "negate",
  "reverse",
  "abs",
  "compare",
  "equals",
  "lessThan",
  "greaterThan",
  "min",
  "max",
  "isZero",
  "isNegative",
  "isPositive",
  "sign",
  "withinTolerance",
  "parseRate",
  "parsePercent",
  "multiply",
  "addPercent",
  "removePercent",
  "percentOf",
  "roundTo",
  "allocate",
  "allocateByWeights",
  "applyCredit",
  "toDebitCredit",
  "fromDebitCredit",
  "runningBalance",
] as const;

describe("everything in the Money SPEC is exported from src/core/index.ts", () => {
  it.each(SPEC_FUNCTIONS)("%s is an exported function", (name) => {
    expect(typeof (core as Record<string, unknown>)[name]).toBe("function");
  });

  it("ZERO is exported and is 0", () => {
    expect(Object.is(core.ZERO, 0)).toBe(true);
  });

  it("the SPEC types are exported (checked by tsc)", () => {
    type Exported = [
      Money,
      Rate,
      RoundingMode,
      MoneyResult<Money, MoneyParseError>,
      MoneyResult<Rate, RateParseError>,
      CreditError,
      DebitCreditError,
      PercentOfError,
    ];
    const names: Exported["length"] = 8;
    expect(names).toBe(8);
  });
});

describe("nothing in src/core other than index.ts is imported by other modules", () => {
  const srcDir = fileURLToPath(new URL("..", import.meta.url));

  function tsFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return tsFiles(path);
      return entry.name.endsWith(".ts") ? [path] : [];
    });
  }

  it("no file outside src/core imports a src/core file other than its index", () => {
    const deepImport = /from\s+["'][^"']*\bcore\/(?!index(\.js|\.ts)?["'])[^"']+["']/;
    const offenders = tsFiles(srcDir)
      .map((path) => relative(srcDir, path))
      .filter((path) => !path.startsWith("core/"))
      .filter((path) => deepImport.test(readFileSync(join(srcDir, path), "utf8")));
    expect(offenders).toEqual([]);
  });
});
