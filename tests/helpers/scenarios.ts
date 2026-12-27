// Helpers for the src/store Scenarios and Baseline tests (T015; src/store/SPEC.md § Scenarios and
// § Synthetic examples › Scenarios, Baseline). Test code only; nothing here is the implementation.
// Temporary directories (their names carry a path marker), synthetic keys and documents, a raw
// node:sqlite connection for setting up and inspecting database files, directory snapshots, and
// guards that fail a test when a store function writes to `console` (S38).
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as fc from "fast-check";
import { afterEach, beforeEach, expect, type MockInstance, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type {
  BaselineReadError,
  OpenStoreOptions,
  RepositoryError,
  Store,
  StoreOpenError,
} from "../../src/store/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import { openStore } from "../../src/store/index.js";

// Deterministic property runs: a fixed seed, no time or randomness outside fast-check.
fc.configureGlobal({ seed: 15015, numRuns: 50, includeErrorInReport: true });

export const RUNS_AS_ROOT = typeof process.getuid === "function" && process.getuid() === 0;
export const IS_WINDOWS = process.platform === "win32";

// ---- Synthetic markers (S8, S37) ----

/** Distinctive synthetic strings; none may appear in a thrown message or a returned error. */
export const MARKERS = {
  /** Part of every temporary directory name, so every path in a test carries it. */
  path: "pathmarker-q7x",
  /** Put into documents. */
  document: "docmarker-Zq9w",
  /** Put into ids (always invalid, because of the upper-case letters). */
  id: "IDMARKER-Kx3",
} as const;

// ---- Synthetic keys and documents (SPEC § Synthetic examples › Scenarios) ----

/** K: the synthetic data key of the SPEC examples. A fresh buffer on every call. */
export function keyK(): Uint8Array {
  return new Uint8Array(32).fill(7);
}

/** K2: another synthetic 32-byte key. */
export function keyK2(): Uint8Array {
  return new Uint8Array(32).fill(8);
}

/** A synthetic key whose bytes form a pattern that is easy to search for in files (S15). */
export function distinctiveKey(): Uint8Array {
  return Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 11) & 0xff);
}

/** Hex and base64 spellings of a key, which must never appear in an error or message. */
export function keySpellings(key: Uint8Array): string[] {
  const b = Buffer.from(key);
  return [b.toString("hex"), b.toString("base64"), Array.from(key).join(",")];
}

export const ID = "scn-0000000000000001";

/** Document A of the SPEC examples. */
export function docA(): { version: number; name: string; _synthetic: true } {
  return { version: 1, name: "Synthetic plan A", _synthetic: true };
}

/** Document B of the SPEC examples. */
export function docB(): { version: number; name: string; _synthetic: true } {
  return { version: 1, name: "Synthetic plan B", _synthetic: true };
}

export function utf8Length(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

/**
 * A synthetic document whose `JSON.stringify` text is exactly `bytes` UTF-8 bytes, padded mostly
 * with the two-byte character "ø", so its UTF-16 length differs from its byte length.
 */
export function docOfBytes(
  bytes: number,
  tag = "pad",
): { _synthetic: true; tag: string; t: string } {
  const base = { _synthetic: true as const, tag, t: "" };
  const rest = bytes - utf8Length(JSON.stringify(base));
  if (rest < 0) throw new Error(`docOfBytes: ${String(bytes)} bytes is too small`);
  const doc = { ...base, t: "ø".repeat(Math.floor(rest / 2)) + (rest % 2 === 1 ? "a" : "") };
  const text = JSON.stringify(doc);
  if (utf8Length(text) !== bytes) throw new Error("docOfBytes: length mismatch");
  if (text.length === bytes && bytes > 40) throw new Error("docOfBytes: no multi-byte character");
  return doc;
}

// ---- Temporary directories ----

const created: string[] = [];

/** A fresh empty temporary directory whose name contains the path marker. */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), `finance-t015-${MARKERS.path}-`));
  created.push(dir);
  return dir;
}

export function removeTempDirs(): void {
  for (const dir of created.splice(0)) {
    try {
      chmodRecursive(dir);
    } catch {
      // best effort: a test may have removed permissions
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

function chmodRecursive(dir: string): void {
  if (!existsSync(dir)) return;
  chmodSync(dir, 0o700);
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) chmodRecursive(p);
    else chmodSync(p, 0o600);
  }
}

// ---- Store options and opening ----

/** P = D + "/store/app.db" of the SPEC examples. */
export function storePath(dir: string): string {
  return join(dir, "store", "app.db");
}

/** O of the SPEC examples, for the store at `storePath(dir)`; fields can be overridden. */
export function optionsFor(dir: string, over: Partial<OpenStoreOptions> = {}): OpenStoreOptions {
  return {
    path: storePath(dir),
    key: keyK(),
    busyTimeoutMs: 1_000,
    maxScenarioBytes: 65_536,
    ...over,
  };
}

const openStores: Store[] = [];

/** Opens a store and expects `ok: true`; the store is closed after the test. */
export async function openOk(options: OpenStoreOptions): Promise<Store> {
  const r = await openStore(options);
  if (!r.ok) throw new Error(`openStore failed: ${JSON.stringify(r.error)}`);
  openStores.push(r.value);
  return r.value;
}

/** Opens a store and expects an error; returns it. */
export async function openErr(options: OpenStoreOptions): Promise<StoreOpenError> {
  const r = await openStore(options);
  if (r.ok) {
    openStores.push(r.value);
    throw new Error("openStore unexpectedly succeeded");
  }
  return r.error;
}

/** A fresh store in a fresh temporary directory, with the SPEC example options. */
export async function freshStore(
  over: Partial<OpenStoreOptions> = {},
): Promise<{ dir: string; path: string; store: Store }> {
  const dir = tempDir();
  const options = optionsFor(dir, over);
  return { dir, path: options.path, store: await openOk(options) };
}

// ---- Raw database access (test setup and inspection only) ----

const rawConnections: DatabaseSync[] = [];

/** A raw node:sqlite connection to a database file, closed after the test if still open. */
export function rawDb(path: string, readOnly = false): DatabaseSync {
  const db = new DatabaseSync(path, { readOnly });
  rawConnections.push(db);
  return db;
}

/** Runs `f` on a short-lived raw connection. */
export function withRaw<T>(path: string, f: (db: DatabaseSync) => T, readOnly = false): T {
  const db = new DatabaseSync(path, { readOnly });
  try {
    return f(db);
  } finally {
    db.close();
  }
}

export type RawRow = { id: string; revision: number; document: Uint8Array };

/** Every row of the `scenarios` table, by id, read through a separate connection. */
export function rawRows(path: string): RawRow[] {
  return withRaw(
    path,
    (db) =>
      db
        .prepare("SELECT id, revision, document FROM scenarios ORDER BY id")
        .all()
        .map((r) => ({
          id: r.id as string,
          revision: r.revision as number,
          document: Uint8Array.from(r.document as Uint8Array),
        })),
    true,
  );
}

/** The stored blob of one scenario row. */
export function rawBlob(path: string, id: string): Uint8Array {
  const row = rawRows(path).find((r) => r.id === id);
  if (row === undefined) throw new Error(`no row ${id}`);
  return row.document;
}

export function userVersion(path: string): number {
  return withRaw(
    path,
    (db) => (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version,
    true,
  );
}

export function tableNames(path: string): string[] {
  return withRaw(
    path,
    (db) =>
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .all()
        .map((r) => r.name as string),
    true,
  );
}

// ---- Files and snapshots ----

export function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function fileSha(path: string): string {
  return sha256(readFileSync(path));
}

export function modeOf(path: string): number {
  return lstatSync(path).mode & 0o777;
}

export type EntrySnapshot = {
  name: string;
  kind: "file" | "dir" | "link" | "other";
  sha: string | null;
  mode: number;
  mtimeMs: number;
};

export type DirSnapshot = {
  exists: boolean;
  mode: number | null;
  mtimeMs: number | null;
  entries: EntrySnapshot[];
};

/** Names, kinds, contents, modes and modification times of a directory and its entries (lstat). */
export function snapshot(dir: string): DirSnapshot {
  if (!existsSync(dir)) return { exists: false, mode: null, mtimeMs: null, entries: [] };
  const entries = readdirSync(dir, { withFileTypes: true })
    .map((e): EntrySnapshot => {
      const p = join(dir, e.name);
      const st = lstatSync(p);
      const kind = e.isSymbolicLink()
        ? "link"
        : e.isFile()
          ? "file"
          : e.isDirectory()
            ? "dir"
            : "other";
      let sha: string | null = null;
      if (kind === "file") {
        try {
          sha = fileSha(p);
        } catch {
          sha = "unreadable";
        }
      }
      return { name: e.name, kind, sha, mode: st.mode & 0o7777, mtimeMs: st.mtimeMs };
    })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const st = lstatSync(dir);
  return { exists: true, mode: st.mode & 0o7777, mtimeMs: st.mtimeMs, entries };
}

/** Every regular file below `dir` (recursive), with its bytes. */
export function allFiles(dir: string): { path: string; bytes: Buffer }[] {
  const out: { path: string; bytes: Buffer }[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...allFiles(p));
    else if (e.isFile()) out.push({ path: p, bytes: readFileSync(p) });
  }
  return out;
}

// ---- Results and errors (S37) ----

type Result<T, E> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export function okOf<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`expected ok: true, got ${JSON.stringify(r.error)}`);
  return r.value;
}

export function errOf<T, E>(r: Result<T, E>): E {
  if (r.ok) throw new Error("expected ok: false");
  return r.error;
}

/** JSON of an error holds none of the synthetic markers nor the given key spellings. */
export function expectNoLeak(
  error: unknown,
  keys: readonly Uint8Array[] = [keyK(), keyK2()],
): void {
  const json = JSON.stringify(error);
  for (const marker of Object.values(MARKERS)) expect(json).not.toContain(marker);
  for (const key of keys) for (const s of keySpellings(key)) expect(json).not.toContain(s);
}

/**
 * The result is `{ ok: false, error: expected }` exactly: no other field (S37), and no marker in
 * its JSON.
 */
export function expectError<T>(
  r: Result<T, RepositoryError | StoreOpenError | BaselineReadError>,
  expected: RepositoryError | StoreOpenError | BaselineReadError,
): void {
  expect(r).toStrictEqual({ ok: false, error: expected });
  expectNoLeak(r);
}

/** A thrown error is of `type`, and its message holds no marker and no key spelling (S8). */
export async function expectRejects(
  promise: Promise<unknown>,
  type: typeof RangeError | typeof TypeError,
): Promise<Error> {
  let caught: unknown;
  try {
    await promise;
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(type);
  const message = (caught as Error).message;
  for (const marker of Object.values(MARKERS)) expect(message).not.toContain(marker);
  for (const key of [keyK(), keyK2()])
    for (const s of keySpellings(key)) expect(message).not.toContain(s);
  return caught as Error;
}

// ---- Guards (S38) ----

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug", "trace", "dir", "table"] as const;

/**
 * Spies on `console` in every test of the file and fails a test that wrote to it; closes the
 * stores and raw connections the test opened and removes its temporary directories.
 */
export function installGuards(): void {
  let spies: MockInstance[] = [];
  beforeEach(() => {
    spies = CONSOLE_METHODS.map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
  });
  afterEach(() => {
    for (const [i, spy] of spies.entries())
      expect(spy, `console.${CONSOLE_METHODS[i] ?? ""} was called`).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    for (const s of openStores.splice(0)) {
      try {
        s.close();
      } catch {
        // a test may already have closed it
      }
    }
    for (const db of rawConnections.splice(0)) {
      try {
        db.close();
      } catch {
        // already closed
      }
    }
    removeTempDirs();
  });
}
