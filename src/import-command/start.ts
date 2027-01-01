// The start of the command (SPEC.md § Order of a command, steps 1, 2 and 4 to 6). Step 3 lies between the two parts, in
// command.ts. The only file of the module that reads secrets; none of them comes into a message.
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
  formatConfigIssues,
  type IngestFetchConfig,
  type InstanceConfig,
  loadConfig,
} from "../config/index.js";
import { aggregatorOptions } from "../consent-command/index.js";
import type { MoneyResult } from "../core/index.js";
import { allFacts, asInteger, type FactIndex, type FactUnit, loadFacts } from "../facts/index.js";
import { formatSecretError, openSecrets, type Secrets } from "../secret-refs/index.js";
import { openStore, type Store } from "../store/index.js";
import { MAX_SCENARIO_BYTES, STORE_BUSY_TIMEOUT_MS, STORE_KEY_BYTES } from "./limits.js";
import { FACTS_UNREADABLE, factLine, NO_ARGUMENTS, NO_FETCH_CONFIG, storeLine } from "./output.js";
import type { ImportCommandIo } from "./types.js";

/** Every failure is the lines of its message, without the prefix. */
type Step<T> = MoneyResult<T, readonly string[]>;

const refuse = (
  ...lines: readonly string[]
): { readonly ok: false; readonly error: readonly string[] } => ({ ok: false, error: lines });

// ---- Steps 1 and 2 ----

export type Configured = { readonly config: InstanceConfig; readonly fetch: IngestFetchConfig };

export function readConfig(io: ImportCommandIo): Step<Configured> {
  if (io.args.length > 0) return refuse(NO_ARGUMENTS);
  const path = configPathFromEnv(io.env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  if (!loaded.ok) return refuse(...formatConfigIssues(loaded.error).split("\n"));
  const { fetch } = loaded.value.ingest;
  if (fetch === undefined) return refuse(NO_FETCH_CONFIG);
  return { ok: true, value: { config: loaded.value, fetch } };
}

// ---- Step 4 ----

type FactValues = {
  /** For the facts that only an SB1 bank needs, which are used in step 7. */
  readonly facts: FactIndex;
  /** Null when no aggregator bank has an account. */
  readonly options: EbOptions | null;
  readonly maxPerDay: number;
  readonly pauseMinutes: number;
};

/** A fact that must be an integer of at least 1 in exactly this unit. */
function readCount(facts: FactIndex, id: string, unit: FactUnit): Step<number> {
  // Not getFact, which throws: the facts file is input.
  const fact = allFacts(facts).find((f) => f.id === id);
  if (fact === undefined) return refuse(factLine(id, "unknown"));
  const count = asInteger(fact);
  if (!count.ok)
    return refuse(factLine(id, count.error.kind === "unknown-value" ? "unknown" : "invalid"));
  // asInteger also takes the other integer units.
  return fact.unit === unit && count.value >= 1 ? count : refuse(factLine(id, "invalid"));
}

/** The options of the aggregator's adapter; null, and no fact is needed, when no aggregator bank has an account. */
function readOptions(facts: FactIndex, config: InstanceConfig): Step<EbOptions | null> {
  const isNeeded = config.banks.some(
    ({ id, adapter }) =>
      adapter === "enable-banking" && config.accounts.some(({ bank }) => bank === id),
  );
  if (!isNeeded) return { ok: true, value: null };
  const adapterConfig = config.adapters.enable_banking;
  // `loadConfig` makes sure of it for a bank on this route. It must never look like "nothing to import".
  if (adapterConfig === undefined) throw new Error("the adapter settings are missing");
  const options = aggregatorOptions(facts, adapterConfig);
  if (options.ok) return options;
  const { kind, id } = options.error;
  return refuse(factLine(id, kind === "fact-unknown" ? "unknown" : "invalid"));
}

function readFacts(io: ImportCommandIo, config: InstanceConfig): Step<FactValues> {
  const facts = loadFacts(io.factsPath);
  if (!facts.ok) return refuse(FACTS_UNREADABLE);
  const options = readOptions(facts.value, config);
  if (!options.ok) return options;
  const maxPerDay = readCount(
    facts.value,
    "enable_banking.background_fetches_per_day",
    "fetches_per_day",
  );
  if (!maxPerDay.ok) return maxPerDay;
  const pauseMinutes = readCount(facts.value, "enable_banking.rate_limit_pause", "minutes");
  if (!pauseMinutes.ok) return pauseMinutes;
  return {
    ok: true,
    value: {
      facts: facts.value,
      options: options.value,
      maxPerDay: maxPerDay.value,
      pauseMinutes: pauseMinutes.value,
    },
  };
}

// ---- Steps 5 and 6 ----

/** Reads and checks the credentials of one bank, again at every call. The error is only its kind. */
type ReadCredentials<T> = (bank: BankConfig) => MoneyResult<T, string>;

const credentialsReader =
  <T>(
    secrets: Secrets,
    check: (credentials: string) => MoneyResult<T, { readonly kind: string }>,
  ): ReadCredentials<T> =>
  (bank) => {
    const text = secrets.text(bank.credentials_ref);
    const credentials = text.ok ? check(text.value) : text;
    return credentials.ok ? credentials : { ok: false, error: credentials.error.kind };
  };

/** The store key lives in this function only. */
async function openWithKey(secrets: Secrets, config: InstanceConfig): Promise<Step<Store>> {
  const path = secrets.path(config.store.path_ref);
  if (!path.ok) return refuse(formatSecretError(path.error));
  const key = secrets.key(config.store.key_ref, STORE_KEY_BYTES);
  if (!key.ok) return refuse(formatSecretError(key.error));
  try {
    const store = await openStore({
      path: path.value,
      key: key.value,
      busyTimeoutMs: STORE_BUSY_TIMEOUT_MS,
      maxScenarioBytes: MAX_SCENARIO_BYTES,
    });
    return store.ok ? store : refuse(storeLine(store.error.kind));
  } finally {
    // By now the store has made its own keys from it, or was never opened.
    key.value.fill(0);
  }
}

export type Ready = FactValues & {
  /** The caller closes it. */
  readonly store: Store;
  /** For an aggregator bank. */
  readonly readSigner: ReadCredentials<Signer>;
  /** For an SB1 bank: its client id and secret. */
  readonly readClient: ReadCredentials<Sb1Client>;
};

export async function openAll(io: ImportCommandIo, config: InstanceConfig): Promise<Step<Ready>> {
  const facts = readFacts(io, config);
  if (!facts.ok) return facts;
  const secrets = openSecrets(io.env, io.repoDir);
  if (!secrets.ok) return refuse(formatSecretError(secrets.error));
  const readSigner = credentialsReader(secrets.value, createSigner);
  const readClient = credentialsReader(secrets.value, createClient);
  // Last, so that nothing can fail between the opened store and the caller that closes it.
  const store = await openWithKey(secrets.value, config);
  if (!store.ok) return store;
  return { ok: true, value: { ...facts.value, store: store.value, readSigner, readClient } };
}
