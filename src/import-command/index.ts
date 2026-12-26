// Public API of the import command (SPEC.md § Public API).
import type { ImportCommandIo } from "./types.js";

export type { ImportCommandIo } from "./types.js";

/** Runs one import over every configured bank; resolves with the exit code. Never rejects. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub; the implementation uses `io`
export function runImportCommand(io: ImportCommandIo): Promise<0 | 1 | 2> {
  throw new Error("not implemented");
}
