// T150 entry file of the loan command: its exports and imports (src/loan-command/SPEC.md § Entry file, § Imports and disk;
// acceptance criterion LE1). Checked over the source files. The package.json part of LE1 (the script `finance:loans`, no
// new dependency) is checked in the review. That index.ts exports no new name is LC1 (loan-command.exports.test.ts).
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

const MAIN = "src/loan-command/main.ts";
const sources = moduleSources("loan-command");

/** The text of main.ts; fails while there is no such file. */
function mainText(): string {
  const found = sources.find(({ file }) => file === MAIN);
  if (found === undefined) throw new Error(`not implemented: ${MAIN} does not exist`);
  return found.text;
}

describe("LE1 the entry file main.ts", () => {
  it("exists and exports nothing", () => {
    const source = ts.createSourceFile(MAIN, mainText(), ts.ScriptTarget.Latest, true);
    const exporting = source.statements.filter(
      (s) =>
        ts.isExportAssignment(s) ||
        ts.isExportDeclaration(s) ||
        (ts.canHaveModifiers(s) &&
          (ts.getModifiers(s) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)),
    );
    expect(exporting.map((s) => s.getText())).toEqual([]);
  });

  it("imports only the module's index file, that of src/terminal, node:module and node:path", () => {
    const specifiers = importSpecifiers(mainText());
    const allowed =
      /^(?:\.\/index\.(?:js|ts)|\.\.\/terminal\/index\.(?:js|ts)|node:module|node:path)$/;
    expect(specifiers.filter((spec) => !allowed.test(spec))).toEqual([]);
    for (const needed of [/^\.\/index\./, /^\.\.\/terminal\/index\./])
      expect(specifiers.some((spec) => needed.test(spec))).toBe(true);
  });

  it("has no computed import, and reaches no built-in without an import", () => {
    expect(hasComputedImport(mainText())).toBe(false);
    expect(stripComments(mainText())).not.toMatch(/\bgetBuiltinModule\b/);
  });

  it("has no timer and no fetch", () => {
    expect(stripComments(mainText())).not.toMatch(
      /\bset(?:Timeout|Interval|Immediate)\b|\bfetch\b/,
    );
  });

  it("is the only file of the module that uses the global process and import.meta", () => {
    const using = (pattern: RegExp): string[] =>
      sources.filter(({ text }) => pattern.test(stripComments(text))).map(({ file }) => file);
    expect(using(/\bprocess\b/)).toEqual([MAIN]);
    expect(using(/\bimport\.meta\b/)).toEqual([MAIN]);
  });

  it("is imported by no file of src, tests or scripts", () => {
    mainText();
    const files = ["src", "tests", "scripts"].flatMap((dir) =>
      readdirSync(repoPath(dir), { recursive: true, encoding: "utf8" })
        .filter((name) => /\.[cm]?[jt]s$/.test(name))
        .map((name) => `${dir}/${name}`),
    );
    expect(files).toContain(MAIN);
    const importers = files.filter((file) =>
      importSpecifiers(readFileSync(repoPath(file), "utf8")).some(
        (spec) =>
          spec.startsWith(".") &&
          join(dirname(file), spec).replace(/(\.[jt]s)?$/, "") === MAIN.replace(/\.ts$/, ""),
      ),
    );
    expect(importers).toEqual([]);
  });
});
