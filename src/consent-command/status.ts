// `status` and `status --check` (SPEC.md § Status, T077). Plain `status` sends no request and changes nothing. The
// check ends what is left over first and then asks about the consent in use, because it is unknown whether ending a
// session can end another one too. It never changes `current`.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EnableBankingAdapter } from "../adapters/enable-banking/index.js";
import {
  type BankRun,
  bankRun,
  type CommandRun,
  createAdapter,
  endSessions,
  fail,
  hasSessionToEnd,
  loadOrReport,
  showStatus,
} from "./bank-run.js";
import {
  checkedActiveLine,
  checkedNotActiveLine,
  failedLine,
  NO_BANKS,
  notConfiguredLine,
  STOPPED,
  storeLine,
} from "./output.js";
import type { CheckSetup, StatusReady } from "./start.js";
import type { RouteBank } from "./start-steps.js";
import { bankDocument, isAfter, storedBankIds } from "./stored-changes.js";
import { isEmpty, type StoredConsent, type StoredCurrent } from "./stored-document.js";

/** The stop signal during `--check`. */
type Stop = {
  /** `stopped()` was true at a bank; it stays so for the later ones. */
  seen: boolean;
  /** The user was told that a bank was left out. */
  told: boolean;
};

/** Shows every bank; the caller closes the store. */
export async function status(command: CommandRun, ready: StatusReady): Promise<0 | 2> {
  const { banks, check, timezone, store } = ready;
  const runOf = (bankId: string, accountIds: readonly string[]): BankRun => {
    const document = bankDocument(store.consents, bankId, () => command.io.now());
    return bankRun(command, { bankId, accountIds, timezone, document });
  };
  if (banks.length === 0) command.out(NO_BANKS);

  let failed = false;
  const stop: Stop = { seen: false, told: false };
  for (const one of banks) {
    const run = runOf(one.bank.id, one.accountIds);
    if (check === null) await showBank(run);
    else await checkBank(run, one, check, stop);
    failed ||= run.failed;
  }

  // Stored ids that no bank on this route has: the user can only forget them.
  const ids = await storedBankIds(store.consents);
  if (!ids.ok) {
    command.err(storeLine(ids.error));
    return 2;
  }
  for (const id of ids.value) {
    if (banks.some(({ bank }) => bank.id === id)) continue;
    const run = runOf(id, []);
    const stored = await loadOrReport(run);
    if (stored === null || !isEmpty(stored)) command.out(notConfiguredLine(id));
    failed ||= run.failed;
  }
  return failed ? 2 : 0;
}

async function showBank(run: BankRun): Promise<void> {
  const stored = await loadOrReport(run);
  if (stored !== null) showStatus(run, stored);
}

const isUsable = (current: StoredCurrent | null, now: Date): current is StoredCurrent =>
  current !== null && isAfter(current.validUntil, now);

/** `status --check` for one bank: steps 1 to 7 of § Status. */
async function checkBank(
  run: BankRun,
  { bank }: RouteBank,
  { options, readSigner }: CheckSetup,
  stop: Stop,
): Promise<void> {
  const { command, bankId } = run;
  const stored = await loadOrReport(run);
  if (stored === null) return;
  const now = command.io.now();
  const needsRequest = isUsable(stored.current, now) || hasSessionToEnd(stored, now);

  stop.seen ||= command.io.stopped();
  if (stop.seen) {
    if (needsRequest && !stop.told) {
      fail(run, STOPPED);
      stop.told = true;
    }
    showStatus(run, stored);
    return;
  }

  let adapter: EnableBankingAdapter | null = null;
  if (needsRequest) {
    const signer = readSigner(bank);
    if (!signer.ok) {
      fail(run, failedLine(bankId, "check", signer.error));
      showStatus(run, stored);
      return;
    }
    adapter = createAdapter(command, signer.value, options);
  }
  await endSessions(run, adapter, stored.toEnd);
  // The check and the lines are about the same consent: the one that is stored now.
  const newest = await loadOrReport(run);
  if (newest === null) return;
  const checked = adapter === null ? null : await checkConsent(run, adapter, newest);
  // Nothing was reported when another command added the session in the meantime.
  if (showStatus(run, newest)) run.failed = true;
  if (checked !== null) command.out(checked);
}

/** Asks about the consent in use; the `checked` line, or null when there is none. */
async function checkConsent(
  run: BankRun,
  adapter: EnableBankingAdapter,
  { current }: StoredConsent,
): Promise<string | null> {
  const { command, bankId, timezone } = run;
  if (!isUsable(current, command.io.now())) return null;
  const answer = await adapter.sessionStatus(current.sessionId);
  if (answer.ok)
    return answer.value.active
      ? checkedActiveLine(bankId, answer.value.validUntil, timezone)
      : checkedNotActiveLine(bankId);
  if (answer.error.kind === "consent-expired") return checkedNotActiveLine(bankId);
  fail(run, failedLine(bankId, "check", answer.error));
  return null;
}
