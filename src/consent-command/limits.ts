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

/** Longest refresh token that is stored, in characters (SPEC.md § Stored document of an SB1 bank). */
export const MAX_REFRESH_TOKEN_LENGTH = 8_192;

/** How long a claim on the refresh counts: more than the longest `request_timeout_ms` that the config allows. */
export const REFRESH_CLAIM_MS = 660_000;

/** How often the change after a grant is made when it fails, and the wait between two of them, in milliseconds. */
export const MAX_GRANT_CHANGES = 5;
export const GRANT_CHANGE_WAIT_MS = 1_000;

/** Added to the lifetime of a login in the note before its exchange, so that the note is never too early. */
export const NOTE_EXTRA_DAYS = 1;
export const MS_PER_DAY = 86_400_000;

/** SQLite busy timeout of the store, in milliseconds; the same as the push command. */
export const STORE_BUSY_TIMEOUT_MS = 1_000;

/** Largest scenario document of the store; this command never reads or writes scenarios. */
export const MAX_SCENARIO_BYTES = 262_144;

/** Length of the store's data key in bytes (src/store/SPEC.md § Encryption). */
export const STORE_KEY_BYTES = 32;
