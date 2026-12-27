// T098, T104, T108 alerts: exports, signatures and imports of the module (src/alerts/SPEC.md § Public API › Alert
// conditions, § Privacy and imports, § Tax-card gap, § Import that fails or stops; acceptance criteria AL1, TA1 and
// IA1). Read from the source files, checked by the type checker, or run with another time on the clock.
import { readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ALERT, at, consent, RULES } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
import type { IsoDate, Money } from "../core/index.js";
import type { AccountBalanceCheck } from "../reconcile/index.js";
import type { TaxCardGap } from "../tax/index.js";
import type {
  AccountImport,
  Alert,
  AlertConditions,
  AlertMessage,
  AlertPlan,
  ConsentEnd,
  ImportProgress,
} from "./index.js";
import { balanceAlerts, consentAlerts, importAlerts, planAlerts, taxCardAlerts } from "./index.js";

/** The files of other modules that the module may import: values only from src/core. */
const CORE = "../core/index.js";
const TYPES_ONLY = { reconcile: "../reconcile/index.js", tax: "../tax/index.js" } as const;

const sourceOf = (file: string, text: string) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

/** Every name that `src/alerts/index.ts` exports, types included; "*" for a star export. */
function exportedNames(): string[] {
  const file = "src/alerts/index.ts";
  const names: string[] = [];
  for (const s of sourceOf(file, readFileSync(repoPath(file), "utf8")).statements) {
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

/** Every node of a source file. */
function nodesOf(file: string, text: string): ts.Node[] {
  const nodes: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    nodes.push(node);
    ts.forEachChild(node, visit);
  };
  visit(sourceOf(file, text));
  return nodes;
}

describe("AL1, TA1, IA1 src/alerts/index.ts exports the functions and types of § Public API", () => {
  it("exports exactly the five functions and the seven types", () => {
    expect(exportedNames()).toEqual([
      "AccountImport",
      "Alert",
      "AlertConditions",
      "AlertMessage",
      "AlertPlan",
      "ConsentEnd",
      "ImportProgress",
      "balanceAlerts",
      "consentAlerts",
      "importAlerts",
      "planAlerts",
      "taxCardAlerts",
    ]);
  });

  it("the functions and types are those of the SPEC (checked by the type checker)", () => {
    expectTypeOf(consentAlerts).toEqualTypeOf<
      (
        consents: readonly (ConsentEnd | null)[],
        rules: { readonly warnDays: readonly number[]; readonly timezone: string },
        now: Date,
      ) => AlertConditions
    >();
    expectTypeOf(balanceAlerts).toEqualTypeOf<
      (checks: readonly AccountBalanceCheck[]) => AlertConditions
    >();
    expectTypeOf(planAlerts).toEqualTypeOf<
      (found: readonly AlertConditions[], sentKeys: readonly string[]) => AlertPlan
    >();
    expectTypeOf(taxCardAlerts).toEqualTypeOf<
      (gap: TaxCardGap, threshold: Money) => AlertConditions
    >();
    expectTypeOf(importAlerts).toEqualTypeOf<
      (
        accounts: readonly AccountImport[],
        rules: { readonly maxAgeDays: number; readonly timezone: string },
        now: Date,
      ) => AlertConditions
    >();
    expectTypeOf<Alert>().toEqualTypeOf<{ readonly key: string; readonly text: string }>();
    expectTypeOf<AlertConditions>().toEqualTypeOf<{
      readonly due: readonly Alert[];
      readonly over: readonly string[];
    }>();
    expectTypeOf<ConsentEnd>().toEqualTypeOf<{ readonly id: string; readonly validUntil: Date }>();
    expectTypeOf<AlertMessage>().toEqualTypeOf<{
      readonly subject: string;
      readonly lines: readonly string[];
    }>();
    expectTypeOf<AlertPlan>().toEqualTypeOf<{
      readonly message: AlertMessage | null;
      readonly keysIfSent: readonly string[];
      readonly keysIfNotSent: readonly string[];
    }>();
    expectTypeOf<ImportProgress>().toEqualTypeOf<
      | { readonly kind: "imported"; readonly to: IsoDate }
      | {
          readonly kind: "never-imported";
          readonly lastTried: IsoDate;
          readonly triedOnOtherDay: boolean;
        }
      | { readonly kind: "never-tried" }
      | { readonly kind: "stored-invalid" }
    >();
    expectTypeOf<AccountImport>().toEqualTypeOf<{
      readonly accountId: string;
      readonly consentEnd: Date | null | "unreadable";
      readonly progress: ImportProgress;
    }>();
  });
});

describe("AL1, TA1 the source files of src/alerts import only src/core and types of src/reconcile and src/tax", () => {
  const SOURCES = moduleSources("alerts");

  it("only their own files and the index.ts of src/core, src/reconcile and src/tax: no package, no node: built-in", () => {
    const specifiers = SOURCES.flatMap(({ file, text }) =>
      importSpecifiers(text).map((specifier) => ({ file, specifier })),
    );
    const allowed: readonly string[] = [CORE, ...Object.values(TYPES_ONLY)];
    expect(specifiers.length).toBeGreaterThan(0);
    expect(
      specifiers.filter(
        ({ specifier }) => !allowed.includes(specifier) && !/^\.\/[a-z0-9-]+\.js$/.test(specifier),
      ),
    ).toEqual([]);
    expect(SOURCES.filter(({ text }) => hasComputedImport(text)).map(({ file }) => file)).toEqual(
      [],
    );
  });

  it.each(["reconcile", "tax"] as const)("from src/%s only types", (module) => {
    const values: string[] = [];
    let found = 0;
    for (const { file, text } of SOURCES) {
      for (const node of nodesOf(file, text)) {
        // A dynamic import gives the values of a module.
        if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
          values.push(`${file}: import()`);
        if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
        const from = node.moduleSpecifier;
        if (from === undefined || !ts.isStringLiteral(from) || from.text !== TYPES_ONLY[module])
          continue;
        found += 1;
        const typeOnly = ts.isImportDeclaration(node)
          ? node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
          : node.isTypeOnly;
        if (typeOnly) continue;
        const named = ts.isImportDeclaration(node)
          ? node.importClause?.namedBindings
          : node.exportClause;
        const hasDefault = ts.isImportDeclaration(node) && node.importClause?.name !== undefined;
        if (
          hasDefault ||
          named === undefined ||
          !(ts.isNamedImports(named) || ts.isNamedExports(named))
        )
          values.push(`${file}: everything`);
        else
          for (const e of named.elements)
            if (!e.isTypeOnly) values.push(`${file}: ${(e.propertyName ?? e.name).text}`);
      }
    }
    expect(found).toBeGreaterThan(0);
    expect(values).toEqual([]);
  });
});

describe("AL1 the module uses no network, timer or clock", () => {
  const FORBIDDEN = new Set([
    "process",
    "globalThis",
    "fetch",
    "XMLHttpRequest",
    "WebSocket",
    "EventSource",
    "setTimeout",
    "setInterval",
    "setImmediate",
    "performance",
    "Temporal",
  ]);

  it("no source file names one of them, and none reads the time from Date", () => {
    const uses: string[] = [];
    const sources = moduleSources("alerts");
    expect(sources.map(({ file }) => file)).toContain("src/alerts/index.ts");
    for (const { file, text } of sources) {
      for (const node of nodesOf(file, text)) {
        if (ts.isIdentifier(node) && FORBIDDEN.has(node.text)) uses.push(`${file}: ${node.text}`);
        const isDate = (e: ts.Node): boolean => ts.isIdentifier(e) && e.text === "Date";
        if (ts.isNewExpression(node) && isDate(node.expression) && !node.arguments?.length)
          uses.push(`${file}: new Date()`);
        if (ts.isCallExpression(node) && isDate(node.expression)) uses.push(`${file}: Date()`);
        if (
          ts.isPropertyAccessExpression(node) &&
          isDate(node.expression) &&
          node.name.text === "now"
        )
          uses.push(`${file}: Date.now`);
      }
    }
    expect(uses).toEqual([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("the result depends on the argument `now` and not on the time of the clock", () => {
    const end = "2026-03-15T22:30:00.000Z";
    for (const clock of ["2020-01-01T00:00:00Z", "2026-03-14T00:00:00Z", "2040-01-01T00:00:00Z"]) {
      vi.useFakeTimers({ now: at(clock) });
      expect(
        consentAlerts([consent("c1", end)], RULES, at("2026-03-12T12:00:00Z")),
        clock,
      ).toStrictEqual({ due: [ALERT.ending(3, "c1")], over: [] });
    }
  });
});
