// The form of a file with entries, and the rules 1 to 5 for the whole file (SPEC.md § Form of the file and § Rules for
// the whole file, T140). Nothing here knows what is stored.
import type { MoneyResult } from "../core/index.js";
import type { InvestmentFileError } from "./types.js";

/** Largest file, in bytes (SPEC.md § File). A technical limit, no fact. */
export const MAX_FILE_BYTES = 262_144;
/** Most rows in a file, without the header and the empty lines (SPEC.md § File). A technical limit, no fact. */
export const MAX_FILE_ROWS = 2_000;

const HEADER = ["fund", "kind", "day", "amount"] as const;

/** A line that is not empty. `row` is its line number, the header being line 1. */
export type FileLine = { readonly row: number; readonly text: string };

/** The fields of a line, without white space at both ends. This also removes the CR of a CRLF. */
export function fieldsOf(text: string): string[] {
  return text.split(";").map((field) => field.trim());
}

/** The text without one byte order mark, or null when the bytes are not valid UTF-8. */
function decode(bytes: Uint8Array): string | null {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    return decoder.decode(bytes);
  } catch {
    // The error of the decoder is dropped: nothing from the file may reach a message.
    return null;
  }
}

function isHeader(text: string): boolean {
  const fields = fieldsOf(text);
  return fields.length === HEADER.length && HEADER.every((name, i) => fields[i] === name);
}

function isEmptyLine(text: string): boolean {
  return fieldsOf(text).every((field) => field === "");
}

/** The rows of the file, or the first of the rules 1 to 5 that it breaks. */
export function fileRows(bytes: Uint8Array): MoneyResult<readonly FileLine[], InvestmentFileError> {
  if (bytes.length > MAX_FILE_BYTES) return { ok: false, error: { kind: "too-large" } };
  const text = decode(bytes);
  if (text === null) return { ok: false, error: { kind: "encoding" } };
  const lines = text.split("\n").map((line, i) => ({ row: i + 1, text: line }));
  const [header, ...others] = lines;
  if (header === undefined || !isHeader(header.text))
    return { ok: false, error: { kind: "header" } };
  const rows = others.filter((line) => !isEmptyLine(line.text));
  if (rows.length === 0) return { ok: false, error: { kind: "no-rows" } };
  if (rows.length > MAX_FILE_ROWS) return { ok: false, error: { kind: "too-many-rows" } };
  return { ok: true, value: rows };
}
