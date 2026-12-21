// T058 Library calls: where the client with the real library lives, what it imports and what the library may read
// (src/actual-sync/SPEC.md § The client › Library calls, "The program", "Writing files without fsync", "What the
// program may read" and "The client"; acceptance criterion B15, amended after ADR 0018; src/actual-sync/CLAUDE.md
// § Imports). The checks of package.json and pnpm-workspace.yaml are in create-client.dependency.test.ts.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { builtinModules } from "node:module";
import { isAbsolute, join, normalize, sep } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { importSpecifiers, moduleSources, stripComments } from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { actualLibraryProgram } from "../../tests/helpers/actual-real.js";

const MODULE_DIR = repoPath("src/actual-sync");
const NODE_MODULES = repoPath("node_modules");
const PACKAGE = "@actual-app/api";

const CREATE_CLIENT = "src/actual-sync/create-client.ts";
const LIBRARY_MAIN = "src/actual-sync/library-main.ts";
const LIBRARY_FETCH = "src/actual-sync/library-fetch.ts";
const LIBRARY_CALLS = "src/actual-sync/library-calls.ts";
const LIBRARY_WRITE_FILE = "src/actual-sync/library-write-file.ts";
/** The five files of § Library calls. */
const FIVE_FILES = [CREATE_CLIENT, LIBRARY_CALLS, LIBRARY_FETCH, LIBRARY_MAIN, LIBRARY_WRITE_FILE];
/** The only built-ins that each of the two files may import. */
const ALLOWED_BUILTINS: Readonly<Record<string, readonly string[]>> = {
  [CREATE_CLIENT]: ["node:module", "node:path", "node:url"],
  [LIBRARY_MAIN]: ["node:fs", "node:module"],
};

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

/** The code of a module file without comments. Fails the test when the file does not exist. */
function codeOf(path: string): string {
  const found = moduleSources("actual-sync").find(({ file }) => file === path);
  if (!found) expect.fail(`there is no ${path}`);
  return stripComments(found.text);
}

/** Every source file of the app under src/, tests left out, with its code without comments. */
function appSources(): { file: string; code: string }[] {
  return readdirSync(repoPath("src"), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.[cm]?[jt]s$/.test(f) && !/\.test\.[cm]?[jt]s$/.test(f))
    .map((f) => ({
      file: `src/${f.split(sep).join("/")}`,
      code: stripComments(readFileSync(join(repoPath("src"), f), "utf8")),
    }));
}

/** Whether an import specifier names a Node.js built-in, with or without `node:`. */
const isBuiltin = (spec: string) =>
  spec.startsWith("node:") || builtinModules.includes(spec.split("/")[0] ?? "");

/** The paths of a directory tree that are symbolic links, as absolute paths. */
function symbolicLinks(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isSymbolicLink())
    .map((entry) => join(entry.parentPath, entry.name));
}

describe("B15 the code is in the five files named in § Library calls", () => {
  it("create-client.ts, library-main.ts and library-write-file.ts exist next to library-fetch.ts and library-calls.ts", () => {
    for (const file of FIVE_FILES) expect(existsSync(repoPath(file)), file).toBe(true);
  });

  it("createActualClient and actualLibraryProgram are defined in create-client.ts and nowhere else", () => {
    const defining = (name: string) =>
      appSources()
        .filter(({ code }) =>
          new RegExp(String.raw`\bfunction ${name}\b|\bconst ${name}\b`).test(code),
        )
        .map(({ file }) => file);
    expect(defining("createActualClient")).toEqual([CREATE_CLIENT]);
    expect(defining("actualLibraryProgram")).toEqual([CREATE_CLIENT]);
  });

  it("create-client.ts exports exactly createActualClient and actualLibraryProgram", () => {
    expect(existsSync(repoPath(CREATE_CLIENT))).toBe(true);
    expect(exportedNames(CREATE_CLIENT).sort()).toEqual([
      "actualLibraryProgram",
      "createActualClient",
    ]);
  }, 30_000);

  it("library-write-file.ts exports exactly FilePromises, withoutFlush and removeFlush", () => {
    expect(existsSync(repoPath(LIBRARY_WRITE_FILE))).toBe(true);
    expect(exportedNames(LIBRARY_WRITE_FILE).sort()).toEqual([
      "FilePromises",
      "removeFlush",
      "withoutFlush",
    ]);
  }, 30_000);

  it("library-main.ts exports nothing", () => {
    expect(existsSync(repoPath(LIBRARY_MAIN))).toBe(true);
    expect(exportedNames(LIBRARY_MAIN)).toEqual([]);
    expect(codeOf(LIBRARY_MAIN)).not.toMatch(/(^|[\s;}])export\s/);
  }, 30_000);
});

describe("B15 only library-main.ts names @actual-app/api, and nothing loads library-main.ts", () => {
  it("of all source files under src/, only library-main.ts names the package in its code", () => {
    codeOf(LIBRARY_MAIN);
    const naming = appSources().filter(({ code }) => code.includes(PACKAGE));
    expect(naming.map(({ file }) => file)).toEqual([LIBRARY_MAIN]);
  });

  it("library-main.ts imports the package", () => {
    expect(importSpecifiers(codeOf(LIBRARY_MAIN))).toContain(PACKAGE);
  });

  it("no source file under src/ imports library-main.ts", () => {
    codeOf(LIBRARY_MAIN);
    const importing = appSources().filter(({ code }) =>
      importSpecifiers(code).some((spec) => /(^|\/)library-main(\.[cm]?[jt]s)?$/.test(spec)),
    );
    expect(importing.map(({ file }) => file)).toEqual([]);
  });

  it("only library-main.ts imports library-write-file.ts", () => {
    codeOf(LIBRARY_WRITE_FILE);
    const importing = appSources().filter(({ code }) =>
      importSpecifiers(code).some((spec) => /(^|\/)library-write-file(\.[cm]?[jt]s)?$/.test(spec)),
    );
    expect(importing.map(({ file }) => file)).toEqual([LIBRARY_MAIN]);
  });

  it("loading index.ts in Node.js loads create-client.ts, but neither library-main.ts nor the package", () => {
    // Records every module that Node.js resolves while it loads index.ts; `.js` in imports may stand for `.ts`.
    const script = `
import { registerHooks } from "node:module";
const seen = [];
registerHooks({
  resolve(specifier, context, nextResolve) {
    let found;
    try {
      found = nextResolve(specifier, context);
    } catch (e) {
      if (!(specifier.startsWith(".") && specifier.endsWith(".js"))) throw e;
      found = nextResolve(specifier.slice(0, -3) + ".ts", context);
    }
    seen.push({ specifier, url: found.url });
    return found;
  },
});
await import(${JSON.stringify(pathToFileURL(repoPath("src/actual-sync/index.ts")).href)});
process.stdout.write(JSON.stringify(seen));
`;
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      encoding: "utf8",
      env: {},
    });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    const seen = JSON.parse(run.stdout) as { specifier: string; url: string }[];
    const urls = seen.map(({ url }) => url);
    expect(urls).toContain(pathToFileURL(repoPath(CREATE_CLIENT)).href);
    expect(urls.filter((url) => url.endsWith("/library-main.ts"))).toEqual([]);
    expect(urls.filter((url) => url.endsWith("/library-write-file.ts"))).toEqual([]);
    expect(
      seen.filter(({ specifier, url }) => specifier.startsWith(PACKAGE) || url.includes(PACKAGE)),
    ).toEqual([]);
  }, 30_000);
});

describe("B15 of the five files, only create-client.ts and library-main.ts import built-ins: create-client.ts only node:path, node:url and node:module, library-main.ts only node:module and node:fs", () => {
  for (const file of [CREATE_CLIENT, LIBRARY_MAIN]) {
    it(`${file} imports no other built-in`, () => {
      const builtins = importSpecifiers(codeOf(file)).filter(isBuiltin);
      const allowed = ALLOWED_BUILTINS[file] ?? [];
      expect(builtins.filter((spec) => !allowed.includes(spec))).toEqual([]);
    });
  }

  it("library-main.ts imports node:fs, to hand it to removeFlush", () => {
    expect(importSpecifiers(codeOf(LIBRARY_MAIN))).toContain("node:fs");
  });

  it("library-write-file.ts imports nothing: no package, no built-in and no other file", () => {
    expect(importSpecifiers(codeOf(LIBRARY_WRITE_FILE))).toEqual([]);
    expect(codeOf(LIBRARY_WRITE_FILE)).not.toMatch(/\bimport\s*\(|\brequire\s*\(/);
  });

  it("library-fetch.ts and library-calls.ts import no built-in", () => {
    for (const file of [LIBRARY_FETCH, LIBRARY_CALLS])
      expect(importSpecifiers(codeOf(file)).filter(isBuiltin), file).toEqual([]);
  });

  it("create-client.ts imports no package: only built-ins above and the module's own files", () => {
    const specs = importSpecifiers(codeOf(CREATE_CLIENT));
    expect(
      specs.filter((spec) => !isBuiltin(spec) && !/^\.\/[A-Za-z0-9._-]+\.js$/.test(spec)),
    ).toEqual([]);
  });

  it("library-main.ts imports no package but @actual-app/api", () => {
    const specs = importSpecifiers(codeOf(LIBRARY_MAIN));
    const others = specs.filter(
      (spec) => !isBuiltin(spec) && spec !== PACKAGE && !/^\.\/[A-Za-z0-9._-]+\.[jt]s$/.test(spec),
    );
    expect(others).toEqual([]);
  });
});

describe("B15 actualLibraryProgram gives the module's own program and what it may read", () => {
  it("entry is library-main.ts of the module", () => {
    const { entry } = actualLibraryProgram();
    expect(entry).toBe(join(MODULE_DIR, "library-main.ts"));
    expect(existsSync(entry)).toBe(true);
  });

  it("readable is exactly the module's directory and the repository's node_modules, in this order", () => {
    expect(actualLibraryProgram().readable).toStrictEqual([MODULE_DIR, NODE_MODULES]);
  });

  it("each path is absolute and normalised: no . or .. segment and no trailing /", () => {
    const { entry, readable } = actualLibraryProgram();
    for (const path of [entry, ...readable]) {
      expect(isAbsolute(path), path).toBe(true);
      expect(normalize(path), path).toBe(path);
      expect(path.endsWith(sep), path).toBe(false);
      expect(path.split(sep), path).not.toContain("..");
      expect(path.split(sep), path).not.toContain(".");
    }
  });

  it("every symbolic link in the two readable directories leads to a place in them", () => {
    const { readable } = actualLibraryProgram();
    expect(readable.length).toBe(2);
    const inside = readable.map((dir) => realpathSync(dir));
    const isInside = (path: string) =>
      inside.some((dir) => path === dir || path.startsWith(dir + sep));
    const outside: string[] = [];
    for (const dir of readable)
      for (const link of symbolicLinks(dir)) {
        let target: string;
        try {
          target = realpathSync(link);
        } catch {
          outside.push(`${link} (leads nowhere)`);
          continue;
        }
        if (!isInside(target)) outside.push(link);
      }
    expect(outside).toEqual([]);
  }, 60_000);
});
