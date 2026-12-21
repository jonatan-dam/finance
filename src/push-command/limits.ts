// Technical constants of the push command (SPEC.md § Records file, § Config options). Sizes and a
// timeout of the program itself: not rates, limits or tax values, so they are not read from data/.

/** Largest records file in bytes (SPEC § Records file). */
export const MAX_RECORDS_FILE_BYTES = 16_777_216;

/** SQLite busy timeout of the store, in milliseconds; the same as planner-web (plan, T061). */
export const STORE_BUSY_TIMEOUT_MS = 1_000;

/** Largest scenario document of the store; the command never reads or writes scenarios (plan, T061). */
export const MAX_SCENARIO_BYTES = 262_144;

/** Length of the store's data key in bytes (src/store/SPEC.md § Encryption). */
export const STORE_KEY_BYTES = 32;
