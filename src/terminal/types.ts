// Public types of src/terminal (SPEC.md § Terminal; T149).

/** What the questions need of the process. */
export type TerminalParts = {
  /** `process.stdin`. Without `setRawMode` it is not a terminal, and every answer is null. */
  readonly input: NodeJS.ReadableStream & { readonly setRawMode?: (on: boolean) => unknown };
  /** `process.stdout`; gets the prompts and line breaks, never what is typed. */
  readonly output: Pick<NodeJS.WritableStream, "write">;
  /** Aborted at the first stop signal; ends an open question with null. */
  readonly signal: AbortSignal;
  /** Called when Ctrl+C is read as a character; the entry file aborts `signal` with it. */
  readonly interrupt: () => void;
};
