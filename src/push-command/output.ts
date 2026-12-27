// Output lines of the push command (SPEC.md § Output, § Messages). Every line is one of the fixed
// forms: configured account ids, counts, steps, kinds and reasons only. Never a record id, a
// description, an amount, a date, a balance, an Actual account id, a budget id, an address, a path or
// a secret. The one exception is `--show-amounts`: the lines about the balances then have a day and a
// difference, and still no balance.
import type {
  KeptEntry,
  PushAccountIssue,
  PushAccountOutcome,
  PushLogEntry,
  PushRun,
} from "../actual-sync/index.js";
import { toDecimalString } from "../core/index.js";
import type { ActualCheckError, ActualComparison, ActualUnknown } from "../reconcile/index.js";

/** What the line about one balance tells. "not-pushed": the account is not `done`, so nothing was compared. */
export type BalanceResult = ActualComparison | ActualUnknown | ActualCheckError | "not-pushed";

/** Start of every line on stderr. */
export const ERR_PREFIX = "finance push: ";

export const NOTHING_MAPPED = "no account is mapped to Actual";
export const UNEXPECTED = "unexpected error";
export const STOPPED_BEFORE_RUN = "stopped by a signal before the run";
export const STOPPED = "stopped by a signal";

/** A line writer that ignores an exception from the injected function (SPEC § Failures). */
export function safeWriter(write: (line: string) => void, prefix = ""): (line: string) => void {
  return (line) => {
    try {
      write(`${prefix}${line}`);
    } catch {
      // the command goes on
    }
  };
}

const orDash = (value: string | number | null): string => (value === null ? "-" : String(value));

/** `call <step>, account <id or ->, count <n or ->, error <kind or ->`. */
export function callLine(entry: PushLogEntry): string {
  return `call ${entry.step}, account ${orDash(entry.accountId)}, count ${orDash(entry.count)}, error ${orDash(entry.error)}`;
}

const KEPT_ORDER: readonly KeptEntry["reason"][] = [
  "duplicate",
  "locked",
  "split",
  "transfer",
  "deleted",
];

/** Empty without kept entries; otherwise ` (<reason> <n>, …)` in the fixed order. */
function keptPart(kept: readonly KeptEntry[]): string {
  if (kept.length === 0) return "";
  const parts = KEPT_ORDER.flatMap((reason) => {
    const n = kept.filter((k) => k.reason === reason).length;
    return n > 0 ? [`${reason} ${String(n)}`] : [];
  });
  return ` (${parts.join(", ")})`;
}

function outcomeLine(
  outcome: PushAccountOutcome,
  positions: readonly number[],
  maxDeletes: number,
): string {
  const id = outcome.accountId;
  switch (outcome.status) {
    case "done": {
      const c = outcome.counts;
      return `${id}: done, created ${String(c.creates)}, updated ${String(c.updates)}, deleted ${String(c.deletes)}, kept ${String(outcome.kept.length)}, differences ${String(outcome.differences)}${keptPart(outcome.kept)}`;
    }
    case "planned": {
      const c = outcome.counts;
      return `${id}: planned, create ${String(c.creates)}, update ${String(c.updates)}, delete ${String(c.deletes)}, kept ${String(outcome.kept.length)}${keptPart(outcome.kept)}`;
    }
    case "invalid": {
      const e = outcome.error;
      const index = e.index;
      if (index === null || (e.kind === "invalid-date" && e.source === "target"))
        return `${id}: invalid, invalid-date, start date`;
      // The position in the file's `records`. A record from the store has no file position, so its
      // index in the account's own list is used.
      const position = positions[index] ?? index;
      return `${id}: invalid, ${e.kind}, record ${String(position)}`;
    }
    case "too-many-deletes":
      return `${id}: too many deletes, delete ${String(outcome.counts.deletes)}, limit ${String(maxDeletes)}`;
    case "not-done":
      return `${id}: not done`;
  }
}

const issueLine = (issue: PushAccountIssue): string =>
  `${issue.accountId}: not pushed, ${issue.reason}`;

/**
 * The summary: the server version, then one line per configured account in config order. An account in
 * `leftOut` was not given to the run, so it has its own line whatever the run's result.
 */
export function summaryLines(
  run: PushRun,
  accountIds: readonly string[],
  positionsOf: (accountId: string) => readonly number[],
  maxDeletes: number,
  leftOut: ReadonlySet<string>,
): string[] {
  const lines: string[] = [];
  if (run.serverVersion !== null) lines.push(`server version ${run.serverVersion}`);
  for (const id of accountIds) {
    if (leftOut.has(id)) {
      lines.push(`${id}: not pushed, records not read`);
      continue;
    }
    const outcome = run.accounts.find((a) => a.accountId === id);
    if (outcome !== undefined) {
      lines.push(outcomeLine(outcome, positionsOf(id), maxDeletes));
      continue;
    }
    const issue = run.issues.find((i) => i.accountId === id);
    if (issue !== undefined) lines.push(issueLine(issue));
  }
  return lines;
}

/** The line about the balance of one mapped account (SPEC § Balance in Actual, "Lines"). */
export function balanceLine(id: string, result: BalanceResult, showAmounts: boolean): string {
  const start = `balance of ${id}: `;
  if (result === "not-pushed") return `${start}unknown, not-pushed`;
  switch (result.kind) {
    case "unknown":
      return `${start}unknown, ${result.reason}`;
    case "error":
      return `${start}error, ${result.code}`;
    case "equal":
    case "mismatch":
    case "unconfirmed":
      return showAmounts
        ? `${start}${result.kind}, bank's balance of ${result.day}, difference ${toDecimalString(result.difference)} kr`
        : `${start}${result.kind}`;
  }
}

/** Problem lines of the run, without the prefix. */
export function runProblemLines(run: PushRun): string[] {
  const lines: string[] = [];
  if (run.stopped !== null)
    lines.push(
      `run stopped at ${run.stopped.step}, account ${orDash(run.stopped.accountId)}: ${run.stopped.error}`,
    );
  if (run.closeError !== null)
    lines.push(
      `close failed: ${run.closeError}; an unencrypted budget copy may be left in the work directory`,
    );
  return lines;
}
