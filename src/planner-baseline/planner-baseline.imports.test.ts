// T170 and T173 planner baseline: the last sentence of the criteria PB12 and RD12 ("the module imports only what
// src/planner-baseline/CLAUDE.md allows"), the names that index.ts exports (SPEC.md § Public API and § Public API of
// the second part), and the static part of the invariant "The function reads no clock and no store". Static checks of the source files: they pass
// against the interface stub too and guard the implementation.
import ts from "typescript";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
import * as plannerBaseline from "./index.js";

const SOURCES = moduleSources("planner-baseline");

/** One name of an import or re-export. `name` is the name in the other module; `*` for all of it. */
type Imported = {
  readonly file: string;
  readonly from: string;
  readonly name: string;
  /** True when nothing of the other module is loaded for this name at run time. */
  readonly typeOnly: boolean;
};

/** The names of every static import and re-export in the module's source files. */
const IMPORTED: readonly Imported[] = SOURCES.flatMap(({ file, text }) =>
  ts
    .createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    .statements.flatMap((s): Imported[] => {
      if (!ts.isImportDeclaration(s) && !ts.isExportDeclaration(s)) return [];
      if (s.moduleSpecifier === undefined || !ts.isStringLiteral(s.moduleSpecifier)) return [];
      const from = s.moduleSpecifier.text;
      const clause = ts.isImportDeclaration(s) ? s.importClause : undefined;
      const names = ts.isImportDeclaration(s) ? clause?.namedBindings : s.exportClause;
      const typeOnly = ts.isImportDeclaration(s)
        ? clause?.phaseModifier === ts.SyntaxKind.TypeKeyword
        : s.isTypeOnly;
      // `import { type X }` still loads the module at run time with verbatimModuleSyntax.
      if (names !== undefined && (ts.isNamedImports(names) || ts.isNamedExports(names)))
        return [
          ...(clause?.name === undefined ? [] : [{ file, from, name: "default", typeOnly }]),
          ...names.elements.map((e) => ({
            file,
            from,
            name: (e.propertyName ?? e.name).text,
            typeOnly,
          })),
        ];
      return [{ file, from, name: "*", typeOnly }];
    }),
);

const fromModule = (from: string) => IMPORTED.filter((i) => i.from === from);

describe("PB12 the module imports only what src/planner-baseline/CLAUDE.md allows", () => {
  it("every import is one of its own files or the index of core, config, reconcile, loans, ingest, planner, facts or store", () => {
    const allowed = [
      ...["core", "config", "reconcile", "loans", "ingest", "planner", "facts", "store"],
    ].map((name) => `../${name}/index.js`);
    expect(SOURCES.map(({ file }) => file)).toContain("src/planner-baseline/index.ts");
    let checked = 0;
    for (const { file, text } of SOURCES) {
      expect(hasComputedImport(text), `${file} has a computed import`).toBe(false);
      for (const spec of importSpecifiers(text)) {
        checked += 1;
        if (/^\.\/[a-z0-9-]+\.js$/.test(spec)) continue;
        expect(allowed, `${file} imports "${spec}"`).toContain(spec);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("from src/ingest, src/loans and src/reconcile it loads only the functions of § Imports; all else is a type", () => {
    const LOADED = {
      "../ingest/index.js": ["storedImportedTo", "storedRecords"],
      "../loans/index.js": [
        ...["findLoanPayments", "readLoanBalances", "latestLoanBalance", "resolveLoanRate"],
        ...["scheduleInputFromConfig", "amortisationSchedule", "scheduleFromPayment"],
      ],
      "../reconcile/index.js": ["matchTransfers", "readStoredBalances"],
    };
    for (const [from, names] of Object.entries(LOADED)) {
      expect(fromModule(from).length, from).toBeGreaterThan(0);
      for (const i of fromModule(from))
        if (!i.typeOnly && !names.includes(i.name))
          expect.fail(`${i.file} loads "${i.name}" from ${from}: use "import type"`);
    }
  });

  it("src/planner, src/facts and src/store give it only types", () => {
    for (const from of ["planner", "facts", "store"]) {
      const names = fromModule(`../${from}/index.js`);
      expect(names.length, from).toBeGreaterThan(0);
      expect(names.filter((i) => !i.typeOnly)).toEqual([]);
    }
  });
});

describe("§ Public API: src/planner-baseline/index.ts exports the three functions and the types, and nothing else", () => {
  const FUNCTIONS = ["baselineDebts", "buildBaseline", "readBaselineData"];

  it("the only exports at run time are the functions buildBaseline, readBaselineData and baselineDebts", () => {
    expect(Object.keys(plannerBaseline).sort()).toEqual(FUNCTIONS);
    for (const value of Object.values(plannerBaseline)) expect(typeof value).toBe("function");
  });

  it("the exported types are the nineteen of the SPEC", () => {
    const index = SOURCES.find(({ file }) => file === "src/planner-baseline/index.ts");
    const source = ts.createSourceFile("index.ts", index?.text ?? "", ts.ScriptTarget.Latest, true);
    const names = source.statements.flatMap((s) => {
      if (ts.isExportDeclaration(s))
        return s.exportClause !== undefined && ts.isNamedExports(s.exportClause)
          ? s.exportClause.elements.map((e) => e.name.text)
          : ["*"];
      const exported =
        ts.canHaveModifiers(s) &&
        ts.getModifiers(s)?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) === true;
      return exported && (ts.isTypeAliasDeclaration(s) || ts.isInterfaceDeclaration(s))
        ? [s.name.text]
        : [];
    });
    expect(names.filter((name) => !FUNCTIONS.includes(name)).sort()).toEqual([
      ...["AbsentItem", "BaselineBuildError", "BaselineData", "BaselineDataError"],
      ...["BaselineInput", "BaselineItem", "BaselineList", "BaselineMonths", "BaselineNote"],
      ...["BaselineRest", "CardBalance", "LoanDebt", "LoanDebts", "Month", "NoDebtReason"],
      ...["RecordSum", "RecordTotals", "StoredAccount", "StoredBaseline"],
    ]);
  });
});

describe("Invariant: the function reads no clock and no store, and logs nothing (§ Privacy)", () => {
  it("no source file uses a clock, randomness, the process or the console", () => {
    expect(SOURCES.length).toBeGreaterThan(0);
    for (const { file, text } of SOURCES) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(/\bDate\b|\bTemporal\b|\bIntl\b|\bperformance\b/);
      expect(code, file).not.toMatch(/\bMath\.random\b|\bcrypto\b/);
      expect(code, file).not.toMatch(/\bprocess\b|\bglobalThis\b|\bconsole\b/);
    }
  });
});
