// Public API of the check command (SPEC.md § Public API).
import type { CheckCommandIo } from "./types.js";

export type { CheckCommandIo } from "./types.js";

/** Checks the stored balances of every configured account; resolves with the exit code. Never rejects. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub; the implementation uses `io`
export function runCheckCommand(io: CheckCommandIo): Promise<0 | 1 | 2> {
  throw new Error("not implemented");
}
