// T048, T050 and T052 Actual sync: exports, imports and purity (src/actual-sync/SPEC.md § Public API ›
// Push, › Connection and › The client; acceptance criteria P13, C1 and K1; src/actual-sync/CLAUDE.md
// § Imports). The static checks read every source file of the module, so they cover `runPush` (C1) too. Only
// work-folder.ts may use four built-ins (K1). `@actual-app/api` is not allowed here yet; the task that
// writes the library client widens these checks for its own file.
import ts from "typescript";
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";

const fsCalls = vi.hoisted(() => [] as string[]);

// Every function of node:fs is wrapped to record its name, then calls the real one.
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const wrapped: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(real)) {
    wrapped[name] =
      typeof value === "function" && /^[a-z]/.test(name)
        ? (...args: unknown[]) => {
            fsCalls.push(name);
            return (value as (...a: unknown[]) => unknown)(...args);
          }
        : value;
  }
  return { ...wrapped, default: wrapped };
});

// Loaded after the mock; the helpers read the fixture, so the record is cleared before each test.
const push = await import("./index.js");
const h = await import("../../tests/helpers/actual-sync.js");

beforeEach(() => {
  fsCalls.length = 0;
});

/** All names that a module exports, types included, as the TypeScript compiler sees them. */
function exportedNames(file: string): string[] {
  const path = repoPath(file);
  const program = ts.createProgram([path], {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    noLib: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(path);
  const symbol = source && checker.getSymbolAtLocation(source);
  return symbol ? checker.getExportsOfModule(symbol).map((s) => s.name) : [];
}

describe("P13, C1, K1 src/actual-sync/index.ts exports exactly the names in § Push, § Connection and § Work folder", () => {
  it("the runtime exports are the five functions, and nothing else", () => {
    expect(Object.keys(push).sort()).toEqual([
      "actualBalance",
      "openWorkFolder",
      "planPush",
      "resolvePushTargets",
      "runPush",
    ]);
    for (const value of Object.values(push)) expect(typeof value).toBe("function");
  });

  it("with the types, the exports are the five functions and the twenty-eight SPEC types", () => {
    expect(exportedNames("src/actual-sync/index.ts").sort()).toEqual([
      "ActualAccount",
      "ActualBalance",
      "ActualClient",
      "ActualClientErrorKind",
      "ActualEntry",
      "ClientResult",
      "EntryCreate",
      "EntryDelete",
      "EntryUpdate",
      "KeptEntry",
      "PushAccountConfig",
      "PushAccountIssue",
      "PushAccountOutcome",
      "PushCounts",
      "PushError",
      "PushLogEntry",
      "PushPlan",
      "PushRecord",
      "PushResult",
      "PushRun",
      "PushRunAccount",
      "PushRunOptions",
      "PushStep",
      "PushTarget",
      "WorkFolder",
      "WorkFolderError",
      "WorkFolderOptions",
      "WorkFolderResult",
      "actualBalance",
      "openWorkFolder",
      "planPush",
      "resolvePushTargets",
      "runPush",
    ]);
  }, 30_000);
});

/** Allowed import specifiers (CLAUDE.md § Imports): the module's own files and three public indexes. */
const isAllowed = (spec: string) =>
  /^\.\/[A-Za-z0-9._-]+\.js$/.test(spec) || /^\.\.\/(core|config|store)\/index\.js$/.test(spec);

/** The only file that may touch the disk, and the built-ins that it may import (K1). */
const WORK_FOLDER = "src/actual-sync/work-folder.ts";
const WORK_FOLDER_BUILTINS = ["node:crypto", "node:fs", "node:path", "node:sqlite"];

/** Files whose code (comments removed) matches the pattern. */
const filesWith = (pattern: RegExp) =>
  moduleSources("actual-sync")
    .filter(({ text }) => pattern.test(stripComments(text)))
    .map(({ file }) => file);

describe("P13 every source file of src/actual-sync", () => {
  it("imports only the module's own files and the core, config and store indexes; no package, and no node: built-in outside work-folder.ts", () => {
    const imports = moduleSources("actual-sync").flatMap(({ file, text }) =>
      importSpecifiers(text).map((spec) => ({ file, spec })),
    );
    expect(imports.length, "the source files were found").toBeGreaterThan(0);
    const forWorkFolder = ({ file, spec }: { file: string; spec: string }) =>
      file === WORK_FOLDER && WORK_FOLDER_BUILTINS.includes(spec);
    expect(imports.filter((i) => !isAllowed(i.spec) && !forWorkFolder(i))).toEqual([]);
  });

  it("has no computed import or require", () => {
    const files = moduleSources("actual-sync").filter(({ text }) => hasComputedImport(text));
    expect(files.map(({ file }) => file)).toEqual([]);
  });

  it("uses no process, network, timer, clock, randomness or console", () => {
    expect(filesWith(/\bprocess\b|\bglobalThis\b/)).toEqual([]);
    expect(filesWith(/\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b/)).toEqual([]);
    expect(filesWith(/\bsetTimeout\b|\bsetInterval\b|\bsetImmediate\b/)).toEqual([]);
    expect(filesWith(/\bDate\.now\b|\bnew Date\s*\(\s*\)|\bperformance\.now\b/)).toEqual([]);
    expect(filesWith(/\bMath\.random\b/)).toEqual([]);
    expect(filesWith(/\bcrypto\b/).filter((file) => file !== WORK_FOLDER)).toEqual([]);
    expect(filesWith(/\bconsole\b/)).toEqual([]);
  });

  it("compares strings by code unit: no localeCompare or Intl", () => {
    expect(filesWith(/\blocaleCompare\b|\bIntl\./)).toEqual([]);
  });

  it("uses no floating-point helpers on money", () => {
    expect(filesWith(/\bparseFloat\b|\.toFixed\b|\.toPrecision\b/)).toEqual([]);
  });
});

describe("K1 the work folder", () => {
  it("is in one source file, work-folder.ts, and only that file imports built-ins", () => {
    const using = moduleSources("actual-sync").filter(({ text }) =>
      importSpecifiers(text).some((spec) => spec.startsWith("node:")),
    );
    expect(using.map(({ file }) => file)).toEqual([WORK_FOLDER]);
    expect(filesWith(/\bfunction openWorkFolder\b|\bopenWorkFolder\s*=/)).toEqual([WORK_FOLDER]);
  });
});

describe("P13 the functions do no I/O and do not change their inputs (run time)", () => {
  // Deeply frozen: any change to an input throws. planPush is also checked in push.properties.test.ts.
  it("resolvePushTargets", () => {
    const { configured, actual } = h.deepFreeze(structuredClone(h.EXAMPLES.accounts));
    expect(push.resolvePushTargets(configured, actual).targets).toHaveLength(1);
    expect(fsCalls).toEqual([]);
  });

  it("planPush", () => {
    const records = h.deepFreeze([
      h.vanished({ id: "r3" }),
      h.booked({ id: "r2" }),
      h.booked({ id: "r1" }),
    ]);
    const entries = h.deepFreeze([
      h.entry({ actualId: "e3", importedId: "r3" }),
      h.entry({ actualId: "e1", importedId: "r1" }),
    ]);
    const pushed = h.deepFreeze(["r3", "r1"]);
    const result = push.planPush(h.deepFreeze({ ...h.TARGET }), records, entries, pushed);
    expect(result).toMatchObject({ ok: true, value: { pushedAfter: ["r1", "r2"] } });
    expect(fsCalls).toEqual([]);
  });

  it("actualBalance", () => {
    const entries = h.deepFreeze([h.entry({ cleared: true }), h.entry({ actualId: "e2" })]);
    expect(push.actualBalance(entries)).toStrictEqual({ cleared: -12000, uncleared: -12000 });
    expect(fsCalls).toEqual([]);
  });
});
