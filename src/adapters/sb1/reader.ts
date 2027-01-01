// The reader (SPEC.md § Fetching and § Cut lists): lists the accounts of an access, and fetches the transactions and
// the balance of one account as texts that the caller stores. Of the transactions it reads only how many there are
// and their days, to see whether the list was cut. It keeps no state between calls. No error holds a value from the
// options, the request or an answer.

import type { IsoDate } from "../../core/index.js";
import { hasErrors, isAccountKey, readAccountList, readBalance } from "./accounts-answer.js";
import { isWhole, itemsToJudge } from "./cut-list.js";
import { daysFrom, isDay } from "./day.js";
import { getBody, type GetContext } from "./get-request.js";
import { parseJson, parseJsonNumbers } from "./json.js";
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

const PLACEHOLDER_PATTERN = /\{(account|from|to)\}/g;
/** How many days before the window the longer period starts. A rule of the SPEC (§ Cut lists, Requests), not a fact. */
const LONGER_PERIOD_DAYS = 366;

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

/**
 * The text to store (SPEC.md § What is stored for a cut list), with the body as it was received. Nothing has to be
 * escaped: `isDay` has checked the days, and the body has been read as JSON.
 */
function pageOf(
  body: string,
  { from, to }: RawTransactions["window"],
  longer: number | null,
  others: number | null,
): string {
  const numbers = `"longer":${String(longer)},"others":${String(others)}`;
  return `{${numbers},"lists":[{"as":"first","from":"${from}","to":"${to}","answer":${body}}]}`;
}

/** `othersMost` of a call, null when absent. Throws `RangeError`, whose text does not hold the value. */
function checkedOthersMost(othersMost: number | null | undefined): number | null {
  const others = othersMost ?? null;
  if (others !== null && !(Number.isSafeInteger(others) && others >= 0)) {
    throw new RangeError("othersMost is not an integer of 0 or more");
  }
  return others;
}

/** An answer with a list: the text as received, and what it holds. */
type ListAnswer = { readonly body: string; readonly answer: unknown };
type ListFetch = {
  readonly list: Sb1Result<ListAnswer, Sb1ReadError>;
  readonly sent: number;
};

/** Refuses only what is not JSON; the text is stored as received, whatever else is in it. */
function readList(body: string): Sb1Result<ListAnswer, Sb1ReadError> {
  const plain = parseJson(body);
  if (!plain.ok) return invalidResponse("json");
  // The day of an item is read from the text of its number. An answer that is nested too deeply for that is judged
  // by its errors and its number of items only: none of its items then has a day.
  const withNumbers = parseJsonNumbers(body);
  return { ok: true, value: { body, answer: withNumbers.ok ? withNumbers.value : plain.value } };
}

/** What the request for the longer period gave. Nothing of its answer but the number of items is kept. */
type Longer = {
  readonly count: number | null;
  readonly sent: number;
  readonly stoppedBy: Sb1ReadError | null;
};
const NO_LONGER: Longer = { count: null, sent: 0, stoppedBy: null };

function longerOf({ list, sent }: ListFetch): Longer {
  if (!list.ok) {
    // The bank may refuse so long a period, so a `client-error` is no reason to stop.
    const stoppedBy = list.error.kind === "client-error" ? null : list.error;
    return { count: null, sent, stoppedBy };
  }
  const { answer } = list.value;
  // The errors come first: such an answer is not judged, whatever else is in it.
  if (hasErrors(answer)) return { count: null, sent, stoppedBy: null };
  const items = itemsToJudge(answer);
  return items === null
    ? { count: null, sent, stoppedBy: invalidResponse("shape").error }
    : { count: items.length, sent, stoppedBy: null };
}

/** Whether the bank would take no further request now: the token was refused, or the quota is used up. */
function stopsRequests(balance: Sb1Result<RawBalance, Sb1ReadError>): boolean {
  if (balance.ok) return false;
  return balance.error.kind === "access-refused" || balance.error.kind === "rate-limited";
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
  const ctx: GetContext = {
    http: deps.http,
    sleep: deps.sleep,
    log: deps.log,
    options: checked,
  };
  /** For the longer period, which takes the place of a retry and has none itself. */
  const onceCtx: GetContext = { ...ctx, options: { ...checked, maxRetries: 0 } };
  /** The most requests for transactions that one call sends, the longer period included. */
  const mostRequests = Math.max(checked.maxRetries + 1, 2);
  const accountsUrl = `${baseUrl}${accountsRequest}`;

  /** One pass, with a function: a value that holds `{from}` or `$&` is put in as it is. */
  function transactionsUrl(account: string, from: IsoDate, to: IsoDate): string {
    const values = { account, from, to };
    const request = transactionsRequest.replace(
      PLACEHOLDER_PATTERN,
      (_match, name: keyof typeof values) => encodeURIComponent(values[name]),
    );
    return `${baseUrl}${request}`;
  }

  return {
    async listAccounts(accessToken) {
      if (!isToken(accessToken)) return { ok: false, error: { kind: "access-refused" } };
      const { result } = await getBody(ctx, { op: "accounts", url: accountsUrl, accessToken });
      return result.ok ? readAccountList(result.value, accountKeyStable) : result;
    },

    async fetchAccount({ accessToken, link, window, othersMost }) {
      // Taken out before the first request, so that a later change by the caller has no effect.
      const { accountId, accountKey } = link;
      const { from, to } = window;
      const others = checkedOthersMost(othersMost);
      const error = refusal(accessToken, from, to, accountKey);
      if (error !== null) {
        const requests = { sent: 0, most: null, stoppedBy: null };
        return { transactions: { ok: false, error }, balance: { ok: false, error }, requests };
      }

      const fetchList = async (context: GetContext, start: IsoDate): Promise<ListFetch> => {
        const url = transactionsUrl(accountKey, start, to);
        const { result, sent } = await getBody(context, { op: "transactions", url, accessToken });
        return { list: result.ok ? readList(result.value) : result, sent };
      };

      const fetchBalance = async (): Promise<Sb1Result<RawBalance, Sb1ReadError>> => {
        const request = { op: "balance", url: accountsUrl, accessToken } as const;
        const { result } = await getBody(ctx, request);
        if (!result.ok) return result;
        const body = readBalance(result.value, accountKey);
        return body.ok ? { ok: true, value: { accountId, body: body.value } } : body;
      };

      const { list: first, sent } = await fetchList(ctx, from);
      if (!first.ok) {
        const isRefused = first.error.kind === "access-refused";
        const balance = isRefused ? first : await fetchBalance();
        return { transactions: first, balance, requests: { sent, most: null, stoppedBy: null } };
      }
      const { body, answer } = first.value;
      const items = itemsToJudge(answer);
      // Before the longer period, so that a fault in that one cannot cost the balance.
      const balance = await fetchBalance();

      const start = daysFrom(from, -LONGER_PERIOD_DAYS);
      const isLongerNeeded = items !== null && !isWhole(items, null, others);
      const isLongerAllowed = !stopsRequests(balance) && sent < mostRequests;
      // Written out once and not a loop: it is never sent again.
      const longer =
        isLongerNeeded && isLongerAllowed && start !== null
          ? longerOf(await fetchList(onceCtx, start))
          : NO_LONGER;

      const page = pageOf(body, { from, to }, longer.count, others);
      return {
        transactions: { ok: true, value: { accountId, window: { from, to }, pages: [page] } },
        balance,
        requests: {
          sent: sent + longer.sent,
          most: items === null ? null : Math.max(items.length, longer.count ?? 0),
          stoppedBy: longer.stoppedBy,
        },
      };
    },
  };
}
