// Public API of src/push-command (SPEC.md § Public API › Push command, T061). Stub of the tests phase:
// the implement phase replaces the body.
import type { PushCommandIo } from "./types.js";

export type { PushCommandIo } from "./types.js";

/** Pushes or previews the records of the file; resolves with the exit code. Never rejects. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- interface stub
export function runPushCommand(io: PushCommandIo): Promise<0 | 1 | 2> {
  throw new Error("not implemented");
}
