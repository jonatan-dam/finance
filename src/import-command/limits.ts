// Technical constants of the import command (SPEC.md § Config options). Sizes and a timeout of the program itself: not
// rates, limits or tax values, so they are not read from data/. The same values as the consent command.

/** SQLite busy timeout of the store, in milliseconds. */
export const STORE_BUSY_TIMEOUT_MS = 1_000;

/** Largest scenario document of the store; this command never reads or writes scenarios. */
export const MAX_SCENARIO_BYTES = 262_144;

/** Length of the store's data key in bytes (src/store/SPEC.md § Encryption). */
export const STORE_KEY_BYTES = 32;
