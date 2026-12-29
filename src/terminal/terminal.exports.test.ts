// T149 the questions in a terminal: exports, imports and who may use them (src/terminal/SPEC.md § Public API,
// § Imports and use; acceptance criteria TQ1 to TQ3). Checked over the source files, tests excluded.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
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
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
import * as terminal from "./index.js";

const MODULE = "src/terminal";
const INDEX = `${MODULE}/index.ts`;
/** The file with the code, and the only one with a timer. */
const TERMINAL = `${MODULE}/terminal.ts`;
const sources = moduleSources("terminal");

/** The module's source files; fails while the code is not among them, so that no check passes on nothing. */
function sourcesWithCode(): typeof sources {
  const files = sources.map(({ file }) => file);
  expect(files).toContain(INDEX);
  expect(files).toContain(TERMINAL);
  return sources;
}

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

describe("TQ1 exports", () => {
  it("index.ts exports exactly createAsk at run time", () => {
    expect(Object.keys(terminal)).toEqual(["createAsk"]);
    expect(typeof terminal.createAsk).toBe("function");
  });

  it("with the types counted, index.ts exports exactly createAsk and TerminalParts", () => {
    const text = sources.find(({ file }) => file === INDEX)?.text ?? "";
    expect(exportedNames(text).sort()).toEqual(["TerminalParts", "createAsk"]);
  });

  it("createAsk and TerminalParts have the types of § Public API, and the returned function that of ConsentCommandIo's ask (type checker)", {
    timeout: 60_000,
  }, () => {
    const source = `
import type { ConsentCommandIo } from "../consent-command/index.js";
import { createAsk, type TerminalParts } from "./index.js";
type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Parts = {
  readonly input: NodeJS.ReadableStream & { readonly setRawMode?: (on: boolean) => unknown };
  readonly output: Pick<NodeJS.WritableStream, "write">;
  readonly signal: AbortSignal;
  readonly interrupt: () => void;
};
type Ask = (prompt: string, options: { readonly hidden: boolean }) => Promise<string | null>;
export const parts: Same<TerminalParts, Parts> = true;
export const create: Same<typeof createAsk, (parts: TerminalParts) => Ask> = true;
export const ask: Same<ReturnType<typeof createAsk>, ConsentCommandIo["ask"]> = true;
`;
    expect(typeErrors(`${MODULE}/terminal-exports.virtual.ts`, source)).toEqual([]);
  });
});

describe("TQ2 the module's source files", () => {
  it("import only the module's own files", () => {
    for (const { file, text } of sourcesWithCode()) {
      const refused = importSpecifiers(text).filter((spec) => !/^\.\/[^/]+\.js$/.test(spec));
      expect(refused, file).toEqual([]);
    }
  });

  it("have no computed import", () => {
    for (const { file, text } of sourcesWithCode())
      expect(hasComputedImport(text), file).toBe(false);
  });

  it("use no process, console, fetch, globalThis, getBuiltinModule, import.meta or real clock", () => {
    for (const { file, text } of sourcesWithCode()) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(
        /\bprocess\s*\.|\bconsole\s*\.|\bfetch\s*\(|\bglobalThis\b|\bgetBuiltinModule\b/,
      );
      expect(code, file).not.toMatch(/\bimport\.meta\b|\bDate\.now\b|\bnew Date\(\s*\)/);
    }
  });

  it("have a timer only in terminal.ts", () => {
    const withTimer = sources.filter(({ text }) =>
      /\bset(?:Timeout|Interval|Immediate)\b/.test(stripComments(text)),
    );
    expect(withTimer.map(({ file }) => file)).toEqual([TERMINAL]);
  });
});

/** The files that may import the module: only entry files. A task whose SPEC names one more adds that file. */
const IMPORTERS = ["src/consent-command/main.ts", "src/loan-command/main.ts"];

/** What a file imports of src/terminal: paths from the repository, without the ending. */
function importedOfModule(file: string): string[] {
  const paths = importSpecifiers(readFileSync(repoPath(file), "utf8"))
    .filter((spec) => spec.startsWith("."))
    .map((spec) => join(dirname(file), spec).replace(/\.[cm]?[jt]s$/, ""))
    .filter((path) => path === MODULE || path.startsWith(`${MODULE}/`));
  return [...new Set(paths)];
}

describe("TQ3 who imports the module", () => {
  it("outside the module and the tests, exactly the files of the list import it, and only its index.ts", () => {
    const files = ["src", "tests", "scripts"]
      .flatMap((dir) =>
        readdirSync(repoPath(dir), { recursive: true, encoding: "utf8" })
          .filter((name) => /\.[cm]?[jt]s$/.test(name))
          .map((name) => `${dir}/${name}`),
      )
      .filter((file) => !file.startsWith(`${MODULE}/`))
      .filter((file) => !/^tests\/|\.test\.[cm]?[jt]s$/.test(file));
    const imports = files
      .map((file) => ({ file, paths: importedOfModule(file) }))
      .filter(({ paths }) => paths.length > 0);
    expect(imports).toEqual(IMPORTERS.map((file) => ({ file, paths: [`${MODULE}/index`] })));
  });
});
