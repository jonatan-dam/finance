// Technical constants of the tables command (SPEC.md § Order of a command). Limits of the program itself: not rates, limits
// or tax values, so they are not read from data/.

/** Longest time for the whole download, redirects and body included, in milliseconds. */
export const FETCH_TIMEOUT_MS = 120_000;

/** Redirects followed at most. src/store follows them only over `https:` and on the same host. */
export const MAX_REDIRECTS = 3;
