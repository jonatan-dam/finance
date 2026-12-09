// T002 config: src/config reads only the file passed to loadConfig, never writes, and imports only
// src/core/index.ts (src/config/SPEC.md § Instance config › Acceptance criterion 20; src/config/CLAUDE.md).
// Checked twice: statically over the module's source, and at run time by recording every node:fs call.
import { resolve } from "node:path";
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
import { VALID_CONFIG_FILE } from "../../tests/helpers/config.js";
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

const { loadConfig, parseConfig, configPathFromEnv, formatConfigIssues } = await import(
  "./index.js"
);

const pathArgs = (call: FsCall) =>
  call.args.filter((a): a is string | URL => typeof a === "string" || a instanceof URL).slice(0, 1);
const asPath = (p: string | URL) => resolve(p instanceof URL ? p.pathname : p);

/** Asserts that the recorded calls only read, and only the file `allowed`. */
function expectOnlyReadsOf(allowed: string): void {
  expect(fsCalls.length, "loadConfig reads the file through node:fs").toBeGreaterThan(0);
  for (const call of fsCalls) {
    expect(FS_WRITE_CALLS, `node:fs.${call.name} writes`).not.toContain(call.name);
    expect(FS_READ_CALLS, `node:fs.${call.name} is not a read-only call`).toContain(call.name);
    if (call.name === "openSync") {
      const flags = call.args[1];
      expect(flags === undefined || flags === "r", "openSync only for reading").toBe(true);
    }
    for (const p of pathArgs(call))
      expect(asPath(p), `node:fs.${call.name} path`).toBe(resolve(allowed));
  }
}

beforeEach(() => {
  fsCalls.length = 0;
});

describe("AC20 (run time): loadConfig reads only the given file and never writes", () => {
  it("a valid config: only read calls, only on that file", () => {
    const file = repoPath(VALID_CONFIG_FILE);
    expect(loadConfig(file).ok).toBe(true);
    expectOnlyReadsOf(file);
  });

  it("a missing file: only read calls, only on that path", () => {
    const file = `${tempDir()}/missing.json`;
    fsCalls.length = 0;
    expect(loadConfig(file).ok).toBe(false);
    expectOnlyReadsOf(file);
  });

  it("an invalid config: only read calls, only on that file", () => {
    const file = writeFile(tempDir(), "instance.json", { version: 2 });
    fsCalls.length = 0;
    expect(loadConfig(file).ok).toBe(false);
    expectOnlyReadsOf(file);
  });

  it("parseConfig, configPathFromEnv and formatConfigIssues touch no file at all", () => {
    const result = parseConfig({ version: 2 }, "/synthetic/instance.json");
    configPathFromEnv({ FINANCE_CONFIG: "/synthetic/instance.json" });
    if (!result.ok) formatConfigIssues(result.error);
    expect(fsCalls).toEqual([]);
  });
});

describe("AC20 (static): src/config imports only src/core/index.ts and has no write path", () => {
  const sources = moduleSources("config");

  it("the module has source files to check", () => {
    expect(sources.map((s) => s.file)).toContain("src/config/index.ts");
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
      for (const name of fsNamesUsed(text)) {
        expect(FS_WRITE_CALLS, `node:fs ${name}`).not.toContain(name);
      }
    });

    it(`${file}: no process.chdir and no process.env read (the env is passed in)`, () => {
      const code = stripComments(text);
      expect(code).not.toMatch(/process\.chdir/);
      expect(code).not.toMatch(/process\.env/);
    });
  }
});
