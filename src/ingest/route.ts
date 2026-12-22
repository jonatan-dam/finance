// One bank's access route through the aggregator adapter (SPEC.md § Aggregator route, T068). Errors are kind
// names only; messages hold no account id, uid or text of another error.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type {
  AccountLink,
  EbError,
  EnableBankingAdapter,
} from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { parseBalances, parseTransactions } from "../adapters/enable-banking/index.js";
import type { BankProfile, IngestConfig } from "../config/index.js";
import { ingestRules } from "./rules.js";
import type { BankRoute, RouteError } from "./types.js";

type Refused = { readonly ok: false; readonly error: RouteError };

const INVALID_RESPONSE: Refused = {
  ok: false,
  error: { kind: "failed", code: "invalid-response" },
};

/** Passes on what the run acts on; of any other error only the kind. */
function refused(error: EbError): Refused {
  switch (error.kind) {
    case "rate-limited":
      return {
        ok: false,
        error: { kind: "rate-limited", retryAfterSeconds: error.retryAfterSeconds },
      };
    case "consent-expired":
      return { ok: false, error: { kind: "consent-expired" } };
    default:
      return { ok: false, error: { kind: "failed", code: error.kind } };
  }
}

/** The links by account id. `RangeError` when two share an account id or a uid: one account would come twice. */
function linksByAccount(links: readonly AccountLink[]): ReadonlyMap<string, AccountLink> {
  const byAccount = new Map(links.map((link) => [link.accountId, link]));
  if (byAccount.size !== links.length)
    throw new RangeError("links must each have their own account id");
  if (new Set(links.map((link) => link.uid)).size !== links.length)
    throw new RangeError("links must each have their own uid");
  return byAccount;
}

/** The route of one bank on the aggregator (SPEC § Aggregator route). */
export function createEnableBankingRoute(input: {
  readonly adapter: Pick<EnableBankingAdapter, "fetchAccounts">;
  /** The effective profile, from the adapter's `checkBank`. */
  readonly profile: BankProfile;
  readonly ingest: IngestConfig;
  readonly links: readonly AccountLink[];
}): BankRoute {
  const { adapter, profile } = input;
  const links = linksByAccount(input.links);

  /** The adapter's results; an error it throws is not passed on, not even as a cause. */
  const request: EnableBankingAdapter["fetchAccounts"] = async (...args) => {
    try {
      return await adapter.fetchAccounts(...args);
    } catch {
      throw new Error("the adapter failed without a result");
    }
  };

  return {
    rules: ingestRules(profile, input.ingest),

    async fetchAccount(accountId, window) {
      const link = links.get(accountId);
      if (link === undefined) return { transactions: INVALID_RESPONSE, balances: INVALID_RESPONSE };
      const [result, ...others] = await request([link], window);
      if (result?.accountId !== accountId || others.length > 0)
        return { transactions: INVALID_RESPONSE, balances: INVALID_RESPONSE };
      const { transactions, balances } = result;
      return {
        // Built anew, so that the account id is left out.
        transactions: transactions.ok
          ? {
              ok: true,
              value: { window: transactions.value.window, pages: transactions.value.pages },
            }
          : refused(transactions.error),
        balances: balances.ok ? { ok: true, value: balances.value.body } : refused(balances.error),
      };
    },

    parseTransactions(accountId, { window, pages }, rawRef) {
      const parsed = parseTransactions({ accountId, window, pages }, rawRef, profile);
      if (!parsed.ok) return { ok: false, error: parsed.error.kind };
      const { batch, skipped } = parsed.value;
      return { ok: true, value: { batch, leftOut: skipped.length } };
    },

    parseBalance(accountId, body, rawRef) {
      const parsed = parseBalances({ accountId, body }, rawRef, profile);
      return parsed.ok ? parsed : { ok: false, error: parsed.error.kind };
    },
  };
}
