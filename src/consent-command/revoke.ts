// `revoke` and `revoke --forget` (SPEC.md § Revoke, T077). `revoke` takes the consent out of use and keeps its session
// in `toEnd` in one save, before the first request. `--forget` sends no request, and only says what may still be open.
import {
  bankRun,
  change,
  type CommandRun,
  createAdapter,
  endSessions,
  loadOrReport,
  showStatus,
} from "./bank-run.js";
import {
  forgottenSessionsLine,
  notSavedLine,
  nothingStoredLine,
  removedLine,
  unreadableLine,
} from "./output.js";
import type { ForgetReady, RevokeReady } from "./start.js";
import { isAfter, stopUsing } from "./stored-changes.js";
import { isEmpty } from "./stored-document.js";

/** Reads no stop signal: what has begun is finished. The caller closes the store. */
export async function revoke(command: CommandRun, ready: RevokeReady): Promise<0 | 2> {
  if (isEmpty(ready.stored)) {
    command.out(nothingStoredLine(ready.bankId));
    return 0;
  }
  const run = bankRun(command, ready);
  // On the newest document, also when nothing was in use at the start: another command can have saved a consent.
  if (await change(run, stopUsing)) {
    const stored = await loadOrReport(run);
    const adapter = createAdapter(command, ready.signer, ready.options);
    await endSessions(run, adapter, stored?.toEnd ?? []);
  }
  const left = await loadOrReport(run);
  const stillOpen = left !== null && showStatus(run, left);
  return run.failed || stillOpen ? 2 : 0;
}

/** Empties the document. The caller closes the store. */
export async function forget(command: CommandRun, ready: ForgetReady): Promise<0 | 2> {
  const { bankId, stored, document, timezone } = ready;
  const { out, err } = command;
  if (stored !== null && isEmpty(stored)) {
    out(nothingStoredLine(bankId));
    return 0;
  }
  const replaced = await document.replace();
  if (!replaced.ok) {
    err(notSavedLine(bankId, replaced.error));
    return 2;
  }
  command.begun = true;
  const { removed, now } = replaced.value;
  // What was in it is then not known, so nothing can be counted.
  if (removed === null) err(unreadableLine(bankId, "stored-invalid"));
  out(removedLine(bankId));
  if (removed === null) return 0;
  const { current, toEnd, mayBeOpen } = removed;
  const ends = [
    ...(current === null ? [] : [current.validUntil]),
    ...toEnd.map((session) => session.validUntil),
    ...mayBeOpen,
  ].filter((instant) => isAfter(instant, now));
  if (ends.length > 0) out(forgottenSessionsLine(bankId, ends, timezone));
  return 0;
}
