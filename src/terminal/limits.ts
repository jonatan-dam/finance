// Technical constants of the questions in a terminal (SPEC.md § Config options). They are sizes of the program itself
// and not rates or limits from outside, so they are not read from data/.

/** How long the terminal's input must be quiet before a prompt and before the end of a question, in milliseconds. */
export const QUIET_INPUT_MS = 100;

/** Longest hidden line that is an answer, in characters. */
export const MAX_HIDDEN_LINE_LENGTH = 16_384;
