// verifyWithholdingZip (SPEC.md § Withholding tables › Rules › Verification). Pure: no I/O, the
// input bytes are read through a view and never copied or changed.
import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { checkSource } from "./args.js";
import type { PinnedTablesSource, TablesError, TablesResult } from "./types.js";
import { METHOD_STORED, readSingleEntry } from "./zip.js";

const fail = (error: TablesError): TablesResult<never> => ({ ok: false, error });

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Checks the bytes against an already validated source. */
export function verifyChecked(bytes: Uint8Array, source: PinnedTablesSource): TablesResult<string> {
  const { year } = source;
  if (bytes.length !== source.zipBytes)
    return fail({
      kind: "size-mismatch",
      year,
      part: "zip",
      expected: source.zipBytes,
      actual: bytes.length,
    });
  const zipDigest = sha256Hex(bytes);
  if (zipDigest !== source.zipSha256)
    return fail({
      kind: "checksum-mismatch",
      year,
      part: "zip",
      expected: source.zipSha256,
      actual: zipDigest,
    });

  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const read = readSingleEntry(buf, source.entryName);
  if (!read.ok) return fail({ kind: "bad-zip", year, reason: read.reason });
  const { entry } = read;
  if (entry.declaredSize !== source.entryBytes)
    return fail({
      kind: "size-mismatch",
      year,
      part: "entry",
      expected: source.entryBytes,
      actual: entry.declaredSize,
    });

  let content: Buffer;
  if (entry.method === METHOD_STORED) {
    content = entry.data;
  } else {
    try {
      // Output capped at entryBytes; a longer or broken stream throws, and the message is dropped.
      content = inflateRawSync(entry.data, { maxOutputLength: source.entryBytes });
    } catch {
      return fail({ kind: "bad-zip", year, reason: "inflate" });
    }
  }
  if (content.length !== source.entryBytes)
    return fail({
      kind: "size-mismatch",
      year,
      part: "entry",
      expected: source.entryBytes,
      actual: content.length,
    });

  const entryDigest = sha256Hex(content);
  if (entryDigest !== source.entrySha256)
    return fail({
      kind: "checksum-mismatch",
      year,
      part: "entry",
      expected: source.entrySha256,
      actual: entryDigest,
    });

  // ignoreBOM keeps a leading byte-order mark, so the text is exactly the pinned entry bytes.
  return { ok: true, value: new TextDecoder("utf-8", { ignoreBOM: true }).decode(content) };
}

/** Checks zip bytes against `source` (sizes, both checksums, single entry) and returns the entry as text. Pure. */
export function verifyWithholdingZip(
  bytes: Uint8Array,
  source: PinnedTablesSource,
): TablesResult<string> {
  const invalid = checkSource(source);
  if (invalid !== null) return fail(invalid);
  return verifyChecked(bytes, source);
}
