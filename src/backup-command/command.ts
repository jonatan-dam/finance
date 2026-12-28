// `runBackupCommand` (SPEC.md § Backup command): the steps in the order of § Order of a command, the exit code, and what
// happens after an exception. Everything from the process is injected.
import {
  BACKUP_ERR_PREFIX,
  backupErrorLine,
  safeWriter,
  UNEXPECTED,
  type WriteLine,
  writtenLine,
} from "./output.js";
import { checkNoArguments, readConfig, startBackup } from "./start.js";
import type { BackupCommandIo } from "./types.js";

type ExitCode = 0 | 1 | 2;

/** Writes one encrypted backup of the store to `backup.dir`; resolves with the exit code. Never rejects. */
export async function runBackupCommand(io: BackupCommandIo): Promise<ExitCode> {
  const out = safeWriter((line) => {
    io.out(line);
  });
  const err = safeWriter((line) => {
    io.err(line);
  }, BACKUP_ERR_PREFIX);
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

async function run(io: BackupCommandIo, out: WriteLine, err: WriteLine): Promise<ExitCode> {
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
