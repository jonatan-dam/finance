// The start of each command (SPEC.md § Start of a command, T074, T075, T077), with exactly the steps of its row in
// "Details (T077)", or for an SB1 bank in § The commands for an SB1 bank (T156, T178), in the SPEC's order. The first failure is the one reported. Nothing is requested or changed here.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { checkBank, consentValidUntil } from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Aspsp, EbOptions, Signer } from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1Client, Sb1LoginOptions, Sb1ReaderOptions } from "../adapters/sb1/index.js";
import type {
  BankConfig,
  EnableBankingConfig,
  InstanceConfig,
  Sb1Config,
} from "../config/index.js";
import { allFacts, asInteger, type FactIndex } from "../facts/index.js";
import type { ConsentRepository, Store } from "../store/index.js";
import {
  factLine,
  NEEDS_TERMINAL,
  noAccountLine,
  noBankKeyLine,
  noSb1SettingsLine,
  otherRouteLine,
  REDIRECT_PARAMETERS,
  setupLine,
  STOPPED,
  storeLine,
  UNKNOWN_BANK,
  unreadableLine,
} from "./output.js";
import { sb1LoginOptions } from "./sb1-options.js";
import { sb1ReaderOptions } from "./sb1-reader-options.js";
import {
  type ConfiguredBank,
  configuredBanks,
  open,
  openWithClient,
  openWithSigner,
  orClose,
  type ReadClient,
  readConfig,
  readFacts,
  readOptions,
  readRoute,
  type ReadSigner,
  refuse,
  refuseFact,
  type Step,
} from "./start-steps.js";
import { accessOf, consentOf, type Stored, type StoredAccess, type View } from "./stored-access.js";
import { type BankDocument, bankDocument, storedBankIds } from "./stored-changes.js";
import type { StoredConsent, StoredCurrent } from "./stored-document.js";
import type { ConsentCommandIo } from "./types.js";

/** One bank after the start of its command. The caller closes `store`. */
type BankReady = {
  readonly bankId: string;
  /** The configured accounts of the bank, in config order. */
  readonly accountIds: readonly string[];
  readonly timezone: string;
  readonly document: BankDocument;
  readonly store: Store;
};

/** What a command needs for its requests. */
type RequestSetup = { readonly options: EbOptions; readonly signer: Signer };

/** Step 3 for a bank that uses the aggregator, as far as `give` and `revoke` share it. */
function findBank(
  config: InstanceConfig,
  asked: string,
): Step<ConfiguredBank & { readonly adapterConfig: EnableBankingConfig }> {
  const route = readRoute(config);
  const found = route?.banks.find(({ bank }) => bank.id === asked);
  if (route === null || found === undefined) return refuse(UNKNOWN_BANK);
  return { ok: true, value: { ...found, adapterConfig: route.adapterConfig } };
}

/** Step 3 for a bank on either route. */
const findConfigured = (config: InstanceConfig, asked: string): ConfiguredBank | undefined =>
  configuredBanks(config).find(({ bank }) => bank.id === asked);

/** Steps 7 and 8, when a document that cannot be read or is of the other route is a refusal. */
async function loadStored<Document extends object>(
  io: ConsentCommandIo,
  bankId: string,
  document: BankDocument,
  view: View<Document>,
): Promise<Step<Document>> {
  const stored = await document.load();
  if (!stored.ok) return refuse(unreadableLine(bankId, stored.error));
  const value = view(stored.value);
  if (value === "other-route") return refuse(otherRouteLine(bankId));
  return io.stopped() ? refuse(STOPPED) : { ok: true, value };
}

// ---- give ----

export type GiveConsentReady = BankReady &
  RequestSetup & {
    readonly route: "aggregator";
    readonly aspsp: Aspsp;
    readonly redirectUrl: string;
    /** The `now` that `validUntil` was computed from. */
    readonly startedAt: Date;
    /** The end that is asked for. */
    readonly validUntil: Date;
    /** The consent in use at the start, also when it has expired. */
    readonly earlier: StoredCurrent | null;
  };
/** For an SB1 bank. The run uses these options to its end. */
export type GiveAccessReady = BankReady & {
  readonly route: "sb1";
  readonly redirectUrl: string;
  readonly loginOptions: Sb1LoginOptions;
  readonly readerOptions: Sb1ReaderOptions;
  readonly client: Sb1Client;
  readonly startedAt: Date;
  /** The access in use at the start, also when it has expired. */
  readonly earlier: StoredAccess["current"];
};
export type GiveReady = GiveConsentReady | GiveAccessReady;

const MAX_DAYS_FACT = "psd2.consent.max_days";
/** The parameters that the pasted address is read by. */
const OWN_PARAMETERS = ["state", "code", "error"];

/** True when a pasted address could never be read. */
function hasOwnParameter(redirectUrl: string): boolean {
  const query = new URL(redirectUrl).searchParams;
  return OWN_PARAMETERS.some((name) => query.has(name));
}

type GiveSetup = Pick<GiveConsentReady, "aspsp" | "redirectUrl" | "accountIds"> & {
  readonly bank: BankConfig;
  readonly adapterConfig: EnableBankingConfig;
  readonly consentDays: number;
};

/** Step 3 of `give`. */
function checkGiveBank(config: InstanceConfig, asked: string): Step<GiveSetup> {
  const found = findBank(config, asked);
  if (!found.ok) return found;
  const { bank, accountIds, adapterConfig } = found.value;
  const { aspsp } = bank;
  // `loadConfig` makes sure of it for a bank on this route; the types do not say so.
  if (aspsp === undefined) return refuse(UNKNOWN_BANK);
  const profile = checkBank(bank, config.profiles);
  if (!profile.ok) return refuse(setupLine(bank.id, profile.error.kind));
  if (accountIds.length === 0) return refuse(noAccountLine(bank.id));
  const redirectUrl = adapterConfig.redirect_url;
  if (hasOwnParameter(redirectUrl)) return refuse(REDIRECT_PARAMETERS);
  const consentDays = profile.value.consent_days;
  return { ok: true, value: { bank, aspsp, redirectUrl, accountIds, adapterConfig, consentDays } };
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

/** Step 4 of `give`. */
function readGiveFacts(
  io: ConsentCommandIo,
  { bank, adapterConfig, consentDays }: GiveSetup,
): Step<Pick<GiveConsentReady, "options" | "startedAt" | "validUntil">> {
  const read = readOptions(io, adapterConfig);
  if (!read.ok) return read;
  const { facts, options } = read.value;
  const maxDays = readMaxDays(facts);
  if (!maxDays.ok) return maxDays;
  const startedAt = io.now();
  const validUntil = consentValidUntil(startedAt, consentDays, maxDays.value);
  if (!validUntil.ok) return refuse(setupLine(bank.id, validUntil.error.kind));
  return { ok: true, value: { options, startedAt, validUntil: validUntil.value } };
}

export async function startGive(io: ConsentCommandIo, asked: string): Promise<Step<GiveReady>> {
  if (!io.interactive) return refuse(NEEDS_TERMINAL);
  const config = readConfig(io);
  if (!config.ok) return config;
  const configured = findConfigured(config.value, asked);
  if (configured?.bank.adapter === "sb1") return startGiveAccess(io, config.value, configured);
  const setup = checkGiveBank(config.value, asked);
  if (!setup.ok) return setup;
  const facts = readGiveFacts(io, setup.value);
  if (!facts.ok) return facts;
  const { bank, aspsp, redirectUrl, accountIds } = setup.value;
  const opened = await openWithSigner(io, config.value, bank);
  if (!opened.ok) return opened;
  const { store, signer } = opened.value;
  return orClose(store, async () => {
    const document = bankDocument(store.consents, bank.id, () => io.now());
    const stored = await loadStored(io, bank.id, document, consentOf);
    if (!stored.ok) return stored;
    const value: GiveReady = {
      ...facts.value,
      route: "aggregator",
      bankId: bank.id,
      aspsp,
      redirectUrl,
      earlier: stored.value.current,
      accountIds,
      timezone: config.value.sync.timezone,
      signer,
      document,
      store,
    };
    return { ok: true, value };
  });
}

/** Step 4 of `give` for an SB1 bank. Every fact is read here, so an unknown one stops `give` before the user logs in. */
function readAccessOptions(
  io: ConsentCommandIo,
  config: Sb1Config,
  bank: BankConfig,
): Step<Pick<GiveAccessReady, "loginOptions" | "readerOptions">> {
  const facts = readFacts(io);
  if (!facts.ok) return facts;
  const login = sb1LoginOptions(facts.value, config, bank);
  if (!login.ok)
    return login.error.kind === "bank-key-missing"
      ? refuse(noBankKeyLine(bank.id))
      : refuseFact(login.error);
  const reader = sb1ReaderOptions(facts.value, config);
  if (!reader.ok) return refuseFact(reader.error);
  return { ok: true, value: { loginOptions: login.value, readerOptions: reader.value } };
}

/** `give` for an SB1 bank, from the second check of step 3 on. */
async function startGiveAccess(
  io: ConsentCommandIo,
  config: InstanceConfig,
  { bank, accountIds }: ConfiguredBank,
): Promise<Step<GiveReady>> {
  if (accountIds.length === 0) return refuse(noAccountLine(bank.id));
  const adapterConfig = config.adapters.sb1;
  if (adapterConfig === undefined) return refuse(noSb1SettingsLine(bank.id));
  const redirectUrl = adapterConfig.redirect_url;
  if (hasOwnParameter(redirectUrl)) return refuse(REDIRECT_PARAMETERS);
  const options = readAccessOptions(io, adapterConfig, bank);
  if (!options.ok) return options;
  const startedAt = io.now();
  const opened = await openWithClient(io, config, bank);
  if (!opened.ok) return opened;
  const { store, client } = opened.value;
  return orClose(store, async () => {
    const document = bankDocument(store.consents, bank.id, () => io.now());
    const stored = await loadStored(io, bank.id, document, accessOf);
    if (!stored.ok) return stored;
    const value: GiveReady = {
      ...options.value,
      route: "sb1",
      bankId: bank.id,
      redirectUrl,
      startedAt,
      earlier: stored.value.current,
      accountIds,
      timezone: config.sync.timezone,
      client,
      document,
      store,
    };
    return { ok: true, value };
  });
}

// ---- status ----

/** What `--check` needs. The credentials of a bank are read just before its first request. */
export type CheckSetup = { readonly options: EbOptions; readonly readSigner: ReadSigner };
/** The same for an SB1 bank. The facts too are read just before its request, so nothing here can be a refusal. */
export type Sb1CheckSetup = {
  readonly consents: ConsentRepository;
  /** `adapters.sb1`; the config need not have it. */
  readonly config: Sb1Config | undefined;
  readonly readClient: ReadClient;
};

/** A bank with the setup of its own route; `check` is null for a plain `status`. */
export type StatusBank = ConfiguredBank &
  (
    | { readonly route: "aggregator"; readonly check: CheckSetup | null }
    | { readonly route: "sb1"; readonly check: Sb1CheckSetup | null }
  );

export type StatusReady = {
  /** The banks of both routes, in config order. */
  readonly banks: readonly StatusBank[];
  readonly timezone: string;
  readonly store: Store;
};

export async function startStatus(
  io: ConsentCommandIo,
  withCheck: boolean,
): Promise<Step<StatusReady>> {
  const config = readConfig(io);
  if (!config.ok) return config;
  const route = readRoute(config.value);
  const facts = withCheck && route !== null ? readOptions(io, route.adapterConfig) : null;
  if (facts !== null && !facts.ok) return facts;
  const opened = await open(io, config.value);
  if (!opened.ok) return opened;
  const { store, readSigner, readClient } = opened.value;
  const check = facts === null ? null : { options: facts.value.options, readSigner };
  const sb1Check = withCheck
    ? { consents: store.consents, config: config.value.adapters.sb1, readClient }
    : null;
  // eslint-disable-next-line @typescript-eslint/require-await -- a throw from `stopped` must close the store too
  return orClose(store, async () => {
    if (io.stopped()) return refuse(STOPPED);
    const value: StatusReady = {
      banks: configuredBanks(config.value).map((one) =>
        one.bank.adapter === "sb1"
          ? { ...one, route: "sb1", check: sb1Check }
          : { ...one, route: "aggregator", check },
      ),
      timezone: config.value.sync.timezone,
      store,
    };
    return { ok: true, value };
  });
}

// ---- revoke ----

/** `stored` is the document at the start. */
export type RevokeConsentReady = BankReady &
  RequestSetup & { readonly route: "aggregator"; readonly stored: StoredConsent };
/** For an SB1 bank: nothing is sent, so there are no options and no credentials. */
export type RevokeAccessReady = BankReady & {
  readonly route: "sb1";
  readonly stored: StoredAccess;
};
export type RevokeReady = RevokeConsentReady | RevokeAccessReady;

export async function startRevoke(io: ConsentCommandIo, asked: string): Promise<Step<RevokeReady>> {
  const config = readConfig(io);
  if (!config.ok) return config;
  const configured = findConfigured(config.value, asked);
  if (configured?.bank.adapter === "sb1") return startRevokeAccess(io, config.value, configured);
  const found = findBank(config.value, asked);
  if (!found.ok) return found;
  const { bank, accountIds, adapterConfig } = found.value;
  const facts = readOptions(io, adapterConfig);
  if (!facts.ok) return facts;
  const opened = await openWithSigner(io, config.value, bank);
  if (!opened.ok) return opened;
  const { store, signer } = opened.value;
  return orClose(store, async () => {
    const document = bankDocument(store.consents, bank.id, () => io.now());
    const stored = await loadStored(io, bank.id, document, consentOf);
    if (!stored.ok) return stored;
    const value: RevokeReady = {
      route: "aggregator",
      bankId: bank.id,
      accountIds,
      timezone: config.value.sync.timezone,
      options: facts.value.options,
      signer,
      stored: stored.value,
      document,
      store,
    };
    return { ok: true, value };
  });
}

/** `revoke` for an SB1 bank, from step 5 on. */
async function startRevokeAccess(
  io: ConsentCommandIo,
  config: InstanceConfig,
  { bank, accountIds }: ConfiguredBank,
): Promise<Step<RevokeReady>> {
  const opened = await open(io, config);
  if (!opened.ok) return opened;
  const { store } = opened.value;
  return orClose(store, async () => {
    const document = bankDocument(store.consents, bank.id, () => io.now());
    const stored = await loadStored(io, bank.id, document, accessOf);
    if (!stored.ok) return stored;
    const value: RevokeReady = {
      route: "sb1",
      bankId: bank.id,
      accountIds,
      timezone: config.sync.timezone,
      stored: stored.value,
      document,
      store,
    };
    return { ok: true, value };
  });
}

export type ForgetReady = Pick<BankReady, "bankId" | "timezone" | "document" | "store"> & {
  /** The document at the start, of either route; null when it is not valid. */
  readonly stored: Stored | null;
};

/** The form of a bank id in the config and the store. */
const BANK_ID = /^[a-z0-9][a-z0-9-]*$/;

export async function startForget(io: ConsentCommandIo, asked: string): Promise<Step<ForgetReady>> {
  const config = readConfig(io);
  if (!config.ok) return config;
  const isConfigured = findConfigured(config.value, asked) !== undefined;
  if (!isConfigured && !BANK_ID.test(asked)) return refuse(UNKNOWN_BANK);
  const opened = await open(io, config.value);
  if (!opened.ok) return opened;
  const { store } = opened.value;
  return orClose(store, async () => {
    if (!isConfigured) {
      const ids = await storedBankIds(store.consents);
      if (!ids.ok) return refuse(storeLine(ids.error));
      if (!ids.value.includes(asked)) return refuse(UNKNOWN_BANK);
    }
    const document = bankDocument(store.consents, asked, () => io.now());
    const stored = await document.load();
    // Without a revision from the store the document cannot be replaced.
    if (!stored.ok && stored.error === "storage")
      return refuse(unreadableLine(asked, stored.error));
    if (io.stopped()) return refuse(STOPPED);
    const value: ForgetReady = {
      bankId: asked,
      timezone: config.value.sync.timezone,
      stored: stored.ok ? stored.value : null,
      document,
      store,
    };
    return { ok: true, value };
  });
}
