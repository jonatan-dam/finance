// T009 withholding tables: loadWithholdingTables (src/store/SPEC.md § Withholding tables › Rules ›
// Load; § Acceptance criteria › Withholding tables (T009) › Load; synthetic example 7). Temporary
// directories only. Every case checks that load leaves the directory exactly as it was.
import { chmodSync, existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  buildZip,
  ENTRY_NAME,
  errOf,
  flipped,
  installGuards,
  IS_WINDOWS,
  RUNS_AS_ROOT,
  sha256,
  snapshot,
  sourceFor,
  tableText,
  tempDir,
  YEAR,
  zipOf,
} from "../../tests/helpers/tables.js";
import {
  loadWithholdingTables,
  type PinnedTablesSource,
  type TablesResult,
  withholdingTablesPath,
} from "./index.js";

installGuards();

const T = tableText();
const Z = zipOf();
const S = sourceFor(Z);

const FILE = "withholding-tables-2026.zip";

/** A temporary dir holding `bytes` at the target path, with old modification times (so a rewrite shows). */
function dirWith(bytes: Uint8Array): { dir: string; path: string } {
  const dir = tempDir();
  const path = join(dir, FILE);
  writeFileSync(path, bytes, { mode: 0o600 });
  const old = new Date("2020-01-01T00:00:00Z");
  utimesSync(path, old, old);
  utimesSync(dir, old, old);
  return { dir, path };
}

/** Runs load and asserts that `dir` (and its parent's view of it) is unchanged by the call. */
async function loadUnchanged(
  dir: string,
  source: PinnedTablesSource,
): Promise<TablesResult<string>> {
  const before = snapshot(dir);
  const r = await loadWithholdingTables(dir, source);
  expect(snapshot(dir), "load changed the directory").toEqual(before);
  return r;
}

describe("Load: a verified zip at withholdingTablesPath(dir, year) loads", () => {
  it("→ { ok: true, value: T }, and the directory is unchanged", async () => {
    const { dir } = dirWith(Z);
    expect(await loadUnchanged(dir, S)).toEqual({ ok: true, value: T });
  });

  it("reads the file at withholdingTablesPath(dir, year) for the source's year", async () => {
    const dir = tempDir();
    const source = { ...S, year: 2027 };
    writeFileSync(withholdingTablesPath(dir, 2027), Z);
    expect(await loadUnchanged(dir, source)).toEqual({ ok: true, value: T });
    expect(errOf(await loadUnchanged(dir, S)).kind).toBe("missing");
  });

  it("a stored (method 0) zip loads too", async () => {
    const stored = zipOf(T, { method: 0 });
    const { dir } = dirWith(stored);
    expect(await loadUnchanged(dir, sourceFor(stored))).toEqual({ ok: true, value: T });
  });

  it("is deterministic: two loads give equal results", async () => {
    const { dir } = dirWith(Z);
    const first = await loadUnchanged(dir, S);
    expect(await loadUnchanged(dir, S)).toEqual(first);
  });
});

describe("Load: missing and unreadable files", () => {
  it("example 7: no file → { kind: missing, year, path }", async () => {
    const dir = tempDir();
    expect(errOf(await loadUnchanged(dir, S))).toEqual({
      kind: "missing",
      year: YEAR,
      path: join(dir, FILE),
    });
  });

  it("a directory at the path → unreadable with the path", async () => {
    const dir = tempDir();
    mkdirSync(join(dir, FILE));
    expect(errOf(await loadUnchanged(dir, S))).toEqual({
      kind: "unreadable",
      year: YEAR,
      path: join(dir, FILE),
    });
  });

  it.skipIf(IS_WINDOWS || RUNS_AS_ROOT)(
    "a file without read permission → unreadable (POSIX, not root)",
    async () => {
      const { dir, path } = dirWith(Z);
      chmodSync(path, 0o000);
      expect(errOf(await loadUnchanged(dir, S))).toEqual({ kind: "unreadable", year: YEAR, path });
    },
  );

  it("a missing dir → missing, and dir is not created", async () => {
    const dir = join(tempDir(), "absent", "tables");
    expect(errOf(await loadUnchanged(dir, S))).toEqual({
      kind: "missing",
      year: YEAR,
      path: join(dir, FILE),
    });
    expect(existsSync(dir)).toBe(false);
    expect(existsSync(join(dir, ".."))).toBe(false);
  });
});

describe("Load: an invalid stored file gives the verification error and is left as it is", () => {
  it("a flipped byte → checksum-mismatch part zip; the file is not deleted or changed", async () => {
    const bad = flipped(Z, 10);
    const { dir, path } = dirWith(bad);
    expect(errOf(await loadUnchanged(dir, S))).toEqual({
      kind: "checksum-mismatch",
      year: YEAR,
      part: "zip",
      expected: S.zipSha256,
      actual: sha256(bad),
    });
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path)).toEqual(bad);
  });

  it("a truncated file → size-mismatch part zip; the file is kept", async () => {
    const short = Z.subarray(0, Z.length - 1);
    const { dir, path } = dirWith(short);
    expect(errOf(await loadUnchanged(dir, S))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "zip",
      expected: Z.length,
      actual: Z.length - 1,
    });
    expect(readFileSync(path)).toEqual(Buffer.from(short));
  });

  it("an empty file → size-mismatch part zip with actual 0", async () => {
    const { dir } = dirWith(new Uint8Array(0));
    expect(errOf(await loadUnchanged(dir, S))).toMatchObject({
      kind: "size-mismatch",
      part: "zip",
      actual: 0,
    });
  });

  it("a bad entry (zip pinned to itself, other entry name) → bad-zip entry-name", async () => {
    const zip = buildZip([{ name: "other.txt", data: Buffer.from(T, "utf8") }]);
    const { dir } = dirWith(zip);
    expect(errOf(await loadUnchanged(dir, sourceFor(zip)))).toEqual({
      kind: "bad-zip",
      year: YEAR,
      reason: "entry-name",
    });
  });

  it("a different entry digest → checksum-mismatch part entry", async () => {
    const { dir } = dirWith(Z);
    const other = sha256("different synthetic text\r\n");
    expect(errOf(await loadUnchanged(dir, { ...S, entrySha256: other }))).toEqual({
      kind: "checksum-mismatch",
      year: YEAR,
      part: "entry",
      expected: other,
      actual: sha256(T),
    });
  });

  it("the entry name is never used as a file path: nothing is extracted next to the zip", async () => {
    const { dir } = dirWith(Z);
    await loadUnchanged(dir, S);
    expect(existsSync(join(dir, ENTRY_NAME))).toBe(false);
  });
});

describe("Load: argument errors leave the directory unchanged", () => {
  it("invalid-source with a stored valid file: the file is untouched", async () => {
    const { dir } = dirWith(Z);
    expect(errOf(await loadUnchanged(dir, { ...S, url: "http://tables.example/x.zip" }))).toEqual({
      kind: "invalid-source",
      field: "url",
    });
  });
});
