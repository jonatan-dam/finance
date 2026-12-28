// Every line of the backup command (SPEC.md § Output, § Messages), except the texts of `formatConfigIssues` and
// `formatSecretError`. Lines built here hold fixed texts, the name and size of the new file and two version numbers only.
import type { StoreBackup, StoreBackupError } from "../store/index.js";

export type WriteLine = (line: string) => void;

/** Start of every line on stderr. */
export const ERR_PREFIX = "finance backup: ";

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
export const NO_SECTION = 'the config has no section "backup"';
export const IN_REPOSITORY = "backup.dir is inside this repository";
export const UNEXPECTED = "unexpected error";

// ---- The result of `writeStoreBackup` ----

/** The line on `out` for a written backup (§ Output). */
export const writtenLine = ({ fileName, bytes }: StoreBackup): string =>
  `backup written: ${fileName}, ${String(bytes)} bytes`;

const ERROR_TEXTS: Readonly<Record<Exclude<StoreBackupError["kind"], "schema-too-new">, string>> = {
  "same-key": "the store key and the backup key are the same",
  "directory-missing": "backup.dir is not an existing directory, and it is never created",
  "store-missing": "there is no store file",
  "store-unreadable": "the store file is locked, cannot be read or is not a database",
  "not-a-store": "the file is not a store of this app",
  "store-too-large": "the store is larger than the size limit",
  "wrong-key": "the store key does not open the store",
  damaged: "the store is damaged",
  "already-exists": "there is already a backup or a temporary file of this second",
  "write-failed": "the file could not be written to backup.dir",
};

/** The line for an error of `writeStoreBackup`, without the prefix (§ Messages). Pure. */
export function backupErrorLine(error: StoreBackupError): string {
  const text =
    error.kind === "schema-too-new"
      ? `the store has version ${String(error.found)}, and this app knows up to version ${String(error.supported)}`
      : ERROR_TEXTS[error.kind];
  return `no backup written: ${error.kind}, ${text}`;
}
