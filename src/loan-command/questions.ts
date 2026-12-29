// Asking a question (SPEC.md § Questions). An exception is not caught here: it ends the command.
import type { MoneyResult } from "../core/index.js";
import { MAX_ANSWERS } from "./limits.js";
import type { CommandRun } from "./output.js";
import type { LoanCommandIo } from "./types.js";

/** The answer without the white space around it. Null: a stop signal, before or after the question, or end of input. */
export async function askOnce(io: LoanCommandIo, prompt: string): Promise<string | null> {
  if (io.stopped()) return null;
  const answer = await io.ask(prompt);
  return io.stopped() || answer === null ? null : answer.trim();
}

/**
 * Asks until `check` gives a value, at most `MAX_ANSWERS` times. The error of `check` is the message for an answer that
 * is not usable; it never repeats the answer. Null ends the command.
 */
export async function askUntilUsable<T>(
  { io, err }: CommandRun,
  prompt: string,
  check: (answer: string) => MoneyResult<T, string>,
): Promise<T | null> {
  for (let asked = 0; asked < MAX_ANSWERS; asked += 1) {
    const answer = await askOnce(io, prompt);
    if (answer === null) return null;
    const checked = check(answer);
    if (checked.ok) return checked.value;
    err(checked.error);
  }
  return null;
}
