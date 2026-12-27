// Command-line arguments of the push command (SPEC.md § Arguments). A refusal never repeats an
// argument, because it could be a pasted secret.
import { type BaselineSource, createBaselineSource } from "../store/index.js";
import { MAX_RECORDS_FILE_BYTES } from "./limits.js";

export const USAGE_MESSAGE = "usage: [--preview] [--records <absolute path>] [--show-amounts]";
export const PATH_MESSAGE = "the records file path must be absolute, without ..";
export const TERMINAL_MESSAGE = "--show-amounts needs a terminal as standard output";

export type CommandArguments = {
  readonly mode: "push" | "preview";
  /** Reads the records file; touches no disk until called. Null: the stored records are the source. */
  readonly records: BaselineSource | null;
  /** Adds the day and the difference to the lines about the balances. */
  readonly showAmounts: boolean;
};

export type ArgumentsResult =
  | { readonly ok: true; readonly value: CommandArguments }
  | { readonly ok: false; readonly message: string };

/**
 * Parses `args`; the records path is checked with store's own path rule (absolute, no `..`). Last of
 * all, `--show-amounts` is refused when stdout is not a terminal.
 */
export function parseArguments(
  args: readonly string[],
  stdoutIsTerminal: boolean,
): ArgumentsResult {
  const usage: ArgumentsResult = { ok: false, message: USAGE_MESSAGE };
  let preview = false;
  let showAmounts = false;
  let path: string | null = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--preview") {
      if (preview) return usage;
      preview = true;
    } else if (arg === "--show-amounts") {
      if (showAmounts) return usage;
      showAmounts = true;
    } else if (arg === "--records") {
      const next = args[i + 1];
      if (path !== null || typeof next !== "string") return usage;
      path = next;
      i += 1;
    } else {
      return usage;
    }
  }
  const mode = preview ? "preview" : "push";
  let records: BaselineSource | null = null;
  if (path !== null) {
    try {
      records = createBaselineSource({ path, maxBytes: MAX_RECORDS_FILE_BYTES });
    } catch {
      return { ok: false, message: PATH_MESSAGE };
    }
  }
  if (showAmounts && !stdoutIsTerminal) return { ok: false, message: TERMINAL_MESSAGE };
  return { ok: true, value: { mode, records, showAmounts } };
}
