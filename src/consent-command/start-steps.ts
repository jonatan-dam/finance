// The steps that the commands share at their start (SPEC.md § Start of a command, T074, T077, T156, T178). Every failure is the
// lines of its message. The only file of the module that reads secrets; none of them comes into a message.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createSigner } from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EbOptions, Signer } from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createClient } from "../adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1Client } from "../adapters/sb1/index.js";
import {
  type BankConfig,
  configPathFromEnv,
  type EnableBankingConfig,
  formatConfigIssues,
  type InstanceConfig,
  loadConfig,
} from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { type FactIndex, loadFacts } from "../facts/index.js";
import { formatSecretError, openSecrets, type Secrets } from "../secret-refs/index.js";
import { openStore, type Store } from "../store/index.js";
import { aggregatorOptions } from "./aggregator-options.js";
import type { FactError } from "./fact-options.js";
import { MAX_SCENARIO_BYTES, STORE_BUSY_TIMEOUT_MS, STORE_KEY_BYTES } from "./limits.js";
import {
  type CredentialsError,
  credentialsLine,
  FACTS_UNREADABLE,
  factLine,
  storeLine,
} from "./output.js";
import type { ConsentCommandIo } from "./types.js";

/** Every failure is the lines of its message, without the prefix. */
export type Step<T> = MoneyResult<T, readonly string[]>;

export const refuse = (
  ...lines: readonly string[]
): { readonly ok: false; readonly error: readonly string[] } => ({ ok: false, error: lines });

/** Step 2. */
export function readConfig(io: ConsentCommandIo): Step<InstanceConfig> {
  const path = configPathFromEnv(io.env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  return loaded.ok ? loaded : refuse(...formatConfigIssues(loaded.error).split("\n"));
}

/** A configured bank, with its configured accounts in config order. */
export type ConfiguredBank = { readonly bank: BankConfig; readonly accountIds: readonly string[] };
type Route = {
  readonly adapterConfig: EnableBankingConfig;
  readonly banks: readonly ConfiguredBank[];
};

/** The banks of both routes, in config order. */
export const configuredBanks = (config: InstanceConfig): readonly ConfiguredBank[] =>
  config.banks.map((bank) => ({
    bank,
    accountIds: config.accounts.filter((a) => a.bank === bank.id).map((a) => a.id),
  }));

/** The banks that use the aggregator, in config order; null when there is none. */
export function readRoute(config: InstanceConfig): Route | null {
  const adapterConfig = config.adapters.enable_banking;
  const banks = configuredBanks(config).filter(({ bank }) => bank.adapter === "enable-banking");
  // `loadConfig` makes sure of the settings when a bank is on this route; the types do not say so.
  return adapterConfig === undefined || banks.length === 0 ? null : { adapterConfig, banks };
}

/** Step 4, as far as every command with this step has it. */
export function readOptions(
  io: ConsentCommandIo,
  adapterConfig: EnableBankingConfig,
): Step<{ readonly facts: FactIndex; readonly options: EbOptions }> {
  const facts = readFacts(io);
  if (!facts.ok) return facts;
  const options = aggregatorOptions(facts.value, adapterConfig);
  if (options.ok) return { ok: true, value: { facts: facts.value, options: options.value } };
  return refuseFact(options.error);
}

export function readFacts(io: ConsentCommandIo): Step<FactIndex> {
  const facts = loadFacts(io.factsPath);
  return facts.ok ? facts : refuse(FACTS_UNREADABLE);
}

export const refuseFact = ({ kind, id }: FactError): ReturnType<typeof refuse> =>
  refuse(factLine(id, kind === "fact-unknown" ? "unknown" : "invalid"));

/** Reads the credentials of one bank and gives them to the adapter's own check. */
type ReadCredentials<T> = (bank: BankConfig) => MoneyResult<T, CredentialsError>;
export type ReadSigner = ReadCredentials<Signer>;
/** The client id and secret of an SB1 bank. */
export type ReadClient = ReadCredentials<Sb1Client>;

const credentialsReader =
  <T>(
    secrets: Secrets,
    check: (credentials: string) => MoneyResult<T, CredentialsError>,
  ): ReadCredentials<T> =>
  (bank) => {
    const credentials = secrets.text(bank.credentials_ref);
    return credentials.ok ? check(credentials.value) : credentials;
  };

type Opened = {
  readonly store: Store;
  /** Both read the secret again at every call. */
  readonly readSigner: ReadSigner;
  readonly readClient: ReadClient;
};

/** Steps 5 and 6. The store key lives in this function only. */
async function openAfter<T>(
  io: ConsentCommandIo,
  config: InstanceConfig,
  /** What the command reads after the store key and before the store is opened. */
  readMore: (read: Pick<Opened, "readSigner" | "readClient">) => Step<T>,
): Promise<Step<Opened & { readonly more: T }>> {
  const secrets = openSecrets(io.env, io.repoDir);
  if (!secrets.ok) return refuse(formatSecretError(secrets.error));
  const path = secrets.value.path(config.store.path_ref);
  if (!path.ok) return refuse(formatSecretError(path.error));
  const key = secrets.value.key(config.store.key_ref, STORE_KEY_BYTES);
  if (!key.ok) return refuse(formatSecretError(key.error));
  try {
    const readSigner = credentialsReader(secrets.value, createSigner);
    const readClient = credentialsReader(secrets.value, createClient);
    const more = readMore({ readSigner, readClient });
    if (!more.ok) return more;
    const store = await openStore({
      path: path.value,
      key: key.value,
      busyTimeoutMs: STORE_BUSY_TIMEOUT_MS,
      maxScenarioBytes: MAX_SCENARIO_BYTES,
    });
    if (!store.ok) return refuse(storeLine(store.error.kind));
    return { ok: true, value: { store: store.value, readSigner, readClient, more: more.value } };
  } finally {
    // By now the store has made its own keys from it, or was never opened.
    key.value.fill(0);
  }
}

/** Steps 5 and 6 of a command that reads no credentials at its start. */
export const open = (io: ConsentCommandIo, config: InstanceConfig): Promise<Step<Opened>> =>
  openAfter(io, config, () => ({ ok: true, value: null }));

/** The credentials of `bank`, or the refusal of the start. */
function readOrRefuse<T>(read: ReadCredentials<T>, bank: BankConfig): Step<T> {
  const credentials = read(bank);
  if (credentials.ok) return credentials;
  return refuse(
    credentials.error.kind === "invalid-credentials"
      ? credentialsLine(bank.id)
      : formatSecretError(credentials.error),
  );
}

/** Steps 5 and 6 with the credentials of `bank`. */
export async function openWithSigner(
  io: ConsentCommandIo,
  config: InstanceConfig,
  bank: BankConfig,
): Promise<Step<{ readonly store: Store; readonly signer: Signer }>> {
  const opened = await openAfter(io, config, ({ readSigner }) => readOrRefuse(readSigner, bank));
  if (!opened.ok) return opened;
  return { ok: true, value: { store: opened.value.store, signer: opened.value.more } };
}

/** The same for an SB1 bank. */
export async function openWithClient(
  io: ConsentCommandIo,
  config: InstanceConfig,
  bank: BankConfig,
): Promise<Step<{ readonly store: Store; readonly client: Sb1Client }>> {
  const opened = await openAfter(io, config, ({ readClient }) => readOrRefuse(readClient, bank));
  if (!opened.ok) return opened;
  return { ok: true, value: { store: opened.value.store, client: opened.value.more } };
}

export function closeQuietly(store: Store): void {
  try {
    store.close();
  } catch {
    // the exit code tells what was done, not how the file was closed
  }
}

/** Does the last steps of a start with the open store. After a refusal or an exception the store is closed. */
export async function orClose<T>(store: Store, steps: () => Promise<Step<T>>): Promise<Step<T>> {
  let done = false;
  try {
    const result = await steps();
    done = result.ok;
    return result;
  } finally {
    if (!done) closeQuietly(store);
  }
}
