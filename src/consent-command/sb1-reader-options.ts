// The options of the reader on the SB1 route from facts and config (SPEC.md § Options of the reader, T178). An error
// holds the id of the fact and never a part of its value. The adapter does not export its check of the options, so the
// forms of src/adapters/sb1/SPEC.md § Facts and options of the reader are here too; a property test compares the two.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1ReaderOptions } from "../adapters/sb1/index.js";
import type { Sb1Config } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import { type FactError, readFact } from "./fact-options.js";

const factId = (key: string): string => `sb1.personal_client.api.${key}`;

/** An https origin, as `URL` writes it. */
function parseOrigin(text: string): string | undefined {
  const url = URL.parse(text);
  return url?.protocol === "https:" && url.origin === text ? text : undefined;
}

/** 1 to 256 characters from space to `~`. */
const parseAccept = (text: string): string | undefined =>
  /^[ -~]{1,256}$/.test(text) ? text : undefined;

const BRACE = /[{}]/;
/** `.` or `..`, also when a dot is percent-encoded: `URL` reads both forms the same way. */
const DOT_SEGMENT = /^(?:\.|%2e){1,2}$/i;

/** The query of a request, null when it has none, or undefined when its form or its path is wrong. */
function queryOf(text: string): string | null | undefined {
  // One `/` at the start and not two; no `#`, `\` or white space anywhere.
  if (!/^\/(?!\/)[^#\\\s]*$/.test(text)) return undefined;
  const [path = "", query = null, ...more] = text.split("?");
  if (more.length > 0 || BRACE.test(path)) return undefined;
  return path.split("/").some((segment) => DOT_SEGMENT.test(segment)) ? undefined : query;
}

function parseAccountsRequest(text: string): string | undefined {
  const query = queryOf(text);
  return query === undefined || BRACE.test(query ?? "") ? undefined : text;
}

/** Each placeholder is there once, in the query, and `rowLimit` is not: the reader adds it. */
function parseTransactionsRequest(text: string): string | undefined {
  const query = queryOf(text);
  if (query === undefined || query === null) return undefined;
  let rest = query;
  for (const placeholder of ["{account}", "{from}", "{to}"]) {
    const parts = rest.split(placeholder);
    if (parts.length !== 2) return undefined;
    // Joined with a space, which a request cannot hold, so that the parts never form a new placeholder.
    rest = parts.join(" ");
  }
  // `URLSearchParams` also finds a name that is percent-encoded.
  return BRACE.test(rest) || new URLSearchParams(query).has("rowLimit") ? undefined : text;
}

const parseRowLimit = (text: string): number | undefined =>
  /^[1-9][0-9]{0,8}$/.test(text) ? Number(text) : undefined;

/** The options of the reader from facts and config; for every command that asks this route for data. Pure. */
export function sb1ReaderOptions(
  facts: FactIndex,
  config: Sb1Config,
): MoneyResult<Sb1ReaderOptions, FactError> {
  // In the order of the SPEC's table: the first fact that fails is the one reported.
  const baseUrl = readFact(facts, factId("base_url"), parseOrigin);
  if (!baseUrl.ok) return baseUrl;
  const accept = readFact(facts, factId("accept_header"), parseAccept);
  if (!accept.ok) return accept;
  const accountsRequest = readFact(facts, factId("accounts_request"), parseAccountsRequest);
  if (!accountsRequest.ok) return accountsRequest;
  const transactionsRequest = readFact(
    facts,
    factId("transactions_request"),
    parseTransactionsRequest,
  );
  if (!transactionsRequest.ok) return transactionsRequest;
  const rowLimit = readFact(facts, factId("row_limit"), parseRowLimit);
  if (!rowLimit.ok) return rowLimit;
  // Never an error: without a clear answer an account's key is not trusted to stay the same.
  const stable = readFact(facts, factId("account_id_stable"), (text) => text === "yes");

  return {
    ok: true,
    value: {
      baseUrl: baseUrl.value,
      accept: accept.value,
      accountsRequest: accountsRequest.value,
      transactionsRequest: transactionsRequest.value,
      rowLimit: rowLimit.value,
      accountKeyStable: stable.ok && stable.value,
      maxRetries: config.max_retries,
      retryBackoffMs: config.retry_backoff_ms,
      requestTimeoutMs: config.request_timeout_ms,
    },
  };
}
