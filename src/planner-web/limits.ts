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
