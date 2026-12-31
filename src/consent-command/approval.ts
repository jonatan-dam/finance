// The part of `give` that happens in the user's browser, for both routes (SPEC.md § Give and renew, steps 2 and 3,
// T074, T075; § The commands for an SB1 bank, T178): the bank's address, and the address that is pasted. The code goes
// to the caller only; the pasted text and the state are in no line.
import type { CommandRun } from "./bank-run.js";
import { MAX_PASTES } from "./limits.js";
import { PASTE_PROMPT } from "./linking.js";
import { failedLine, mayEndEarlierLine, OPEN_ADDRESS, pasteLine, stoppedLine } from "./output.js";
import { readBankAddress, readPaste } from "./paste.js";
import { isAfter } from "./stored-changes.js";
import type { ConsentCommandIo } from "./types.js";

/** Null also when a stop signal has come before or during the question. */
export async function ask(
  io: Pick<ConsentCommandIo, "ask" | "stopped">,
  prompt: string,
  hidden: boolean,
): Promise<string | null> {
  if (io.stopped()) return null;
  const answer = await io.ask(prompt, { hidden });
  return io.stopped() ? null : answer;
}

type Attempt = {
  readonly bankId: string;
  /** Where the user approves, as the adapter gives it. */
  readonly address: string;
  readonly redirectUrl: string;
  readonly state: string;
  /** The consent in use at the start, also when it has expired. */
  readonly earlier: { readonly validUntil: string } | null;
  readonly startedAt: Date;
};

/** The one-time code, or null when the attempt has ended, which is reported. */
export async function askForCode(
  { io, out, err }: Pick<CommandRun, "io" | "out" | "err">,
  { bankId, address, redirectUrl, state, earlier, startedAt }: Attempt,
): Promise<string | null> {
  const checked = readBankAddress(address);
  if (checked === null) {
    err(failedLine(bankId, "start", { kind: "invalid-response", detail: "shape" }));
    return null;
  }
  if (earlier !== null && isAfter(earlier.validUntil, startedAt)) out(mayEndEarlierLine(bankId));
  out(OPEN_ADDRESS);
  out(checked);

  for (let pastes = 0; pastes < MAX_PASTES; pastes += 1) {
    const pasted = await ask(io, PASTE_PROMPT, true);
    if (pasted === null) {
      err(stoppedLine(bankId));
      return null;
    }
    const code = readPaste(pasted, redirectUrl, state);
    if (code.ok) return code.value;
    err(pasteLine(code.error));
    if (code.error === "not-approved") return null;
  }
  return null;
}
