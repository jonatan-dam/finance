// T026 planner Scenarios: exports and source boundaries (src/planner/SPEC.md § Public API ›
// Scenarios; acceptance criterion P1). These are static checks: they pass against the interface
// stubs too and guard the implementation.
import { readdirSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, readJson, repoPath } from "../../tests/helpers/json.js";
import * as planner from "./index.js";

const SPEC_FUNCTIONS = [
  "applyChanges",
  "evaluateScenario",
  "parseScenario",
  "serialiseScenario",
  "suggestBudget",
];

const SPEC_TYPES = [
  "Borrower",
  "Budget",
  "BudgetEdits",
  "BudgetLine",
  "Category",
  "Change",
  "CheckStatus",
  "Debt",
  "DebtCost",
  "DebtTerm",
  "DeductionEstimate",
  "Difference",
  "Evaluation",
  "FixedCost",
  "Income",
  "IncomeCard",
  "IncomeLine",
  "LendingCheck",
  "Plan",
  "PlannerContext",
  "PlannerError",
  "PlannerOptions",
  "Scenario",
  "ScenarioEvaluation",
  "ScenarioIssue",
  "Source",
];

describe("P1 src/planner/index.ts exports exactly the names in § Scenarios", () => {
  it("the runtime exports are exactly the five functions", () => {
    expect(Object.keys(planner).sort()).toEqual(SPEC_FUNCTIONS);
    for (const name of SPEC_FUNCTIONS)
      expect(typeof (planner as Record<string, unknown>)[name], name).toBe("function");
  });

  it("with types included, the exports are exactly the five functions and the 26 SPEC types", () => {
    const file = repoPath("src/planner/index.ts");
    const program = ts.createProgram([file], {
      target: ts.ScriptTarget.ES2024,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
    });
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(file);
    const symbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
    if (symbol === undefined) throw new Error("src/planner/index.ts is not a module");
    const names = checker.getExportsOfModule(symbol).map((s) => s.getName());
    expect(names.sort()).toEqual([...SPEC_FUNCTIONS, ...SPEC_TYPES].sort());
  }, 30_000);
});

describe("P1 src/planner imports only core, facts, tax and loans, through their index files", () => {
  const sources = moduleSources("planner");

  it("finds the module's source files", () => {
    expect(sources.map((s) => s.file)).toContain("src/planner/index.ts");
  });

  it("every import is one of the module's own files or ../{core,facts,tax,loans}/index.js (so no node: module)", () => {
    for (const { file, text } of sources)
      for (const spec of importSpecifiers(text))
        expect(
          /^\.\/(?:[A-Za-z0-9-]+\/)*[A-Za-z0-9._-]+\.js$/.test(spec) ||
            /^(?:\.\.\/)+(?:core|facts|tax|loans)\/index\.js$/.test(spec),
          `${file} imports "${spec}"`,
        ).toBe(true);
  });

  it("no computed import or require", () => {
    for (const { file, text } of sources) expect(hasComputedImport(text), file).toBe(false);
  });

  it("no clock, no randomness, no process, network or console", () => {
    for (const { file, text } of sources) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(/\bDate\b|\bMath\.random\b|\bperformance\b|\bcrypto\b/);
      expect(code, file).not.toMatch(/\bprocess\b|\bglobalThis\b|\bfetch\b|\bconsole\b/);
    }
  });
});

describe("P1 src/planner has no rate, limit or tax literal and no floating-point money", () => {
  /**
   * Structural numbers the SPEC states that are not rates, limits or tax values: 0, 1 and 2, months
   * per year and the two fixed card months (12, 6), the id and label lengths (63, 64, 100), and 100
   * øre per krone.
   */
  const STRUCTURAL = new Set(["0", "1", "2", "6", "12", "63", "64", "100"]);

  /** Every numeric value in data/: facts with a numeric unit and the leaves of each tax-year file. */
  function dataValues(): Set<string> {
    const values = new Set<string>();
    const walk = (node: Json): void => {
      if (node === null || typeof node !== "object") return;
      if (!Array.isArray(node) && "value" in node && "unit" in node) {
        const v = node.value;
        if ((typeof v === "string" || typeof v === "number") && /^-?\d+(\.\d+)?$/.test(String(v)))
          values.add(String(Number(v)));
      }
      for (const child of Object.values(node)) walk(child);
    };
    walk(readJson("data/facts.json"));
    for (const name of readdirSync(repoPath("data/tax")))
      if (name.endsWith(".json")) walk(readJson(`data/tax/${name}`));
    return values;
  }

  it("no number or numeric string in the code equals a value from data/", () => {
    const forbidden = [...dataValues()].filter((v) => !STRUCTURAL.has(v));
    expect(forbidden.length).toBeGreaterThan(0);
    for (const { file, text } of moduleSources("planner")) {
      const code = stripComments(text);
      const numbers = [...code.matchAll(/(?<![\w.])(\d[\d_]*(?:\.\d+)?)n?(?![\w.])/g)].map((x) =>
        String(Number((x[1] ?? "").replace(/_/g, ""))),
      );
      const strings = [...code.matchAll(/["'`](-?\d+(?:\.\d+)?)["'`]/g)].map((x) =>
        String(Number(x[1])),
      );
      for (const literal of [...numbers, ...strings])
        expect(forbidden, `${file}: literal ${literal}`).not.toContain(literal);
    }
  });

  it("no rate is parsed from a literal, no income year is written out", () => {
    for (const { file, text } of moduleSources("planner")) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(/\bparse(?:Percent|Rate)\(\s*["'`]/);
      expect(code, file).not.toMatch(/(?<![\w.])20[0-9]{2}(?![\w.])/);
    }
  });

  it("no floating-point helpers or decimal literals", () => {
    for (const { file, text } of moduleSources("planner")) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(/\bparseFloat\b|\.toFixed\b|\.toPrecision\b|\bMath\.round\b/);
      expect(code, file).not.toMatch(/(?<![\w."'`])\d+\.\d+(?![\w."'`])/);
    }
  });
});
