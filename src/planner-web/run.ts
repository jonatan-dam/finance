// The composition root (SPEC § Startup, T032; plan D6–D11): builds the page from the instance config and
// serves it until the stop signal. Messages name rules, kinds and secret names only, never a value.

import {
  configPathFromEnv,
  formatConfigIssues,
  type InstanceConfig,
  loadConfig,
} from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { type FactsData, formatFactsIssues, loadData, pinnedTables } from "../facts/index.js";
import { baselineDebts, buildBaseline, readBaselineData } from "../planner-baseline/index.js";
import { formatSecretError, openSecrets } from "../secret-refs/index.js";
import {
  type AccessLinkFile,
  createAccessLinkFile,
  createBaselineSource,
  loadWithholdingTables,
  openStore,
  type Store,
} from "../store/index.js";
import {
  parseWithholdingTables,
  type WithholdingRules,
  withholdingRules,
  type WithholdingTables,
} from "../tax/index.js";
import { dayIn, daysBefore } from "./day.js";
import { createPlannerWeb } from "./handler.js";
import {
  MAX_BASELINE_BYTES,
  MAX_SCENARIO_BYTES,
  STORE_BUSY_TIMEOUT_MS,
  STORE_KEY_BYTES,
} from "./limits.js";
import { fail, ok } from "./rules.js";
import { startServer } from "./server.js";
import { settingsFromConfig } from "./settings.js";
import type { AbsentItem, CardBalance, ShownCard, StoredBaselineSource } from "./types.js";

/** Everything the composition root takes from the process; injected so tests need no real one. */
export type RunIo = {
  /** Only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Absolute path of the repository's `data` directory; does not depend on the working directory. */
  readonly dataDir: string;
  /** Absolute path of the repository; a secrets directory inside it is refused. */
  readonly repoDir: string;
  /** Whether stdout is a terminal. */
  readonly stdoutIsTerminal: boolean;
  /** Writes one line to stdout. Only access links go here. */
  readonly out: (line: string) => void;
  /** Writes one line to stderr: errors, warnings, the ready line and the request log. */
  readonly err: (line: string) => void;
  /** Resolves at the first stop signal. */
  readonly stopped: Promise<void>;
  readonly now: () => number;
  readonly randomBytes: (n: number) => Uint8Array;
};

type Err = RunIo["err"];
type Closer = () => void | Promise<void>;
type LinkResult = ReturnType<AccessLinkFile["write"]>;

/** Writes an error or a warning: each line of `text` gets the prefix. */
function report(err: Err, text: string): void {
  for (const line of text.split("\n")) err(`finance: ${line}`);
}

/** Reports an error and gives the exit code 1. */
export function refuse(err: Err, text: string): 1 {
  report(err, text);
  return 1;
}

/** The fixed message for an unexpected exception. Never throws, even when `err` was what threw. */
export function refuseUnexpected(err: Err): 1 {
  try {
    return refuse(err, "unexpected error");
  } catch {
    return 1;
  }
}

/** Where access links go: the terminal, else the private file, else nowhere (null). Touches no disk. */
function linkDestination(io: RunIo, file: string | undefined): AccessLinkFile | null {
  if (io.stdoutIsTerminal)
    return {
      write(link) {
        io.out(link);
        return ok(null);
      },
      remove: () => ok(null),
    };
  return file === undefined ? null : createAccessLinkFile({ path: file });
}

type LinkSender = {
  /** Holds the link back until `release`; after that it delivers each one, and after `close` none. */
  announce(link: string): void;
  /** Delivers the link held back. */
  release(): LinkResult;
  close(): void;
};

function createLinkSender(destination: AccessLinkFile, err: Err): LinkSender {
  let state: "hold" | "deliver" | "closed" = "hold";
  let held: string | null = null;
  const warn = (result: LinkResult): void => {
    if (!result.ok) report(err, `warning: access link file: ${result.error.kind}`);
  };
  return {
    announce(link) {
      if (state === "hold") held = link;
      else if (state === "deliver") warn(destination.write(link));
    },
    release() {
      if (held === null) throw new Error("no access link to deliver");
      state = "deliver";
      return destination.write(held);
    },
    close() {
      // A login that is still in flight must not write the file again after it is removed.
      state = "closed";
      warn(destination.remove());
    },
  };
}

/** The tables in `dir`, or the reason why there are none. Never downloads them. */
async function loadTables(
  data: FactsData,
  year: number,
  dir: string,
): Promise<MoneyResult<WithholdingTables, string>> {
  const pinned = pinnedTables(data.facts, year);
  if (!pinned.ok) return fail(pinned.error.kind);
  // Only the kind goes on: the errors of store also carry a path.
  const text = await loadWithholdingTables(dir, pinned.value);
  if (!text.ok) return fail(text.error.kind);
  const tables = parseWithholdingTables(text.value, year);
  return tables.ok ? tables : fail(tables.error.kind);
}

/** Step 6. Gives warnings only; without rules the planner reports an error for each gross income. */
async function buildRules(
  err: Err,
  data: FactsData,
  { tax, store }: InstanceConfig,
): Promise<WithholdingRules | null> {
  const year = tax.income_year;
  let tables: WithholdingTables | null = null;
  if (store.tables_dir !== undefined) {
    const loaded = await loadTables(data, year, store.tables_dir);
    if (loaded.ok) tables = loaded.value;
    else report(err, `warning: withholding tables not loaded (${loaded.error})`);
  }
  const rules = withholdingRules(data, year, tables);
  if (rules.ok) return rules.value;
  report(err, `warning: withholding rules not available (${rules.error.kind})`);
  return null;
}

/** The label of the rule, or the nickname of the loan. An id is unique only within its own list. */
function absentLabel(
  { loans, planner_baseline: rules }: InstanceConfig,
  { list, id }: AbsentItem,
): string {
  const lists = {
    incomes: rules?.incomes,
    debts: loans.map((loan) => ({ id: loan.id, label: loan.nickname })),
    fixedCosts: rules?.fixed_costs,
    categories: rules?.categories,
  };
  const found = lists[list]?.find((entry) => entry.id === id);
  if (found === undefined) throw new Error("an absent item is not in the config");
  return found.label;
}

/** The card with the `nickname` and `on_budget` of its account. */
function shownCard({ accounts }: InstanceConfig, card: CardBalance): ShownCard {
  const account = accounts.find(({ id }) => id === card.accountId);
  if (account === undefined) throw new Error("a card balance is not in the config");
  return { ...card, label: account.nickname, onBudget: account.on_budget };
}

/** The baseline from stored data (SPEC § Baseline from stored data, Startup and reading). Only reads the store. */
function storedSource(
  store: Store,
  config: InstanceConfig,
  { facts }: FactsData,
  days: number,
  now: () => number,
): StoredBaselineSource {
  return async (manual) => {
    const today = dayIn(now(), config.sync.timezone);
    const oldBefore = daysBefore(today, days);
    const data = await readBaselineData(store, config);
    if (!data.ok) return data;
    const { accounts, loans } = data.value;
    const debts = baselineDebts(config.loans, loans, facts, today);
    const built = buildBaseline({ config, accounts, debts, manual, today });
    if (!built.ok) return built;
    const absent = built.value.absent.map((item) => ({
      ...item,
      label: absentLabel(config, item),
    }));
    const cards = data.value.cards.map((card) => shownCard(config, card));
    return ok({ ...built.value, absent, age: { days, oldBefore }, cards });
  };
}

/** The steps of § Startup, in order. Pushes a closer for each thing it opens; the caller runs them. */
async function serve(io: RunIo, closers: Closer[]): Promise<0 | 1> {
  const { env, err } = io;

  // 1. Config
  const configPath = configPathFromEnv(env);
  if (!configPath.ok) return refuse(err, formatConfigIssues(configPath.error));
  const loaded = loadConfig(configPath.value);
  if (!loaded.ok) return refuse(err, formatConfigIssues(loaded.error));
  const config = loaded.value;

  // 2. Page settings
  const page = settingsFromConfig(config);
  if (page === null) return refuse(err, "planner_web is not configured");

  // 3. Link destination
  const destination = linkDestination(io, config.planner_web?.access_link_file);
  if (destination === null)
    return refuse(err, "stdout is not a terminal and planner_web.access_link_file is not set");

  // 4. Secrets: all three are tried, so that every problem is reported
  const secrets = openSecrets(env, io.repoDir);
  if (!secrets.ok) return refuse(err, formatSecretError(secrets.error));
  const storePath = secrets.value.path(config.store.path_ref);
  const key = secrets.value.key(config.store.key_ref, STORE_KEY_BYTES);
  const baselinePath = secrets.value.path(page.baselinePathRef);
  if (!storePath.ok || !key.ok || !baselinePath.ok) {
    const problems = [storePath, key, baselinePath].flatMap((secret) =>
      secret.ok ? [] : [formatSecretError(secret.error)],
    );
    return refuse(err, problems.join("\n"));
  }

  // 5. Facts
  const data = loadData(io.dataDir);
  if (!data.ok) return refuse(err, formatFactsIssues(data.error));

  // 6. Withholding rules
  const rules = await buildRules(err, data.value, config);

  // 7. Store
  let opened: Awaited<ReturnType<typeof openStore>>;
  try {
    opened = await openStore({
      path: storePath.value,
      key: key.value,
      busyTimeoutMs: STORE_BUSY_TIMEOUT_MS,
      maxScenarioBytes: MAX_SCENARIO_BYTES,
    });
  } finally {
    key.value.fill(0);
  }
  if (!opened.ok) return refuse(err, `store: ${opened.error.kind}`);
  const store = opened.value;
  closers.push(() => {
    store.close();
  });

  // 8. Page
  const links = createLinkSender(destination, err);
  closers.push(() => {
    links.close();
  });
  const option = config.planner_web?.stored_baseline;
  const web = createPlannerWeb({
    scenarios: store.scenarios,
    investmentEntries: store.investmentEntries,
    baseline: createBaselineSource({ path: baselinePath.value, maxBytes: MAX_BASELINE_BYTES }),
    ...(option === undefined
      ? {}
      : { stored: storedSource(store, config, data.value, option.old_after_days, io.now) }),
    context: { data: data.value, withholdingRules: rules },
    options: page.options,
    settings: page.settings,
    now: io.now,
    today: () => dayIn(io.now(), config.sync.timezone),
    randomBytes: io.randomBytes,
    announce: (link) => {
      links.announce(link);
    },
    log: ({ method, route, status, event }) => {
      err(JSON.stringify({ method, route, status, event }));
    },
  });
  web.start();

  // 9. Server
  const server = await startServer(web, page.settings);
  if (!server.ok) return refuse(err, `cannot listen on the configured port (${server.error.code})`);
  closers.push(() => server.value.close());

  // 10. Link
  const delivered = links.release();
  if (!delivered.ok) return refuse(err, `access link file: ${delivered.error.kind}`);
  err("Planner page is ready");

  await io.stopped;
  return 0;
}

/** Starts the page and serves until `stopped`; resolves with the exit code. Never rejects. */
export async function runPlannerWeb(io: RunIo): Promise<0 | 1> {
  const closers: Closer[] = [];
  let result: 0 | 1;
  try {
    result = await serve(io, closers);
  } catch {
    result = refuseUnexpected(io.err);
  }
  // The stop order of the SPEC: server, link file, store. Each runs even if another one throws.
  for (const close of closers.reverse()) {
    try {
      await close();
    } catch {
      result = refuseUnexpected(io.err);
    }
  }
  return result;
}
