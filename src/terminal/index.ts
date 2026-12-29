// Public API of src/terminal (SPEC.md § Terminal, T149).
import type { TerminalParts } from "./types.js";

export type { TerminalParts } from "./types.js";

/** Makes the function behind `ask`. That function never rejects and is called for one question at a time. */
export const createAsk: (
  parts: TerminalParts,
) => (prompt: string, options: { readonly hidden: boolean }) => Promise<string | null> = () => {
  throw new Error("not implemented");
};
