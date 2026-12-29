// Every line of the backup command (SPEC.md § Output, § Messages) and of the restore command (§ Output of a restore,
// § Messages of a restore), except the texts of `formatConfigIssues` and `formatSecretError`. Lines built here hold fixed
// texts, the name of a new backup, the size of the new file and two version numbers only.
import type {
  StoreBackup,
  StoreBackupError,
  StoreRestore,
  StoreRestoreError,
} from "../store/index.js";

export type WriteLine = (line: string) => void;

/** Start of every line of the backup command on stderr. */
export const BACKUP_ERR_PREFIX = "finance backup: ";

/** Start of every line of the restore command on stderr. */
export const RESTORE_ERR_PREFIX = "finance restore: ";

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

// ---- Refusals and exceptions (§ Messages, § Messages of a restore) ----

export const NO_ARGUMENTS = "the command takes no arguments";
export const GIVE_A_NAME =
  "give the name of one backup in backup.dir, without a path: store-backup-<YYYYMMDD>T<HHMMSS>Z.enc";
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

// ---- The result of `restoreStoreBackup` ----

/** The lines on `out` for a restored store, in order (§ Output of a restore). Only the size is not fixed. */
export const restoredLines = ({ bytes }: StoreRestore): readonly string[] => [
  `store restored: ${String(bytes)} bytes`,
  "This store does not know what happened after the backup was written:",
  "- Consents: a consent that was given or renewed since then is unknown, and the app cannot end its session. The older one here may have ended.",
  "- Imports: the next import asks for the days since then, and a bank may not give days that far back. Fetches since then do not count for the daily limit.",
  "- Pushes: an entry that was pushed since then and deleted in Actual can come back. An entry of a pending item that is unknown here stays in Actual.",
  "- Alerts: an alert that was sent since then can be sent again.",
  "- Scenarios: changes since then are gone.",
  "- Loan balances: entries since then are gone, corrections and withdrawals included, so an older balance can count again. Enter them again.",
  "- Investments: entries since then are gone, corrections and withdrawals included, so an older entry can count again. Enter them again.",
  "Next steps, in this order, before a scheduler runs any command again:",
  "1. pnpm finance:consent status --check, and give a consent again where it is not active",
  "2. pnpm finance:import",
  "3. pnpm finance:check",
  "4. pnpm finance:push, only when the steps before it show no problem",
];

type PlainRestoreKind = Exclude<StoreRestoreError["kind"], "format-too-new" | "schema-too-new">;

const RESTORE_ERROR_TEXTS: Readonly<Record<PlainRestoreKind, string>> = {
  "same-key": "the store key and the backup key are the same",
  "directory-missing": "the directory of the store does not exist, and it is never created",
  "already-exists":
    "something has the name of the store already; move it away first, together with its files that end in -journal, -wal or -shm",
  "journal-exists":
    "a file of an older store that ends in -journal, -wal or -shm is still there; move it away first",
  "backup-missing": "there is no backup with this name in backup.dir",
  "backup-unreadable": "the backup cannot be read or is not a regular file",
  "backup-too-large": "the backup is larger than the size limit",
  "not-a-backup": "the file is not a backup of this app",
  "backup-not-opened":
    "the backup was written with another backup key, or it was changed or cut off",
  "not-a-store": "the backup does not hold a store of this app",
  "wrong-store-key": "the store key does not open the store in the backup",
  damaged: "the store in the backup is damaged",
  "write-failed":
    "the store could not be written; its directory must be writable, on a file system with hard links",
};

function restoreErrorText(error: StoreRestoreError): string {
  switch (error.kind) {
    case "format-too-new":
      return `the backup has format version ${String(error.found)}, and this app knows up to version ${String(error.supported)}`;
    case "schema-too-new":
      return `the store in the backup has version ${String(error.found)}, and this app knows up to version ${String(error.supported)}`;
    default:
      return RESTORE_ERROR_TEXTS[error.kind];
  }
}

/** The line for an error of `restoreStoreBackup`, without the prefix (§ Messages of a restore). Pure. */
export function restoreErrorLine(error: StoreRestoreError): string {
  return `no store restored: ${error.kind}, ${restoreErrorText(error)}`;
}
