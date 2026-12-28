// `runBackupCommand` (SPEC.md § Backup command) and `runRestoreCommand` (§ Restore command): the steps in the order of
// § Order of a command and § Order of a restore, the exit code, and what happens after an exception. Everything from the
// process is injected.
import {
  BACKUP_ERR_PREFIX,
  backupErrorLine,
  RESTORE_ERR_PREFIX,
  restoredLines,
  restoreErrorLine,
  safeWriter,
  UNEXPECTED,
  type WriteLine,
  writtenLine,
} from "./output.js";
import {
  checkNoArguments,
  readBackupName,
  readConfig,
  startBackup,
  startRestore,
} from "./start.js";
import type { BackupCommandIo, RestoreCommandIo } from "./types.js";

type ExitCode = 0 | 1 | 2;

/** Writes one encrypted backup of the store to `backup.dir`; resolves with the exit code. Never rejects. */
export function runBackupCommand(io: BackupCommandIo): Promise<ExitCode> {
  return guarded(io, BACKUP_ERR_PREFIX, backup);
}

/** Makes the store again from one backup in `backup.dir`, where no store exists; resolves with the exit code. Never rejects. */
export function runRestoreCommand(io: RestoreCommandIo): Promise<ExitCode> {
  return guarded(io, RESTORE_ERR_PREFIX, restore);
}

/** Runs the steps of one command with writers that never throw. An exception gives `unexpected error` and 1. */
async function guarded<Io extends Pick<BackupCommandIo, "out" | "err">>(
  io: Io,
  prefix: string,
  run: (io: Io, out: WriteLine, err: WriteLine) => Promise<ExitCode>,
): Promise<ExitCode> {
  const out = safeWriter((line) => {
    io.out(line);
  });
  const err = safeWriter((line) => {
    io.err(line);
  }, prefix);
  try {
    return await run(io, out, err);
  } catch {
    // Nothing of the exception is read.
    err(UNEXPECTED);
    return 1;
  }
}

function refused(err: WriteLine, lines: readonly string[]): 1 {
  for (const line of lines) err(line);
  return 1;
}

async function backup(io: BackupCommandIo, out: WriteLine, err: WriteLine): Promise<ExitCode> {
  const checked = checkNoArguments(io.args);
  if (!checked.ok) return refused(err, checked.error);
  const configured = readConfig(io);
  if (!configured.ok) return refused(err, configured.error);
  const started = startBackup(io, configured.value);
  if (!started.ok) return refused(err, started.error);
  const written = await started.value;
  if (!written.ok) {
    err(backupErrorLine(written.error));
    return 2;
  }
  out(writtenLine(written.value));
  return 0;
}

async function restore(io: RestoreCommandIo, out: WriteLine, err: WriteLine): Promise<ExitCode> {
  const name = readBackupName(io.args);
  if (!name.ok) return refused(err, name.error);
  const configured = readConfig(io);
  if (!configured.ok) return refused(err, configured.error);
  const started = startRestore(io, configured.value, name.value);
  if (!started.ok) return refused(err, started.error);
  const restored = await started.value;
  if (!restored.ok) {
    err(restoreErrorLine(restored.error));
    return 2;
  }
  for (const line of restoredLines(restored.value)) out(line);
  return 0;
}
