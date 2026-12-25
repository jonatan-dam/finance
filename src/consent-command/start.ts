// The start of `give` (SPEC.md § Start of a command, T074, T075): steps 1 to 8 in the SPEC's order. The first failure
// is the one reported. The only file of the module that reads secrets; none of them comes into a message.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { checkBank, consentValidUntil, createSigner } from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Aspsp, EbOptions, Signer } from "../adapters/enable-banking/index.js";
import {
  configPathFromEnv,
  type EnableBankingConfig,
  formatConfigIssues,
  type InstanceConfig,
  loadConfig,
} from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { allFacts, asInteger, type FactIndex, loadFacts } from "../facts/index.js";
import { formatSecretError, openSecrets } from "../secret-refs/index.js";
import { openStore, type Store } from "../store/index.js";
import { aggregatorOptions } from "./aggregator-options.js";
import { parseArguments } from "./arguments.js";
import { MAX_SCENARIO_BYTES, STORE_BUSY_TIMEOUT_MS, STORE_KEY_BYTES } from "./limits.js";
import {
  credentialsLine,
  FACTS_UNREADABLE,
  factLine,
  NEEDS_TERMINAL,
  noAccountLine,
  NOT_BUILT,
  REDIRECT_PARAMETERS,
  setupLine,
  STOPPED,
  storeLine,
  UNKNOWN_BANK,
  unreadableLine,
  USAGE,
} from "./output.js";
import { type BankDocument, bankDocument } from "./stored-changes.js";
import type { StoredCurrent } from "./stored-document.js";
import type { ConsentCommandIo } from "./types.js";

/** What `give` needs after the start. The caller closes `store`. */
export type GiveReady = {
  readonly bankId: string;
  readonly aspsp: Aspsp;
  readonly redirectUrl: string;
  /** The `now` that `validUntil` was computed from. */
  readonly startedAt: Date;
  /** The end that is asked for. */
  readonly validUntil: Date;
  /** The consent in use at the start, also when it has expired. */
  readonly earlier: StoredCurrent | null;
  /** The configured accounts of the bank, in config order. */
  readonly accountIds: readonly string[];
  readonly timezone: string;
  readonly options: EbOptions;
  readonly signer: Signer;
  readonly document: BankDocument;
  readonly store: Store;
};

type Refusal = { readonly ok: false; readonly error: readonly string[] };

/** Every failure is the lines of its message, without the prefix. */
type Step<T> = MoneyResult<T, readonly string[]>;

const refuse = (...lines: readonly string[]): Refusal => ({ ok: false, error: lines });

const MAX_DAYS_FACT = "psd2.consent.max_days";
/** The parameters that the pasted address is read by. */
const OWN_PARAMETERS = ["state", "code", "error"];

/** Step 1: the bank id as given. */
function readArguments(io: ConsentCommandIo): Step<string> {
  const args = parseArguments(io.args);
  if (args.kind === "usage") return refuse(USAGE);
  if (args.kind === "not-built") return refuse(NOT_BUILT);
  return io.interactive ? { ok: true, value: args.bankId } : refuse(NEEDS_TERMINAL);
}

/** Step 2. */
function readConfig(io: ConsentCommandIo): Step<InstanceConfig> {
  const path = configPathFromEnv(io.env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  return loaded.ok ? loaded : refuse(...formatConfigIssues(loaded.error).split("\n"));
}

type BankSetup = Pick<GiveReady, "bankId" | "aspsp" | "redirectUrl" | "accountIds"> & {
  readonly consentDays: number;
  readonly credentialsRef: string;
  readonly adapterConfig: EnableBankingConfig;
};

/** Step 3. */
function readBank(config: InstanceConfig, asked: string): Step<BankSetup> {
  const bank = config.banks.find((b) => b.id === asked && b.adapter === "enable-banking");
  const adapterConfig = config.adapters.enable_banking;
  // `loadConfig` makes sure of both for a bank on this route; the types do not say so.
  if (bank?.aspsp === undefined || adapterConfig === undefined) return refuse(UNKNOWN_BANK);
  const profile = checkBank(bank, config.profiles);
  if (!profile.ok) return refuse(setupLine(bank.id, profile.error.kind));
  const accountIds = config.accounts.filter((a) => a.bank === bank.id).map((a) => a.id);
  if (accountIds.length === 0) return refuse(noAccountLine(bank.id));
  const redirectUrl = adapterConfig.redirect_url;
  const query = new URL(redirectUrl).searchParams;
  if (OWN_PARAMETERS.some((name) => query.has(name))) return refuse(REDIRECT_PARAMETERS);
  return {
    ok: true,
    value: {
      bankId: bank.id,
      aspsp: bank.aspsp,
      redirectUrl,
      accountIds,
      consentDays: profile.value.consent_days,
      credentialsRef: bank.credentials_ref,
      adapterConfig,
    },
  };
}

function readMaxDays(facts: FactIndex): Step<number> {
  // Not getFact, which throws: the facts file is input.
  const fact = allFacts(facts).find((f) => f.id === MAX_DAYS_FACT);
  if (fact === undefined) return refuse(factLine(MAX_DAYS_FACT, "unknown"));
  const days = asInteger(fact);
  if (!days.ok && days.error.kind === "unknown-value")
    return refuse(factLine(MAX_DAYS_FACT, "unknown"));
  // asInteger also takes other units, for example minutes.
  if (!days.ok || fact.unit !== "days") return refuse(factLine(MAX_DAYS_FACT, "invalid"));
  return days;
}

/** Step 4. */
function readFacts(
  io: ConsentCommandIo,
  bank: BankSetup,
): Step<Pick<GiveReady, "options" | "startedAt" | "validUntil">> {
  const facts = loadFacts(io.factsPath);
  if (!facts.ok) return refuse(FACTS_UNREADABLE);
  const options = aggregatorOptions(facts.value, bank.adapterConfig);
  if (!options.ok) {
    const { kind, id } = options.error;
    return refuse(factLine(id, kind === "fact-unknown" ? "unknown" : "invalid"));
  }
  const maxDays = readMaxDays(facts.value);
  if (!maxDays.ok) return maxDays;
  const startedAt = io.now();
  const validUntil = consentValidUntil(startedAt, bank.consentDays, maxDays.value);
  if (!validUntil.ok) return refuse(setupLine(bank.bankId, validUntil.error.kind));
  return { ok: true, value: { options: options.value, startedAt, validUntil: validUntil.value } };
}

/** Steps 5 and 6. The store key lives in this function only. */
async function openWithSecrets(
  io: ConsentCommandIo,
  config: InstanceConfig,
  bank: BankSetup,
): Promise<Step<Pick<GiveReady, "signer" | "store">>> {
  const secrets = openSecrets(io.env, io.repoDir);
  if (!secrets.ok) return refuse(formatSecretError(secrets.error));
  const path = secrets.value.path(config.store.path_ref);
  if (!path.ok) return refuse(formatSecretError(path.error));
  const key = secrets.value.key(config.store.key_ref, STORE_KEY_BYTES);
  if (!key.ok) return refuse(formatSecretError(key.error));
  try {
    const credentials = secrets.value.text(bank.credentialsRef);
    if (!credentials.ok) return refuse(formatSecretError(credentials.error));
    const signer = createSigner(credentials.value);
    if (!signer.ok) return refuse(credentialsLine(bank.bankId));
    const store = await openStore({
      path: path.value,
      key: key.value,
      busyTimeoutMs: STORE_BUSY_TIMEOUT_MS,
      maxScenarioBytes: MAX_SCENARIO_BYTES,
    });
    if (!store.ok) return refuse(storeLine(store.error.kind));
    return { ok: true, value: { signer: signer.value, store: store.value } };
  } finally {
    // By now the store has made its own keys from it, or was never opened.
    key.value.fill(0);
  }
}

/** Steps 7 and 8: the earlier consent, or null when there is none. */
async function readEarlier(
  io: ConsentCommandIo,
  bankId: string,
  document: BankDocument,
): Promise<Step<StoredCurrent | null>> {
  const stored = await document.load();
  if (!stored.ok) return refuse(unreadableLine(bankId, stored.error));
  return io.stopped() ? refuse(STOPPED) : { ok: true, value: stored.value.current };
}

export function closeQuietly(store: Store): void {
  try {
    store.close();
  } catch {
    // the exit code tells what was done, not how the file was closed
  }
}

/** Steps 1 to 8. After a refusal or an exception the store is closed. */
export async function start(io: ConsentCommandIo): Promise<Step<GiveReady>> {
  const asked = readArguments(io);
  if (!asked.ok) return asked;
  const config = readConfig(io);
  if (!config.ok) return config;
  const bank = readBank(config.value, asked.value);
  if (!bank.ok) return bank;
  const facts = readFacts(io, bank.value);
  if (!facts.ok) return facts;
  const opened = await openWithSecrets(io, config.value, bank.value);
  if (!opened.ok) return opened;

  const { signer, store } = opened.value;
  const { bankId, aspsp, redirectUrl, accountIds } = bank.value;
  const { options, startedAt, validUntil } = facts.value;
  const { timezone } = config.value.sync;
  const document = bankDocument(store.consents, bankId, () => io.now());
  let earlier: Step<StoredCurrent | null>;
  try {
    earlier = await readEarlier(io, bankId, document);
  } catch (e) {
    closeQuietly(store);
    throw e;
  }
  if (!earlier.ok) {
    closeQuietly(store);
    return earlier;
  }
  return {
    ok: true,
    value: {
      bankId,
      aspsp,
      redirectUrl,
      startedAt,
      validUntil,
      earlier: earlier.value,
      accountIds,
      timezone,
      options,
      signer,
      document,
      store,
    },
  };
}
