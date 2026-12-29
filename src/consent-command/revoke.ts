// `revoke` and `revoke --forget` (SPEC.md § Revoke, T077; § The commands for an SB1 bank, T156). `revoke` takes the
// consent out of use and keeps its session in `toEnd` in one save, before the first request. For an SB1 bank it sends
// nothing: no request that ends the access is known. `--forget` sends no request, and only says what may still be open.
import {
  bankRun,
  change,
  changeAccess,
  type CommandRun,
  createAdapter,
  endSessions,
  loadAccessOrReport,
  loadOrReport,
  showAccess,
  showStatus,
} from "./bank-run.js";
import {
  accessLastsLine,
  forgottenSessionsLine,
  notSavedLine,
  nothingStoredLine,
  removedLine,
  unreadableLine,
} from "./output.js";
import type { ForgetReady, RevokeAccessReady, RevokeConsentReady, RevokeReady } from "./start.js";
import { isEmptyAccess, isEmptyStored, type Stored } from "./stored-access.js";
import { accessEnds, isAfter, stopUsing, stopUsingAccess } from "./stored-changes.js";
import { isEmpty } from "./stored-document.js";

/** Reads no stop signal: what has begun is finished. The caller closes the store. */
export async function revoke(command: CommandRun, ready: RevokeReady): Promise<0 | 2> {
  return ready.route === "sb1" ? revokeAccess(command, ready) : revokeConsent(command, ready);
}

async function revokeConsent(command: CommandRun, ready: RevokeConsentReady): Promise<0 | 2> {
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

async function revokeAccess(command: CommandRun, ready: RevokeAccessReady): Promise<0 | 2> {
  if (isEmptyAccess(ready.stored)) {
    command.out(nothingStoredLine(ready.bankId));
    return 0;
  }
  const run = bankRun(command, ready);
  // On the newest document, so a login or a refresh that was saved since the start is taken out of use too.
  await changeAccess(run, stopUsingAccess);
  const left = await loadAccessOrReport(run);
  if (left !== null) showAccess(run, left, command.io.now());
  return run.failed ? 2 : 0;
}

/** Empties the document. The caller closes the store. */
export async function forget(command: CommandRun, ready: ForgetReady): Promise<0 | 2> {
  const { bankId, stored, document, timezone } = ready;
  const { out, err } = command;
  if (stored !== null && isEmptyStored(stored)) {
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
  const line = removed === null ? null : stillOpenLine(bankId, removed, now, timezone);
  if (line !== null) out(line);
  return 0;
}

/** What may still be open of the document that was removed; null when nothing is. */
function stillOpenLine(
  bankId: string,
  removed: Stored,
  now: Date,
  timezone: string,
): string | null {
  if (removed.kind === "sb1") {
    const ends = accessEnds(removed.document, now);
    return ends.length > 0 ? accessLastsLine(bankId, ends, timezone) : null;
  }
  const { current, toEnd, mayBeOpen } = removed.document;
  const ends = [
    ...(current === null ? [] : [current.validUntil]),
    ...toEnd.map((session) => session.validUntil),
    ...mayBeOpen,
  ].filter((instant) => isAfter(instant, now));
  return ends.length > 0 ? forgottenSessionsLine(bankId, ends, timezone) : null;
}
