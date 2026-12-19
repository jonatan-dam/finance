// One run against the Actual budget (SPEC.md § Connection; ADR 0015). The only contact with Actual is the
// injected client.
import { resolvePushTargets } from "./accounts.js";
import { attempt, type CallClient, clientCaller, type Stopped } from "./client-calls.js";
import { runAccount } from "./run-account.js";
import type {
  ActualClient,
  PushAccountIssue,
  PushAccountOutcome,
  PushLogEntry,
  PushRun,
  PushRunAccount,
  PushRunOptions,
} from "./types.js";

/** What `open` may pass on as a version; any other text from the server becomes null. */
const PLAIN_VERSION = /^[0-9A-Za-z.+-]{1,32}$/;

/** Throws RangeError for a wrong argument. The messages hold no id and no given value. */
function checkArguments(
  accounts: readonly PushRunAccount[],
  mode: string,
  maxDeletes: number,
): void {
  if (mode !== "push" && mode !== "preview") {
    throw new RangeError('options.mode must be "push" or "preview"');
  }
  if (!Number.isSafeInteger(maxDeletes) || maxDeletes < 0) {
    throw new RangeError("options.maxDeletes must be a safe integer of 0 or more");
  }
  if (new Set(accounts.map((a) => a.config.id)).size !== accounts.length) {
    throw new RangeError("every account must have a different config.id");
  }
}

/** The result when the run never got as far as the targets: only accounts without a mapping are settled. */
function withoutTargets(accounts: readonly PushRunAccount[]): Pick<PushRun, "issues" | "accounts"> {
  const issues: PushAccountIssue[] = [];
  const outcomes: PushAccountOutcome[] = [];
  for (const { config } of accounts) {
    if (config.actual === undefined) issues.push({ accountId: config.id, reason: "unmapped" });
    else outcomes.push({ accountId: config.id, status: "not-done" });
  }
  return { issues, accounts: outcomes };
}

/** Everything between `open` and `close`. Gives failures as values, so that `close` always follows. */
async function handleAccounts(
  client: ActualClient,
  call: CallClient,
  accounts: readonly PushRunAccount[],
  options: PushRunOptions,
): Promise<Pick<PushRun, "stopped" | "issues" | "accounts">> {
  const found = await call(
    "accounts",
    null,
    () => client.accounts(),
    (list) => list.length,
  );
  if (!found.ok) return { stopped: found.stopped, ...withoutTargets(accounts) };

  const resolved = attempt("accounts", null, () =>
    resolvePushTargets(
      accounts.map((a) => a.config),
      found.value,
    ),
  );
  if (!resolved.ok) return { stopped: resolved.stopped, ...withoutTargets(accounts) };

  const { targets, issues } = resolved.value;
  const targetsById = new Map(targets.map((t) => [t.accountId, t]));
  const outcomes: PushAccountOutcome[] = [];
  let stopped: Stopped | null = null;
  for (const account of accounts) {
    const accountId = account.config.id;
    const target = targetsById.get(accountId);
    if (target === undefined) continue; // already in `issues`
    if (stopped === null) {
      const handled = await runAccount(client, call, target, account, options);
      if (handled.ok) {
        outcomes.push(handled.value);
        continue;
      }
      stopped = handled.stopped;
    }
    outcomes.push({ accountId, status: "not-done" });
  }
  return { stopped, issues, accounts: outcomes };
}

/** Pushes or previews the given accounts, one at a time. Rejects only with RangeError, for a wrong argument. */
export async function runPush(
  client: ActualClient,
  accounts: readonly PushRunAccount[],
  options: PushRunOptions,
  log?: (entry: PushLogEntry) => void,
): Promise<PushRun> {
  // Read once: a caller that changes `options` during the run cannot turn a preview into a push.
  const { mode, maxDeletes } = options;
  checkArguments(accounts, mode, maxDeletes);

  if (accounts.every((a) => a.config.actual === undefined)) {
    return { serverVersion: null, stopped: null, closeError: null, ...withoutTargets(accounts) };
  }

  const call = clientCaller(log);
  const opened = await call(
    "open",
    null,
    async () => {
      const answer = await client.open();
      if (!answer.ok) return answer;
      const { serverVersion } = answer.value;
      const isPlain = serverVersion !== null && PLAIN_VERSION.test(serverVersion);
      return { ok: true, value: isPlain ? serverVersion : null };
    },
    () => null,
  );
  const handled = opened.ok
    ? await handleAccounts(client, call, accounts, { mode, maxDeletes })
    : { stopped: opened.stopped, ...withoutTargets(accounts) };
  const closed = await call(
    "close",
    null,
    () => client.close(),
    () => null,
  );

  return {
    serverVersion: opened.ok ? opened.value : null,
    ...handled,
    closeError: closed.ok ? null : closed.stopped.error,
  };
}
