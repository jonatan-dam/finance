// One bank on the SB1 route (SPEC.md § One SB1 bank), and whether it needs a new login after the run (§ Lines and exit
// codes of the SB1 route). A problem is written when it is found; its line holds ids, a number or a kind only. The
// access token passes through `access` to the route and is not looked at here.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { checkBank, createSb1Login, createSb1Reader } from "../adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type {
  Sb1Client,
  Sb1LogEntry,
  Sb1LoginOptions,
  Sb1ReaderOptions,
} from "../adapters/sb1/index.js";
import type { BankConfig, BankProfile, Sb1Config } from "../config/index.js";
import {
  readSb1Consent,
  refreshSb1Access,
  sb1LoginOptions,
  sb1ReaderOptions,
} from "../consent-command/index.js";
import type { MoneyResult } from "../core/index.js";
import { allFacts, asText, type FactIndex } from "../facts/index.js";
import { type AccountOutcome, createSb1Route } from "../ingest/index.js";
import type { BankAccounts, BankSetup, PreparedBank } from "./bank-setup.js";
import {
  bankFactLine,
  callLine,
  credentialsLine,
  forgetAndLoginLine,
  newLoginLine,
  noBankKeyLine,
  noSettingsLine,
  overlapLine,
  setupLine,
  unreadableLine,
} from "./output.js";

/**
 * Passed to `checkBank` when the login has no options: the lowest number that the setting allows. A stand-in and no
 * default for the fact: it only fills `consent_days`, which nothing in an import reads, and the bank then has a problem
 * of step 2, so that nothing is sent for it.
 */
const STAND_IN_REFRESH_TOKEN_DAYS = 1;

const PENDING_FACT = "sb1.personal_client.pending_transactions";
/** How the fact begins when an answer lists every pending item (src/adapters/sb1/SPEC.md § Fact of the parser). */
const ALL_PENDING = "yes, all";

/** False too when the fact is unknown or not there; then no pending item counts as vanished. */
function pendingComplete(facts: FactIndex): boolean {
  // Not getFact, which throws: the facts file is input.
  const fact = allFacts(facts).find(({ id }) => id === PENDING_FACT);
  // The unit is checked apart, because asText also takes an account number.
  if (fact?.unit !== "text") return false;
  const text = asText(fact);
  return text.ok && text.value.startsWith(ALL_PENDING);
}

// ---- Settings and facts (step 2) ----

type FactError = { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string };

const factProblem = (bankId: string, { kind, id }: FactError): string =>
  bankFactLine(bankId, id, kind === "fact-unknown" ? "unknown" : "invalid");

type LoginSetup = { readonly settings: Sb1Config; readonly options: Sb1LoginOptions };

/** The error is the line of the problem. */
function loginSetup(
  { config, ready }: BankSetup,
  bank: BankConfig,
): MoneyResult<LoginSetup, string> {
  const settings = config.adapters.sb1;
  if (settings === undefined) return { ok: false, error: noSettingsLine(bank.id) };
  const options = sb1LoginOptions(ready.facts, settings, bank);
  if (options.ok) return { ok: true, value: { settings, options: options.value } };
  const { error } = options;
  return {
    ok: false,
    error: error.kind === "bank-key-missing" ? noBankKeyLine(bank.id) : factProblem(bank.id, error),
  };
}

// ---- The route (step 5) ----

type RouteInput = Parameters<typeof createSb1Route>[0];
/** What a route sends requests with, and for which accounts. */
type Connection = Pick<RouteInput, "reader" | "access" | "consentId" | "links">;

const rejects = (): Promise<never> => Promise.reject(new Error("the bank has a problem"));
/** For a bank with a problem: no request and no refresh can leave for it, whatever the run does. */
const NO_CONNECTION: Connection = {
  reader: { fetchAccount: rejects },
  access: rejects,
  consentId: null,
  links: [],
};

function routeWith(
  { io, config, fetch, ready }: BankSetup,
  profile: BankProfile,
  connection: Connection,
): ReturnType<typeof createSb1Route> {
  return createSb1Route({
    ...connection,
    now: () => io.now(),
    profile,
    ingest: config.ingest,
    parseRules: { pendingComplete: pendingComplete(ready.facts) },
    overlapDays: fetch.overlap_days,
  });
}

type Credentials = {
  readonly client: Sb1Client;
  readonly login: Sb1LoginOptions;
  readonly reader: Sb1ReaderOptions;
};

/** The bank's own reader and access. `onAccess` is told that there is an access token, and nothing about it. */
function connect(
  { io, http, err, ready }: BankSetup,
  bankId: string,
  credentials: Credentials,
  onAccess: () => void,
): Pick<Connection, "reader" | "access"> {
  const now = (): Date => io.now();
  const sleep = (ms: number): Promise<void> => io.sleep(ms);
  const randomBytes = (count: number): Uint8Array => io.randomBytes(count);
  const log = (entry: Sb1LogEntry): void => {
    err(callLine(entry));
  };
  const login = createSb1Login({ http, client: credentials.client, now, log }, credentials.login);
  const deps = { consents: ready.store.consents, login, now, sleep, randomBytes };
  return {
    reader: createSb1Reader({ http, sleep, log }, credentials.reader),
    access: async (consentId) => {
      const access = await refreshSb1Access(deps, bankId, consentId);
      if (access.ok) onAccess();
      return access;
    },
  };
}

// ---- A new login (§ Lines and exit codes of the SB1 route) ----

/** What is known about the bank besides the outcomes of its accounts. */
type BankState = {
  readonly hasProblem: boolean;
  /** Step 4 found a stored document that is not valid. */
  readonly storedInvalid: boolean;
  /** This command got an access token for the bank. */
  readonly gotAccess: boolean;
};

function loginLine(
  bankId: string,
  { hasProblem, storedInvalid, gotAccess }: BankState,
  outcomes: readonly AccountOutcome[],
): string | null {
  const skipped = (reason: "no-consent" | "consent-expired"): boolean =>
    outcomes.some(({ fetch }) => fetch.kind === "skipped" && fetch.reason === reason);
  const failed = (code: string): boolean =>
    outcomes.some(
      ({ fetch }) =>
        fetch.kind === "attempted" && (fetch.transactions === code || fetch.balances === code),
    );

  if (failed("access-stored-invalid") || (storedInvalid && skipped("no-consent")))
    return forgetAndLoginLine(bankId);
  const isNeeded =
    failed("consent-expired") ||
    (!hasProblem && skipped("no-consent")) ||
    // After a refresh the end that the run read can pass although it has moved; the next run then goes on.
    (!gotAccess && skipped("consent-expired"));
  return isNeeded ? newLoginLine(bankId) : null;
}

// ---- All steps ----

/** Steps 1 to 5 for one bank; null when it is left out of the run. */
export async function prepareSb1Bank(
  setup: BankSetup,
  { bank, accountIds }: BankAccounts,
): Promise<PreparedBank | null> {
  const { config, ready, err } = setup;
  // Worked out first, because the profile needs a value from it; its problem is told only in step 2.
  const login = loginSetup(setup, bank);

  // Step 1.
  const refreshTokenDays = login.ok
    ? login.value.options.refreshTokenDays
    : STAND_IN_REFRESH_TOKEN_DAYS;
  const profile = checkBank(bank, config.profiles, refreshTokenDays);
  if (!profile.ok) {
    err(setupLine(bank.id, profile.error.kind));
    return null;
  }
  const closedRoute = routeWith(setup, profile.value, NO_CONNECTION);
  if (!closedRoute.ok) {
    err(overlapLine(bank.id, closedRoute.error.needed));
    return null;
  }
  /** The bank still goes to the run, so that a response left from an earlier one is imported. */
  const afterProblem = (storedInvalid: boolean): PreparedBank => ({
    bank: {
      bankId: bank.id,
      consent: null,
      route: closedRoute.value,
      accounts: accountIds.map((accountId) => ({ accountId, linked: false })),
    },
    hasProblem: true,
    loginLine: (outcomes) =>
      loginLine(bank.id, { hasProblem: true, storedInvalid, gotAccess: false }, outcomes),
  });

  // Step 2.
  if (!login.ok) {
    err(login.error);
    return afterProblem(false);
  }
  const reader = sb1ReaderOptions(ready.facts, login.value.settings);
  if (!reader.ok) {
    err(factProblem(bank.id, reader.error));
    return afterProblem(false);
  }

  // Steps 3 and 4. The second also after a problem in the first, so that both are told.
  const client = ready.readClient(bank);
  if (!client.ok) err(credentialsLine(bank.id, client.error));
  const stored = await readSb1Consent(ready.store.consents, bank.id, accountIds);
  if (!stored.ok) err(unreadableLine(bank.id, stored.error.kind));
  if (!client.ok || !stored.ok)
    return afterProblem(!stored.ok && stored.error.kind === "stored-invalid");

  // Step 5.
  const { consent, links } = stored.value;
  let gotAccess = false;
  const connection = connect(
    setup,
    bank.id,
    { client: client.value, login: login.value.options, reader: reader.value },
    () => {
      gotAccess = true;
    },
  );
  const route = routeWith(setup, profile.value, {
    ...connection,
    consentId: consent === null ? null : consent.id,
    links,
  });
  // Step 1 made a route with the same profile and overlap.
  if (!route.ok) throw new Error("the overlap was already checked");
  const linked = new Set(links.map((link) => link.accountId));
  return {
    bank: {
      bankId: bank.id,
      consent,
      route: route.value,
      accounts: accountIds.map((accountId) => ({ accountId, linked: linked.has(accountId) })),
    },
    hasProblem: false,
    loginLine: (outcomes) =>
      loginLine(bank.id, { hasProblem: false, storedInvalid: false, gotAccess }, outcomes),
  };
}
