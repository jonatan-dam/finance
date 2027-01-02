// T031 planner-web Local server: exports and source boundaries (src/planner-web/SPEC.md § Public API ›
// Local server; acceptance criterion W1, as amended by T032 for the startup files). Most of these are
// static checks that guard the implementation. The check on who imports the startup files, and the one on
// the constants in limits.ts, fail until T032 is implemented.
import { readdirSync } from "node:fs";
import { posix } from "node:path";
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
import type * as store from "../store/index.js";
import * as plannerWeb from "./index.js";

const CLIENT_FILES_TS = "src/planner-web/client-files.ts";
const BUILD_CLIENT_TS = "src/planner-web/build-client.ts";
const isClientFile = (file: string): boolean => file.startsWith("src/planner-web/client/");

const SPEC_FUNCTIONS = [
  "createPlannerWeb",
  "formatKroner",
  "formatKronerDifference",
  "formatMoney",
  "formatMoneyDifference",
  "formatPercent",
  "parseBaseline",
  "parseMoneyInput",
  "parsePercentInput",
  "settingsFromConfig",
  "startServer",
];

const SPEC_TYPES = [
  "BaselineIssue",
  "BaselineReadError",
  "BaselineSource",
  "InvestmentEntryRepository", // T214 (W116)
  "LogEntry",
  "LogEvent",
  "PlannerWeb",
  "PlannerWebDeps",
  "PlannerWebSettings",
  "RepositoryError",
  "RouteName",
  "ScenarioRecord",
  "ScenarioRepository",
  "ServerStartError",
  "WebRequest",
  "WebResponse",
];

describe("W1 src/planner-web/index.ts exports exactly the names in § Local server", () => {
  it("the runtime exports are exactly the 11 functions, with W63's three formatters", () => {
    expect(Object.keys(plannerWeb).sort()).toEqual(SPEC_FUNCTIONS);
    for (const name of SPEC_FUNCTIONS)
      expect(typeof (plannerWeb as Record<string, unknown>)[name], name).toBe("function");
  });

  it("with types included, the exports are exactly the 11 functions and the 16 SPEC types", () => {
    const file = repoPath("src/planner-web/index.ts");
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
    if (symbol === undefined) throw new Error("src/planner-web/index.ts is not a module");
    const names = checker.getExportsOfModule(symbol).map((s) => s.getName());
    expect(names.sort()).toEqual([...SPEC_FUNCTIONS, ...SPEC_TYPES].sort());
  }, 30_000);

  it("the ports have the same shape as store's, so main.ts can pass store's values on (checked by the type checker)", () => {
    type Equal<A, B> =
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the usual exact type comparison
      (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
    const same: [
      Equal<store.ScenarioRepository, plannerWeb.ScenarioRepository>,
      Equal<store.ScenarioRecord, plannerWeb.ScenarioRecord>,
      Equal<store.RepositoryError, plannerWeb.RepositoryError>,
      Equal<store.BaselineSource, plannerWeb.BaselineSource>,
      Equal<store.BaselineReadError, plannerWeb.BaselineReadError>,
      Equal<store.InvestmentEntryRepository, plannerWeb.InvestmentEntryRepository>,
    ] = [true, true, true, true, true, true];
    expect(same).not.toContain(false);
  });
});

describe("W1 src/planner-web imports only core, config, planner and investments, plus node:http and node:crypto", () => {
  const sources = moduleSources("planner-web");

  /** What these files may import besides the rule for every file (W1 as amended by T032). */
  const ENTRY_BUILTINS = ["node:module", "node:url", "node:path", "node:os"];
  const MORE_IMPORTS: Readonly<Record<string, readonly string[]>> = {
    // planner-baseline: amended by T174 (SPEC § Baseline from stored data).
    "src/planner-web/run.ts": ["facts", "tax", "store", "secret-refs", "planner-baseline"].map(
      (module) => `src/${module}/index.js`,
    ),
    // store: amended by T214, for the invented entries (SPEC § Demo with investments).
    "src/planner-web/demo.ts": ["node:fs", "node:path", "src/store/index.js"],
    // Amended by T039: the generator, with the type-stripping tool the plan chooses.
    [BUILD_CLIENT_TS]: ["node:fs", "node:path", "node:url", "node:module", "typescript"],
    "src/planner-web/main.ts": ENTRY_BUILTINS,
    "src/planner-web/demo-main.ts": ENTRY_BUILTINS,
  };
  const resolved = (file: string, spec: string): string =>
    spec.startsWith(".") ? posix.join(posix.dirname(file), spec) : spec;

  it("every import is an own file, ../{core,config,planner,investments}/index.js, node:http or node:crypto, with the exceptions for the startup files", () => {
    expect(sources.map((s) => s.file)).toContain("src/planner-web/index.ts");
    // client-files.ts holds JavaScript with import statements inside strings; its own imports are
    // checked on the syntax tree in the T039 block below.
    for (const { file, text } of sources.filter((s) => s.file !== CLIENT_FILES_TS))
      for (const spec of importSpecifiers(text)) {
        const target = resolved(file, spec);
        expect(
          /^src\/(?:planner-web\/.+|(?:core|config|planner|investments)\/index)\.js$/.test(
            target,
          ) || ["node:http", "node:crypto", ...(MORE_IMPORTS[file] ?? [])].includes(target),
          `${file} imports "${spec}"`,
        ).toBe(true);
      }
  });

  it("run.ts is imported only by main.ts and demo.ts, demo.ts only by demo-main.ts, and the entry files by no file", () => {
    const importersOf = (name: string): string[] =>
      moduleSources(".")
        .map(({ file, text }) => ({ file: posix.normalize(file), text }))
        .filter(({ file, text }) =>
          importSpecifiers(text).some(
            (spec) => resolved(file, spec).replace(/\.[jt]s$/, "") === `src/planner-web/${name}`,
          ),
        )
        .map(({ file }) => file)
        .sort();
    expect(importersOf("run")).toEqual(["src/planner-web/demo.ts", "src/planner-web/main.ts"]);
    expect(importersOf("demo")).toEqual(["src/planner-web/demo-main.ts"]);
    expect(importersOf("main")).toEqual([]);
    expect(importersOf("demo-main")).toEqual([]);
  });

  it("node:http is imported in server.ts and nowhere else", () => {
    const importers = sources.filter((s) => importSpecifiers(s.text).includes("node:http"));
    expect(importers.map((s) => s.file)).toEqual(["src/planner-web/server.ts"]);
  });

  it("from core it imports only types and the eight functions and constants that do no money arithmetic", () => {
    const allowed = new Set([
      "ore",
      "ZERO",
      "isNegative",
      "parseMoney",
      "toDecimalString",
      "parsePercent",
      "rateSign",
      "rateToPercentString",
    ]);
    for (const { file, text } of sources) {
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2024);
      for (const statement of source.statements) {
        const module =
          ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
            ? statement.moduleSpecifier
            : undefined;
        if (module === undefined || !ts.isStringLiteral(module)) continue;
        if (!module.text.endsWith("/core/index.js")) continue;
        if (!ts.isImportDeclaration(statement))
          throw new Error(`${file} re-exports names from core`);
        const clause = statement.importClause;
        if (clause?.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
        const bindings = clause?.namedBindings;
        if (bindings === undefined || !ts.isNamedImports(bindings))
          throw new Error(`${file} imports core as a whole`);
        for (const { name, propertyName, isTypeOnly } of bindings.elements)
          if (!isTypeOnly) expect(allowed, file).toContain((propertyName ?? name).text);
      }
    }
  });

  it("no computed import, global fetch, console or Math.random; process and the clock only in the two entry files", () => {
    const entries = ["src/planner-web/main.ts", "src/planner-web/demo-main.ts"];
    // Amended by T039: client-files.ts holds the client's JavaScript as strings (checked by W47 and W48),
    // and client files call the injected env.fetch; their globals are checked in the T039 block below.
    for (const { file, text } of sources.filter((s) => s.file !== CLIENT_FILES_TS)) {
      const code = stripComments(text);
      expect(hasComputedImport(text), file).toBe(false);
      const fetchCall = isClientFile(file) ? /(?<![.\w$])fetch\s*\(/ : /\bfetch\s*\(/;
      if (file !== "src/planner-web/client/planner.ts") expect(code, file).not.toMatch(fetchCall);
      expect(code, file).not.toMatch(/\bglobalThis\b|\bconsole\./);
      expect(code, file).not.toMatch(/\bMath\.random\b/);
      // The entry files set process.exitCode, so that everything is closed before the process ends.
      if (entries.includes(file)) expect(code, file).not.toMatch(/\bprocess\.exit\b/);
      else expect(code, file).not.toMatch(/\bprocess\.|\bDate\.now\b|\bnew Date\b/);
    }
  });
});

describe("W1 src/planner-web has no rate, limit or tax literal and no floating-point money", () => {
  /** Small structural numbers that happen to equal a value in data/: group size and tries (3), radix (10). */
  const STRUCTURAL = new Set(["3", "10"]);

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

  it("no numeric literal and no numeric string in the code equals a value from data/", () => {
    const forbidden = [...dataValues()].filter((v) => !STRUCTURAL.has(v));
    expect(forbidden.length).toBeGreaterThan(0);
    for (const { file, text } of moduleSources("planner-web")) {
      const walk = (node: ts.Node): void => {
        if (ts.isNumericLiteral(node) || (ts.isStringLiteral(node) && /^-?[\d.]+$/.test(node.text)))
          expect(forbidden, `${file}: literal ${node.text}`).not.toContain(
            String(Number(node.text)),
          );
        ts.forEachChild(node, walk);
      };
      walk(ts.createSourceFile(file, text, ts.ScriptTarget.ES2024));
    }
  });

  it("no floating-point helpers (amended by T039 and T045: Math.round for chart geometry only, in client/, client-files.ts and once on the server)", () => {
    const onServer: string[] = [];
    for (const { file, text } of moduleSources("planner-web")) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(
        /\bparseFloat\b|\.toFixed\b|\.toPrecision\b|\btoLocaleString\b/,
      );
      // Amended by T174: the current day is worked out with Intl in day.ts, and nowhere else.
      if (file !== "src/planner-web/day.ts") expect(code, file).not.toMatch(/\bIntl\b/);
      if (!isClientFile(file) && file !== CLIENT_FILES_TS)
        onServer.push(...[...code.matchAll(/\bMath\.round\b/g)].map(() => file));
    }
    // T045: the server draws bars on the scale of § Charts, so the one use is in that scale's formula.
    expect(onServer.length, onServer.join(", ")).toBeLessThanOrEqual(1);
  });

  it("the protocol limits are named constants in limits.ts with the SPEC's values", () => {
    const limits = moduleSources("planner-web").find((s) => s.file.endsWith("/limits.ts"));
    if (limits === undefined) throw new Error("src/planner-web/limits.ts does not exist");
    const values = new Map<string, string>();
    for (const statement of ts.createSourceFile("limits.ts", limits.text, ts.ScriptTarget.ES2024)
      .statements)
      if (ts.isVariableStatement(statement))
        for (const { name, initializer } of statement.declarationList.declarations)
          if (ts.isIdentifier(name) && initializer !== undefined) {
            const literal = ts.isAsExpression(initializer) ? initializer.expression : initializer;
            if (ts.isNumericLiteral(literal) || ts.isStringLiteral(literal))
              values.set(name.text, literal.text);
          }
    expect(Object.fromEntries(values)).toMatchObject({
      BIND_ADDRESS: "127.0.0.1",
      MAX_BODY_BYTES: "65536",
      TOKEN_BYTES: "32",
      REQUEST_TIMEOUT_MS: "10000",
      COOKIE_NAME: "planner_session",
      SCENARIO_ID_ATTEMPTS: "3",
      STORE_KEY_BYTES: "32",
      STORE_BUSY_TIMEOUT_MS: "1000",
      MAX_SCENARIO_BYTES: "262144",
      MAX_BASELINE_BYTES: "1048576",
    });
  });
});

describe("W1 as amended by T039: build-client.ts, client-files.ts and client/", () => {
  const sources = moduleSources("planner-web");
  const clientSources = sources.filter((s) => isClientFile(s.file));
  const ENTRY = "src/planner-web/client/planner.ts";
  const BROWSER_GLOBALS = new Set([
    "document",
    "fetch",
    "setTimeout",
    "clearTimeout",
    "FormData",
    "URLSearchParams",
    "addEventListener",
    "window",
    "self",
    "navigator",
    "globalThis",
  ]);

  type ModuleImport = { readonly spec: string; readonly typeOnly: boolean };

  /** Static imports and re-exports, read from the syntax tree (so text inside strings is not an import). */
  function moduleImports(file: string, text: string): ModuleImport[] {
    const found: ModuleImport[] = [];
    for (const statement of ts.createSourceFile(file, text, ts.ScriptTarget.ES2024).statements) {
      if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
        const clause = statement.importClause;
        const named = clause?.namedBindings;
        const typeOnly =
          clause !== undefined &&
          (clause.phaseModifier === ts.SyntaxKind.TypeKeyword ||
            (clause.name === undefined &&
              named !== undefined &&
              ts.isNamedImports(named) &&
              named.elements.length > 0 &&
              named.elements.every((e) => e.isTypeOnly)));
        found.push({ spec: statement.moduleSpecifier.text, typeOnly });
      } else if (
        ts.isExportDeclaration(statement) &&
        statement.moduleSpecifier !== undefined &&
        ts.isStringLiteral(statement.moduleSpecifier)
      ) {
        const named = statement.exportClause;
        const typeOnly =
          statement.isTypeOnly ||
          (named !== undefined &&
            ts.isNamedExports(named) &&
            named.elements.length > 0 &&
            named.elements.every((e) => e.isTypeOnly));
        found.push({ spec: statement.moduleSpecifier.text, typeOnly });
      }
    }
    return found;
  }

  it("the client has source files, among them the entry file client/planner.ts", () => {
    expect(clientSources.map((s) => s.file)).toContain(ENTRY);
  });

  it("files in client/ import values only from ./<name>.js in client/, and types only from there or ../wire.js", () => {
    // Reading of W1 [U, test-writer]: other client files need the structural interfaces of client/dom.ts,
    // so a type import from ./<name>.js is allowed too (SPEC-QUESTION in the task file).
    expect(clientSources.map((s) => s.file)).toContain(ENTRY);
    for (const { file, text } of clientSources) {
      expect(hasComputedImport(text), file).toBe(false);
      for (const { spec, typeOnly } of moduleImports(file, text)) {
        const sibling = /^\.\/[a-z-]+\.js$/.test(spec);
        if (typeOnly)
          expect(sibling || spec === "../wire.js", `${file} imports type "${spec}"`).toBe(true);
        else expect(sibling, `${file} imports "${spec}"`).toBe(true);
      }
    }
  });

  it("client-files.ts exists and imports nothing", () => {
    const generated = sources.find((s) => s.file === CLIENT_FILES_TS);
    if (generated === undefined) throw new Error(`${CLIENT_FILES_TS} does not exist`);
    expect(moduleImports(generated.file, generated.text)).toEqual([]);
  });

  it("build-client.ts exists and no other non-test file imports it", () => {
    expect(sources.map((s) => s.file)).toContain(BUILD_CLIENT_TS);
    const target = BUILD_CLIENT_TS.replace(/\.ts$/, "");
    const importers = moduleSources(".")
      .map(({ file, text }) => ({ file: posix.normalize(file), text }))
      .filter(({ file, text }) =>
        moduleImports(file, text).some(
          ({ spec }) =>
            spec.startsWith(".") &&
            posix.join(posix.dirname(file), spec).replace(/\.[jt]s$/, "") === target,
        ),
      );
    expect(importers.map((s) => s.file)).toEqual([]);
  });

  it("only client/planner.ts refers to the browser globals; other client files use what the env passes in", () => {
    // Resolved by the type checker without DOM or Node types: a name that does not resolve to a
    // declaration in client/ refers to a global.
    expect(clientSources.map((s) => s.file)).toContain(ENTRY);
    const program = ts.createProgram(
      clientSources.map((s) => repoPath(s.file)),
      {
        target: ts.ScriptTarget.ES2024,
        lib: ["lib.es2024.d.ts"],
        module: ts.ModuleKind.NodeNext,
        moduleResolution: ts.ModuleResolutionKind.NodeNext,
        noEmit: true,
        types: [],
      },
    );
    const checker = program.getTypeChecker();
    const clientDir = posix.dirname(repoPath(ENTRY));
    const uses: string[] = [];
    for (const { file } of clientSources) {
      const source = program.getSourceFile(repoPath(file));
      if (source === undefined) throw new Error(`${file} is not in the program`);
      const walk = (node: ts.Node): void => {
        if (ts.isTypeNode(node)) return;
        if (ts.isIdentifier(node) && BROWSER_GLOBALS.has(node.text)) {
          const declarations = checker.getSymbolAtLocation(node)?.declarations ?? [];
          const local = declarations.some((d) =>
            d.getSourceFile().fileName.startsWith(`${clientDir}/`),
          );
          if (!local) uses.push(`${file}: ${node.text}`);
        }
        ts.forEachChild(node, walk);
      };
      walk(source);
    }
    expect(uses.filter((use) => !use.startsWith(`${ENTRY}:`))).toEqual([]);
    expect(uses.filter((use) => use.endsWith(": globalThis"))).toEqual([]);
  }, 30_000);
});
