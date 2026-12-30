// The reader (SPEC.md § Fetching): lists the accounts of an access, and fetches the transactions and the
// balance of one account as texts that the caller stores. It never parses a transaction and keeps no state
// between calls. No error holds a value from the options, the request or an answer.

import type { IsoDate } from "../../core/index.js";
import { isAccountKey, readAccountList, readBalance } from "./accounts-answer.js";
import { getBody, type GetContext } from "./get-request.js";
import { parseJson } from "./json.js";
import { checkedReaderOptions } from "./reader-options.js";
import { invalidResponse, isToken } from "./token-answer.js";
import type {
  HttpClient,
  RawBalance,
  RawTransactions,
  Sb1LogEntry,
  Sb1Reader,
  Sb1ReaderOptions,
  Sb1ReadError,
  Sb1Result,
} from "./types.js";

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PLACEHOLDER_PATTERN = /\{(account|from|to)\}/g;

/** A date `YYYY-MM-DD` that the calendar has. */
function isDay(text: string): boolean {
  if (!DAY_PATTERN.test(text)) return false;
  const start = `${text}T00:00:00.000Z`;
  const ms = Date.parse(start);
  // A day such as 30 February is either refused or moved to another day.
  return !Number.isNaN(ms) && new Date(ms).toISOString() === start;
}

/** The first thing that is wrong, in the order token, window, link; null when the requests can be sent. */
function refusal(
  accessToken: string,
  from: IsoDate,
  to: IsoDate,
  accountKey: string,
): Sb1ReadError | null {
  if (!isToken(accessToken)) return { kind: "access-refused" };
  // Compared as texts: `YYYY-MM-DD` sorts by day.
  if (!isDay(from) || !isDay(to) || from > to) return { kind: "invalid-window" };
  if (!isAccountKey(accountKey)) return { kind: "invalid-link" };
  return null;
}

/** Throws `RangeError` for options that are not usable (SPEC.md § Facts and options of the reader). */
export function createSb1Reader(
  deps: {
    readonly http: HttpClient;
    readonly sleep: (ms: number) => Promise<void>;
    readonly log?: (entry: Sb1LogEntry) => void;
  },
  options: Sb1ReaderOptions,
): Sb1Reader {
  const checked = checkedReaderOptions(options);
  const { baseUrl, accountsRequest, transactionsRequest, accountKeyStable } = checked;
  const rowLimit = String(checked.rowLimit);
  const ctx: GetContext = {
    http: deps.http,
    sleep: deps.sleep,
    log: deps.log,
    options: checked,
  };
  const accountsUrl = `${baseUrl}${accountsRequest}`;

  /** One pass, with a function: a value that holds `{from}` or `$&` is put in as it is. */
  function transactionsUrl(account: string, from: IsoDate, to: IsoDate): string {
    const values = { account, from, to };
    const request = transactionsRequest.replace(
      PLACEHOLDER_PATTERN,
      (_match, name: keyof typeof values) => encodeURIComponent(values[name]),
    );
    return `${baseUrl}${request}&rowLimit=${rowLimit}`;
  }

  return {
    async listAccounts(accessToken) {
      if (!isToken(accessToken)) return { ok: false, error: { kind: "access-refused" } };
      const answer = await getBody(ctx, { op: "accounts", url: accountsUrl, accessToken });
      return answer.ok ? readAccountList(answer.value, accountKeyStable) : answer;
    },

    async fetchAccount({ accessToken, link, window }) {
      // Taken out before the first request, so that a later change by the caller has no effect.
      const { accountId, accountKey } = link;
      const { from, to } = window;
      const error = refusal(accessToken, from, to, accountKey);
      if (error !== null) {
        return { transactions: { ok: false, error }, balance: { ok: false, error } };
      }

      const fetchTransactions = async (): Promise<Sb1Result<RawTransactions, Sb1ReadError>> => {
        const url = transactionsUrl(accountKey, from, to);
        const answer = await getBody(ctx, { op: "transactions", url, accessToken });
        if (!answer.ok) return answer;
        // Only whether it is JSON; the text is stored as received, whatever else is in it.
        if (!parseJson(answer.value).ok) return invalidResponse("json");
        const page = `{"rowLimit":${rowLimit},"answer":${answer.value}}`;
        return { ok: true, value: { accountId, window: { from, to }, pages: [page] } };
      };

      const fetchBalance = async (): Promise<Sb1Result<RawBalance, Sb1ReadError>> => {
        const answer = await getBody(ctx, { op: "balance", url: accountsUrl, accessToken });
        if (!answer.ok) return answer;
        const body = readBalance(answer.value, accountKey);
        return body.ok ? { ok: true, value: { accountId, body: body.value } } : body;
      };

      const transactions = await fetchTransactions();
      if (!transactions.ok && transactions.error.kind === "access-refused") {
        return { transactions, balance: transactions };
      }
      return { transactions, balance: await fetchBalance() };
    },
  };
}
