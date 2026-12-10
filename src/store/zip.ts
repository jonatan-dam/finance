// Single-entry zip reader for the withholding tables (SPEC.md § Withholding tables › Rules ›
// Verification, step 3). Pure: reads the end record, the central header and the local header; the
// payload is returned as a subarray, nothing is copied, inflated or written. Sizes come from the
// central directory, so an entry with a data descriptor (flag bit 3) is read as well.

/** Zip format constants (APPNOTE.TXT), not rates or limits. */
const END_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_RECORD_LENGTH = 22;
const CENTRAL_HEADER_LENGTH = 46;
const LOCAL_HEADER_LENGTH = 30;
const MAX_COMMENT_LENGTH = 0xffff;
const ZIP64_U16 = 0xffff;
const ZIP64_U32 = 0xffffffff;
const FLAG_ENCRYPTED = 0x0001;
export const METHOD_STORED = 0;
export const METHOD_DEFLATE = 8;

export type BadZipReason =
  | "no-end-record"
  | "entry-count"
  | "entry-name"
  | "method"
  | "encrypted"
  | "zip64"
  | "inflate";

export type ZipEntry = {
  readonly method: typeof METHOD_STORED | typeof METHOD_DEFLATE;
  readonly declaredSize: number;
  /** The entry's stored (compressed) bytes; a view of the input. */
  readonly data: Buffer;
};

export type ReadEntryResult =
  | { readonly ok: true; readonly entry: ZipEntry }
  | { readonly ok: false; readonly reason: BadZipReason };

const bad = (reason: BadZipReason): ReadEntryResult => ({ ok: false, reason });

/** Offset of the end-of-central-directory record whose comment reaches exactly to the end, or -1. */
function findEndRecord(buf: Buffer): number {
  const last = buf.length - END_RECORD_LENGTH;
  const first = Math.max(0, last - MAX_COMMENT_LENGTH);
  for (let at = last; at >= first; at--) {
    if (buf.readUInt32LE(at) !== END_SIGNATURE) continue;
    const commentLength = buf.readUInt16LE(at + 20);
    if (at + END_RECORD_LENGTH + commentLength === buf.length) return at;
  }
  return -1;
}

/** Reads the single entry named `entryName` (byte-equal compare of the UTF-8 name). */
export function readSingleEntry(buf: Buffer, entryName: string): ReadEntryResult {
  const end = findEndRecord(buf);
  if (end < 0) return bad("no-end-record");

  const diskEntries = buf.readUInt16LE(end + 8);
  const totalEntries = buf.readUInt16LE(end + 10);
  const cdSize = buf.readUInt32LE(end + 12);
  const cdOffset = buf.readUInt32LE(end + 16);
  if (
    diskEntries === ZIP64_U16 ||
    totalEntries === ZIP64_U16 ||
    cdSize === ZIP64_U32 ||
    cdOffset === ZIP64_U32
  )
    return bad("zip64");
  if (totalEntries !== 1 || diskEntries !== 1) return bad("entry-count");

  // A damaged central directory is treated like a missing end record (plan decision).
  if (cdOffset + CENTRAL_HEADER_LENGTH > end || cdOffset + cdSize > end)
    return bad("no-end-record");
  if (buf.readUInt32LE(cdOffset) !== CENTRAL_SIGNATURE) return bad("no-end-record");

  const flags = buf.readUInt16LE(cdOffset + 8);
  const method = buf.readUInt16LE(cdOffset + 10);
  const compressedSize = buf.readUInt32LE(cdOffset + 20);
  const declaredSize = buf.readUInt32LE(cdOffset + 24);
  const nameLength = buf.readUInt16LE(cdOffset + 28);
  const localOffset = buf.readUInt32LE(cdOffset + 42);
  if (compressedSize === ZIP64_U32 || declaredSize === ZIP64_U32 || localOffset === ZIP64_U32)
    return bad("zip64");

  const nameStart = cdOffset + CENTRAL_HEADER_LENGTH;
  if (nameStart + nameLength > end) return bad("no-end-record");
  const name = buf.subarray(nameStart, nameStart + nameLength);
  if (!name.equals(Buffer.from(entryName, "utf8"))) return bad("entry-name");
  if ((flags & FLAG_ENCRYPTED) !== 0) return bad("encrypted");
  if (method !== METHOD_STORED && method !== METHOD_DEFLATE) return bad("method");

  // The payload cannot be read when the local header or the data lie outside the bytes.
  if (localOffset + LOCAL_HEADER_LENGTH > buf.length) return bad("inflate");
  if (buf.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) return bad("inflate");
  const localNameLength = buf.readUInt16LE(localOffset + 26);
  const localExtraLength = buf.readUInt16LE(localOffset + 28);
  const dataStart = localOffset + LOCAL_HEADER_LENGTH + localNameLength + localExtraLength;
  const dataEnd = dataStart + compressedSize;
  if (dataEnd > buf.length) return bad("inflate");

  return {
    ok: true,
    entry: {
      method: method === METHOD_STORED ? METHOD_STORED : METHOD_DEFLATE,
      declaredSize,
      data: buf.subarray(dataStart, dataEnd),
    },
  };
}
