// `runImportCommand` (SPEC.md § Import command): the steps in the order of § Order of a command, the exit code, and
// what happens after an exception. Everything from the process is injected.
import type { InstanceConfig } from "../config/index.js";
import { runImport } from "../ingest/index.js";
import type { Store } from "../store/index.js";
import { prepareBanks, routeBanks } from "./banks.js";
import {
  accountLine,
  ERR_PREFIX,
  needsAttention,
  NO_ACCOUNT,
  runErrorLine,
  safeWriter,
  STOPPED,
  STOPPED_BEFORE,
  UNEXPECTED,
  withoutRouteLine,
  type WriteLine,
} from "./output.js";
import { type Configured, openAll, type Ready, readConfig } from "./start.js";
import type { ImportCommandIo } from "./types.js";

type ExitCode = 0 | 1 | 2;

type Command = {
  readonly io: ImportCommandIo;
  readonly out: WriteLine;
  readonly err: WriteLine;
  /** A request was given to `http`, or an account's line was written. An exception then gives 2, else 1. */
  begun: boolean;
};

/** Runs one import over every configured bank; resolves with the exit code. Never rejects. */
export async function runImportCommand(io: ImportCommandIo): Promise<ExitCode> {
  const out = safeWriter((line) => {
    io.out(line);
  });
  const err = safeWriter((line) => {
    io.err(line);
  }, ERR_PREFIX);
  const command: Command = { io, out, err, begun: false };
  try {
    return await run(command);
  } catch {
    // Nothing of the exception is read.
    err(UNEXPECTED);
    return command.begun ? 2 : 1;
  }
}

function refused({ err }: Command, lines: readonly string[]): 1 {
  for (const line of lines) err(line);
  return 1;
}

function writeAccount(command: Command, line: string): void {
  command.begun = true;
  command.out(line);
}

/** Steps 1 to 6. Once the store is open, it is closed whatever happens. */
async function run(command: Command): Promise<ExitCode> {
  const configured = readConfig(command.io);
  if (!configured.ok) return refused(command, configured.error);
  const { config } = configured.value;
  if (routeBanks(config).length === 0) return nothingToImport(command, config);

  const ready = await openAll(command.io, config);
  if (!ready.ok) return refused(command, ready.error);
  try {
    return await importAll(command, configured.value, ready.value);
  } finally {
    closeQuietly(ready.value.store);
  }
}

/** Step 3: no account belongs to a bank on the route. */
function nothingToImport(command: Command, { accounts }: InstanceConfig): 0 | 2 {
  if (accounts.length === 0) {
    command.out(NO_ACCOUNT);
    return 0;
  }
  for (const { id } of accounts) writeAccount(command, withoutRouteLine(id, "no-route"));
  return 2;
}

/** Steps 7 to 10. */
async function importAll(
  command: Command,
  { config, fetch }: Configured,
  ready: Ready,
): Promise<ExitCode> {
  const { io, err } = command;
  const { banks, problemAccounts, leftOut } = await prepareBanks({
    io,
    http: (req) => {
      // Before the call: a request counts as sent once it is given to `http`.
      command.begun = true;
      return io.http(req);
    },
    err,
    config,
    ready,
  });
  if (io.stopped()) return refused(command, [STOPPED_BEFORE]);

  const ran = await runImport(
    {
      imports: ready.store.imports,
      now: () => io.now(),
      stopped: () => io.stopped(),
      report: (outcome) => {
        writeAccount(command, accountLine(outcome, problemAccounts.has(outcome.accountId)));
      },
    },
    {
      banks,
      times: config.sync.times,
      timezone: config.sync.timezone,
      factMaxPerDay: ready.maxPerDay,
      configMaxPerDay: config.sync.max_fetches_per_day ?? null,
      window: { overlapDays: fetch.overlap_days, firstFetchDays: fetch.first_fetch_days },
      rawRetentionDays: fetch.raw_retention_days,
      rateLimitPauseMinutes: ready.pauseMinutes,
    },
  );
  if (!ran.ok) return refused(command, [runErrorLine(ran.error)]);
  const outcomes = ran.value;
  if (outcomes.some((o) => o.fetch.kind === "skipped" && o.fetch.reason === "stopped"))
    err(STOPPED);

  // Step 10: the accounts of banks on another route, and of banks that were left out.
  const inRun = new Set(outcomes.map((outcome) => outcome.accountId));
  const withoutRoute = config.accounts.filter((account) => !inRun.has(account.id));
  for (const { id, bank } of withoutRoute)
    writeAccount(command, withoutRouteLine(id, leftOut.has(bank) ? "bank-problem" : "no-route"));
  return withoutRoute.length > 0 || outcomes.some(needsAttention) ? 2 : 0;
}

function closeQuietly(store: Store): void {
  try {
    store.close();
  } catch {
    // the exit code tells what was done, not how the file was closed
  }
}
