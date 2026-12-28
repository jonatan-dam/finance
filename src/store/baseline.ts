// `createBaselineSource` (SPEC.md § Scenarios › Rules › Baseline, T015). Read only: never creates,
// writes, renames, deletes or changes the mode of anything, and never follows a symbolic link as
// the last path component. Nothing is cached between calls; nothing here logs.
import type { MoneyResult } from "../core/index.js";
import { checkAbsolutePath, checkPositiveSafeInteger } from "./args.js";
import { readRegularFile } from "./files.js";
import type { BaselineReadError, BaselineSource, BaselineSourceOptions } from "./types.js";

type Read = MoneyResult<unknown, BaselineReadError>;

/** UTF-8 byte-order mark. */
const BOM = [0xef, 0xbb, 0xbf] as const;

function fail(kind: BaselineReadError["kind"]): Read {
  return { ok: false, error: { kind } };
}

function parse(bytes: Buffer): Read {
  const hasBom =
    bytes.length >= 3 && bytes[0] === BOM[0] && bytes[1] === BOM[1] && bytes[2] === BOM[2];
  const body = hasBom ? bytes.subarray(BOM.length) : bytes;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(body);
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return fail("invalid-json");
  }
}

async function readBaseline(path: string, maxBytes: number): Promise<Read> {
  const bytes = await readRegularFile(path, maxBytes);
  if (bytes === "missing") return fail("missing");
  if (typeof bytes === "string") return fail("unreadable");
  return parse(bytes);
}

/** Returns a read-only baseline source for a plain JSON file; touches no disk until called. */
export function createBaselineSource(options: BaselineSourceOptions): BaselineSource {
  checkAbsolutePath(options.path, "path");
  checkPositiveSafeInteger(options.maxBytes, "maxBytes");
  const { path, maxBytes } = options;
  return () => readBaseline(path, maxBytes);
}
