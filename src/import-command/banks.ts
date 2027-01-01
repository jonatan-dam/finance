// The banks of the run, on both routes, and the steps of an aggregator bank (SPEC.md § One bank; those of an SB1 bank are
// in sb1-bank.ts). A problem of one bank is written when it is found and never stops another bank.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { checkBank, createEnableBankingAdapter } from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EnableBankingAdapter, Signer } from "../adapters/enable-banking/index.js";
import type { InstanceConfig } from "../config/index.js";
import { readBankConsent } from "../consent-command/index.js";
import { type AccountOutcome, createEnableBankingRoute, type ImportBank } from "../ingest/index.js";
import type { BankAccounts, BankSetup, PreparedBank } from "./bank-setup.js";
import { callLine, credentialsLine, setupLine, unreadableLine } from "./output.js";
import { prepareSb1Bank } from "./sb1-bank.js";

export type RunBanks = {
  /** In config order, without the banks that were left out. */
  readonly banks: readonly ImportBank[];
  /** The accounts of the banks that are in the run but have a problem. */
  readonly problemAccounts: ReadonlySet<string>;
  /** The lines about a new login, in config order and at most one for each bank, from the outcomes of the run. */
  readonly loginLines: (outcomes: readonly AccountOutcome[]) => readonly string[];
};

/** The banks that have an account, whatever their route, in config order. */
function banksWithAccounts({ banks, accounts }: InstanceConfig): readonly BankAccounts[] {
  return banks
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
  // `openAll` reads them when an aggregator bank has an account.
  if (ready.options === null) throw new Error("the options of the adapter are missing");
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

/** Steps 1 to 4 for one aggregator bank; null when it is left out of the run. */
async function prepareAggregatorBank(
  setup: BankSetup,
  { bank, accountIds }: BankAccounts,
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
  return {
    bank: { bankId: bank.id, consent, route, accounts },
    hasProblem: !isUsable,
    loginLine: () => null,
  };
}

/** Step 7 of a command: every bank that has an account. */
export async function prepareBanks(setup: BankSetup): Promise<RunBanks> {
  const prepared: PreparedBank[] = [];
  for (const bankAccounts of banksWithAccounts(setup.config)) {
    const isSb1 = bankAccounts.bank.adapter === "sb1";
    const bank = await (isSb1 ? prepareSb1Bank : prepareAggregatorBank)(setup, bankAccounts);
    if (bank !== null) prepared.push(bank);
  }
  const accountIdsOf = ({ bank }: PreparedBank): readonly string[] =>
    bank.accounts.map(({ accountId }) => accountId);
  return {
    banks: prepared.map(({ bank }) => bank),
    problemAccounts: new Set(prepared.filter((b) => b.hasProblem).flatMap(accountIdsOf)),
    loginLines: (outcomes) =>
      prepared
        .map((bank) => {
          const own = new Set(accountIdsOf(bank));
          return bank.loginLine(outcomes.filter(({ accountId }) => own.has(accountId)));
        })
        .filter((line) => line !== null),
  };
}
