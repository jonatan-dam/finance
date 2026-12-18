// Shared JSON helpers for the T002 config and facts tests: read fixtures, edit plain JSON values by
// issue path ("loans[0].rate.value"), list leaf and object paths, and write temporary files.
// Test code only; nothing here is implementation.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll } from "vitest";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/** Absolute path of a file in the repository, from its repo-relative path. */
export function repoPath(relative: string): string {
  return fileURLToPath(new URL(`../../${relative}`, import.meta.url));
}

/** A fresh deep copy of a JSON file in the repository. */
export function readJson(relative: string): Json {
  return JSON.parse(readFileSync(repoPath(relative), "utf8")) as Json;
}

export function clone<T extends Json>(value: T): T {
  return structuredClone(value);
}

/** Path segments of an issue path: "loans[0].rate.value" → ["loans", 0, "rate", "value"]. */
export function segments(path: string): (string | number)[] {
  return (path.match(/[^.[\]]+/g) ?? []).map((s) => (/^\d+$/.test(s) ? Number(s) : s));
}

/** Issue-path text for segments: ["loans", 0, "rate"] → "loans[0].rate". */
export function pathOf(segs: readonly (string | number)[]): string {
  return segs.reduce<string>((acc, s) => {
    if (typeof s === "number") return `${acc}[${String(s)}]`;
    return acc === "" ? s : `${acc}.${s}`;
  }, "");
}

function container(root: Json, segs: readonly (string | number)[]): Json {
  let node: Json = root;
  for (const s of segs) {
    if (node === null || typeof node !== "object")
      throw new Error(`test helper: no container at ${pathOf(segs)}`);
    const next: Json | undefined = Array.isArray(node) ? node[s as number] : node[s as string];
    if (next === undefined) throw new Error(`test helper: nothing at ${pathOf(segs)}`);
    node = next;
  }
  return node;
}

/** The value at `path`; throws (test bug) when there is none. */
export function getAt(root: Json, path: string): Json {
  return container(root, segments(path));
}

/** Sets the value at `path` (creating the last key); returns `root` for chaining. */
export function setAt<T extends Json>(root: T, path: string, value: Json): T {
  const segs = segments(path);
  const last = segs.pop();
  if (last === undefined) throw new Error("test helper: empty path");
  const parent = container(root, segs);
  if (Array.isArray(parent)) parent[last as number] = value;
  else if (parent !== null && typeof parent === "object") parent[last as string] = value;
  else throw new Error(`test helper: cannot set ${path}`);
  return root;
}

/** Deletes the key at `path`; returns `root` for chaining. */
export function deleteAt<T extends Json>(root: T, path: string): T {
  const segs = segments(path);
  const last = segs.pop();
  const parent = container(root, segs);
  if (
    parent === null ||
    typeof parent !== "object" ||
    Array.isArray(parent) ||
    typeof last !== "string"
  ) {
    throw new Error(`test helper: cannot delete ${path}`);
  }
  // Removing a key in place is the point of this helper.
  Reflect.deleteProperty(parent, last);
  return root;
}

/** Paths of every leaf (string, number, boolean, null) under `root`, in document order. */
export function leafPaths(root: Json, prefix: (string | number)[] = []): string[] {
  if (root === null || typeof root !== "object") return [pathOf(prefix)];
  const entries: [string | number, Json][] = Array.isArray(root)
    ? root.map((v, i) => [i, v])
    : Object.entries(root);
  return entries.flatMap(([k, v]) => leafPaths(v, [...prefix, k]));
}

/** Paths of every object (not array) under `root`, including root itself as "". */
export function objectPaths(root: Json, prefix: (string | number)[] = []): string[] {
  if (root === null || typeof root !== "object") return [];
  const entries: [string | number, Json][] = Array.isArray(root)
    ? root.map((v, i) => [i, v])
    : Object.entries(root);
  const own = Array.isArray(root) ? [] : [pathOf(prefix)];
  return [...own, ...entries.flatMap(([k, v]) => objectPaths(v, [...prefix, k]))];
}

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A new empty temporary directory (under the OS temp dir), removed after the test file. */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "finance-t002-"));
  tempDirs.push(dir);
  return dir;
}

/** Writes `content` (a string as is, anything else as JSON) to `dir/relative`, creating folders. */
export function writeFile(dir: string, relative: string, content: string | Json): string {
  const path = join(dir, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  return path;
}

/** Every object and array reachable from `value` (own enumerable properties), including itself. */
export function reachable(value: unknown, seen: Set<object> = new Set()): object[] {
  if (value === null || typeof value !== "object" || seen.has(value)) return [];
  seen.add(value);
  for (const v of Object.values(value)) reachable(v, seen);
  return [...seen];
}

/** True when the process can read files whatever their mode (root), so chmod tests are meaningless. */
export const RUNS_AS_ROOT = typeof process.getuid === "function" && process.getuid() === 0;
