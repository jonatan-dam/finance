// Public API of the backup command (SPEC.md § Public API).
import type { BackupCommandIo } from "./types.js";

export type { BackupCommandIo } from "./types.js";

/** Writes one encrypted backup of the store to `backup.dir`; resolves with the exit code. Never rejects. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub
export function runBackupCommand(io: BackupCommandIo): Promise<0 | 1 | 2> {
  throw new Error("not implemented");
}
