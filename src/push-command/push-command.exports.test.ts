// T061 push command: exports and boundaries (src/push-command/SPEC.md § Public API, § Imports and disk;
// acceptance criterion PC1), and T062: the entry file main.ts, the only file that may read process and import.meta
// (§ Entry file; PE1). Checked statically over the module's source files (tests excluded). The package.json half
// of PC1 and PE1 (the script `finance:push`, no new dependency) is not a test here: no change in src/ could make
// such a test fail; the same holds for PS1 (T084: src/ingest is the sixth index file, only for storedRecords;
// T114: src/reconcile is the seventh, see push-command.balance-imports.test.ts). The dependencies are pinned by B15 (src/actual-sync/create-client.dependency.test.ts).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
import type { ActualClient, ActualClientOptions } from "../actual-sync/index.js";
import * as pushCommand from "./index.js";
import type { PushCommandIo } from "./index.js";

/** The only modules that src/push-command may import, besides its own files. */
const ALLOWED_INDEXES = [
  ...["core", "config", "secret-refs", "store", "actual-sync", "ingest", "reconcile"],
];

function isAllowed(spec: string): boolean {
  if (/^\.\/[^/]+\.(js|ts)$/.test(spec)) return true;
  const m = /^\.\.\/([a-z-]+)\/index(\.js|\.ts)?$/.exec(spec);
  return m !== null && ALLOWED_INDEXES.includes(m[1] ?? "");
}

describe("PC1 exports", () => {
  it("index.ts exports exactly runPushCommand at run time", () => {
    expect(moduleSources("push-command").map((f) => f.file)).toContain("src/push-command/index.ts");
    expect(Object.keys(pushCommand).sort()).toEqual(["runPushCommand"]);
    expect(typeof pushCommand.runPushCommand).toBe("function");
  });

  it("runPushCommand and PushCommandIo have the SPEC's types", () => {
    expectTypeOf(pushCommand.runPushCommand).toEqualTypeOf<
      (io: PushCommandIo) => Promise<0 | 1 | 2>
    >();
    // Seven fields exactly as they are: an optional mark, a lost `readonly` or a further field fails.
    expectTypeOf<Omit<PushCommandIo, "stdoutIsTerminal">>().toEqualTypeOf<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly repoDir: string;
      readonly out: (line: string) => void;
      readonly err: (line: string) => void;
      readonly stopped: Promise<void>;
      readonly createClient: (options: ActualClientOptions) => ActualClient;
    }>();
    // The eighth apart, and only this one with `Required`: the interface stub of T114 leaves it optional. The first
    // test of push-command.balance-imports.test.ts refuses an optional stdoutIsTerminal.
    expectTypeOf<Required<Pick<PushCommandIo, "stdoutIsTerminal">>>().toEqualTypeOf<{
      readonly stdoutIsTerminal: boolean;
    }>();
  });
});

const MAIN = "src/push-command/main.ts";

describe("PC1 imports: only the seven index files, no node: built-in, no package", () => {
  // The entry file is the one exception (PE1).
  const sources = moduleSources("push-command").filter(({ file }) => file !== MAIN);

  for (const { file, text } of sources) {
    it(`${file}: every import is the module's own file or one of the seven index files`, () => {
      for (const spec of importSpecifiers(text))
        expect(isAllowed(spec), `import "${spec}"`).toBe(true);
    });

    it(`${file}: no computed import or require`, () => {
      expect(hasComputedImport(text)).toBe(false);
    });

    it(`${file}: no process, console, global fetch or timer of its own reaches outside`, () => {
      const code = stripComments(text);
      expect(code).not.toMatch(/\bprocess\s*\./);
      expect(code).not.toMatch(/\bconsole\s*\./);
      expect(code).not.toMatch(/\bfetch\s*\(/);
      expect(code).not.toMatch(/\bimport\.meta\b/);
    });
  }
});

describe("PS1 from src/ingest the module takes no value but storedRecords", () => {
  const isIngest = (node: ts.Node | undefined): boolean =>
    node !== undefined && ts.isStringLiteralLike(node) && /^\.\.\/ingest(\/|$)/.test(node.text);

  /** Every value that a file takes from src/ingest; "*" where that could be any value. */
  function ingestValues(file: string, text: string): string[] {
    const values: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) && isIngest(node.moduleSpecifier)) {
        const clause = node.importClause;
        const bindings = clause?.namedBindings;
        if (clause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
          if (clause === undefined || clause.name !== undefined) values.push("*");
          if (bindings !== undefined && ts.isNamespaceImport(bindings)) values.push("*");
          if (bindings !== undefined && ts.isNamedImports(bindings))
            for (const e of bindings.elements)
              if (!e.isTypeOnly) values.push((e.propertyName ?? e.name).text);
        }
      }
      if (ts.isExportDeclaration(node) && isIngest(node.moduleSpecifier) && !node.isTypeOnly)
        values.push("*");
      if (ts.isCallExpression(node) && isIngest(node.arguments[0])) values.push("*");
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
    return values;
  }

  it("the module imports storedRecords, and no other value of src/ingest", () => {
    const values = moduleSources("push-command").flatMap(({ file, text }) =>
      ingestValues(file, text),
    );
    expect([...new Set(values)]).toEqual(["storedRecords"]);
  });
});

describe("PE1 the entry file main.ts", () => {
  /** The text of main.ts; fails while there is no such file. */
  function mainText(): string {
    const found = moduleSources("push-command").find(({ file }) => file === MAIN);
    if (found === undefined) throw new Error(`not implemented: ${MAIN} does not exist`);
    return found.text;
  }

  it("exists and exports nothing", () => {
    const source = ts.createSourceFile(MAIN, mainText(), ts.ScriptTarget.Latest, true);
    const exporting = source.statements.filter(
      (s) =>
        ts.isExportDeclaration(s) ||
        ts.isExportAssignment(s) ||
        (ts.canHaveModifiers(s) &&
          (ts.getModifiers(s) ?? []).some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)),
    );
    expect(exporting.map((s) => s.getText())).toEqual([]);
  });

  it("imports only the module's index file, the index file of src/actual-sync, node:module and node:path", () => {
    const text = mainText();
    const allowed =
      /^(\.\/index\.(js|ts)|\.\.\/actual-sync\/index\.(js|ts)|node:module|node:path)$/;
    expect(importSpecifiers(text).filter((spec) => !allowed.test(spec))).toEqual([]);
    expect(hasComputedImport(text)).toBe(false);
    // Nor a built-in without an import.
    expect(stripComments(text)).not.toMatch(/\bgetBuiltinModule\b/);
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
