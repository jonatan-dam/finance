// Reading a token answer and computing when a token ends (SPEC.md § Login and tokens). Pure; an error names
// only what kind of thing was wrong, never a part of the answer.

import { get, isObject, parseJson } from "./json.js";
import type { Sb1Result, Sb1TransportError } from "./types.js";

/** 1 to 8192 visible ASCII characters: no white space, no control character. */
const TOKEN_PATTERN = /^[!-~]{1,8192}$/;
const TOKEN_TYPE_PATTERN = /^bearer$/i;

const MS_PER_SECOND = 1000;

export type TokenAnswer = {
  readonly accessToken: string;
  /** Null when the answer has none. */
  readonly refreshToken: string | null;
  /** Seconds until the access token ends, or null when the answer does not tell. */
  readonly accessSeconds: number | null;
  /** Seconds until the refresh token ends, or null when the answer does not tell. */
  readonly refreshSeconds: number | null;
};

export type InvalidResponse = Extract<Sb1TransportError, { readonly kind: "invalid-response" }>;

export function invalidResponse(detail: InvalidResponse["detail"]): {
  readonly ok: false;
  readonly error: InvalidResponse;
} {
  return { ok: false, error: { kind: "invalid-response", detail } };
}

export function isToken(x: unknown): x is string {
  return typeof x === "string" && TOKEN_PATTERN.test(x);
}

/** An integer ≥ 0, else null: a strange number never refuses an answer, which could lose a new token. */
function secondsOrNull(x: unknown): number | null {
  return typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : null;
}

/** Reads the body of a 2xx answer. `refreshEndField` names the field with the end of the refresh token. */
export function readTokenAnswer(
  body: string,
  refreshEndField: string | null,
): Sb1Result<TokenAnswer, InvalidResponse> {
  const parsed = parseJson(body);
  if (!parsed.ok) return invalidResponse("json");
  const answer = parsed.value;
  if (!isObject(answer)) return invalidResponse("shape");

  const accessToken = get(answer, "access_token");
  if (!isToken(accessToken)) return invalidResponse("shape");

  const tokenType = get(answer, "token_type") ?? null;
  if (
    tokenType !== null &&
    !(typeof tokenType === "string" && TOKEN_TYPE_PATTERN.test(tokenType))
  ) {
    return invalidResponse("shape");
  }

  const sentToken = get(answer, "refresh_token") ?? "";
  if (sentToken !== "" && !isToken(sentToken)) return invalidResponse("shape");

  return {
    ok: true,
    value: {
      accessToken,
      refreshToken: sentToken === "" ? null : sentToken,
      accessSeconds: secondsOrNull(get(answer, "expires_in")),
      refreshSeconds: refreshEndField === null ? null : secondsOrNull(get(answer, refreshEndField)),
    },
  };
}

/**
 * The earlier of `latest` and `start` + `seconds`; `start` and `latest` in milliseconds since the epoch.
 * Compared as numbers, so that a very large number of seconds never becomes an invalid `Date`.
 */
export function endOf(start: number, latest: number, seconds: number | null): Date {
  return new Date(seconds === null ? latest : Math.min(latest, start + seconds * MS_PER_SECOND));
}
