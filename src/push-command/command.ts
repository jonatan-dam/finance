// `runPushCommand` (SPEC.md § Push command): arguments, config, records file (only with `--records`),
// secrets, store, saved lists, stored records (only without it), client, `runPush`, saves, summary and
// exit code. Never rejects. Everything from the process is injected; the module reaches the disk only
// through config, secret-refs and store.
import {
  type ActualClient,
  type PushLogEntry,
  type PushRun,
  type PushRunAccount,
  runPush,
} from "../actual-sync/index.js";
import {
  type AccountConfig,
  type ConfigLoadError,
  configPathFromEnv,
  formatConfigIssues,
  type InstanceConfig,
  loadConfig,
} from "../config/index.js";
import { storedRecords } from "../ingest/index.js";
import { readStoredBalances } from "../reconcile/index.js";
import { formatSecretError, openSecrets } from "../secret-refs/index.js";
import { openStore, type PushedListRepository, type Store } from "../store/index.js";
import { parseArguments } from "./arguments.js";
import { compareBalancesInActual, needsAttention, type ReadForBalance } from "./balances.js";
import { MAX_SCENARIO_BYTES, STORE_BUSY_TIMEOUT_MS, STORE_KEY_BYTES } from "./limits.js";
import {
  balanceLine,
  callLine,
  ERR_PREFIX,
  NOTHING_MAPPED,
  runProblemLines,
  safeWriter,
  STOPPED,
  STOPPED_BEFORE_RUN,
  summaryLines,
  UNEXPECTED,
} from "./output.js";
import { type AccountRecords, readRecords } from "./records.js";
import type { PushCommandIo } from "./types.js";

type Code = 0 | 1 | 2;
type Line = (line: string) => void;

/** State shared with the stop-signal handler, which is registered once at the start. */
type Signal = {
  signalled: boolean;
  /** Set while `runPush` runs: closes the client at once. */
  onSignal: (() => void) | null;
};

/** What the command needs after step 9. */
type Prepared = {
  readonly config: InstanceConfig;
  readonly mode: "push" | "preview";
  readonly records: ReadonlyMap<string, AccountRecords>;
  /** Mapped accounts whose stored records cannot be read; they are not given to `runPush`. */
  readonly leftOut: ReadonlySet<string>;
  readonly saved: ReadonlyMap<string, readonly string[]>;
  readonly lists: PushedListRepository;
  /** What the balances are compared with; null when nothing is compared (a preview, or `--records`). */
  readonly balances: ReadonlyMap<string, ReadForBalance> | null;
  readonly showAmounts: boolean;
};

const NO_RECORDS: AccountRecords = { records: [], positions: [] };

/**
 * Pushes or previews the stored records, or those of the records file with `--records`; resolves with
 * the exit code. Never rejects.
 */
export async function runPushCommand(io: PushCommandIo): Promise<Code> {
  const out = safeWriter((line) => {
    io.out(line);
  });
  const err = safeWriter((line) => {
    io.err(line);
  }, ERR_PREFIX);
  const signal: Signal = { signalled: false, onSignal: null };
  try {
    Promise.resolve(io.stopped).then(
      () => {
        signal.signalled = true;
        try {
          signal.onSignal?.();
        } catch {
          // the run's own result tells what happened
        }
      },
      () => undefined,
    );
  } catch {
    // no stop signal can arrive
  }
  try {
    return await command(io, out, err, signal);
  } catch {
    err(UNEXPECTED);
    return 1;
  }
}

function refuseConfig(err: Line, error: ConfigLoadError): 1 {
  for (const line of formatConfigIssues(error).split("\n")) err(line);
  return 1;
}

/** Steps 1 to 12. An exception before step 9 gives 1 (the caller catches it). */
async function command(io: PushCommandIo, out: Line, err: Line, signal: Signal): Promise<Code> {
  // 1. Arguments.
  const args = parseArguments(io.args, io.stdoutIsTerminal);
  if (!args.ok) {
    err(args.message);
    return 1;
  }

  // 2. Config.
  const configPath = configPathFromEnv(io.env);
  if (!configPath.ok) return refuseConfig(err, configPath.error);
  const loaded = loadConfig(configPath.value);
  if (!loaded.ok) return refuseConfig(err, loaded.error);
  const config = loaded.value;

  // 3. Records file, only with `--records`.
  const source = args.value.records;
  let records: ReadonlyMap<string, AccountRecords> = new Map();
  if (source !== null) {
    const file = await source();
    if (!file.ok) {
      err(`records file: ${file.error.kind}`);
      return 1;
    }
    const read = readRecords(
      file.value,
      config.accounts.map((a) => a.id),
    );
    if (!read.ok) {
      err(read.message);
      return 1;
    }
    records = read.value;
  }

  // 4. Nothing to do.
  const mapped = config.accounts.filter(
    (a): a is AccountConfig & { actual: NonNullable<AccountConfig["actual"]> } =>
      a.actual !== undefined,
  );
  if (mapped.length === 0) {
    out(NOTHING_MAPPED);
    return 0;
  }

  // 5. Secrets, in the SPEC's order.
  const secrets = openSecrets(io.env, io.repoDir);
  if (!secrets.ok) {
    err(formatSecretError(secrets.error));
    return 1;
  }
  const s = secrets.value;
  const budgetId = s.text(config.actual.budget_ref);
  if (!budgetId.ok) return refuseSecret(err, budgetId.error);
  const apiKey = s.text(config.actual.api_key_ref);
  if (!apiKey.ok) return refuseSecret(err, apiKey.error);
  let encryptionPassword: string | null = null;
  const passwordRef = config.actual.encryption_password_ref;
  if (passwordRef !== undefined) {
    const password = s.text(passwordRef);
    if (!password.ok) return refuseSecret(err, password.error);
    encryptionPassword = password.value;
  }
  const storePath = s.path(config.store.path_ref);
  if (!storePath.ok) return refuseSecret(err, storePath.error);
  const storeKey = s.key(config.store.key_ref, STORE_KEY_BYTES);
  if (!storeKey.ok) return refuseSecret(err, storeKey.error);

  // 6. Store; the key is overwritten once the store has derived its subkeys.
  let opened: Awaited<ReturnType<typeof openStore>>;
  try {
    opened = await openStore({
      path: storePath.value,
      key: storeKey.value,
      busyTimeoutMs: STORE_BUSY_TIMEOUT_MS,
      maxScenarioBytes: MAX_SCENARIO_BYTES,
    });
  } finally {
    storeKey.value.fill(0);
  }
  if (!opened.ok) {
    err(`store: ${opened.error.kind}`);
    return 1;
  }
  const store: Store = opened.value;
  try {
    // 7. Pushed lists of the mapped accounts, in config order.
    const lists = store.pushedLists;
    if (lists === undefined) {
      err("store: pushed lists: storage");
      return 1;
    }
    const saved = new Map<string, readonly string[]>();
    for (const account of mapped) {
      let got: Awaited<ReturnType<PushedListRepository["get"]>>;
      try {
        got = await lists.get(account.id, account.actual.account_id);
      } catch {
        got = { ok: false, error: { kind: "storage" } };
      }
      if (!got.ok) {
        err(`store: pushed lists: ${got.error.kind}`);
        return 1;
      }
      saved.set(account.id, got.value);
    }

    // Then the stored records of the mapped accounts, in config order, only without `--records`. In a
    // push, the stored balances of an account come right before its records, so an import at the same
    // time cannot give balances that are newer than the records. Their result holds nothing back.
    const { mode, showAmounts } = args.value;
    const leftOut = new Set<string>();
    const balances = source === null && mode === "push" ? new Map<string, ReadForBalance>() : null;
    if (source === null) {
      const stored = new Map<string, AccountRecords>();
      for (const account of mapped) {
        const { id } = account;
        const storedBalances =
          balances === null ? null : await readStoredBalances(store.imports, account, config);
        let got: Awaited<ReturnType<typeof storedRecords>>;
        try {
          got = await storedRecords(store.imports, id);
        } catch {
          got = { ok: false, error: { kind: "storage" } };
        }
        if (got.ok) {
          stored.set(id, { records: got.value, positions: [] });
          if (storedBalances !== null)
            balances?.set(id, { stored: storedBalances, records: got.value });
        } else {
          leftOut.add(id);
          err(`${id}: stored records not read: ${got.error.kind}`);
        }
      }
      if (leftOut.size === mapped.length) return 1;
      records = stored;
    }

    // 8. Stop before the run.
    if (signal.signalled) {
      err(STOPPED_BEFORE_RUN);
      return 1;
    }

    // 9. Client.
    let client: ActualClient;
    try {
      client = io.createClient({
        serverUrl: config.actual.server_url,
        budgetId: budgetId.value,
        apiKey: apiKey.value,
        encryptionPassword,
        workDir: config.actual.work_dir,
        repoDir: io.repoDir,
        stepTimeoutMs: config.actual.step_timeout_ms,
      });
    } catch {
      err(UNEXPECTED);
      return 1;
    }

    // 10 to 12.
    return await runAndSave(
      client,
      { config, mode, records, leftOut, saved, lists, balances, showAmounts },
      out,
      err,
      signal,
    );
  } finally {
    store.close();
  }
}

function refuseSecret(err: Line, error: Parameters<typeof formatSecretError>[0]): 1 {
  err(formatSecretError(error));
  return 1;
}

/**
 * Steps 10 to 12: the run, the saves, the summary and the exit code. Never throws; any exception gives
 * 2. Whenever `open` was called, `close` has been called before it returns.
 */
async function runAndSave(
  client: ActualClient,
  p: Prepared,
  out: Line,
  err: Line,
  signal: Signal,
): Promise<Code> {
  /** Set when a close was logged by `runPush` or started by the command. */
  let closeCalled = false;
  const own: { close: Promise<void> | null } = { close: null };

  // `runPush` gets the client itself (SPEC § Order of a command, step 10); its log, one entry per
  // answered client call, tells the command whether a close has been made.
  const logCall = (entry: PushLogEntry): void => {
    if (entry.step === "close") closeCalled = true;
    err(callLine(entry));
  };

  /** The command's own close: at most once, and only when no close has been seen yet. */
  const closeOnce = (): void => {
    if (closeCalled) return;
    closeCalled = true;
    own.close = (async () => {
      let error: PushLogEntry["error"];
      try {
        const r = await client.close();
        error = r.ok ? null : r.error;
      } catch {
        error = "unexpected";
      }
      logCall({ step: "close", accountId: null, count: null, error });
    })();
  };

  try {
    // A left-out account never reaches the run: with an empty list it would look `done`.
    const accounts: PushRunAccount[] = p.config.accounts
      .filter((config) => !p.leftOut.has(config.id))
      .map((config) => ({
        config,
        records: (p.records.get(config.id) ?? NO_RECORDS).records,
        pushed: p.saved.get(config.id) ?? [],
      }));
    const maxDeletes = p.config.actual.max_deletes_per_account;

    let running = true;
    signal.onSignal = () => {
      if (running) closeOnce();
    };
    let run: PushRun;
    try {
      run = await runPush(client, accounts, { mode: p.mode, maxDeletes }, logCall);
    } finally {
      running = false;
      signal.onSignal = null;
    }
    await own.close;

    // 11. Saves, in mode push only, under the configured Actual account id.
    let saveFailed = false;
    if (p.mode === "push") {
      for (const outcome of run.accounts) {
        if (outcome.status !== "done") continue;
        const target = p.config.accounts.find((a) => a.id === outcome.accountId)?.actual;
        try {
          const r =
            target === undefined
              ? ({ ok: false, error: { kind: "storage" } } as const)
              : await p.lists.save(outcome.accountId, target.account_id, outcome.pushed);
          if (!r.ok) {
            err(`${outcome.accountId}: pushed list not saved: ${r.error.kind}`);
            saveFailed = true;
          }
        } catch {
          err(UNEXPECTED);
          saveFailed = true;
        }
      }
    }

    // 12. Summary and exit code. Every line is worked out before the first is written, so an exception
    // never leaves half a summary.
    const compared =
      p.balances === null ? [] : compareBalancesInActual(p.config.accounts, run, p.balances);
    const lines = [
      ...summaryLines(
        run,
        p.config.accounts.map((a) => a.id),
        (id) => (p.records.get(id) ?? NO_RECORDS).positions,
        maxDeletes,
        p.leftOut,
      ),
      ...compared.map((b) => balanceLine(b.accountId, b.result, p.showAmounts)),
    ];
    for (const line of lines) out(line);
    for (const line of runProblemLines(run)) err(line);

    const expected = p.mode === "push" ? "done" : "planned";
    const clean =
      run.stopped === null &&
      run.closeError === null &&
      !saveFailed &&
      p.leftOut.size === 0 &&
      run.accounts.every((a) => a.status === expected) &&
      run.issues.every((i) => i.reason === "unmapped") &&
      !compared.some((b) => needsAttention(b.result));
    if (signal.signalled) {
      err(STOPPED);
      return 2;
    }
    return clean ? 0 : 2;
  } catch {
    err(UNEXPECTED);
    // Close is safe after any failure, also without open (src/actual-sync/SPEC.md § Connection).
    closeOnce();
    await own.close;
    if (signal.signalled) err(STOPPED);
    return 2;
  }
}
