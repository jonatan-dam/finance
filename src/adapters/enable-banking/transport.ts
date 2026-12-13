// One HTTP exchange with the aggregator (SPEC.md § Errors, retries and rate limits): builds the
// request, retries a GET after a transport failure or a 5xx, maps the answer to a result and logs one
// entry per attempt. Results and log entries never hold a body, token, id, code, state or uid.

import { get, parseJson, str } from "./json.js";
import type { EbDeps, EbError, EbLogEntry, EbOptions, EbResult, HttpRequest } from "./types.js";

/** One call's context: the injected dependencies, the options and the call's single token. */
export type CallContext = {
  readonly deps: EbDeps;
  readonly options: EbOptions;
  readonly token: string;
};

export type Exchange = {
  readonly op: EbLogEntry["op"];
  readonly method: HttpRequest["method"];
  /** Absolute URL under `options.baseUrl`. */
  readonly url: string;
  /** Path with ids replaced, for the log only. */
  readonly pathTemplate: string;
  /** JSON text, or null. */
  readonly body: string | null;
};

const RETRY_AFTER_PATTERN = /^\d+$/;

/** HTTP status classes (RFC 9110 § 15): unit boundaries, not limits. */
const STATUS_CLASS = 100;
const SUCCESS_CLASS = 2;
const CLIENT_ERROR_CLASS = 4;
const SERVER_ERROR_CLASS = 5;
/** RFC 6585: Too Many Requests. */
const TOO_MANY_REQUESTS = 429;

function statusClass(status: number): number {
  return Math.floor(status / STATUS_CLASS);
}

/** The `retry-after` header as a non-negative integer of seconds, else null. */
function retryAfter(headers: Readonly<Record<string, string>>): number | null {
  const value = Object.hasOwn(headers, "retry-after") ? headers["retry-after"] : undefined;
  if (value === undefined || !RETRY_AFTER_PATTERN.test(value)) return null;
  const seconds = Number(value);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

/** The JSON body's `error` string, or null when there is none or the body is not JSON. */
function errorCode(body: string): string | null {
  const parsed = parseJson(body);
  if (!parsed.ok) return null;
  return str(get(parsed.value, "error")) ?? null;
}

/** Maps a non-2xx answer in the SPEC's order (steps 3–6). Statuses outside 4xx/5xx: client-error [U]. */
function mapFailure(
  options: EbOptions,
  status: number,
  headers: Readonly<Record<string, string>>,
  body: string,
  attempts: number,
): EbError {
  if (statusClass(status) === SERVER_ERROR_CLASS) return { kind: "server-error", status, attempts };
  const code = errorCode(body);
  if (statusClass(status) === CLIENT_ERROR_CLASS) {
    if (
      status === TOO_MANY_REQUESTS ||
      (code !== null && options.rateLimitedCodes.includes(code))
    ) {
      return { kind: "rate-limited", retryAfterSeconds: retryAfter(headers) };
    }
    if (code !== null && options.consentExpiredCodes.includes(code)) {
      return { kind: "consent-expired" };
    }
  }
  return { kind: "client-error", status, code };
}

function log(ctx: CallContext, ex: Exchange, status: number | null, attempt: number): void {
  const entry: EbLogEntry = {
    op: ex.op,
    method: ex.method,
    pathTemplate: ex.pathTemplate,
    status,
    attempt,
  };
  ctx.deps.log?.(entry);
}

/**
 * Sends one exchange and returns the 2xx body text. Only GET is retried, only after a transport
 * failure or a 5xx, at most `maxRetries` times, each retry after `sleep(retryBackoffMs)`.
 */
export async function send(ctx: CallContext, ex: Exchange): Promise<EbResult<string>> {
  const { deps, options } = ctx;
  const headers: Record<string, string> = { authorization: `Bearer ${ctx.token}` };
  if (ex.body !== null) headers["content-type"] = "application/json";
  const request: HttpRequest = {
    method: ex.method,
    url: ex.url,
    headers,
    body: ex.body,
    timeoutMs: options.requestTimeoutMs,
  };
  const maxAttempts = ex.method === "GET" ? options.maxRetries + 1 : 1;

  for (let attempt = 1; ; attempt += 1) {
    const result = await deps.http(request);
    let error: EbError;
    let retryable: boolean;
    if (!result.ok) {
      log(ctx, ex, null, attempt);
      error = { kind: "network", cause: result.failure, attempts: attempt };
      retryable = true;
    } else {
      const { status, headers: answerHeaders, body } = result.response;
      log(ctx, ex, status, attempt);
      if (statusClass(status) === SUCCESS_CLASS) return { ok: true, value: body };
      error = mapFailure(options, status, answerHeaders, body, attempt);
      retryable = error.kind === "server-error";
    }
    if (!retryable || attempt >= maxAttempts) return { ok: false, error };
    await deps.sleep(options.retryBackoffMs);
  }
}

/** A 2xx body as JSON, or `invalid-response` "json". */
export function asJson(body: string): EbResult<unknown> {
  const parsed = parseJson(body);
  return parsed.ok
    ? { ok: true, value: parsed.value }
    : { ok: false, error: { kind: "invalid-response", detail: "json" } };
}
