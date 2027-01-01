// One GET with its retries (SPEC.md § Requests and answers, Errors of a `GET`). Errors and log entries never
// hold a token, an address, a key or text of an answer; the body of a failed answer is not read.

import {
  retryAfter,
  SERVER_ERROR_CLASS,
  STATUS_CLASS,
  SUCCESS_CLASS,
  TOO_MANY_REQUESTS,
} from "./token-request.js";
import type {
  HttpClient,
  HttpRequest,
  HttpResponse,
  Sb1LogEntry,
  Sb1ReaderOptions,
  Sb1ReadError,
  Sb1Result,
} from "./types.js";

export type GetContext = {
  readonly http: HttpClient;
  readonly sleep: (ms: number) => Promise<void>;
  readonly log: ((entry: Sb1LogEntry) => void) | undefined;
  readonly options: Pick<
    Sb1ReaderOptions,
    "accept" | "maxRetries" | "retryBackoffMs" | "requestTimeoutMs"
  >;
};

export type GetRequest = {
  readonly op: "accounts" | "transactions" | "balance";
  readonly url: string;
  readonly accessToken: string;
};

/** RFC 9110: Unauthorized. */
const UNAUTHORIZED = 401;

/** Maps an answer that is not 2xx, in the order of the SPEC. */
function mapFailure({ status, headers }: HttpResponse, attempts: number): Sb1ReadError {
  if (status === TOO_MANY_REQUESTS) {
    return { kind: "rate-limited", retryAfterSeconds: retryAfter(headers) };
  }
  if (status === UNAUTHORIZED) return { kind: "access-refused" };
  if (Math.floor(status / STATUS_CLASS) === SERVER_ERROR_CLASS) {
    return { kind: "server-error", status, attempts };
  }
  return { kind: "client-error", status, code: null };
}

export type GetOutcome = {
  readonly result: Sb1Result<string, Sb1ReadError>;
  /** The number of requests, every try included. */
  readonly sent: number;
};

/**
 * Gives the body of a 2xx answer or the error. Only a transport failure and a 5xx are tried again, at most
 * `maxRetries` times, each time after `sleep(retryBackoffMs)`.
 */
export async function getBody(
  ctx: GetContext,
  { op, url, accessToken }: GetRequest,
): Promise<GetOutcome> {
  const { accept, maxRetries, retryBackoffMs, requestTimeoutMs } = ctx.options;
  const request: HttpRequest = {
    method: "GET",
    url,
    headers: { accept, authorization: `Bearer ${accessToken}` },
    body: null,
    timeoutMs: requestTimeoutMs,
  };

  for (let attempt = 1; ; attempt += 1) {
    const result = await ctx.http(request);
    const status = result.ok ? result.response.status : null;
    ctx.log?.({ op, method: "GET", status, attempt });
    if (result.ok && Math.floor(result.response.status / STATUS_CLASS) === SUCCESS_CLASS) {
      return { result: { ok: true, value: result.response.body }, sent: attempt };
    }
    const error: Sb1ReadError = result.ok
      ? mapFailure(result.response, attempt)
      : { kind: "network", cause: result.failure, attempts: attempt };
    const isRetryable = error.kind === "network" || error.kind === "server-error";
    if (!isRetryable || attempt > maxRetries) {
      return { result: { ok: false, error }, sent: attempt };
    }
    await ctx.sleep(retryBackoffMs);
  }
}
