// T002 facts: src/facts reads only files under the given data directory, never writes, imports only
// src/core/index.ts, and has no rate, limit or tax value as a literal (src/facts/SPEC.md § Acceptance
// criteria AC20, AC21 of Facts (T002); src/facts/CLAUDE.md).
import { readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  FORBIDDEN_BUILTINS,
  FS_READ_CALLS,
  FS_WRITE_CALLS,
  fsNamesUsed,
  hasComputedImport,
  importSpecifiers,
  isAllowedSpecifier,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fixtureDataDir } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath, tempDir, writeFile } from "../../tests/helpers/json.js";

type FsCall = { name: string; args: unknown[] };
const fsCalls = vi.hoisted(() => [] as FsCall[]);

// Every function of node:fs is wrapped to record its name and arguments, then calls the real one.
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const wrapped: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(real)) {
    wrapped[name] =
      typeof value === "function" && /^[a-z]/.test(name)
        ? (...args: unknown[]) => {
            fsCalls.push({ name, args });
            return (value as (...a: unknown[]) => unknown)(...args);
          }
        : value;
  }
  return { ...wrapped, default: wrapped };
});

const facts = await import("./index.js");

const pathArg = (call: FsCall): string | undefined => {
  const a = call.args[0];
  if (typeof a === "string") return a;
  if (a instanceof URL) return a.pathname;
  return undefined;
};

/** Asserts that the recorded calls only read, and only under `dir` (or `dir` itself). */
function expectOnlyReadsUnder(dir: string): void {
  expect(fsCalls.length, "the loader reads through node:fs").toBeGreaterThan(0);
  for (const call of fsCalls) {
    expect(FS_WRITE_CALLS, `node:fs.${call.name} writes`).not.toContain(call.name);
    expect(FS_READ_CALLS, `node:fs.${call.name} is not a read-only call`).toContain(call.name);
    if (call.name === "openSync") {
      const flags = call.args[1];
      expect(flags === undefined || flags === "r", "openSync only for reading").toBe(true);
    }
    const p = pathArg(call);
    if (p === undefined) continue;
    const rel = relative(resolve(dir), resolve(p));
    expect(
      rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel),
      `node:fs.${call.name}(${p}) outside ${dir}`,
    ).toBe(false);
  }
}

beforeEach(() => {
  fsCalls.length = 0;
});

describe("AC20 (run time): src/facts reads only under the data directory and never writes", () => {
  it("loadData on the synthetic data directory", () => {
    expect(facts.loadData(fixtureDataDir()).ok).toBe(true);
    expectOnlyReadsUnder(fixtureDataDir());
  });

  it("loadData on a broken data directory", () => {
    const dir = tempDir();
    writeFile(dir, "facts.json", "{ not json");
    writeFile(dir, "tax/2030.json", "[");
    fsCalls.length = 0;
    expect(facts.loadData(dir).ok).toBe(false);
    expectOnlyReadsUnder(dir);
  });

  it("loadFacts and loadTaxYear read only their file", () => {
    const file = join(fixtureDataDir(), "facts.json");
    expect(facts.loadFacts(file).ok).toBe(true);
    expectOnlyReadsUnder(file);
    fsCalls.length = 0;
    const tax = join(fixtureDataDir(), "tax", "2030.json");
    expect(facts.loadTaxYear(tax).ok).toBe(true);
    expectOnlyReadsUnder(tax);
  });

  it("runFactsDue reads only under its dataDir", () => {
    const code = facts.runFactsDue({
      dataDir: fixtureDataDir(),
      env: { FACTS_TODAY: "2030-03-01" },
      now: () => new Date("2030-03-01T00:00:00Z"),
      out: () => undefined,
      err: () => undefined,
    });
    expect(code).toBe(0);
    expectOnlyReadsUnder(fixtureDataDir());
  });

  it("parseFacts, parseTaxYear, lookups and dueFacts touch no file at all", () => {
    const data = facts.loadData(fixtureDataDir());
    if (!data.ok) throw new Error("test bug: fixture data invalid");
    fsCalls.length = 0;
    facts.parseFacts({ facts: [] }, "/synthetic/facts.json");
    facts.parseTaxYear({}, "/synthetic/tax/2030.json");
    facts.getFact(data.value.facts, "example.wait");
    facts.factOn(data.value.facts, "example.rate", "2030-01-01");
    facts.dueFacts(data.value, "2030-03-01");
    facts.taxYear(data.value, 2030);
    expect(fsCalls).toEqual([]);
  });
});

describe("AC20 (static): src/facts imports only src/core/index.ts and has no write path", () => {
  const sources = moduleSources("facts");

  it("the module has source files to check", () => {
    expect(sources.map((s) => s.file)).toContain("src/facts/index.ts");
  });

  for (const { file, text } of sources) {
    it(`${file}: every import is the module's own file, ../core/index.js, zod or a node: built-in`, () => {
      for (const spec of importSpecifiers(text))
        expect(isAllowedSpecifier(spec), `import "${spec}"`).toBe(true);
    });

    it(`${file}: no computed import or require`, () => {
      expect(hasComputedImport(text)).toBe(false);
    });

    it(`${file}: no write, process or network built-in; file access only through node:fs`, () => {
      for (const spec of importSpecifiers(text)) {
        expect(FORBIDDEN_BUILTINS, `import "${spec}"`).not.toContain(spec);
        expect(["fs", "fs/promises", "node:fs/promises"], `import "${spec}"`).not.toContain(spec);
      }
    });

    it(`${file}: uses no file-system write function from node:fs`, () => {
      for (const name of fsNamesUsed(text))
        expect(FS_WRITE_CALLS, `node:fs ${name}`).not.toContain(name);
    });

    it(`${file}: no process.chdir`, () => {
      expect(stripComments(text)).not.toMatch(/process\.chdir/);
    });
  }
});

describe("AC21: no rate, limit or tax value appears as a literal in src/facts code", () => {
  /** Numeric values held in data/ (facts with a numeric unit, and tax-year leaves). */
  function dataValues(): Set<string> {
    const values = new Set<string>();
    const add = (v: unknown) => {
      if (typeof v === "number") values.add(String(v));
      if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)) values.add(String(Number(v)));
    };
    const doc = JSON.parse(readFileSync(repoPath("data/facts.json"), "utf8")) as {
      facts: { unit: string; value: string }[];
    };
    for (const f of doc.facts)
      if (!["text", "account_number", "date"].includes(f.unit)) add(f.value);
    const walk = (node: unknown): void => {
      if (node === null || typeof node !== "object") return;
      if ("value" in node && "unit" in node) add((node as { value: unknown }).value);
      for (const v of Object.values(node)) walk(v);
    };
    for (const name of readdirSync(repoPath("data/tax"))) {
      if (name.endsWith(".json"))
        walk(JSON.parse(readFileSync(repoPath(`data/tax/${name}`), "utf8")));
    }
    return values;
  }

  // Structural numbers that are not rates, limits or tax values: small counts and indices, the
  // decimal radix, and the percent scale.
  const STRUCTURAL = new Set(["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "100"]);

  it("no numeric literal in the code equals a numeric value from data/", () => {
    const fromData = [...dataValues()].filter((v) => !STRUCTURAL.has(v));
    expect(fromData.length).toBeGreaterThan(0);
    for (const { file, text } of moduleSources("facts")) {
      const code = stripComments(text);
      const literals = [...code.matchAll(/(?<![\w.])(\d[\d_]*(?:\.\d+)?)(?![\w.])/g)].map((m) =>
        String(Number((m[1] ?? "").replace(/_/g, ""))),
      );
      const strings = [...code.matchAll(/["'`](-?\d+(?:\.\d+)?)["'`]/g)].map((m) =>
        String(Number(m[1])),
      );
      for (const lit of [...literals, ...strings])
        expect(fromData, `${file}: literal ${lit}`).not.toContain(lit);
    }
  });
});
