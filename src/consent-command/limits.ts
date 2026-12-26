// Technical constants of the consent command (SPEC.md § Config options). Sizes, counts and a timeout of the
// program itself: not rates, limits or tax values, so they are not read from data/.

/** How often the pasted address is asked for in one `give`. */
export const MAX_PASTES = 3;

/** How often a change of the stored document is tried when another process saves at the same time. */
export const MAX_CHANGE_TRIES = 3;

/** Longest address of the bank that is printed, in characters. */
export const MAX_BANK_ADDRESS_LENGTH = 4_096;

/** Longest pasted address, in characters. */
export const MAX_PASTE_LENGTH = 8_192;

/** Random bytes of `state` and of a consent id. */
export const STATE_BYTES = 32;
export const CONSENT_ID_BYTES = 16;

/** SQLite busy timeout of the store, in milliseconds; the same as the push command. */
export const STORE_BUSY_TIMEOUT_MS = 1_000;

/** Largest scenario document of the store; this command never reads or writes scenarios. */
export const MAX_SCENARIO_BYTES = 262_144;

/** Length of the store's data key in bytes (src/store/SPEC.md § Encryption). */
export const STORE_KEY_BYTES = 32;

/** How long the terminal's input must be quiet before a prompt and before the end of a question, in milliseconds. */
export const QUIET_INPUT_MS = 100;

/** Longest hidden line that is an answer, in characters. */
export const MAX_HIDDEN_LINE_LENGTH = 16_384;
