// `runConsentCommand` (SPEC.md § Consent command, T074, T077): the start of the command that was asked for, and then
// the command. Never rejects. Everything from the process is injected; the module reaches the disk only through
// config, facts, secret-refs and store.
import type { Store } from "../store/index.js";
import { parseArguments } from "./arguments.js";
import type { CommandRun } from "./bank-run.js";
import { give } from "./give.js";
import { ERR_PREFIX, safeWriter, UNEXPECTED, USAGE } from "./output.js";
import { forget, revoke } from "./revoke.js";
import { startForget, startGive, startRevoke, startStatus } from "./start.js";
import { closeQuietly, type Step } from "./start-steps.js";
import { status } from "./status.js";
import type { ConsentCommandIo } from "./types.js";

type ExitCode = 0 | 1 | 2;

/** Gives, renews, shows or revokes a consent; resolves with the exit code. Never rejects. */
export async function runConsentCommand(io: ConsentCommandIo): Promise<ExitCode> {
  const out = safeWriter((line) => {
    io.out(line);
  });
  const err = safeWriter((line) => {
    io.err(line);
  }, ERR_PREFIX);
  const command: CommandRun = { io, out, err, begun: false };
  try {
    return await run(command);
  } catch {
    // Nothing of the exception is read. `give` handles its own.
    err(UNEXPECTED);
    return command.begun ? 2 : 1;
  }
}

async function run(command: CommandRun): Promise<ExitCode> {
  const { io } = command;
  const args = parseArguments(io.args);
  switch (args.kind) {
    case "usage":
      return refused(command, [USAGE]);
    case "give":
      return perform(command, await startGive(io, args.bankId), give);
    case "status":
      return perform(command, await startStatus(io, args.check), status);
    case "revoke":
      return perform(command, await startRevoke(io, args.bankId), revoke);
    case "forget":
      return perform(command, await startForget(io, args.bankId), forget);
  }
}

function refused({ err }: CommandRun, lines: readonly string[]): 1 {
  for (const line of lines) err(line);
  return 1;
}

/** The command after its start; the store is closed whatever happens. */
async function perform<T extends { readonly store: Store }>(
  command: CommandRun,
  ready: Step<T>,
  work: (command: CommandRun, ready: T) => Promise<ExitCode>,
): Promise<ExitCode> {
  if (!ready.ok) return refused(command, ready.error);
  try {
    return await work(command, ready.value);
  } finally {
    closeQuietly(ready.value.store);
  }
}
