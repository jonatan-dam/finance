// Technical constants of the backup command (SPEC.md § Order of a command). A timeout and sizes of the program itself:
// not rates, limits or tax values, so they are not read from data/.

/** SQLite busy timeout of the store, in milliseconds. */
export const STORE_BUSY_TIMEOUT_MS = 1_000;

/** Largest store that is copied, in bytes: the highest value that `writeStoreBackup` accepts. */
export const MAX_STORE_BYTES = 1_073_741_824;

/** Length in bytes of the store key and of the backup key (src/store/SPEC.md § Backup). */
export const KEY_BYTES = 32;
