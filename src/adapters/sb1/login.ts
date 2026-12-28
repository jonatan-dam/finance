// The login (SPEC.md § Login and tokens): the address for the user's browser, and getting and refreshing
// tokens. It keeps no state between calls; tokens go in and out as values. No error holds a value from the
// options, the request or the answer.

import { createHash, timingSafeEqual } from "node:crypto";
import { endOf, invalidResponse, readTokenAnswer } from "./token-answer.js";
import { requestTokens, type TokenRequestContext } from "./token-request.js";
import type { HttpClient, Sb1Client, Sb1LogEntry, Sb1Login, Sb1LoginOptions } from "./types.js";

const MS_PER_MINUTE = 60_000;
/** The lifetimes are in days of 24 hours, whatever the time zone does. */
const MS_PER_DAY = 86_400_000;

/** Compares two secrets in constant time: equal-length digests, so the length is not revealed. */
function sameSecret(a: string, b: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();
  return timingSafeEqual(digest(a), digest(b));
}

/**
 * `https:`, no user name or password, no `?` or `#`, and written as `URL` writes it. The text itself is
 * searched, because `URL` shows an empty query for an address that ends with `?`.
 */
function isUsableAddress(text: string): boolean {
  if (/[?#]/.test(text)) return false;
  // Not `new URL`, whose error holds the address.
  const url = URL.parse(text);
  return (
    url !== null &&
    url.protocol === "https:" &&
    url.username === "" &&
    url.password === "" &&
    url.href === text
  );
}

function isUsableLifetime(n: number): boolean {
  return Number.isInteger(n) && n >= 1;
}

/** Throws `RangeError` for options that are not usable (SPEC.md § Options and facts). */
export function createSb1Login(
  deps: {
    readonly http: HttpClient;
    readonly client: Sb1Client;
    readonly now: () => Date;
    readonly log?: (entry: Sb1LogEntry) => void;
  },
  options: Sb1LoginOptions,
): Sb1Login {
  // Copied before the check and used from here on, so that a later change by the caller has no effect.
  const { authorizeUrl, tokenUrl, clientAuthentication, scope, requestTimeoutMs } = options;
  const { accessTokenMinutes, refreshTokenDays, refreshRollsForward, refreshEndField } = options;
  const bankParameter = options.bankParameter === null ? null : { ...options.bankParameter };
  const grantRefusedCodes = [...options.grantRefusedCodes];

  if (!isUsableAddress(authorizeUrl) || !isUsableAddress(tokenUrl)) {
    throw new RangeError("an address in the login options is not usable");
  }
  if (!isUsableLifetime(accessTokenMinutes) || !isUsableLifetime(refreshTokenDays)) {
    throw new RangeError("a lifetime in the login options is not an integer of 1 or more");
  }

  const { client, now } = deps;
  const ctx: TokenRequestContext = {
    http: deps.http,
    client,
    log: deps.log,
    options: { tokenUrl, clientAuthentication, grantRefusedCodes, requestTimeoutMs },
  };
  const accessEnd = (start: number, seconds: number | null) =>
    endOf(start, start + accessTokenMinutes * MS_PER_MINUTE, seconds);
  const fullRefreshPeriod = (start: number) => start + refreshTokenDays * MS_PER_DAY;

  return {
    loginUrl({ redirectUrl, state }) {
      const query = new URLSearchParams([
        ["response_type", "code"],
        ["client_id", client.clientId()],
        ["redirect_uri", redirectUrl],
        ["state", state],
      ]);
      if (scope !== null) query.append("scope", scope);
      if (bankParameter !== null) query.append(bankParameter.name, bankParameter.value);
      return `${authorizeUrl}?${query.toString()}`;
    },

    async exchangeCode({ code, state, expectedState, redirectUrl }) {
      if (expectedState === "" || !sameSecret(state, expectedState)) {
        return { ok: false, error: { kind: "state-mismatch" } };
      }
      if (code === "") return { ok: false, error: { kind: "code-refused" } };

      const start = now().getTime();
      const sent = await requestTokens(ctx, {
        op: "exchange-code",
        fields: [
          ["grant_type", "authorization_code"],
          ["code", code],
          ["redirect_uri", redirectUrl],
        ],
        refused: "code-refused",
      });
      if (!sent.ok) return sent;
      const answer = readTokenAnswer(sent.value, refreshEndField);
      if (!answer.ok) return answer;
      const { accessToken, refreshToken, accessSeconds, refreshSeconds } = answer.value;
      // Without a refresh token the access would end with the first access token.
      if (refreshToken === null) return invalidResponse("shape");
      return {
        ok: true,
        value: {
          accessToken,
          accessTokenUntil: accessEnd(start, accessSeconds),
          refreshToken,
          refreshTokenUntil: endOf(start, fullRefreshPeriod(start), refreshSeconds),
          saveFirst: true,
        },
      };
    },

    // `async`, so that the throw is a rejection.
    async refreshTokens({ refreshToken, refreshTokenUntil }) {
      const knownEnd = refreshTokenUntil.getTime();
      if (Number.isNaN(knownEnd)) {
        throw new RangeError("the end of the refresh token is not a valid date");
      }

      const start = now().getTime();
      const sent = await requestTokens(ctx, {
        op: "refresh-tokens",
        fields: [
          ["grant_type", "refresh_token"],
          ["refresh_token", refreshToken],
        ],
        refused: "consent-expired",
      });
      if (!sent.ok) return sent;
      const answer = readTokenAnswer(sent.value, refreshEndField);
      if (!answer.ok) return answer;
      const { accessToken, accessSeconds, refreshSeconds } = answer.value;
      const nextToken = answer.value.refreshToken ?? refreshToken;
      const isNew = nextToken !== refreshToken;
      // Without a checked fact that a new token has a new period, the end stays the one from the login.
      const latest = isNew && refreshRollsForward ? fullRefreshPeriod(start) : knownEnd;
      return {
        ok: true,
        value: {
          accessToken,
          accessTokenUntil: accessEnd(start, accessSeconds),
          refreshToken: nextToken,
          refreshTokenUntil: endOf(start, latest, refreshSeconds),
          saveFirst: isNew,
        },
      };
    },
  };
}
