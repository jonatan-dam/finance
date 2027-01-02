// Protocol limits (SPEC § Constants). They are not financial values, so they are constants here.

/** The only address listened on. */
export const BIND_ADDRESS = "127.0.0.1";
/** Largest accepted request body. */
export const MAX_BODY_BYTES = 65_536;
/** Random bytes in an access token, a session id and a CSRF token. */
export const TOKEN_BYTES = 32;
/** `node:http` `requestTimeout` and `headersTimeout`. */
export const REQUEST_TIMEOUT_MS = 10_000;
/** Name of the session cookie. */
export const COOKIE_NAME = "planner_session";
/** New scenario ids tried when `create` answers `already-exists`. */
export const SCENARIO_ID_ATTEMPTS = 3;
/** Length of the store's data key. */
export const STORE_KEY_BYTES = 32;
/** `openStore` `busyTimeoutMs`. */
export const STORE_BUSY_TIMEOUT_MS = 1_000;
/** `openStore` `maxScenarioBytes`. */
export const MAX_SCENARIO_BYTES = 262_144;
/** `createBaselineSource` `maxBytes`. */
export const MAX_BASELINE_BYTES = 1_048_576;
/** Random bytes in the id of a new fund or movement (T215). */
export const INVESTMENT_ID_BYTES = 16;
/** The first day that an investment form accepts, so that a year of two digits is never saved unseen (T215). */
export const EARLIEST_ENTRY_DAY = "1900-01-01";
