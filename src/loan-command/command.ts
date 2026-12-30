// `runLoanCommand` (SPEC.md § Loan command): the arguments, the terminal, the start, and then the command. Never rejects.
// Everything from outside is injected; the module reaches the disk only through config, facts, secret-refs and store.
import type { Store } from "../store/index.js";
import { parseArguments } from "./arguments.js";
import { enter, withdraw } from "./change.js";
import {
  AMOUNTS_NEED_TERMINAL,
  type CommandRun,
  ERR_PREFIX,
  type ExitCode,
  needsTerminalLine,
  NO_LOAN,
  refused,
  safeWriter,
  UNEXPECTED,
  USAGE,
} from "./output.js";
import { payments } from "./payments.js";
import { show } from "./show.js";
import {
  type ShowReady,
  startEnter,
  startShow,
  startWithdraw,
  startYearEnd,
  type Step,
} from "./start.js";
import type { LoanCommandIo } from "./types.js";
import { yearEnd } from "./year-end.js";

/**
 * Shows the balances or the payments, enters or withdraws a balance, or compares a year with the tax return
 * (`year-end`); resolves with the exit code. Never rejects.
 */
export async function runLoanCommand(io: LoanCommandIo): Promise<ExitCode> {
  const out = safeWriter((line) => {
    io.out(line);
  });
  const err = safeWriter((line) => {
    io.err(line);
  }, ERR_PREFIX);
  const command: CommandRun = { io, out, err, adding: false };
  try {
    return await run(command);
  } catch {
    // Nothing of the exception is read.
    err(UNEXPECTED);
    return command.adding ? 2 : 1;
  }
}

async function run(command: CommandRun): Promise<ExitCode> {
  const { io } = command;
  const args = parseArguments(io.args);
  switch (args.kind) {
    case "usage":
      return refused(command, [USAGE]);
    case "show":
      return runShow(command, args.amounts, show);
    case "payments":
      return runShow(command, args.amounts, payments);
    case "enter":
      if (!io.interactive) return refused(command, [needsTerminalLine("enter")]);
      return perform(command, await startEnter(io, args.loanId), enter);
    case "withdraw":
      if (!io.interactive) return refused(command, [needsTerminalLine("withdraw")]);
      return perform(command, await startWithdraw(io, args.loanId), withdraw);
    case "year-end":
      if (!io.interactive) return refused(command, [needsTerminalLine("year-end")]);
      return perform(command, await startYearEnd(io, args.year, args.loanIds), (_, ready) =>
        yearEnd(command, ready, args.year),
      );
  }
}

/** `show` and `payments`: the same check of the terminal and the same start. */
async function runShow(
  command: CommandRun,
  amounts: boolean,
  work: (command: CommandRun, ready: ShowReady, amounts: boolean) => Promise<ExitCode>,
): Promise<ExitCode> {
  const { io, out } = command;
  if (amounts && !io.stdoutIsTerminal) return refused(command, [AMOUNTS_NEED_TERMINAL]);
  const start = await startShow(io);
  if (!start.ok) return refused(command, start.error);
  if (start.value === null) {
    out(NO_LOAN);
    return 0;
  }
  return perform(command, { ok: true, value: start.value }, (_, ready) =>
    work(command, ready, amounts),
  );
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

function closeQuietly(store: Store): void {
  try {
    store.close();
  } catch {
    // the exit code tells what was done, not how the file was closed
  }
}
