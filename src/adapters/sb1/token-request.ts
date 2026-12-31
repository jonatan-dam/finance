// The one POST to the token address (SPEC.md § Login and tokens and § Errors and retries). It is sent once
// and never again: a code can be used once, and a refresh may have replaced the token. Results and log
// entries never hold a body, token, code, id or secret.

import { get, parseJson } from "./json.js";
import type {
  HttpClient,
  HttpRequest,
  HttpResponse,
  OAuthErrorCode,
  Sb1Client,
  Sb1LogEntry,
  Sb1LoginError,
  Sb1LoginOptions,
  Sb1Result,
} from "./types.js";

export type TokenRequestContext = {
  readonly http: HttpClient;
  readonly client: Sb1Client;
  readonly log: ((entry: Sb1LogEntry) => void) | undefined;
  readonly options: Pick<
    Sb1LoginOptions,
    "tokenUrl" | "clientAuthentication" | "grantRefusedCodes" | "requestTimeoutMs"
  >;
};

export type TokenRequest = {
  readonly op: "exchange-code" | "refresh-tokens";
  /** The form fields of the grant, in order, without the client id and secret. */
  readonly fields: readonly (readonly [name: string, value: string])[];
  /** What a refused grant means for this request. */
  readonly refused: "code-refused" | "consent-expired";
};

/** The only attempt. */
const ATTEMPT = 1;

const DIGITS_PATTERN = /^\d+$/;

/** HTTP status classes (RFC 9110 § 15): unit boundaries, not limits. */
export const STATUS_CLASS = 100;
export const SUCCESS_CLASS = 2;
const CLIENT_ERROR_CLASS = 4;
export const SERVER_ERROR_CLASS = 5;
/** RFC 6585: Too Many Requests. */
export const TOO_MANY_REQUESTS = 429;

/** RFC 6749 § 5.2. An error takes its code from this list, never from the answer. */
const OAUTH_ERROR_CODES: readonly OAuthErrorCode[] = [
  "invalid_request",
  "invalid_client",
  "invalid_grant",
  "unauthorized_client",
  "unsupported_grant_type",
  "invalid_scope",
];

/** One value in the form encoding of `URLSearchParams`. */
function formEncode(value: string): string {
  return new URLSearchParams([["", value]]).toString().slice(1);
}

function buildRequest(ctx: TokenRequestContext, req: TokenRequest): HttpRequest {
  const { client, options } = ctx;
  const id = client.clientId();
  const secret = client.clientSecret();
  const form = new URLSearchParams();
  for (const [name, value] of req.fields) form.append(name, value);
  const headers: Record<string, string> = {
    "content-type": "application/x-www-form-urlencoded",
    accept: "application/json",
  };
  if (options.clientAuthentication === "basic") {
    const pair = `${formEncode(id)}:${formEncode(secret)}`;
    headers["authorization"] = `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
  } else {
    form.append("client_id", id);
    form.append("client_secret", secret);
  }
  return {
    method: "POST",
    url: options.tokenUrl,
    headers,
    body: form.toString(),
    timeoutMs: options.requestTimeoutMs,
  };
}

/** The `retry-after` header as a non-negative integer of seconds, else null. */
export function retryAfter(headers: HttpResponse["headers"]): number | null {
  const value = get(headers, "retry-after");
  if (typeof value !== "string" || !DIGITS_PATTERN.test(value)) return null;
  const seconds = Number(value);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

/** Maps an answer that is not 2xx, in the order of § Errors and retries. */
function mapFailure(
  response: HttpResponse,
  grantRefusedCodes: readonly string[],
  refused: TokenRequest["refused"],
): Sb1LoginError {
  const { status, headers, body } = response;
  if (status === TOO_MANY_REQUESTS) {
    return { kind: "rate-limited", retryAfterSeconds: retryAfter(headers) };
  }
  const statusClass = Math.floor(status / STATUS_CLASS);
  const parsed = parseJson(body);
  const error = parsed.ok ? get(parsed.value, "error") : undefined;
  if (
    statusClass === CLIENT_ERROR_CLASS &&
    typeof error === "string" &&
    grantRefusedCodes.includes(error)
  ) {
    return { kind: refused };
  }
  if (statusClass === SERVER_ERROR_CLASS) {
    return { kind: "server-error", status, attempts: ATTEMPT };
  }
  const code = OAUTH_ERROR_CODES.find((known) => known === error) ?? null;
  return { kind: "client-error", status, code };
}

/** Sends the request once, logs one entry, and gives the body of a 2xx answer or the error. */
export async function requestTokens(
  ctx: TokenRequestContext,
  req: TokenRequest,
): Promise<Sb1Result<string, Sb1LoginError>> {
  const result = await ctx.http(buildRequest(ctx, req));
  const status = result.ok ? result.response.status : null;
  ctx.log?.({ op: req.op, method: "POST", status, attempt: ATTEMPT });
  if (!result.ok) {
    return { ok: false, error: { kind: "network", cause: result.failure, attempts: ATTEMPT } };
  }
  const { response } = result;
  if (Math.floor(response.status / STATUS_CLASS) === SUCCESS_CLASS) {
    return { ok: true, value: response.body };
  }
  return {
    ok: false,
    error: mapFailure(response, ctx.options.grantRefusedCodes, req.refused),
  };
}
