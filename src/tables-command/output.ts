// Every line of the tables command (SPEC.md § Output, § Messages), except the texts of `formatConfigIssues`. Lines built
// here hold fixed texts, the year, a fact id, sizes, an HTTP status and the fixed words of `TablesError` only: never a
// path, an address or a checksum, which some of the errors carry.
import type { PinnedTablesError } from "../facts/index.js";
import type { TablesError } from "../store/index.js";
import { FETCH_TIMEOUT_MS } from "./limits.js";

export type WriteLine = (line: string) => void;

/** Start of every line on stderr. */
export const ERR_PREFIX = "finance tables: ";

/** A line writer that ignores an exception from the injected function (SPEC § Failures). */
export function safeWriter(write: WriteLine, prefix = ""): WriteLine {
  return (line) => {
    try {
      write(`${prefix}${line}`);
    } catch {
      // the command goes on
    }
  };
}

// ---- Refusals and exceptions (§ Messages) ----

export const NO_ARGUMENTS = "the command takes no arguments";
export const NO_DIRECTORY = "the config has no store.tables_dir";
export const IN_REPOSITORY = "store.tables_dir is inside this repository";
export const NO_FACTS = "facts: cannot be read";
export const UNEXPECTED = "unexpected error";

export const noPinnedValuesLine = ({ id }: PinnedTablesError, year: number): string =>
  `no pinned values for ${String(year)}: the fact ${id} is missing, unknown or malformed`;

// ---- The result of `fetchWithholdingTables` ----

const STATUS_TEXTS = {
  fetched: "downloaded",
  "already-present": "already present and valid",
} as const;

/** The line on `out` (§ Output). `bytes` is the pinned size of the zip, which is the size of a valid file. */
export const tablesLine = (
  status: keyof typeof STATUS_TEXTS,
  year: number,
  bytes: number,
): string =>
  `withholding tables for ${String(year)}: ${STATUS_TEXTS[status]}, ${String(bytes)} bytes`;

const MS_PER_SECOND = 1_000;

function errorText(error: TablesError): string {
  switch (error.kind) {
    case "invalid-source":
      return `the pinned value ${error.field} is not valid`;
    case "invalid-dir":
      return "store.tables_dir is not a valid directory path";
    case "missing":
      return "there is no stored file";
    case "unreadable":
      return "the stored file cannot be read";
    case "size-mismatch": {
      // It can come from a header of the server, so it can be any number.
      const actual = Number.isSafeInteger(error.actual) ? String(error.actual) : "more";
      return `the ${error.part} does not have the pinned size: ${String(error.expected)} bytes expected, ${actual} found`;
    }
    case "checksum-mismatch":
      return `the ${error.part} does not have the pinned checksum`;
    case "bad-zip":
      return `the zip cannot be used: ${error.reason}`;
    case "http-status":
      return `the server answered with status ${String(error.status)}`;
    case "redirect-refused":
      return `the server sent a redirect that is not followed: ${error.reason}`;
    case "network":
      return "the server cannot be reached, or the connection was lost";
    case "timeout":
      return `the download took longer than ${String(FETCH_TIMEOUT_MS / MS_PER_SECOND)} seconds`;
    case "write-failed":
      return "the file could not be written to store.tables_dir";
  }
}

/** The line for an error of `fetchWithholdingTables`, without the prefix (§ Messages). Pure. */
export function tablesErrorLine(error: TablesError, year: number): string {
  return `no withholding tables for ${String(year)}: ${error.kind}, ${errorText(error)}`;
}
