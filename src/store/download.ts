// Network half of fetchWithholdingTables (SPEC.md § Withholding tables › Rules › Fetch, steps 3–6):
// one timeout for the whole fetch, manual same-host https redirects, and a body read capped at
// zipBytes. The network is reached only through the injected `options.fetch`. Errors carry no body,
// header value (other than the compared content-length) or library message.
import type { FetchTablesOptions, PinnedTablesSource, TablesError } from "./types.js";

/** The one request header: a fixed generic value naming no person, host or instance (SPEC). */
const USER_AGENT = "withholding-tables-fetch/1";

/** Redirect statuses that are followed (SPEC); every other non-200 status is `http-status`. */
const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
const HTTP_OK = 200;

/** A content-length value: decimal digits only. */
const DECIMAL_DIGITS = /^[0-9]+$/;

export type DownloadResult =
  | { readonly ok: true; readonly bytes: Buffer }
  | { readonly ok: false; readonly error: TablesError };

const TIMED_OUT = Symbol("timed-out");

/** Starts cancelling a body without awaiting it (a stalled pull must not hang the call). */
function cancelQuietly(cancel: () => Promise<void>): void {
  try {
    cancel().catch(() => undefined);
  } catch {
    // already locked or closed: nothing to cancel
  }
}

/** Downloads `source.url` (following allowed redirects) and returns exactly `zipBytes` bytes. */
export async function download(
  source: PinnedTablesSource,
  options: FetchTablesOptions,
): Promise<DownloadResult> {
  const { year } = source;
  const fail = (error: TablesError): DownloadResult => ({ ok: false, error });
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // setTimeout (not AbortSignal.timeout), so fake timers drive it in tests.
  const timedOut = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(TIMED_OUT);
    }, options.timeoutMs);
  });
  // Every network await is raced against the timer, because a fetch may ignore the signal.
  const race = <T>(p: Promise<T>): Promise<T | typeof TIMED_OUT> => Promise.race([p, timedOut]);
  const rejected = (): DownloadResult =>
    fail(controller.signal.aborted ? { kind: "timeout", year } : { kind: "network", year });

  try {
    const sourceHost = new URL(source.url).host;
    let url = source.url;
    let followed = 0;
    let response: Response;
    for (;;) {
      let reply: Response | typeof TIMED_OUT;
      try {
        reply = await race(
          options.fetch(url, {
            method: "GET",
            redirect: "manual",
            signal: controller.signal,
            headers: { "user-agent": USER_AGENT },
          }),
        );
      } catch {
        return rejected();
      }
      if (reply === TIMED_OUT) return fail({ kind: "timeout", year });
      response = reply;
      if (!REDIRECT_STATUSES.has(response.status)) break;

      // A redirect: its body is never read, only released.
      const body = response.body;
      if (body !== null) cancelQuietly(() => body.cancel());
      const location = response.headers.get("location");
      if (location === null) return fail({ kind: "redirect-refused", year, reason: "no-location" });
      let next: URL;
      try {
        next = new URL(location, url);
      } catch {
        return fail({ kind: "redirect-refused", year, reason: "no-location" });
      }
      if (next.protocol !== "https:")
        return fail({ kind: "redirect-refused", year, reason: "scheme" });
      if (next.host !== sourceHost) return fail({ kind: "redirect-refused", year, reason: "host" });
      if (followed >= options.maxRedirects)
        return fail({ kind: "redirect-refused", year, reason: "too-many" });
      followed += 1;
      url = next.href;
    }

    if (response.status !== HTTP_OK) {
      const body = response.body;
      if (body !== null) cancelQuietly(() => body.cancel());
      return fail({ kind: "http-status", year, status: response.status });
    }

    const sizeMismatch = (actual: number): DownloadResult =>
      fail({ kind: "size-mismatch", year, part: "zip", expected: source.zipBytes, actual });

    const declared = response.headers.get("content-length")?.trim();
    if (declared !== undefined && DECIMAL_DIGITS.test(declared)) {
      const length = Number(declared);
      if (length > source.zipBytes) {
        const body = response.body;
        if (body !== null) cancelQuietly(() => body.cancel());
        return sizeMismatch(length);
      }
    }

    const body = response.body;
    if (body === null) return sizeMismatch(0);
    const reader: ReadableStreamDefaultReader<Uint8Array> = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      let step: Awaited<ReturnType<typeof reader.read>> | typeof TIMED_OUT;
      try {
        step = await race(reader.read());
      } catch {
        return rejected();
      }
      if (step === TIMED_OUT) {
        cancelQuietly(() => reader.cancel());
        return fail({ kind: "timeout", year });
      }
      if (step.done) break;
      total += step.value.length;
      if (total > source.zipBytes) {
        cancelQuietly(() => reader.cancel());
        return sizeMismatch(total);
      }
      chunks.push(step.value);
    }
    if (total !== source.zipBytes) return sizeMismatch(total);
    return { ok: true, bytes: Buffer.concat(chunks, total) };
  } finally {
    clearTimeout(timer);
  }
}
