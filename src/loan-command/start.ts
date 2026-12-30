// Steps 3 to 7 of the start (SPEC.md § Start of a command), in the SPEC's order; the first failure is the one reported.
// The only file of the module that reads secrets; none of them comes into a message.
import {
  configPathFromEnv,
  formatConfigIssues,
  type InstanceConfig,
  type LoanConfig,
  loadConfig,
} from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { type FactIndex, loadFacts } from "../facts/index.js";
import { formatSecretError, openSecrets } from "../secret-refs/index.js";
import { openStore, type Store } from "../store/index.js";
import { dayIn } from "./day.js";
import { MAX_SCENARIO_BYTES, STORE_BUSY_TIMEOUT_MS, STORE_KEY_BYTES } from "./limits.js";
import { FACTS_UNREADABLE, storeLine, UNKNOWN_LOAN, YEAR_NOT_OVER } from "./output.js";
import type { LoanCommandIo } from "./types.js";

/** Every failure is the lines of its message, without the prefix. */
export type Step<T> = MoneyResult<T, readonly string[]>;

const refuse = (
  ...lines: readonly string[]
): { readonly ok: false; readonly error: readonly string[] } => ({ ok: false, error: lines });

/** For `show` and `payments`. The caller closes `store`. */
export type ShowReady = {
  /** The configured loans, in config order. */
  readonly loans: readonly LoanConfig[];
  readonly facts: FactIndex;
  readonly store: Store;
};

/** The caller closes `store`. */
export type WithdrawReady = {
  readonly loan: LoanConfig;
  readonly timezone: string;
  readonly store: Store;
};

export type EnterReady = WithdrawReady & { readonly facts: FactIndex };

/** `loans` are all configured loans, also those outside the group. The caller closes `store`. */
export type YearEndReady = ShowReady & {
  /** The loans that the figures are for, in the order of the arguments. */
  readonly group: readonly LoanConfig[];
};

/** For `show` and `payments`. Null when no loan is configured: then no fact and no secret is read, and no store is opened. */
export async function startShow(io: LoanCommandIo): Promise<Step<ShowReady | null>> {
  const config = readConfig(io);
  if (!config.ok) return config;
  const { loans } = config.value;
  if (loans.length === 0) return { ok: true, value: null };
  const facts = readFacts(io);
  if (!facts.ok) return facts;
  const store = await open(io, config.value);
  return store.ok ? { ok: true, value: { loans, facts: facts.value, store: store.value } } : store;
}

export async function startEnter(io: LoanCommandIo, loanId: string): Promise<Step<EnterReady>> {
  const found = findLoan(io, loanId);
  if (!found.ok) return found;
  const { config, loan } = found.value;
  const facts = readFacts(io);
  if (!facts.ok) return facts;
  const store = await open(io, config);
  if (!store.ok) return store;
  const { timezone } = config.sync;
  return { ok: true, value: { loan, timezone, facts: facts.value, store: store.value } };
}

/** Reads no facts: a withdrawal needs no forecast. */
export async function startWithdraw(
  io: LoanCommandIo,
  loanId: string,
): Promise<Step<WithdrawReady>> {
  const found = findLoan(io, loanId);
  if (!found.ok) return found;
  const { config, loan } = found.value;
  const store = await open(io, config);
  if (!store.ok) return store;
  return { ok: true, value: { loan, timezone: config.sync.timezone, store: store.value } };
}

/** Steps 3 to 8 of § Start of `year-end`. An exception from `now` is not caught here. */
export async function startYearEnd(
  io: LoanCommandIo,
  year: string,
  loanIds: readonly string[],
): Promise<Step<YearEndReady>> {
  const config = readConfig(io);
  if (!config.ok) return config;
  const { loans, sync } = config.value;
  const group = loanIds.flatMap((loanId) => loans.find(({ id }) => id === loanId) ?? []);
  if (group.length !== loanIds.length) return refuse(UNKNOWN_LOAN);
  // Days in the form YYYY-MM-DD sort as text.
  if (dayIn(io.now(), sync.timezone) <= `${year}-12-31`) return refuse(YEAR_NOT_OVER);
  const facts = readFacts(io);
  if (!facts.ok) return facts;
  const store = await open(io, config.value);
  if (!store.ok) return store;
  return { ok: true, value: { loans, group, facts: facts.value, store: store.value } };
}

/** Step 3. */
function readConfig(io: LoanCommandIo): Step<InstanceConfig> {
  const path = configPathFromEnv(io.env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  return loaded.ok ? loaded : refuse(...formatConfigIssues(loaded.error).split("\n"));
}

/** Steps 3 and 4 of `enter` and `withdraw`. */
function findLoan(
  io: LoanCommandIo,
  loanId: string,
): Step<{ readonly config: InstanceConfig; readonly loan: LoanConfig }> {
  const config = readConfig(io);
  if (!config.ok) return config;
  const loan = config.value.loans.find(({ id }) => id === loanId);
  if (loan === undefined) return refuse(UNKNOWN_LOAN);
  return { ok: true, value: { config: config.value, loan } };
}

/** Step 5. */
function readFacts(io: LoanCommandIo): Step<FactIndex> {
  const facts = loadFacts(io.factsPath);
  return facts.ok ? facts : refuse(FACTS_UNREADABLE);
}

/** Steps 6 and 7. The store key lives in this function only. */
async function open(io: LoanCommandIo, config: InstanceConfig): Promise<Step<Store>> {
  const secrets = openSecrets(io.env, io.repoDir);
  if (!secrets.ok) return refuse(formatSecretError(secrets.error));
  const path = secrets.value.path(config.store.path_ref);
  if (!path.ok) return refuse(formatSecretError(path.error));
  const key = secrets.value.key(config.store.key_ref, STORE_KEY_BYTES);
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
