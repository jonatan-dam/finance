// One bank's access route through the SB1 adapter (SPEC.md § SB1 route, T184). Errors are kind names only;
// messages hold no token, account key, consent id or text of another error.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { AccountLink, Sb1ParseRules, Sb1Reader } from "../adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { parseBalance, parseTransactions } from "../adapters/sb1/index.js";
import type { BankProfile, IngestConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { ingestRules } from "./rules.js";
import type { BankRoute, Sb1RouteAccess, Sb1RouteAccessError, Sb1RouteError } from "./types.js";

/** Covers a first or last day of a window that the bank leaves out (SPEC § Overlap). */
const MIN_OVERLAP_DAYS = 1;

/** The links by account id. `RangeError` when two share an account id or a key: one account would come twice. */
function linksByAccount(links: readonly AccountLink[]): ReadonlyMap<string, AccountLink> {
  const byAccount = new Map(links.map((link) => [link.accountId, link]));
  if (byAccount.size !== links.length)
    throw new RangeError("links must each have their own account id");
  if (new Set(links.map((link) => link.accountKey)).size !== links.length)
    throw new RangeError("links must each have their own account key");
  return byAccount;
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
  linksByAccount(input.links);
  if (!Number.isSafeInteger(overlapDays) || overlapDays < 0)
    throw new RangeError("overlapDays must be a whole number of days, 0 or more");

  const rules = ingestRules(profile, input.ingest);
  const needed = Math.max(MIN_OVERLAP_DAYS, rules.matchWindowDays);
  if (overlapDays < needed) return { ok: false, error: { kind: "overlap-too-short", needed } };

  const route: BankRoute = {
    rules,

    fetchAccount() {
      throw new Error("not implemented");
    },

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
