// Public API of the alert command (SPEC.md § Public API).
import type { AlertCommandIo } from "./types.js";

export type { AlertCommandIo } from "./types.js";

/** Finds the alerts that are due, sends the new ones and remembers them; resolves with the exit code. Never rejects. */
export const runAlertCommand: (io: AlertCommandIo) => Promise<0 | 1 | 2> = () => {
  throw new Error("not implemented");
};
