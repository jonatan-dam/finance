// T138 and T140 investments: exports, signatures and imports of the module (src/investments/SPEC.md § Public API,
// § Limits and § File; acceptance criteria IV1 and IF1). Read from the source files, or checked by the type checker.
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import type {
  Figure,
  FundOverview,
  GroupOverview,
  InvestmentDocument,
  InvestmentDraft,
  InvestmentFileError,
  InvestmentFileResult,
  InvestmentFund,
  InvestmentInputError,
  InvestmentMovement,
  InvestmentOverview,
  InvestmentRowRule,
  Investments,
  MovementType,
  PartialSum,
  Share,
  ValueFigure,
} from "./index.js";
import {
  createInvestmentDocument,
  investmentOverview,
  MAX_AMOUNT_ORE,
  MAX_FILE_BYTES,
  MAX_FILE_ROWS,
  readInvestmentFile,
  readInvestments,
} from "./index.js";

const INDEX = "src/investments/index.ts";

const sourceOf = (file: string, text: string) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

/** Every name that the index exports, types included; "*" for a star export. */
function exportedNames(): string[] {
  const names: string[] = [];
  for (const s of sourceOf(INDEX, readFileSync(repoPath(INDEX), "utf8")).statements) {
    if (ts.isExportAssignment(s)) names.push("default");
    if (ts.isExportDeclaration(s)) {
      if (s.exportClause === undefined || !ts.isNamedExports(s.exportClause)) names.push("*");
      else names.push(...s.exportClause.elements.map(({ name }) => name.text));
    }
    if (!ts.canHaveModifiers(s)) continue;
    if (!ts.getModifiers(s)?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isVariableStatement(s))
      names.push(...s.declarationList.declarations.map(({ name }) => name.getText()));
    else names.push((s as ts.DeclarationStatement).name?.getText() ?? "default");
  }
  return names.sort();
}

/** Every node of the module's source files (not the tests), with its file. */
function allNodes(): { file: string; node: ts.Node }[] {
  const nodes: { file: string; node: ts.Node }[] = [];
  for (const { file, text } of moduleSources("investments")) {
    const visit = (node: ts.Node): void => {
      nodes.push({ file, node });
      ts.forEachChild(node, visit);
    };
    visit(sourceOf(file, text));
  }
  return nodes;
}

describe("IV1 src/investments/index.ts exports the functions, the constant and the types of the SPEC", () => {
  it("exports exactly the four functions, the three constants and the 17 types", () => {
    expect(exportedNames()).toEqual([
      "Figure",
      "FundOverview",
      "GroupOverview",
      "InvestmentDocument",
      "InvestmentDraft",
      "InvestmentFileError",
      "InvestmentFileResult",
      "InvestmentFund",
      "InvestmentInputError",
      "InvestmentMovement",
      "InvestmentOverview",
      "InvestmentRowRule",
      "Investments",
      "MAX_AMOUNT_ORE",
      "MAX_FILE_BYTES",
      "MAX_FILE_ROWS",
      "MovementType",
      "PartialSum",
      "Share",
      "ValueFigure",
      "createInvestmentDocument",
      "investmentOverview",
      "readInvestmentFile",
      "readInvestments",
    ]);
  });

  it("MAX_AMOUNT_ORE is 1 000 000 000 kroner in øre", () => {
    expect(MAX_AMOUNT_ORE).toBe(100_000_000_000);
  });

  it("the three functions have the signatures of the SPEC (checked by the type checker)", () => {
    expectTypeOf(createInvestmentDocument).toEqualTypeOf<
      (
        draft: InvestmentDraft,
        current: Investments,
        today: IsoDate,
      ) => MoneyResult<InvestmentDocument, InvestmentInputError>
    >();
    expectTypeOf(readInvestments).toEqualTypeOf<
      (
        documents: readonly unknown[],
      ) => MoneyResult<Investments, { readonly kind: "stored-invalid" }>
    >();
    expectTypeOf(investmentOverview).toEqualTypeOf<
      (investments: Investments) => InvestmentOverview
    >();
  });

  it("the types of § Entries are those of the SPEC (checked by the type checker)", () => {
    expectTypeOf<MovementType>().toEqualTypeOf<"purchase" | "sale" | "payout">();
    expectTypeOf<InvestmentDraft>().toEqualTypeOf<
      | {
          readonly kind: "fund";
          readonly fundId: string;
          readonly fund: { readonly name: string; readonly group: string | null } | null;
        }
      | {
          readonly kind: "opening";
          readonly fundId: string;
          readonly opening: { readonly day: IsoDate; readonly paidIn: Money | null } | null;
        }
      | {
          readonly kind: "movement";
          readonly movementId: string;
          readonly movement: {
            readonly fundId: string;
            readonly type: MovementType;
            readonly day: IsoDate;
            readonly amount: Money;
          } | null;
        }
      | {
          readonly kind: "value";
          readonly fundId: string;
          readonly day: IsoDate;
          readonly value: Money | null;
        }
    >();
    expectTypeOf<InvestmentDocument>().toEqualTypeOf<{ readonly version: 1 } & InvestmentDraft>();
    expectTypeOf<InvestmentInputError>().toEqualTypeOf<
      | {
          readonly kind: "invalid-input";
          readonly field: "id" | "name" | "group" | "type" | "amount" | "day";
        }
      | { readonly kind: "day-in-future" }
      | { readonly kind: "unknown-fund" }
      | { readonly kind: "name-taken" }
    >();
    expectTypeOf<InvestmentMovement>().toEqualTypeOf<{
      readonly movementId: string;
      readonly type: MovementType;
      readonly day: IsoDate;
      readonly amount: Money;
    }>();
    expectTypeOf<InvestmentFund>().toEqualTypeOf<{
      readonly fundId: string;
      readonly name: string;
      readonly group: string | null;
      readonly opening: { readonly day: IsoDate; readonly paidIn: Money | null } | null;
      readonly movements: readonly InvestmentMovement[];
      readonly values: readonly { readonly day: IsoDate; readonly value: Money }[];
    }>();
    expectTypeOf<Investments>().toEqualTypeOf<{ readonly funds: readonly InvestmentFund[] }>();
  });

  it("the types of § Overview are those of the SPEC (checked by the type checker)", () => {
    expectTypeOf<Figure<"a" | "b">>().toEqualTypeOf<
      | { readonly known: true; readonly amount: Money }
      | { readonly known: false; readonly reason: "a" | "b" }
    >();
    expectTypeOf<Share>().toEqualTypeOf<
      | { readonly known: true; readonly basisPoints: number }
      | { readonly known: false; readonly reason: "no-value" | "total-zero" }
    >();
    expectTypeOf<ValueFigure>().toEqualTypeOf<
      | {
          readonly known: true;
          readonly amount: Money;
          readonly day: IsoDate;
          readonly later: {
            readonly count: number;
            readonly paidIn: Money;
            readonly received: Money;
          };
          readonly outdated: boolean;
        }
      | { readonly known: false; readonly reason: "no-value" }
    >();
    expectTypeOf<FundOverview>().toEqualTypeOf<{
      readonly fundId: string;
      readonly name: string;
      readonly group: string | null;
      readonly paidIn: Figure<"opening-unknown" | "not-entered">;
      readonly received: Money;
      readonly coveredByOpening: number;
      readonly value: ValueFigure;
      readonly gain: Figure<
        "no-value" | "value-before-opening" | "opening-unknown" | "not-entered"
      >;
      readonly share: Share;
    }>();
    expectTypeOf<PartialSum>().toEqualTypeOf<{
      readonly amount: Money | null;
      readonly without: readonly string[];
    }>();
    expectTypeOf<GroupOverview>().toEqualTypeOf<{
      readonly group: string | null;
      readonly fundIds: readonly string[];
      readonly value: PartialSum;
      readonly share: Share;
    }>();
    expectTypeOf<InvestmentOverview>().toEqualTypeOf<{
      readonly funds: readonly FundOverview[];
      readonly groups: readonly GroupOverview[];
      readonly total: {
        readonly paidIn: PartialSum;
        readonly received: Money;
        readonly value: PartialSum;
        readonly gain: PartialSum;
        readonly valueDays: { readonly first: IsoDate; readonly last: IsoDate } | null;
        readonly outdated: readonly string[];
      };
    }>();
  });
});

describe("IF1 src/investments/index.ts also exports what § File names", () => {
  it("MAX_FILE_BYTES is 262 144 and MAX_FILE_ROWS is 2 000", () => {
    expect(MAX_FILE_BYTES).toBe(262_144);
    expect(MAX_FILE_ROWS).toBe(2_000);
  });

  it("readInvestmentFile and the types of § File are those of the SPEC (checked by the type checker)", () => {
    expectTypeOf(readInvestmentFile).toEqualTypeOf<
      (
        bytes: Uint8Array,
        documents: readonly unknown[],
        today: IsoDate,
        newId: () => string,
      ) => MoneyResult<InvestmentFileResult, InvestmentFileError>
    >();
    expectTypeOf<InvestmentRowRule>().toEqualTypeOf<
      | "quote"
      | "columns"
      | "fund"
      | "kind"
      | "day"
      | "day-in-future"
      | "amount"
      | "ambiguous-fund"
      | "former-fund"
      | "repeated"
      | "differs-from-stored"
    >();
    expectTypeOf<InvestmentFileError>().toEqualTypeOf<
      | {
          readonly kind:
            | "too-large"
            | "encoding"
            | "header"
            | "no-rows"
            | "too-many-rows"
            | "stored-invalid";
        }
      | {
          readonly kind: "rows";
          readonly rows: readonly { readonly row: number; readonly rule: InvestmentRowRule }[];
        }
    >();
    expectTypeOf<InvestmentFileResult>().toEqualTypeOf<{
      readonly documents: readonly InvestmentDocument[];
      readonly newFunds: readonly string[];
      readonly skipped: readonly {
        readonly row: number;
        readonly reason: "stored" | "corrected";
      }[];
    }>();
  });
});

describe("IV1 the source files of src/investments import only src/core and use no clock, no chance and no float", () => {
  it("only their own files and src/core/index.ts: no other module, no package, no Node built-in", () => {
    const sources = moduleSources("investments");
    const specifiers = sources.flatMap(({ file, text }) =>
      importSpecifiers(text).map((specifier) => ({ file, specifier })),
    );
    expect(specifiers.map(({ specifier }) => specifier)).toContain("../core/index.js");
    expect(
      specifiers.filter(
        ({ specifier }) =>
          specifier !== "../core/index.js" && !/^\.\/[a-z0-9-]+\.js$/.test(specifier),
      ),
    ).toEqual([]);
    expect(sources.filter(({ text }) => hasComputedImport(text)).map(({ file }) => file)).toEqual(
      [],
    );
  });

  it("no Date, no other clock, no Math.random and no way around it", () => {
    const FORBIDDEN = new Set([
      "Date",
      "Temporal",
      "performance",
      "process",
      "globalThis",
      "crypto",
      "random",
      "fetch",
      "setTimeout",
      "setInterval",
      "setImmediate",
    ]);
    const nodes = allNodes();
    expect(new Set(nodes.map(({ file }) => file))).toContain(INDEX);
    const uses = nodes.flatMap(({ file, node }) =>
      ts.isIdentifier(node) && FORBIDDEN.has(node.text) ? [`${file}: ${node.text}`] : [],
    );
    expect(uses).toEqual([]);
  });

  it("no number with decimals and no floating-point helper", () => {
    const HELPERS = new Set(["parseFloat", "toFixed", "toPrecision", "round"]);
    const nodes = allNodes();
    expect(new Set(nodes.map(({ file }) => file))).toContain(INDEX);
    const uses = nodes.flatMap(({ file, node }) => {
      if (ts.isIdentifier(node) && HELPERS.has(node.text)) return [`${file}: ${node.text}`];
      if (ts.isNumericLiteral(node) && !Number.isSafeInteger(Number(node.text)))
        return [`${file}: ${node.text}`];
      return [];
    });
    expect(uses).toEqual([]);
  });
});
