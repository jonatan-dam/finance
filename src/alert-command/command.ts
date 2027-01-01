// `runAlertCommand` (SPEC.md § Alert command): the start, the run with the store open, and what happens after an
// exception. Everything from the process is injected.
import { sendAlertMail } from "../alerts/index.js";
import type { Store } from "../store/index.js";
import { ERR_PREFIX, safeWriter, UNEXPECTED, type WriteLine } from "./output.js";
import { runAlerts } from "./run.js";
import { openConfiguredStore, readStart } from "./start.js";
import type { AlertCommandIo } from "./types.js";

type ExitCode = 0 | 1 | 2;

/** Finds the alerts that are due, sends the new ones and remembers them; resolves with the exit code. Never rejects. */
export async function runAlertCommand(io: AlertCommandIo): Promise<ExitCode> {
  const err = safeWriter((line) => {
    io.err(line);
  }, ERR_PREFIX);
  try {
    return await run(io, err);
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

async function run(io: AlertCommandIo, err: WriteLine): Promise<ExitCode> {
  const start = readStart(io);
  if (!start.ok) return refused(err, start.error);
  const opened = await openConfiguredStore(io, start.value);
  if (!opened.ok) return refused(err, opened.error);
  const { store, password } = opened.value;
  try {
    // Awaited here, so that the store stays open during the run.
    return await runAlerts({ ...start.value, password, store, send: sendAlertMail, io });
  } finally {
    closeQuietly(store);
  }
}

function closeQuietly(store: Store): void {
  try {
    store.close();
  } catch {
    // the result does not depend on how the file was closed
  }
}
