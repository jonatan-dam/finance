// The options of the reader (SPEC.md § Facts and options of the reader). Every text of a RangeError is fixed:
// it never holds an option.

import type { Sb1ReaderOptions } from "./types.js";

/** 1 to 256 characters from space to `~`. */
const ACCEPT_PATTERN = /^[ -~]{1,256}$/;
/** One `/` at the start and not two; no `#`, `\` or white space anywhere. */
const REQUEST_PATTERN = /^\/(?!\/)[^#\\\s]*$/;
/** `.` or `..`, also when a dot is percent-encoded: `URL` reads both forms the same way. */
const DOT_SEGMENT_PATTERN = /^(?:\.|%2e){1,2}$/i;
const BRACE_PATTERN = /[{}]/;
const PLACEHOLDERS = ["{account}", "{from}", "{to}"] as const;

/** An https origin, written as `URL` writes it: no user name, password, path, query or fragment. */
function isOrigin(text: string): boolean {
  // Not `new URL`, whose error holds the address.
  const url = URL.parse(text);
  return url !== null && url.protocol === "https:" && url.origin === text;
}

/** The query of a request ("" without a `?`), or null when the request is not usable. */
function queryOf(text: string, isQueryNeeded: boolean): string | null {
  if (!REQUEST_PATTERN.test(text)) return null;
  const [path = "", query, ...more] = text.split("?");
  if (more.length > 0 || (query === undefined && isQueryNeeded)) return null;
  if (BRACE_PATTERN.test(path)) return null;
  if (path.split("/").some((segment) => DOT_SEGMENT_PATTERN.test(segment))) return null;
  return query ?? "";
}

function isAccountsRequest(text: string): boolean {
  const query = queryOf(text, false);
  return query !== null && !BRACE_PATTERN.test(query);
}

function isTransactionsRequest(text: string): boolean {
  const query = queryOf(text, true);
  if (query === null) return false;
  let rest = query;
  for (const placeholder of PLACEHOLDERS) {
    const parts = rest.split(placeholder);
    if (parts.length !== 2) return false;
    // Joined with a space, which a request cannot hold, so that the parts never form a new placeholder.
    rest = parts.join(" ");
  }
  // No value of `rowLimit` is known to work, so none is ever sent (SPEC.md § Cut lists, Requests).
  return !BRACE_PATTERN.test(rest) && !new URLSearchParams(query).has("rowLimit");
}

function isIntegerFrom(least: number, n: number): boolean {
  return Number.isSafeInteger(n) && n >= least;
}

/** A checked copy of the options, so that a later change by the caller has no effect. Throws `RangeError`. */
export function checkedReaderOptions(options: Sb1ReaderOptions): Sb1ReaderOptions {
  const copy = { ...options };
  if (!isOrigin(copy.baseUrl)) {
    throw new RangeError("baseUrl in the reader options is not an https origin");
  }
  if (!ACCEPT_PATTERN.test(copy.accept)) {
    throw new RangeError("accept in the reader options is not a usable header value");
  }
  if (!isAccountsRequest(copy.accountsRequest)) {
    throw new RangeError("accountsRequest in the reader options is not usable");
  }
  if (!isTransactionsRequest(copy.transactionsRequest)) {
    throw new RangeError("transactionsRequest in the reader options is not usable");
  }
  if (!isIntegerFrom(1, copy.requestTimeoutMs)) {
    throw new RangeError("a number in the reader options is not an integer of 1 or more");
  }
  if (!isIntegerFrom(0, copy.maxRetries) || !isIntegerFrom(0, copy.retryBackoffMs)) {
    throw new RangeError("a number in the reader options is not an integer of 0 or more");
  }
  return copy;
}
