// Helpers for the src/store withholding-table tests (T009). Test code only; nothing here is the
// implementation. Builds synthetic zip files with node:zlib (src/store/SPEC.md § Synthetic examples),
// a scripted fake FetchLike, temporary directories and snapshots of them, and guards that fail a test
// when the table functions write to `console` or reach the global `fetch`.
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";
import * as fc from "fast-check";
import { afterEach, beforeEach, expect, type MockInstance, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type {
  FetchLike,
  FetchTablesOptions,
  PinnedTablesSource,
  TablesError,
  TablesResult,
} from "../../src/store/index.js";
import { type JsonObject, readJson } from "./json.js";

// Deterministic property runs: a fixed seed, no time or randomness outside fast-check.
fc.configureGlobal({ seed: 9009, numRuns: 100, includeErrorInReport: true });

export const YEAR = 2026;
export const URL_2026 = "https://tables.example/2026/tables.zip";
export const ENTRY_NAME = "tables.txt";

// ---- Synthetic table text T and zip Z (SPEC § Synthetic examples) ----

/** The synthetic table text T: the T003 fixture lines with CRLF line endings and a final CRLF. */
export function tableText(): string {
  const doc = readJson("fixtures/tax/withholding-synthetic.json") as JsonObject;
  return `${(doc.lines as string[]).join("\r\n")}\r\n`;
}

export function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** One entry of a built zip. Every field after `data` overrides what a correct zip would hold. */
export type BuildEntry = {
  readonly name: string;
  /** The uncompressed bytes. */
  readonly data: Uint8Array;
  /** Compression method written to both headers; 8 (deflate) by default. */
  readonly method?: number;
  /** The bytes stored as the entry's data; by default `data` stored (method 0) or raw-deflated. */
  readonly payload?: Uint8Array;
  /** General-purpose flags written to both headers (bit 0: encrypted); 0 by default. */
  readonly flags?: number;
  /** Uncompressed size written to both headers; `data.length` by default. */
  readonly declaredSize?: number;
  /** Compressed size written to both headers; `payload.length` by default. */
  readonly compressedSizeField?: number;
  /** Local-header offset written to the central directory; the real offset by default. */
  readonly localOffsetField?: number;
};

/** Overrides of the end-of-central-directory record. */
export type BuildEnd = {
  /** Entry count written to both count fields; the real count by default. */
  readonly count?: number;
  /** Central-directory offset field; the real offset by default. */
  readonly cdOffset?: number;
  /** Leave the end-of-central-directory record out entirely. */
  readonly omit?: boolean;
};

/** A zip archive with the given entries (no extra fields, no comments), built byte by byte. */
export function buildZip(entries: readonly BuildEntry[], end: BuildEnd = {}): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const method = e.method ?? 8;
    const payload = Buffer.from(
      e.payload ?? (method === 0 ? e.data : deflateRawSync(Buffer.from(e.data))),
    );
    const crc = crc32(Buffer.from(e.data));
    const flags = e.flags ?? 0;
    const size = e.declaredSize ?? e.data.length;
    const csize = e.compressedSizeField ?? payload.length;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(csize, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(csize, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(e.localOffsetField ?? offset, 42);

    locals.push(local, name, payload);
    centrals.push(central, name);
    offset += local.length + name.length + payload.length;
  }
  const cd = Buffer.concat(centrals);
  if (end.omit === true) return Buffer.concat([...locals, cd]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(end.count ?? entries.length, 8);
  eocd.writeUInt16LE(end.count ?? entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(end.cdOffset ?? offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

/** Z: one deflate entry `tables.txt` holding T (or `text`). */
export function zipOf(text: string = tableText(), over: Partial<BuildEntry> = {}): Buffer {
  return buildZip([{ name: ENTRY_NAME, data: Buffer.from(text, "utf8"), ...over }]);
}

/** S: the source pinned to `zip` and `text` (SPEC § Synthetic examples), with overrides. */
export function sourceFor(
  zip: Uint8Array,
  text: string = tableText(),
  over: Partial<PinnedTablesSource> = {},
): PinnedTablesSource {
  const entry = Buffer.from(text, "utf8");
  return {
    year: YEAR,
    url: URL_2026,
    zipSha256: sha256(zip),
    zipBytes: zip.length,
    entryName: ENTRY_NAME,
    entrySha256: sha256(entry),
    entryBytes: entry.length,
    ...over,
  };
}

/** A copy of `bytes` with byte `index` XOR-ed with `mask` (1–255). */
export function flipped(bytes: Uint8Array, index: number, mask = 0xff): Buffer {
  const copy = Buffer.from(bytes);
  copy[index] = (copy[index] ?? 0) ^ mask;
  return copy;
}

// ---- Results ----

/** The ok value of a result; fails the test with the error when it is not ok. */
export function okOf<T>(r: TablesResult<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error ${JSON.stringify(r.error)}`);
  return r.value;
}

/**
 * The error of a result; fails the test when it is ok, or when the error leaks a marker (response
 * body, header value, table text, library error message; SPEC § Errors and logs).
 */
export function errOf<T>(r: TablesResult<T>): TablesError {
  if (r.ok) throw new Error(`expected an error, got ok ${JSON.stringify(r.value)}`);
  expectNoLeak(r.error);
  return r.error;
}

// ---- Leak markers (SPEC § Errors and logs) ----

/** Distinctive synthetic markers put into response bodies, header values and thrown errors. */
export const MARKERS = {
  body: "SYNTHETIC-BODY-MARKER-b0d1",
  header: "SYNTHETIC-HEADER-MARKER-4ead",
  location: "SYNTHETIC-LOCATION-MARKER-10ca",
  library: "SYNTHETIC-LIBRARY-ERROR-MARKER-e7c3",
} as const;

/** Messages a thrown library error could carry: zlib on corrupt data and node:fs error codes. */
function libraryMessages(): string[] {
  const messages = [
    "ENOENT",
    "EISDIR",
    "EACCES",
    "ENOTDIR",
    "EEXIST",
    "EPERM",
    "no such file",
    "permission denied",
    "illegal operation",
    "not a directory",
  ];
  for (const corrupt of [
    Buffer.from([0xff, 0xff, 0xff, 0xff]),
    deflateRawSync("x").subarray(0, 1),
  ]) {
    try {
      inflateRawSync(corrupt);
    } catch (e) {
      messages.push((e as Error).message);
    }
  }
  return messages;
}

const LEAK_TERMS = [
  ...Object.values(MARKERS),
  ...tableText()
    .split("\r\n")
    .filter((l) => l !== ""),
  ...libraryMessages(),
];

/** Fails when `JSON.stringify(error)` contains a marker, a line of T or a library error message. */
export function expectNoLeak(error: TablesError): void {
  const json = JSON.stringify(error);
  for (const term of LEAK_TERMS) expect(json, `the error leaks "${term}"`).not.toContain(term);
}

// ---- Fake fetch ----

export type FetchCall = { readonly url: string; readonly init: Parameters<FetchLike>[1] };

/** A fake FetchLike answering each request with the next scripted reply; an extra request rejects. */
export function scriptedFetch(...replies: ((call: FetchCall) => Promise<Response>)[]): {
  fetch: FetchLike & MockInstance;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  const fetch = vi.fn((url: string, init: Parameters<FetchLike>[1]) => {
    const call = { url, init };
    calls.push(call);
    const reply = replies[calls.length - 1];
    if (reply === undefined)
      return Promise.reject(new Error(`unexpected request ${String(calls.length)}`));
    return reply(call);
  });
  return { fetch, calls };
}

/** Options O of the SPEC with a given fake fetch. */
export function optionsWith(
  fetch: FetchLike,
  over: Partial<Omit<FetchTablesOptions, "fetch">> = {},
): FetchTablesOptions {
  return { fetch, timeoutMs: 1_000, maxRedirects: 2, ...over };
}

/** Headers that every scripted response carries, so a header-value leak is detectable. */
const MARKER_HEADERS = { "x-synthetic-marker": MARKERS.header, etag: `"${MARKERS.header}"` };

/** 200 with `bytes` as the body. */
export function ok200(bytes: Uint8Array, headers: Record<string, string> = {}) {
  return () =>
    Promise.resolve(
      new Response(Buffer.from(bytes), { status: 200, headers: { ...MARKER_HEADERS, ...headers } }),
    );
}

/** A redirect with the given status and `location` (none when undefined), and a marker body. */
export function redirect(status: number, location: string | undefined) {
  return () =>
    Promise.resolve(
      new Response(MARKERS.body, {
        status,
        headers: location === undefined ? MARKER_HEADERS : { ...MARKER_HEADERS, location },
      }),
    );
}

/** A final non-200 status with a marker body (no body for statuses that forbid one). */
export function statusReply(status: number) {
  return () =>
    Promise.resolve(
      new Response([204, 205, 304].includes(status) ? null : MARKERS.body, {
        status,
        headers: MARKER_HEADERS,
      }),
    );
}

/** A promise that never settles. */
export function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

/** A promise with its resolve function, to wait for a fake to be reached. */
export function deferred<T = void>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve: (v: T) => void = () => undefined;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/**
 * A pull-based body stream (high-water mark 0: a chunk is produced only when the reader asks). Each
 * pull calls `next(n)` with the pull number (1-based); `null` closes the stream, a promise that never
 * settles stalls it. Counts pulls, bytes handed out and cancels.
 */
export function pulledStream(next: (n: number) => Uint8Array | null | Promise<Uint8Array | null>) {
  const stats = { pulls: 0, bytes: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        stats.pulls += 1;
        const chunk = await next(stats.pulls);
        if (chunk === null) controller.close();
        else {
          stats.bytes += chunk.length;
          controller.enqueue(chunk);
        }
      },
      cancel() {
        stats.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, stats };
}

// ---- Temporary directories ----

const created: string[] = [];

/** A new empty temporary directory, removed after the test file's tests. */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "finance-t009-"));
  created.push(dir);
  return dir;
}

/** Removes the temporary directories (restoring write permission first). */
export function removeTempDirs(): void {
  for (const dir of created.splice(0)) {
    const fix = (p: string) => {
      try {
        chmodSync(p, 0o700);
        for (const e of readdirSync(p, { withFileTypes: true }))
          if (e.isDirectory()) fix(join(p, e.name));
      } catch {
        // not a directory or already gone
      }
    };
    fix(dir);
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What load must leave unchanged: whether `dir` exists, its mtime, and each entry's kind, bytes and mtime. */
export type DirSnapshot = {
  exists: boolean;
  mtimeMs: number | null;
  entries: { name: string; dir: boolean; sha: string | null; mtimeMs: number; mode: number }[];
};

export function snapshot(dir: string): DirSnapshot {
  if (!existsSync(dir)) return { exists: false, mtimeMs: null, entries: [] };
  const entries = readdirSync(dir, { withFileTypes: true })
    .map((e) => {
      const p = join(dir, e.name);
      const st = statSync(p);
      let sha: string | null = null;
      if (e.isFile()) {
        try {
          sha = sha256(readFileSync(p));
        } catch {
          sha = "unreadable";
        }
      }
      return { name: e.name, dir: e.isDirectory(), sha, mtimeMs: st.mtimeMs, mode: st.mode };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { exists: true, mtimeMs: statSync(dir).mtimeMs, entries };
}

/** True when the process can read and write files whatever their mode (root). */
export const RUNS_AS_ROOT = typeof process.getuid === "function" && process.getuid() === 0;
export const IS_WINDOWS = process.platform === "win32";

// ---- Guards installed in every test file ----

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug", "trace", "dir", "table"] as const;

/**
 * Registers hooks for the whole test file: `console` is spied (silenced) and must not be called
 * (SPEC § Errors and logs), the global `fetch` is replaced by a spy that must not be called (the
 * network only through `options.fetch`), timers are real again after each test, and the
 * temporary directories are removed.
 */
export function installGuards(): void {
  let spies: MockInstance[] = [];
  let globalFetch: MockInstance | undefined;
  beforeEach(() => {
    spies = CONSOLE_METHODS.map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    globalFetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.reject(new Error("the global fetch must not be used")));
  });
  afterEach(() => {
    vi.useRealTimers();
    for (const [i, spy] of spies.entries())
      expect(spy, `console.${CONSOLE_METHODS[i] ?? ""} was called`).not.toHaveBeenCalled();
    expect(globalFetch, "the global fetch was called").not.toHaveBeenCalled();
    vi.restoreAllMocks();
    removeTempDirs();
  });
}
