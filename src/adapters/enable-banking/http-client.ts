// The HTTP client for composition roots (SPEC.md § Signer and HTTP client): an `HttpClient` on a `fetch`
// function that the caller passes in. It never rejects, follows no redirect and logs nothing; a caught
// error is dropped unread, because it could describe the request.

import type { HttpClient } from "./types.js";

/** The largest body that `createHttpClient` reads, in bytes: 16_777_216 (a technical limit). */
export const MAX_RESPONSE_BYTES: number = 16_777_216;

/** The whole body as UTF-8 text, or null when it is above the limit; rejects when the stream fails. */
async function readBody(body: ReadableStream<Uint8Array> | null): Promise<string | null> {
  if (body === null) return "";
  const reader = body.getReader();
  const pieces: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      // Not waited for: the answer is refused whether or not the cancel works.
      reader.cancel().catch(() => undefined);
      return null;
    }
    pieces.push(value);
  }
  // Decoded once, so a character split over two pieces is safe.
  return new TextDecoder().decode(Buffer.concat(pieces, size));
}

/** An `HttpClient` on a `fetch` function, which the entry file passes in. */
export function createHttpClient(send: typeof globalThis.fetch): HttpClient {
  return async (req) => {
    // Only this flag decides `timeout`; the name of an error is never looked at.
    let timedOut = false;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, req.timeoutMs);
    // A function, because the type checker cannot see that the timer changes the flag.
    const failure = () => ({ ok: false, failure: timedOut ? "timeout" : "network" }) as const;
    try {
      const answer = await send(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        redirect: "manual",
        signal: controller.signal,
      });
      const body = await readBody(answer.body);
      if (body === null || controller.signal.aborted) return failure();
      const headers = Object.fromEntries(answer.headers);
      return { ok: true, response: { status: answer.status, headers, body } };
    } catch {
      return failure();
    } finally {
      clearTimeout(timer);
    }
  };
}
