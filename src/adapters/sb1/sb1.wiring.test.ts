// T135 SB1 adapter: exports, imports, disk, global fetch and fixtures (SPEC.md § Adapter interface and
// § Invariants; the second half of acceptance criterion LT12, with the names that SF12 and SP11 add). Checked over the
// module's source files, tests excluded, and at run time.
import { readdirSync } from "node:fs";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  FORBIDDEN_BUILTINS,
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson, repoPath } from "../../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { exchange, harness, refresh, SETUP } from "../../../tests/helpers/sb1.js";
import * as sb1 from "./index.js";

const INDEX = "src/adapters/sb1/index.ts";
const FIXTURES = "fixtures/adapters/sb1";
const sources = moduleSources("adapters/sb1");

/** Every name that a source file exports, types too. `export *` and a default export count as "*". */
function exportedNames(text: string): string[] {
  const source = ts.createSourceFile(INDEX, text, ts.ScriptTarget.Latest, true);
  return source.statements.flatMap((s): string[] => {
    if (ts.isExportAssignment(s)) return ["*"];
    if (ts.isExportDeclaration(s))
      return s.exportClause !== undefined && ts.isNamedExports(s.exportClause)
        ? s.exportClause.elements.map((e) => e.name.text)
        : ["*"];
    const exported =
      ts.canHaveModifiers(s) &&
      (ts.getModifiers(s) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!exported) return [];
    if (ts.isVariableStatement(s))
      return s.declarationList.declarations.map((d) => d.name.getText());
    return [(s as unknown as ts.DeclarationStatement).name?.getText() ?? "*"];
  });
}

describe("LT12 exports", () => {
  it("SP11: at run time, index.ts exports exactly the seven functions and the four constants", () => {
    expect(Object.keys(sb1).sort()).toEqual([
      "MAX_RESPONSE_BYTES",
      "SB1_BALANCE_TYPES",
      "SB1_FIELDS",
      "SB1_UNSTABLE_FIELDS",
      "checkBank",
      "createClient",
      "createHttpClient",
      "createSb1Login",
      "createSb1Reader",
      "parseBalance",
      "parseTransactions",
    ]);
  });

  it("SP11: with the types counted, index.ts exports exactly the names of § Adapter interface, § Types of fetching and § Types of parsing and profiles", () => {
    const text = sources.find(({ file }) => file === INDEX)?.text ?? "";
    expect(exportedNames(text).sort()).toEqual([
      "AccountBalance",
      "AccountFetch",
      "AccountLink",
      "FetchBatch",
      "FetchedTransaction",
      "HttpClient",
      "HttpRequest",
      "HttpResponse",
      "MAX_RESPONSE_BYTES",
      "OAuthErrorCode",
      "ParsedTransactions",
      "RawBalance",
      "RawTransactions",
      "SB1_BALANCE_TYPES",
      "SB1_FIELDS",
      "SB1_UNSTABLE_FIELDS",
      "Sb1Account",
      "Sb1AccountList",
      "Sb1Client",
      "Sb1Incomplete",
      "Sb1LogEntry",
      "Sb1Login",
      "Sb1LoginError",
      "Sb1LoginOptions",
      "Sb1ParseError",
      "Sb1ParseRules",
      "Sb1ReadError",
      "Sb1Reader",
      "Sb1ReaderOptions",
      "Sb1RequestCount",
      "Sb1Result",
      "Sb1SetupError",
      "Sb1TransportError",
      "SkippedItem",
      "TokenGrant",
      "checkBank",
      "createClient",
      "createHttpClient",
      "createSb1Login",
      "createSb1Reader",
      "parseBalance",
      "parseTransactions",
    ]);
  });
});

/** Own files ("./x.js"), the public index of core and config, and Node's built-ins. */
const isAllowed = (specifier: string): boolean =>
  /^\.\/[^/]+$/.test(specifier) ||
  /^\.\.\/\.\.\/(core|config)\/index\.(js|ts)$/.test(specifier) ||
  specifier.startsWith("node:");

const imports = sources.flatMap(({ file, text }) =>
  importSpecifiers(text).map((specifier) => ({ file, specifier })),
);

describe("LT12 imports, disk and global fetch", () => {
  it("the module imports only core, config, its own files and node: built-ins", () => {
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter(({ specifier }) => !isAllowed(specifier))).toEqual([]);
    expect(sources.filter(({ text }) => hasComputedImport(text)).map((s) => s.file)).toEqual([]);
  });

  it("it imports no built-in for files, processes or the network", () => {
    const forbidden = ["node:fs", ...FORBIDDEN_BUILTINS];
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter(({ specifier }) => forbidden.includes(specifier))).toEqual([]);
  });

  it("no source file uses the global fetch or another way to the network", () => {
    expect(sources.map((s) => s.file)).toContain(INDEX);
    for (const { file, text } of sources) {
      // The parameter type of createHttpClient names the global fetch without using it.
      const code = stripComments(text).replace(/:\s*typeof globalThis\.fetch\b/g, "");
      expect(code, file).not.toMatch(/(?<![\w$.])fetch\s*\(/);
      expect(code, file).not.toMatch(/\b(globalThis|window|self|global)\s*\.\s*fetch\b/);
      expect(code, file).not.toMatch(/\b(XMLHttpRequest|WebSocket|EventSource)\b/);
    }
  });
});

describe("LT12 at run time", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("a login, an exchange and a refresh go only through the injected client", async () => {
    const globalFetch = vi.fn(() => Promise.reject(new Error("must not be used")));
    vi.stubGlobal("fetch", globalFetch);
    const h = harness();
    h.login.loginUrl({ redirectUrl: SETUP.redirectUrl, state: "s-1" });
    expect((await exchange(h)).ok).toBe(true);
    expect((await refresh(h)).ok).toBe(true);
    expect(h.requests).toHaveLength(2);
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it("the log is optional", async () => {
    const login = sb1.createSb1Login(
      {
        http: () => Promise.resolve({ ok: false, failure: "network" }),
        client: { clientId: () => "c", clientSecret: () => "s" },
        now: () => new Date(SETUP.loginAt),
      },
      SETUP.options,
    );
    const request = { code: "c", state: "s", expectedState: "s", redirectUrl: SETUP.redirectUrl };
    expect(await login.exchangeCode(request)).toStrictEqual({
      ok: false,
      error: { kind: "network", cause: "network", attempts: 1 },
    });
  });
});

describe("LT12 fixtures", () => {
  it('every fixture carries "_synthetic": true, and the options in it are usable', () => {
    const files = readdirSync(repoPath(FIXTURES), { recursive: true, encoding: "utf8" });
    const json = files.filter((f) => f.endsWith(".json"));
    expect(json).toContain("login.json");
    for (const file of json)
      expect(readJson(`${FIXTURES}/${file}`), file).toMatchObject({ _synthetic: true });
    expect(() => harness()).not.toThrow();
  });
});
