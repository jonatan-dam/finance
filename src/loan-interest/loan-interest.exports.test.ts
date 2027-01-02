// T213 loan interest, criterion YR1: what src/loan-interest/index.ts exports, the types and the signature of
// src/loan-interest/SPEC.md § Public API (checked by the type checker, `pnpm typecheck`), and static checks of the source
// files: the imports that src/loan-interest/CLAUDE.md allows, and no clock, randomness, process or console.
import ts from "typescript";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
import type { LoanConfig } from "../config/index.js";
import type { IsoDate } from "../core/index.js";
import type { LoanBalance, LoanPaymentRecord } from "../loans/index.js";
import type { Store } from "../store/index.js";
import type {
  LoanAccountData,
  LoanBalanceData,
  LoanInterestData,
  LoanInterestReadError,
  readLoanInterestData,
} from "./index.js";
import * as loanInterest from "./index.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

const SOURCES = moduleSources("loan-interest");
const INDEX = "src/loan-interest/index.ts";

const parsed = (file: string, text: string) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

/** One name of an import or re-export. `name` is the name in the other module; `*` for all of it. */
type Imported = {
  readonly file: string;
  readonly from: string;
  readonly name: string;
  /** True when the name is marked as a type, so that it is not loaded at run time. */
  readonly typeOnly: boolean;
};

/** The names of every static import and re-export in the module's source files. */
const IMPORTED: readonly Imported[] = SOURCES.flatMap(({ file, text }) =>
  parsed(file, text).statements.flatMap((s): Imported[] => {
    if (!ts.isImportDeclaration(s) && !ts.isExportDeclaration(s)) return [];
    if (s.moduleSpecifier === undefined || !ts.isStringLiteral(s.moduleSpecifier)) return [];
    const from = s.moduleSpecifier.text;
    const clause = ts.isImportDeclaration(s) ? s.importClause : undefined;
    const names = ts.isImportDeclaration(s) ? clause?.namedBindings : s.exportClause;
    const typeOnly = ts.isImportDeclaration(s)
      ? clause?.phaseModifier === ts.SyntaxKind.TypeKeyword
      : s.isTypeOnly;
    if (names === undefined || !(ts.isNamedImports(names) || ts.isNamedExports(names)))
      return [{ file, from, name: "*", typeOnly }];
    return [
      ...(clause?.name === undefined ? [] : [{ file, from, name: "default", typeOnly }]),
      ...names.elements.map((e) => ({
        file,
        from,
        name: (e.propertyName ?? e.name).text,
        typeOnly: typeOnly || e.isTypeOnly,
      })),
    ];
  }),
);

describe("YR1 index.ts exports the function and the four types, and nothing else", () => {
  it("the only export at run time is the function readLoanInterestData", () => {
    expect(Object.keys(loanInterest)).toEqual(["readLoanInterestData"]);
    expect(typeof loanInterest.readLoanInterestData).toBe("function");
  });

  it("the other exported names are the four types", () => {
    const index = SOURCES.find(({ file }) => file === INDEX);
    const names = parsed(INDEX, index?.text ?? "").statements.flatMap((s) => {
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
    expect(names.filter((name) => name !== "readLoanInterestData").sort()).toEqual([
      ...["LoanAccountData", "LoanBalanceData", "LoanInterestData", "LoanInterestReadError"],
    ]);
  });
});

describe("YR1 the types and the signature are exactly those of the SPEC (checked by the type checker)", () => {
  it("LoanInterestReadError, LoanAccountData, LoanBalanceData and LoanInterestData", () => {
    const error: Equal<LoanInterestReadError, "storage" | "stored-invalid"> = true;
    const account: Equal<
      LoanAccountData,
      | {
          readonly kind: "read";
          readonly accountId: string;
          readonly importedTo: IsoDate | null;
          readonly records: readonly LoanPaymentRecord[];
        }
      | {
          readonly kind: "not-read";
          readonly accountId: string;
          readonly error: LoanInterestReadError;
        }
    > = true;
    const loan: Equal<
      LoanBalanceData,
      | {
          readonly kind: "read";
          readonly loanId: string;
          readonly balances: readonly LoanBalance[];
        }
      | {
          readonly kind: "not-read";
          readonly loanId: string;
          readonly error: LoanInterestReadError;
        }
    > = true;
    const data: Equal<
      LoanInterestData,
      {
        readonly accounts: readonly LoanAccountData[];
        readonly loans: readonly LoanBalanceData[];
      }
    > = true;
    expect([error, account, loan, data]).toEqual([true, true, true, true]);
  });

  it("readLoanInterestData takes two parts of the store and the loans, and promises the data", () => {
    const signature: Equal<
      typeof readLoanInterestData,
      (
        store: Pick<Store, "imports" | "loanBalances">,
        loans: readonly LoanConfig[],
      ) => Promise<LoanInterestData>
    > = true;
    expect(signature).toBe(true);
  });
});

describe("YR1 the module imports only what src/loan-interest/CLAUDE.md allows", () => {
  it("every import is one of its own files or the index of core, config, ingest, loans or store", () => {
    const allowed = ["core", "config", "ingest", "loans", "store"].map(
      (name) => `../${name}/index.js`,
    );
    expect(SOURCES.map(({ file }) => file)).toContain(INDEX);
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

  it("from src/ingest and src/loans it loads exactly the three functions that the SPEC reads with", () => {
    const loaded = (from: string) =>
      [
        ...new Set(IMPORTED.filter((i) => i.from === from && !i.typeOnly).map((i) => i.name)),
      ].sort();
    expect(loaded("../ingest/index.js")).toEqual(["storedImportedTo", "storedRecords"]);
    expect(loaded("../loans/index.js")).toEqual(["readLoanBalances"]);
  });

  it("from src/config and src/store it takes only types, and from src/loans never LoanYearInterest", () => {
    const typesOnly = IMPORTED.filter(({ from }) => /^\.\.\/(?:config|store)\//.test(from));
    expect(typesOnly.length).toBeGreaterThan(0);
    expect(typesOnly.filter(({ typeOnly }) => !typeOnly)).toEqual([]);
    const fromLoans = IMPORTED.filter(({ from }) => from === "../loans/index.js");
    expect(fromLoans.length).toBeGreaterThan(0);
    expect(fromLoans.filter(({ name }) => name === "LoanYearInterest")).toEqual([]);
  });
});

describe("YR1 the module uses no clock, no randomness, no process and no console", () => {
  it("no source file names one of them", () => {
    expect(SOURCES.length).toBeGreaterThan(0);
    for (const { file, text } of SOURCES) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(/\bDate\b|\bTemporal\b|\bIntl\b|\bperformance\b/);
      expect(code, file).not.toMatch(/\bMath\.random\b|\bcrypto\b/);
      expect(code, file).not.toMatch(/\bprocess\b|\bglobalThis\b|\bconsole\b/);
    }
  });
});
