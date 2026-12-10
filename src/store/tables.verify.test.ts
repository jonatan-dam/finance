// T009 withholding tables: verifyWithholdingZip (src/store/SPEC.md § Withholding tables › Rules ›
// Verification; § Acceptance criteria › Withholding tables (T009) › Verification; synthetic examples
// 2–5). Every zip is synthetic and built in the test with node:zlib.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  buildZip,
  ENTRY_NAME,
  errOf,
  flipped,
  installGuards,
  okOf,
  sha256,
  sourceFor,
  tableText,
  YEAR,
  zipOf,
} from "../../tests/helpers/tables.js";

import { parseWithholdingTables } from "../tax/index.js";
import { type PinnedTablesSource, type TablesError, verifyWithholdingZip } from "./index.js";

installGuards();

const T = tableText();
const TB = Buffer.from(T, "utf8");
const Z = zipOf();
const S = sourceFor(Z);

/** `source` pinned to a (bad) zip's own size and digest; entry pins as for T unless overridden. */
function pinnedTo(zip: Buffer, over: Partial<PinnedTablesSource> = {}): PinnedTablesSource {
  return sourceFor(zip, T, over);
}

describe("Verification: a zip whose sizes and digests are pinned returns the text", () => {
  it("example 2: deflate entry → { ok: true, value: T }", () => {
    expect(verifyWithholdingZip(Z, S)).toEqual({ ok: true, value: T });
  });

  it("stored entry (method 0) → { ok: true, value: T }", () => {
    const stored = zipOf(T, { method: 0 });
    expect(verifyWithholdingZip(stored, pinnedTo(stored))).toEqual({ ok: true, value: T });
  });

  it("accepts a plain Uint8Array as well as a Buffer", () => {
    expect(okOf(verifyWithholdingZip(new Uint8Array(Z), S))).toBe(T);
  });

  it("the returned text parses with parseWithholdingTables(text, 2026)", () => {
    const text = okOf(verifyWithholdingZip(Z, S));
    expect(parseWithholdingTables(text, YEAR).ok).toBe(true);
  });

  it("the entry is decoded as UTF-8 (a non-ASCII entry round-trips)", () => {
    const text = "Ærlig øre å\r\n";
    const zip = zipOf(text);
    expect(verifyWithholdingZip(zip, sourceFor(zip, text))).toEqual({ ok: true, value: text });
  });
});

describe("Verification: wrong zip length gives size-mismatch part zip with expected and actual", () => {
  it("one byte more → size-mismatch zip", () => {
    const longer = Buffer.concat([Z, Buffer.from([0])]);
    expect(errOf(verifyWithholdingZip(longer, S))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "zip",
      expected: Z.length,
      actual: Z.length + 1,
    });
  });

  it("one byte less → size-mismatch zip", () => {
    expect(errOf(verifyWithholdingZip(Z.subarray(0, Z.length - 1), S))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "zip",
      expected: Z.length,
      actual: Z.length - 1,
    });
  });

  it("example 4: zipBytes one more than the zip → expected Z.length + 1, actual Z.length", () => {
    expect(errOf(verifyWithholdingZip(Z, { ...S, zipBytes: Z.length + 1 }))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "zip",
      expected: Z.length + 1,
      actual: Z.length,
    });
  });

  it("zipBytes one less than the zip → expected Z.length − 1, actual Z.length", () => {
    expect(errOf(verifyWithholdingZip(Z, { ...S, zipBytes: Z.length - 1 }))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "zip",
      expected: Z.length - 1,
      actual: Z.length,
    });
  });

  it("empty bytes → size-mismatch zip with actual 0", () => {
    expect(errOf(verifyWithholdingZip(new Uint8Array(0), S))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "zip",
      expected: Z.length,
      actual: 0,
    });
  });

  it("the size is checked before the digest: a longer zip pinned to its own digest still mismatches", () => {
    const longer = Buffer.concat([Z, Buffer.from([0])]);
    expect(errOf(verifyWithholdingZip(longer, { ...S, zipSha256: sha256(longer) })).kind).toBe(
      "size-mismatch",
    );
  });
});

describe("Verification: one flipped byte (same length) gives checksum-mismatch part zip", () => {
  it("example 3: byte 10 flipped → checksum-mismatch zip, actual the SHA-256 of the given bytes", () => {
    const bad = flipped(Z, 10);
    expect(errOf(verifyWithholdingZip(bad, S))).toEqual({
      kind: "checksum-mismatch",
      year: YEAR,
      part: "zip",
      expected: S.zipSha256,
      actual: sha256(bad),
    });
  });

  it("every position: first, last and each byte in between", () => {
    for (let i = 0; i < Z.length; i++) {
      const bad = flipped(Z, i, 0x01);
      expect(errOf(verifyWithholdingZip(bad, S)), `byte ${String(i)}`).toEqual({
        kind: "checksum-mismatch",
        year: YEAR,
        part: "zip",
        expected: S.zipSha256,
        actual: sha256(bad),
      });
    }
  });
});

describe("Verification: bad zip structure (source pinned to the bad zip's own size and digest)", () => {
  const data = TB;
  type BadZipReason = Extract<TablesError, { kind: "bad-zip" }>["reason"];
  const cases: [string, Buffer, BadZipReason][] = [
    [
      "two entries → entry-count",
      buildZip([
        { name: ENTRY_NAME, data },
        { name: "second.txt", data },
      ]),
      "entry-count",
    ],
    ["zero entries → entry-count", buildZip([]), "entry-count"],
    ["a different entry name → entry-name", buildZip([{ name: "other.txt", data }]), "entry-name"],
    [
      "an entry name that differs only in case → entry-name (byte-equal compare)",
      buildZip([{ name: "Tables.txt", data }]),
      "entry-name",
    ],
    [
      "the encryption flag (general-purpose bit 0) → encrypted",
      buildZip([{ name: ENTRY_NAME, data, flags: 0x0001 }]),
      "encrypted",
    ],
    [
      "compression method 12 → method",
      buildZip([{ name: ENTRY_NAME, data, method: 12, payload: data }]),
      "method",
    ],
    [
      "compression method 9 → method",
      buildZip([{ name: ENTRY_NAME, data, method: 9, payload: data }]),
      "method",
    ],
    [
      "a zip64 marker: entry count 0xFFFF in the end record → zip64",
      buildZip([{ name: ENTRY_NAME, data }], { count: 0xffff }),
      "zip64",
    ],
    [
      "a zip64 marker: central-directory offset 0xFFFFFFFF → zip64",
      buildZip([{ name: ENTRY_NAME, data }], { cdOffset: 0xffffffff }),
      "zip64",
    ],
    [
      "a zip64 marker: entry sizes 0xFFFFFFFF → zip64",
      buildZip([
        { name: ENTRY_NAME, data, declaredSize: 0xffffffff, compressedSizeField: 0xffffffff },
      ]),
      "zip64",
    ],
    [
      "a zip64 marker: local-header offset 0xFFFFFFFF → zip64",
      buildZip([{ name: ENTRY_NAME, data, localOffsetField: 0xffffffff }]),
      "zip64",
    ],
    [
      "no end-of-central-directory record → no-end-record",
      buildZip([{ name: ENTRY_NAME, data }], { omit: true }),
      "no-end-record",
    ],
    [
      "corrupt deflate data (an invalid block type) → inflate",
      buildZip([{ name: ENTRY_NAME, data, payload: Buffer.from([0xff, 0xff, 0xff, 0xff]) }]),
      "inflate",
    ],
    [
      "a truncated deflate stream → inflate",
      buildZip([{ name: ENTRY_NAME, data, payload: zipPayloadPrefix(data) }]),
      "inflate",
    ],
  ];

  for (const [what, zip, reason] of cases) {
    it(what, () => {
      const source = pinnedTo(zip);
      expect(errOf(verifyWithholdingZip(zip, source))).toEqual({
        kind: "bad-zip",
        year: YEAR,
        reason,
      });
    });
  }

  it("example 5: Z with entryName other.txt → bad-zip entry-name", () => {
    expect(errOf(verifyWithholdingZip(Z, { ...S, entryName: "other.txt" }))).toEqual({
      kind: "bad-zip",
      year: YEAR,
      reason: "entry-name",
    });
  });
});

/** The first half of the raw-deflate stream of `data` (a stream cut before its final block ends). */
function zipPayloadPrefix(data: Buffer): Buffer {
  const full = zipOf(data.toString("utf8"));
  // Local header (30 bytes) + name, then the deflate payload up to the central directory.
  const start = 30 + ENTRY_NAME.length;
  const centralAt = full.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  const payload = full.subarray(start, centralAt);
  return Buffer.from(payload.subarray(0, Math.max(1, Math.floor(payload.length / 2))));
}

describe("Verification: entry size and inflate cap", () => {
  it("entryBytes one more than the declared size → size-mismatch part entry", () => {
    expect(errOf(verifyWithholdingZip(Z, { ...S, entryBytes: TB.length + 1 }))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "entry",
      expected: TB.length + 1,
      actual: TB.length,
    });
  });

  it("a declared uncompressed size ≠ entryBytes (zip pinned to itself) → size-mismatch part entry", () => {
    const zip = buildZip([{ name: ENTRY_NAME, data: TB, declaredSize: TB.length + 5 }]);
    expect(errOf(verifyWithholdingZip(zip, pinnedTo(zip)))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "entry",
      expected: TB.length,
      actual: TB.length + 5,
    });
  });

  it("a deflate stream that inflates beyond entryBytes → size-mismatch entry or bad-zip inflate", () => {
    const big = Buffer.alloc(4 * 1024 * 1024, 0x41);
    const zip = buildZip([{ name: ENTRY_NAME, data: big, declaredSize: TB.length }]);
    const error = errOf(verifyWithholdingZip(zip, pinnedTo(zip)));
    if (error.kind === "size-mismatch") {
      expect(error).toMatchObject({ year: YEAR, part: "entry", expected: TB.length });
    } else {
      expect(error).toEqual({ kind: "bad-zip", year: YEAR, reason: "inflate" });
    }
  });

  it("a deflate stream shorter than entryBytes (declared size lies) → size-mismatch part entry", () => {
    const short = TB.subarray(0, TB.length - 3);
    const zip = buildZip([{ name: ENTRY_NAME, data: short, declaredSize: TB.length }]);
    expect(errOf(verifyWithholdingZip(zip, pinnedTo(zip)))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "entry",
      expected: TB.length,
      actual: TB.length - 3,
    });
  });
});

describe("Verification: entry checksum", () => {
  it("a correct zip with entrySha256 of different text → checksum-mismatch part entry", () => {
    const other = sha256("different synthetic text\r\n");
    expect(errOf(verifyWithholdingZip(Z, { ...S, entrySha256: other }))).toEqual({
      kind: "checksum-mismatch",
      year: YEAR,
      part: "entry",
      expected: other,
      actual: sha256(TB),
    });
  });

  it("a stored entry with entrySha256 of different text → checksum-mismatch part entry", () => {
    const stored = zipOf(T, { method: 0 });
    const other = sha256("different synthetic text\r\n");
    expect(errOf(verifyWithholdingZip(stored, pinnedTo(stored, { entrySha256: other })))).toEqual({
      kind: "checksum-mismatch",
      year: YEAR,
      part: "entry",
      expected: other,
      actual: sha256(TB),
    });
  });
});
