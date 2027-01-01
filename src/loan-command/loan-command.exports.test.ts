// T146, T164, T167 loan command: exports and imports (src/loan-command/SPEC.md § Public API, § Imports and disk, § Payments,
// § Year-end check; criteria LC1, LY1 and LR1).
// Checked over the module's source files, tests excluded. "No new dependency" is not a test here: no change in src/ could
// make it fail. The dependencies are pinned by B15 (src/actual-sync/create-client.dependency.test.ts).
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
import * as loanCommand from "./index.js";
import type { LoanCommandIo } from "./index.js";

const START = "src/loan-command/start.ts";
const sources = moduleSources("loan-command");
/** Without the entry file, which LE1 leaves out of two tests; its own rules are in entry.imports.test.ts. */
const sourcesButMain = sources.filter(({ file }) => file !== "src/loan-command/main.ts");

/** The names that a file imports from `spec`, types too; "*" for a namespace import. */
function namesFrom(text: string, spec: string): string[] {
  const statements = stripComments(text).matchAll(
    /\bimport\s+(?:type\s+)?([^;'"]*?)\s*\bfrom\s*["']([^"']+)["']/g,
  );
  return [...statements]
    .filter(([, , from]) => from === spec)
    .flatMap(([, clause = ""]) =>
      /^\{[^}]*\}$/.test(clause)
        ? clause
            .slice(1, -1)
            .split(",")
            .map((part) => part.trim())
            .filter((part) => part !== "")
        : ["*"],
    )
    .map((part) => part.replace(/\s+as\s+.*$/, ""));
}

describe("LC1 exports", () => {
  it("index.ts exports exactly runLoanCommand at run time", () => {
    expect(Object.keys(loanCommand)).toEqual(["runLoanCommand"]);
  });

  it("index.ts names no other type than LoanCommandIo in its exports", () => {
    const text = stripComments(
      sources.find(({ file }) => file === "src/loan-command/index.ts")?.text ?? "",
    );
    expect(text).not.toMatch(/\bexport\s*\*|\bexport\s+default\b/);
    const lists = [...text.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}/g)];
    const listed = lists.flatMap(([, names = ""]) => names.split(","));
    const declared = [
      ...text.matchAll(
        /\bexport\s+(?:async\s+)?(?:function|const|let|class|type|interface|enum)\s+(\w+)/g,
      ),
    ].map(([, name = ""]) => name);
    const names = [...listed, ...declared]
      .map((name) => name.trim().replace(/^type\s+/, ""))
      .filter((name) => name !== "");
    expect([...new Set(names)].sort()).toEqual(["LoanCommandIo", "runLoanCommand"]);
  });

  it("runLoanCommand and LoanCommandIo have the SPEC's types (type checker)", () => {
    expectTypeOf(loanCommand.runLoanCommand).toEqualTypeOf<
      (io: LoanCommandIo) => Promise<0 | 1 | 2>
    >();
    expectTypeOf<LoanCommandIo>().toEqualTypeOf<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly repoDir: string;
      readonly factsPath: string;
      readonly stdoutIsTerminal: boolean;
      readonly interactive: boolean;
      readonly out: (line: string) => void;
      readonly err: (line: string) => void;
      readonly ask: (prompt: string) => Promise<string | null>;
      readonly stopped: () => boolean;
      readonly now: () => Date;
    }>();
  });
});

describe("LC1 imports", () => {
  const ALLOWED = ["core", "config", "facts", "secret-refs", "store", "loans", "ingest"].map(
    (name) => `../${name}/index.js`,
  );

  it("start.ts is the only file that imports src/secret-refs", () => {
    const importers = sources.filter(({ text }) =>
      importSpecifiers(text).some((spec) => spec.includes("secret-refs")),
    );
    expect(importers.map(({ file }) => file)).toEqual([START]);
  });

  it("every import is a file of the module or one of the seven index files: no package and no node: built-in", () => {
    expect(sourcesButMain.map(({ file }) => file)).toContain(START);
    for (const { file, text } of sourcesButMain) {
      const refused = importSpecifiers(text).filter(
        (spec) => !/^\.\/[^/]+\.js$/.test(spec) && !ALLOWED.includes(spec),
      );
      expect(refused, file).toEqual([]);
      expect(hasComputedImport(text), file).toBe(false);
    }
  });

  it("of src/facts, src/store, src/loans and src/ingest it uses only the functions that the SPEC names, and types", () => {
    const functions: Readonly<Record<string, readonly string[]>> = {
      "../facts/index.js": ["loadFacts"],
      "../store/index.js": ["openStore"],
      "../loans/index.js": [
        "checkLoanYear",
        "compareLoanBalances",
        "createLoanBalance",
        "divideLoanPayments",
        "findLoanPayments",
        "missingLoanPayments",
        "readLoanBalances",
        "totalLoanPayments",
      ],
      "../ingest/index.js": ["storedImportedTo", "storedRecords"],
    };
    for (const [spec, allowed] of Object.entries(functions)) {
      const names = sources.flatMap(({ text }) => namesFrom(text, spec));
      // The name of a type starts with a capital letter; "*" would give every function.
      const used = names.filter((name) => !/^(?:type\s+)?[A-Z]/.test(name));
      expect([...new Set(used)].sort(), spec).toEqual(allowed);
    }
  });

  it("no file uses the global process, fetch, a timer, the console or the real clock", () => {
    expect(sourcesButMain.map(({ file }) => file)).toContain(START);
    for (const { file, text } of sourcesButMain)
      expect(stripComments(text), file).not.toMatch(
        /\bprocess\b|\bfetch\b|\bset(?:Timeout|Interval|Immediate)\b|\bconsole\b|\bglobalThis\b|\bimport\.meta\b|\bDate\.now\b|\bnew Date\b|\bDate\(\s*\)/,
      );
  });
});
