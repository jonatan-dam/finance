// Public API of the backup command (SPEC.md § Public API).
// Only re-exports: the implementation lives in the internal files of this module.
import type { RestoreCommandIo } from "./types.js";

export type { BackupCommandIo, RestoreCommandIo } from "./types.js";
export { runBackupCommand } from "./command.js";

/** Makes the store again from one backup in `backup.dir`, where no store exists; resolves with the exit code. Never rejects. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub
export function runRestoreCommand(io: RestoreCommandIo): Promise<0 | 1 | 2> {
  throw new Error("not implemented");
}
