// Command-line arguments of the push command (SPEC.md § Arguments). A refusal never repeats an
// argument, because it could be a pasted secret.
import { type BaselineSource, createBaselineSource } from "../store/index.js";
import { MAX_RECORDS_FILE_BYTES } from "./limits.js";

export const USAGE_MESSAGE = "usage: [--preview] [--records <absolute path>]";
export const PATH_MESSAGE = "the records file path must be absolute, without ..";

export type CommandArguments = {
  readonly mode: "push" | "preview";
  /** Reads the records file; touches no disk until called. Null: the stored records are the source. */
  readonly records: BaselineSource | null;
};

export type ArgumentsResult =
  | { readonly ok: true; readonly value: CommandArguments }
  | { readonly ok: false; readonly message: string };

/** Parses `args`; the records path is checked with store's own path rule (absolute, no `..`). */
export function parseArguments(args: readonly string[]): ArgumentsResult {
  const usage: ArgumentsResult = { ok: false, message: USAGE_MESSAGE };
  let preview = false;
  let path: string | null = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--preview") {
      if (preview) return usage;
      preview = true;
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
  if (path === null) return { ok: true, value: { mode, records: null } };
  let records: BaselineSource;
  try {
    records = createBaselineSource({ path, maxBytes: MAX_RECORDS_FILE_BYTES });
  } catch {
    return { ok: false, message: PATH_MESSAGE };
  }
  return { ok: true, value: { mode, records } };
}
