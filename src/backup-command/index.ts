// Public API of the backup command (SPEC.md § Public API).
// Only re-exports: the implementation lives in the internal files of this module.
export type { BackupCommandIo, RestoreCommandIo } from "./types.js";
export { runBackupCommand, runRestoreCommand } from "./command.js";
