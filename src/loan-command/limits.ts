// Technical constants of the loan command (SPEC.md § Config options). Sizes, counts and a timeout of the program
// itself: not rates, limits or tax values, so they are not read from data/.

/** How many answers one question for a day or an amount takes. */
export const MAX_ANSWERS = 3;

/** Longest typed amount, in characters, without the white space around it. */
export const MAX_AMOUNT_LENGTH = 64;

/** Length of the store's data key in bytes (src/store/SPEC.md § Encryption). */
export const STORE_KEY_BYTES = 32;

/** SQLite busy timeout of the store, in milliseconds; the same as the consent command. */
export const STORE_BUSY_TIMEOUT_MS = 1_000;

/** Largest scenario document of the store; this command never reads or writes scenarios. */
export const MAX_SCENARIO_BYTES = 262_144;
