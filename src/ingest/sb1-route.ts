// One bank's access route through the SB1 adapter (SPEC.md § SB1 route, T184). Errors are kind names only;
// messages hold no token, account key, consent id or text of another error.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type {
  AccountFetch,
  AccountLink,
  Sb1ParseRules,
  Sb1Reader,
  Sb1ReadError,
  Sb1RequestCount,
} from "../adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { parseBalance, parseTransactions } from "../adapters/sb1/index.js";
import type { BankProfile, IngestConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { ingestRules } from "./rules.js";
import type {
  BankRoute,
  RouteError,
  Sb1RouteAccess,
  Sb1RouteAccessError,
  Sb1RouteError,
} from "./types.js";

type Refused = { readonly ok: false; readonly error: RouteError };
type AccountResult = Awaited<ReturnType<BankRoute["fetchAccount"]>>;
type Window = Parameters<BankRoute["fetchAccount"]>[1];
/** What the route uses of an answer of the reader: the two parts, and two values of `requests` that stay in the route. */
type ReaderParts = Pick<AccountFetch, "transactions" | "balance"> &
  Pick<Sb1RequestCount, "most" | "stoppedBy">;

/** Covers a first or last day of a window that the bank leaves out (SPEC § Overlap). */
const MIN_OVERLAP_DAYS = 1;

const failed = (code: string): RouteError => ({ kind: "failed", code });
const refused = (error: RouteError): Refused => ({ ok: false, error });
const bothParts = (error: RouteError): AccountResult => ({
  transactions: refused(error),
  balances: refused(error),
});

/** The table "Errors of `access`" (SPEC § Fetching an account). */
function accessError(error: Sb1RouteAccessError): RouteError {
  switch (error.kind) {
    case "no-consent":
    case "consent-expired":
      return { kind: "consent-expired" };
    case "busy":
      return failed("access-busy");
    case "conflict":
      return failed("access-conflict");
    case "not-saved":
      return failed("access-not-saved");
    case "storage":
      return failed("access-storage");
    case "stored-invalid":
      return failed("access-stored-invalid");
    case "refresh-failed":
      return error.cause.kind === "rate-limited"
        ? { kind: "rate-limited", retryAfterSeconds: error.cause.retryAfterSeconds }
        : failed("access-refresh-failed");
  }
}

/** The table "Errors of the reader": what the run acts on; of any other error only the kind. */
function readError(error: Sb1ReadError): RouteError {
  return error.kind === "rate-limited"
    ? { kind: "rate-limited", retryAfterSeconds: error.retryAfterSeconds }
    : failed(error.kind);
}

const isRefused = (part: ReaderParts["transactions" | "balance"]): boolean =>
  !part.ok && part.error.kind === "access-refused";

/** The two parts for the run, built anew, so that the account id is left out. */
function resultOf({ transactions, balance }: ReaderParts): AccountResult {
  return {
    transactions: transactions.ok
      ? {
          ok: true,
          value: { window: transactions.value.window, pages: transactions.value.pages },
        }
      : refused(readError(transactions.error)),
    balances: balance.ok
      ? { ok: true, value: balance.value.body }
      : refused(readError(balance.error)),
  };
}

/** The error of the part when it is a rate limit; else null. */
function rateLimitOf(part: AccountResult["transactions" | "balances"]): RouteError | null {
  return !part.ok && part.error.kind === "rate-limited" ? part.error : null;
}

/** The highest number of the accounts other than this one; null without one. 0 is a number too. */
function mostOfOthers(numbers: ReadonlyMap<string, number>, accountId: string): number | null {
  let highest: number | null = null;
  for (const [id, most] of numbers)
    if (id !== accountId && (highest === null || most > highest)) highest = most;
  return highest;
}

/** The links by account id. `RangeError` when two share an account id or a key: one account would come twice. */
function linksByAccount(links: readonly AccountLink[]): ReadonlyMap<string, AccountLink> {
  const byAccount = new Map(links.map((link) => [link.accountId, link]));
  if (byAccount.size !== links.length)
    throw new RangeError("links must each have their own account id");
  if (new Set(links.map((link) => link.accountKey)).size !== links.length)
    throw new RangeError("links must each have their own account key");
  return byAccount;
}

/**
 * `fetchAccount` of the route (SPEC § Fetching an account). It never rejects. The token, the id of the consent,
 * the reason why the route stopped and the numbers of the accounts (SPEC § Numbers of other accounts) are in this
 * closure only, never on an object that can be printed.
 */
function accountFetcher(
  input: Pick<Parameters<typeof createSb1Route>[0], "reader" | "access" | "now">,
  links: ReadonlyMap<string, AccountLink>,
  firstConsentId: string | null,
): BankRoute["fetchAccount"] {
  const { reader, access, now } = input;
  let consentId = firstConsentId;
  /** `until` is in milliseconds; `NaN` for an invalid end, which counts as ended. */
  let held: { readonly token: string; readonly until: number } | null = null;
  let stopped: RouteError | null = null;
  /** The highest `most` of each account that has one, by account id. */
  const numbers = new Map<string, number>();

  /** Asks for no token and sends nothing for the rest of the run. */
  function stop(error: RouteError): AccountResult {
    stopped = error;
    return bothParts(error);
  }

  /** The token that the route holds, while it has not ended; else null. */
  function heldToken(): string | null {
    if (held === null) return null;
    try {
      return now().getTime() < held.until ? held.token : null;
    } catch {
      return null;
    }
  }

  /** A new token in place of the held one, from one call of `access`; else the reason to stop. */
  async function newToken(id: string): Promise<MoneyResult<string, RouteError>> {
    held = null;
    try {
      const result = await access(id);
      if (!result.ok) return refused(accessError(result.error));
      const { accessToken, accessTokenUntil, consent } = result.value;
      const token = accessToken();
      held = { token, until: accessTokenUntil.getTime() };
      consentId = consent.id;
      return { ok: true, value: token };
    } catch {
      // What was thrown is not looked at: it could hold a secret.
      return refused(failed("unexpected"));
    }
  }

  /** One call of the reader. A reader that fails without a result gives null. */
  async function request(
    accessToken: string,
    link: AccountLink,
    window: Window,
    othersMost: number | null,
  ): Promise<ReaderParts | null> {
    try {
      const { transactions, balance, requests } = await reader.fetchAccount({
        accessToken,
        link,
        window,
        othersMost,
      });
      return { transactions, balance, most: requests.most, stoppedBy: requests.stoppedBy };
    } catch {
      return null;
    }
  }

  return async (accountId, window) => {
    const link = links.get(accountId);
    if (link === undefined) return bothParts(failed("invalid-response"));
    if (stopped !== null) return bothParts(stopped);
    if (consentId === null) return bothParts({ kind: "consent-expired" });

    const othersMost = mostOfOthers(numbers, accountId);
    let token = heldToken();
    if (token === null) {
      const fresh = await newToken(consentId);
      if (!fresh.ok) return stop(fresh.error);
      token = fresh.value;
    }
    let answer = await request(token, link, window, othersMost);

    // One more try with a new token, written out and not a loop: every refresh is a request to the bank too.
    if (answer !== null && isRefused(answer.transactions)) {
      const fresh = await newToken(consentId);
      if (!fresh.ok) return stop(fresh.error);
      answer = await request(fresh.value, link, window, othersMost);
      if (answer !== null && isRefused(answer.transactions)) {
        held = null;
        return stop(failed("access-refused"));
      }
    }

    if (answer === null) return bothParts(failed("unexpected"));
    if (answer.most !== null)
      numbers.set(accountId, Math.max(answer.most, numbers.get(accountId) ?? answer.most));
    const { balance, stoppedBy } = answer;
    if (isRefused(balance) || stoppedBy?.kind === "access-refused") held = null;
    const result = resultOf(answer);
    // What arrived beside a rate limit, that of the extra request too, is kept; only later accounts get the error.
    stopped =
      rateLimitOf(result.transactions) ??
      rateLimitOf(result.balances) ??
      (stoppedBy?.kind === "rate-limited" ? readError(stoppedBy) : null);
    return result;
  };
}

/** The route of one bank on the SB1 route, for one run. `RangeError` for wiring errors. Sends nothing itself. */
export function createSb1Route(input: {
  readonly reader: Pick<Sb1Reader, "fetchAccount">;
  /** Gets a new access token for the consent with this id. Every call can cost a refresh. */
  readonly access: (consentId: string) => Promise<MoneyResult<Sb1RouteAccess, Sb1RouteAccessError>>;
  readonly now: () => Date;
  /** The id of the consent that the links belong to, the same as in `ImportBank.consent`; null without a consent. */
  readonly consentId: string | null;
  /** The effective profile, from the adapter's `checkBank`. */
  readonly profile: BankProfile;
  readonly ingest: IngestConfig;
  readonly links: readonly AccountLink[];
  readonly parseRules: Sb1ParseRules;
  /** Config `ingest.fetch.overlap_days`, the same as in `ImportRunInput.window`. */
  readonly overlapDays: number;
}): MoneyResult<BankRoute, Sb1RouteError> {
  const { profile, parseRules, overlapDays } = input;
  const links = linksByAccount(input.links);
  if (!Number.isSafeInteger(overlapDays) || overlapDays < 0)
    throw new RangeError("overlapDays must be a whole number of days, 0 or more");

  const rules = ingestRules(profile, input.ingest);
  const needed = Math.max(MIN_OVERLAP_DAYS, rules.matchWindowDays);
  if (overlapDays < needed) return { ok: false, error: { kind: "overlap-too-short", needed } };

  const route: BankRoute = {
    rules,

    fetchAccount: accountFetcher(input, links, input.consentId),

    parseTransactions(accountId, { window, pages }, rawRef) {
      const parsed = parseTransactions({ accountId, window, pages }, rawRef, profile, parseRules);
      if (!parsed.ok) return { ok: false, error: parsed.error.kind };
      const { batch, skipped, incomplete } = parsed.value;
      return {
        ok: true,
        value: {
          batch,
          leftOut: skipped.length,
          ...(incomplete.length > 0 ? { incomplete } : {}),
        },
      };
    },

    parseBalance(accountId, body, rawRef) {
      const parsed = parseBalance({ accountId, body }, rawRef, profile);
      return parsed.ok ? parsed : { ok: false, error: parsed.error.kind };
    },
  };
  return { ok: true, value: route };
}
