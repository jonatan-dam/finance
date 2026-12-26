// The banks of the run (SPEC.md § One bank). A problem of one bank is written when it is found and never stops
// another bank.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { checkBank, createEnableBankingAdapter } from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EnableBankingAdapter, HttpClient, Signer } from "../adapters/enable-banking/index.js";
import type { BankConfig, InstanceConfig } from "../config/index.js";
import { readBankConsent } from "../consent-command/index.js";
import { createEnableBankingRoute, type ImportBank } from "../ingest/index.js";
import { callLine, credentialsLine, setupLine, unreadableLine, type WriteLine } from "./output.js";
import type { Ready } from "./start.js";
import type { ImportCommandIo } from "./types.js";

/** What the banks share. */
export type BankSetup = {
  readonly io: Pick<ImportCommandIo, "now" | "sleep">;
  readonly http: HttpClient;
  readonly err: WriteLine;
  readonly config: InstanceConfig;
  readonly ready: Ready;
};

export type RunBanks = {
  /** In config order, without the banks that were left out. */
  readonly banks: readonly ImportBank[];
  /** The accounts whose bank had a problem in step 2 or 3. */
  readonly problemAccounts: ReadonlySet<string>;
  /** The banks that had a problem in step 1. */
  readonly leftOut: ReadonlySet<string>;
};

/** A configured bank on the route, with its configured accounts in config order; at least one. */
type RouteBank = { readonly bank: BankConfig; readonly accountIds: readonly string[] };

/** The banks on the route that have an account, in config order. Empty when there is nothing to import. */
export function routeBanks({ banks, accounts }: InstanceConfig): readonly RouteBank[] {
  return banks
    .filter((bank) => bank.adapter === "enable-banking")
    .map((bank) => ({
      bank,
      accountIds: accounts.filter((a) => a.bank === bank.id).map((a) => a.id),
    }))
    .filter(({ accountIds }) => accountIds.length > 0);
}

/** For a bank with a problem: no request can leave for it, whatever the run does. */
const NO_REQUESTS: Pick<EnableBankingAdapter, "fetchAccounts"> = {
  fetchAccounts: () => Promise.reject(new Error("the bank has a problem")),
};

function realAdapter({ io, http, err, ready }: BankSetup, signer: Signer): EnableBankingAdapter {
  return createEnableBankingAdapter(
    {
      http,
      signer,
      now: () => io.now(),
      sleep: (ms) => io.sleep(ms),
      log: (entry) => {
        err(callLine(entry));
      },
    },
    ready.options,
  );
}

type PreparedBank = { readonly bank: ImportBank; readonly hasProblem: boolean };

/** Steps 1 to 4 for one bank; null when it is left out of the run. */
async function prepareBank(
  setup: BankSetup,
  { bank, accountIds }: RouteBank,
): Promise<PreparedBank | null> {
  const { config, ready, err } = setup;
  const profile = checkBank(bank, config.profiles);
  if (!profile.ok) {
    err(setupLine(bank.id, profile.error.kind));
    return null;
  }
  const signer = ready.readSigner(bank);
  if (!signer.ok) err(credentialsLine(bank.id, signer.error));
  // Also after wrong credentials, so that both problems are told.
  const stored = await readBankConsent(ready.store.consents, bank.id, accountIds);
  if (!stored.ok) err(unreadableLine(bank.id, stored.error.kind));

  const isUsable = signer.ok && stored.ok;
  const { consent, links } = isUsable ? stored.value : { consent: null, links: [] };
  const linked = new Set(links.map((link) => link.accountId));
  const route = createEnableBankingRoute({
    adapter: isUsable ? realAdapter(setup, signer.value) : NO_REQUESTS,
    profile: profile.value,
    ingest: config.ingest,
    links,
  });
  const accounts = accountIds.map((accountId) => ({ accountId, linked: linked.has(accountId) }));
  return { bank: { bankId: bank.id, consent, route, accounts }, hasProblem: !isUsable };
}

/** Step 7 of a command: every bank on the route that has an account. */
export async function prepareBanks(setup: BankSetup): Promise<RunBanks> {
  const banks: ImportBank[] = [];
  const problemAccounts = new Set<string>();
  const leftOut = new Set<string>();
  for (const routeBank of routeBanks(setup.config)) {
    const prepared = await prepareBank(setup, routeBank);
    if (prepared === null) {
      leftOut.add(routeBank.bank.id);
      continue;
    }
    banks.push(prepared.bank);
    if (prepared.hasProblem) for (const id of routeBank.accountIds) problemAccounts.add(id);
  }
  return { banks, problemAccounts, leftOut };
}
