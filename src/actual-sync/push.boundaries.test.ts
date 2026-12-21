// T048, T050, T052, T054, T056, T057 and T058 Actual sync: exports, imports and purity (src/actual-sync/SPEC.md
// § Public API › Push, › Connection and › The client; acceptance criteria P13, C1, K1, L1, M1 and B1;
// src/actual-sync/CLAUDE.md § Imports). The static checks read every source file of the module, so they cover
// `runPush` (C1) too. Only work-folder.ts may use four built-ins (K1), only the files of the library process
// may start a process, use a timer or use the global `process` (L1), and only library-serve.ts may use
// `node:net` (M1). The two files of the library calls use none of these (B1). T058 widens the checks for its
// files only: `create-client.ts` and `library-main.ts` may import `node:path`, `node:url` and `node:module`, only
// `library-main.ts` may import `@actual-app/api` and `node:fs` (ADR 0018) and replace the global `fetch`, and
// `library-write-file.ts` imports nothing (B15, B17; the strict checks are in create-client.boundaries.test.ts).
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

describe("P13, C1, K1, B15 src/actual-sync/index.ts exports exactly the names in § Push, § Connection, § Work folder and § Library calls", () => {
  it("the runtime exports are the six functions, with createActualClient, and nothing else", () => {
    expect(Object.keys(push).sort()).toEqual([
      "actualBalance",
      "createActualClient",
      "openWorkFolder",
      "planPush",
      "resolvePushTargets",
      "runPush",
    ]);
    for (const value of Object.values(push)) expect(typeof value).toBe("function");
  });

  it("with the types, the exports are the six functions and the twenty-nine SPEC types, with ActualClientOptions", () => {
    expect(exportedNames("src/actual-sync/index.ts").sort()).toEqual([
      "ActualAccount",
      "ActualBalance",
      "ActualClient",
      "ActualClientErrorKind",
      "ActualClientOptions",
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
      "createActualClient",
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

/** The four files of the library process (L1). Only library-process.ts starts a process. */
const LIBRARY_CLIENT = "src/actual-sync/library-client.ts";
const LIBRARY_MESSAGES = "src/actual-sync/library-messages.ts";
const LIBRARY_PROCESS = "src/actual-sync/library-process.ts";
const LIBRARY_SERVE = "src/actual-sync/library-serve.ts";
const LIBRARY_FILES = [LIBRARY_CLIENT, LIBRARY_MESSAGES, LIBRARY_PROCESS, LIBRARY_SERVE];
/** The two files of the library calls that T057 adds (B1). They have stricter checks of their own, below. */
const LIBRARY_CALLS = "src/actual-sync/library-calls.ts";
const LIBRARY_FETCH = "src/actual-sync/library-fetch.ts";
const CALL_FILES = [LIBRARY_CALLS, LIBRARY_FETCH];
const CHILD_PROCESS = "node:child_process";
/** Only library-serve.ts imports it, for file descriptor 3 (M1). */
const NET = "node:net";
/** The two files of T058 (B15), and the only built-ins that they may import. */
const CREATE_CLIENT = "src/actual-sync/create-client.ts";
const LIBRARY_MAIN = "src/actual-sync/library-main.ts";
const T058_FILES = [CREATE_CLIENT, LIBRARY_MAIN];
const T058_BUILTINS = ["node:module", "node:path", "node:url"];
const LIBRARY_PACKAGE = "@actual-app/api";
/** library-main.ts imports it only to hand it to removeFlush (ADR 0018). */
const FS = "node:fs";
/** The file of T058 for writing without fsync (ADR 0018). It imports nothing, so it has no exception below. */
const LIBRARY_WRITE_FILE = "src/actual-sync/library-write-file.ts";
/**
 * An import that § Imports allows T058: a built-in above in its two files, or the library or node:fs in
 * library-main.ts.
 */
const forT058 = ({ file, spec }: { file: string; spec: string }) =>
  (T058_FILES.includes(file) && T058_BUILTINS.includes(spec)) ||
  (file === LIBRARY_MAIN && (spec === LIBRARY_PACKAGE || spec === FS));

/** Files whose code (comments removed) matches the pattern. */
const filesWith = (pattern: RegExp) =>
  moduleSources("actual-sync")
    .filter(({ text }) => pattern.test(stripComments(text)))
    .map(({ file }) => file);

describe("P13 every source file of src/actual-sync", () => {
  it("imports only the module's own files and the core, config and store indexes; no package, and no node: built-in outside work-folder.ts, library-process.ts and library-serve.ts", () => {
    const imports = moduleSources("actual-sync").flatMap(({ file, text }) =>
      importSpecifiers(text).map((spec) => ({ file, spec })),
    );
    expect(imports.length, "the source files were found").toBeGreaterThan(0);
    const forWorkFolder = ({ file, spec }: { file: string; spec: string }) =>
      file === WORK_FOLDER && WORK_FOLDER_BUILTINS.includes(spec);
    const forProcess = ({ file, spec }: { file: string; spec: string }) =>
      (file === LIBRARY_PROCESS && spec === CHILD_PROCESS) ||
      (file === LIBRARY_SERVE && spec === NET);
    expect(
      imports.filter(
        (i) => !isAllowed(i.spec) && !forWorkFolder(i) && !forProcess(i) && !forT058(i),
      ),
    ).toEqual([]);
  });

  it("has no computed import or require", () => {
    const files = moduleSources("actual-sync").filter(({ text }) => hasComputedImport(text));
    expect(files.map(({ file }) => file)).toEqual([]);
  });

  it("uses no process, network, timer, clock, randomness or console, apart from the library process (L1)", () => {
    // library-fetch.ts needs it for the type of `fetch`, and may have a method of that name; see B1 below.
    // library-main.ts replaces the global `fetch` (§ Library calls, "The program").
    const notFetch = (file: string) => file !== LIBRARY_FETCH && file !== LIBRARY_MAIN;
    expect(filesWith(/\bglobalThis\b/).filter(notFetch)).toEqual([]);
    // In the files of the library process, "process" is also a part of file names; see L1 below.
    expect(filesWith(/\bprocess\b/).filter((file) => !LIBRARY_FILES.includes(file))).toEqual(
      // create-client.ts names it only in the file name library-process.js (§ Library calls, "The client").
      filesWith(/\bprocess\b/).includes(CREATE_CLIENT) ? [CREATE_CLIENT] : [],
    );
    const clientCode = stripComments(
      moduleSources("actual-sync").find(({ file }) => file === CREATE_CLIENT)?.text ?? "",
    );
    expect(clientCode.replaceAll("./library-process.js", "")).not.toMatch(/\bprocess\b/);
    expect(filesWith(/\bfetch\s*\(/).filter(notFetch)).toEqual([]);
    expect(filesWith(/\bXMLHttpRequest\b|\bWebSocket\b/)).toEqual([]);
    const timers = filesWith(/\bsetTimeout\b|\bsetInterval\b|\bsetImmediate\b|\bAbortSignal\b/);
    expect(timers.filter((file) => file !== LIBRARY_CLIENT)).toEqual([]);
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
  it("is in one source file, work-folder.ts, and only that file imports built-ins other than node:child_process and node:net", () => {
    // The built-ins that § Imports allows the two files of T058 do not count here (B15).
    const using = moduleSources("actual-sync").filter(({ file, text }) =>
      importSpecifiers(text).some(
        (spec) =>
          spec.startsWith("node:") &&
          spec !== CHILD_PROCESS &&
          spec !== NET &&
          !forT058({ file, spec }),
      ),
    );
    expect(using.map(({ file }) => file)).toEqual([WORK_FOLDER]);
    expect(filesWith(/\bfunction openWorkFolder\b|\bopenWorkFolder\s*=/)).toEqual([WORK_FOLDER]);
  });
});

/**
 * Files of the module that use one of Node.js's global names, as the type checker sees it. With `inTypes`
 * false, a name that only stands in a type does not count.
 */
function filesUsingGlobal(names: readonly string[], inTypes = true): string[] {
  const files = moduleSources("actual-sync").map(({ file }) => file);
  const program = ts.createProgram(files.map(repoPath), {
    target: ts.ScriptTarget.ES2024,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    types: ["node"],
    typeRoots: [repoPath("node_modules/@types")],
    skipLibCheck: true,
  });
  const checker = program.getTypeChecker();
  // A variable or a property of the module's own can have the same name.
  const isGlobal = (node: ts.Identifier) =>
    checker
      .getSymbolAtLocation(node)
      ?.declarations?.some((d) => d.getSourceFile().isDeclarationFile) ?? false;
  const uses = (node: ts.Node): boolean =>
    (inTypes || !ts.isTypeNode(node)) &&
    ((ts.isIdentifier(node) && names.includes(node.text) && isGlobal(node)) ||
      (ts.forEachChild(node, uses) ?? false));
  return files.filter((file) => {
    const source = program.getSourceFile(repoPath(file));
    if (!source) throw new Error(`not compiled: ${file}`);
    return uses(source);
  });
}

describe("L1 the library process", () => {
  it("is in the four files that the SPEC names, each with its own function", () => {
    const files = moduleSources("actual-sync").map(({ file }) => file);
    const ofProcess = files.filter(
      (file) =>
        file.includes("/library") &&
        !CALL_FILES.includes(file) &&
        file !== LIBRARY_MAIN &&
        file !== LIBRARY_WRITE_FILE,
    );
    expect(ofProcess.sort()).toEqual(LIBRARY_FILES);
    const defining = (name: string) =>
      filesWith(new RegExp(String.raw`\bfunction ${name}\b|\bconst ${name}\b`));
    expect(defining("createLibraryClient")).toEqual([LIBRARY_CLIENT]);
    expect(defining("libraryStarter")).toEqual([LIBRARY_PROCESS]);
    expect(defining("serveLibrary")).toEqual([LIBRARY_SERVE]);
  });

  it("only library-process.ts imports node:child_process and only library-serve.ts imports node:net (M1), each its only built-in; the other two import none", () => {
    const builtins = moduleSources("actual-sync").flatMap(({ file, text }) =>
      importSpecifiers(text)
        .filter((spec) => spec.startsWith("node:"))
        .map((spec) => `${file} ${spec}`),
    );
    // The two files of T058 have their own check (B15).
    const ofT058 = (use: string) => T058_FILES.some((file) => use.startsWith(`${file} `));
    expect(builtins.filter((use) => !use.startsWith(WORK_FOLDER) && !ofT058(use)).sort()).toEqual([
      `${LIBRARY_PROCESS} ${CHILD_PROCESS}`,
      `${LIBRARY_SERVE} ${NET}`,
    ]);
  });

  it("only library-client.ts uses a timer", () => {
    const timers = filesUsingGlobal(["setTimeout", "setInterval", "setImmediate"]);
    expect(timers).toEqual([LIBRARY_CLIENT]);
  }, 30_000);

  it("only library-process.ts and library-serve.ts use the global process", () => {
    expect(filesUsingGlobal(["process"]).sort()).toEqual([LIBRARY_PROCESS, LIBRARY_SERVE]);
  }, 30_000);
});

/** Every source file of the module before and after the message channel over pipes. */
const SOURCE_FILES = [
  "accounts",
  "balance",
  "client-calls",
  "dates",
  "index",
  "library-client",
  "library-messages",
  "library-process",
  "library-serve",
  "plan",
  "run",
  "run-account",
  "types",
  "validate",
  "work-folder",
].map((name) => `src/actual-sync/${name}.ts`);

/** What the four files of the library process exported before the message channel over pipes. */
const LIBRARY_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  [LIBRARY_CLIENT]: ["ActualClientOptions", "createLibraryClient"],
  [LIBRARY_MESSAGES]: [
    "LibraryStart",
    "ToLibrary",
    "LibraryErrorKind",
    "FromLibrary",
    "Check",
    "isOpened",
    "isAccounts",
    "isEntries",
    "isNull",
    "checkAnswer",
  ],
  [LIBRARY_PROCESS]: ["LibraryProcess", "StartLibrary", "LibraryProgram", "libraryStarter"],
  [LIBRARY_SERVE]: ["LibraryCalls", "serveLibrary"],
};

describe("M1 the message channel", () => {
  it("adds no file and no exported name, apart from MAX_MESSAGE_LENGTH in library-messages.ts", () => {
    const files = moduleSources("actual-sync").map(({ file }) => file);
    // The call files came later, with T057, and the three files of T058 after them.
    const known = [...SOURCE_FILES, ...CALL_FILES, ...T058_FILES, LIBRARY_WRITE_FILE];
    expect(files.filter((file) => !known.includes(file))).toEqual([]);
    const added = LIBRARY_FILES.flatMap((file) =>
      exportedNames(file)
        .filter((name) => !LIBRARY_EXPORTS[file]?.includes(name))
        .map((name) => `${file} ${name}`),
    );
    expect(added).toEqual([`${LIBRARY_MESSAGES} MAX_MESSAGE_LENGTH`]);
  }, 30_000);

  it("library-serve.ts uses node:net for descriptor 3 only: it makes no connection and no server", () => {
    const serve = moduleSources("actual-sync").find(({ file }) => file === LIBRARY_SERVE);
    const code = stripComments(serve?.text ?? "");
    expect(importSpecifiers(code)).toContain(NET);
    expect(code).not.toMatch(/\b(?:connect|createConnection|createServer|Server|listen)\b/);
  });
});

describe("B1 the library calls", () => {
  /** The code of a file, without comments. Fails the test when the file does not exist. */
  const codeOf = (path: string) => {
    const found = moduleSources("actual-sync").find(({ file }) => file === path);
    if (!found) expect.fail(`there is no ${path}`);
    return stripComments(found.text);
  };

  it("library-fetch.ts and library-calls.ts export exactly the names in § Library calls", () => {
    expect(exportedNames(LIBRARY_FETCH).sort()).toEqual(["GuardedFetch", "guardFetch"]);
    expect(exportedNames(LIBRARY_CALLS).sort()).toEqual([
      "ActualLibrary",
      "LoadedLibrary",
      "NewTransaction",
      "libraryCalls",
    ]);
  }, 30_000);

  it("they import no package and no built-in", () => {
    for (const file of CALL_FILES)
      expect(
        importSpecifiers(codeOf(file)).filter((spec) => !isAllowed(spec)),
        file,
      ).toEqual([]);
  });

  it("they use no timer, clock, console, disk or global process, and no network of their own", () => {
    for (const file of CALL_FILES) expect(codeOf(file), file).not.toBe("");
    const forbidden = [
      ...["setTimeout", "setInterval", "setImmediate", "AbortSignal", "Date", "performance"],
      ...["console", "process", "require", "module", "global", "crypto", "navigator"],
      ...["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "Worker", "BroadcastChannel"],
    ];
    const using = filesUsingGlobal(forbidden, false);
    expect(using.filter((file) => CALL_FILES.includes(file))).toEqual([]);
  }, 30_000);

  it("library-write-file.ts uses no timer, clock, console, disk or global process, and no network (B17)", () => {
    expect(codeOf(LIBRARY_WRITE_FILE)).not.toBe("");
    expect(importSpecifiers(codeOf(LIBRARY_WRITE_FILE))).toEqual([]);
    const forbidden = [
      ...["setTimeout", "setInterval", "setImmediate", "AbortSignal", "Date", "performance"],
      ...["console", "process", "require", "module", "global", "globalThis", "crypto"],
      ...["fetch", "XMLHttpRequest", "WebSocket", "Worker"],
    ];
    expect(filesUsingGlobal(forbidden, false)).not.toContain(LIBRARY_WRITE_FILE);
  }, 30_000);

  it("globalThis stands only in the type of fetch, in library-fetch.ts", () => {
    const code = codeOf(LIBRARY_FETCH);
    expect(code.replaceAll(/\btypeof globalThis\.fetch\b/g, "")).not.toMatch(/\bglobalThis\b/);
    expect(codeOf(LIBRARY_CALLS)).not.toMatch(/\bglobalThis\b/);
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
