// Static source checks for module boundaries (T002 config and facts: "imports only src/core/index.ts,
// reads only its own files, never writes"). Test code only.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repoPath } from "./json.js";

/** Non-test TypeScript source files of `src/<module>`, with their text. */
export function moduleSources(module: string): { file: string; text: string }[] {
  const dir = repoPath(`src/${module}`);
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .map((f) => ({ file: `src/${module}/${f}`, text: readFileSync(join(dir, f), "utf8") }));
}

/** Source text with comments removed (string literals are kept). */
export function stripComments(text: string): string {
  let out = "";
  let i = 0;
  let quote: string | null = null;
  while (i < text.length) {
    const c = text[i] ?? "";
    const next = text[i + 1] ?? "";
    if (quote !== null) {
      out += c;
      if (c === "\\") {
        out += next;
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      quote = c;
      out += c;
      i += 1;
      continue;
    }
    if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (c === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/** Every module specifier in static imports, re-exports, dynamic import() and require() calls. */
export function importSpecifiers(text: string): string[] {
  const code = stripComments(text);
  const patterns = [
    /\bimport\s+(?:type\s+)?[^;'"`]*?\bfrom\s*["'`]([^"'`]+)["'`]/g,
    // Not after a colon: there it is the end of a text such as "pnpm finance:import", never a statement.
    /(?<!:)\bimport\s*["'`]([^"'`]+)["'`]/g,
    /\bexport\s+(?:type\s+)?[^;'"`]*?\bfrom\s*["'`]([^"'`]+)["'`]/g,
    /\bimport\s*\(\s*["'`]([^"'`]+)["'`]/g,
    /\brequire\s*\(\s*["'`]([^"'`]+)["'`]/g,
  ];
  return patterns.flatMap((re) => [...code.matchAll(re)].map((m) => m[1] ?? ""));
}

/** True when the code has a dynamic import() or require() whose argument is not a string literal. */
export function hasComputedImport(text: string): boolean {
  const code = stripComments(text);
  return (
    /\bimport\s*\(\s*[^"'`\s]/.test(code) ||
    /\brequire\s*\(\s*[^"'`\s]/.test(code) ||
    /\bcreateRequire\b/.test(code)
  );
}

/**
 * Names the code uses from node:fs: named imports (`import { readFileSync as r } from "node:fs"` →
 * "readFileSync") and members of a namespace or default import (`fs.readFileSync` → "readFileSync").
 */
export function fsNamesUsed(text: string): string[] {
  const code = stripComments(text);
  const names: string[] = [];
  for (const m of code.matchAll(/\bimport\s+(?:type\s+)?([^;]*?)\s+from\s*["']node:fs["']/g)) {
    const clause = m[1] ?? "";
    const named = /\{([^}]*)\}/.exec(clause)?.[1] ?? "";
    for (const part of named.split(",")) {
      const name = part
        .trim()
        .replace(/^type\s+/, "")
        .split(/\s+as\s+/)[0]
        ?.trim();
      if (name) names.push(name);
    }
    const local =
      /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause)?.[1] ??
      /^([A-Za-z_$][\w$]*)/.exec(clause.trim())?.[1];
    if (local)
      for (const u of code.matchAll(new RegExp(`\\b${local}\\.([A-Za-z_$][\\w$]*)`, "g")))
        names.push(u[1] ?? "");
  }
  return names;
}

/**
 * Allowed specifiers for a module that "imports only src/core/index.ts": its own files ("./x.js"),
 * core's index, the zod library (the SPEC's schema library) and Node's built-ins via "node:".
 */
export function isAllowedSpecifier(spec: string): boolean {
  return (
    /^\.\/[^/]+$/.test(spec) ||
    /^\.\/[a-z0-9-]+\/[^/]+$/.test(spec) ||
    spec === "../core/index.js" ||
    spec === "../core/index.ts" ||
    spec === "../core/index" ||
    spec === "zod" ||
    spec.startsWith("node:")
  );
}

/** Node built-ins through which a module could write to disk, spawn processes or reach the network. */
export const FORBIDDEN_BUILTINS = [
  "node:fs/promises",
  "node:child_process",
  "node:net",
  "node:http",
  "node:https",
  "node:http2",
  "node:dgram",
  "node:dns",
  "node:tls",
  "node:worker_threads",
  "node:cluster",
  "node:sqlite",
];

/** File-system calls that write, delete, rename or change permissions. */
export const FS_WRITE_CALLS = [
  "writeFile",
  "writeFileSync",
  "appendFile",
  "appendFileSync",
  "write",
  "writeSync",
  "writev",
  "writevSync",
  "mkdir",
  "mkdirSync",
  "mkdtemp",
  "mkdtempSync",
  "rm",
  "rmSync",
  "rmdir",
  "rmdirSync",
  "unlink",
  "unlinkSync",
  "rename",
  "renameSync",
  "copyFile",
  "copyFileSync",
  "cp",
  "cpSync",
  "truncate",
  "truncateSync",
  "ftruncate",
  "ftruncateSync",
  "chmod",
  "chmodSync",
  "chown",
  "chownSync",
  "utimes",
  "utimesSync",
  "symlink",
  "symlinkSync",
  "link",
  "linkSync",
  "createWriteStream",
];

/** File-system calls that only read. */
export const FS_READ_CALLS = [
  "readFileSync",
  "readdirSync",
  "statSync",
  "lstatSync",
  "existsSync",
  "accessSync",
  "realpathSync",
  "openSync",
  "readSync",
  "fstatSync",
  "closeSync",
  "opendirSync",
];
