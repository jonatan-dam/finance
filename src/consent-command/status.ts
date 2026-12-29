// `status` and `status --check` (SPEC.md § Status, T077). Plain `status` sends no request and changes nothing. The
// check ends what is left over first and then asks about the consent in use, because it is unknown whether ending a
// session can end another one too. It never changes `current`. For an SB1 bank the check is in check-sb1.ts (T156).
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EnableBankingAdapter } from "../adapters/enable-banking/index.js";
import type { BankConfig } from "../config/index.js";
import {
  type BankRun,
  bankRun,
  type CommandRun,
  createAdapter,
  endSessions,
  fail,
  hasSessionToEnd,
  isStopped,
  loadAccessOrReport,
  loadAnyOrReport,
  loadOrReport,
  showAccess,
  showStatus,
  type Stop,
} from "./bank-run.js";
import { checkSb1Bank } from "./check-sb1.js";
import {
  checkedActiveLine,
  checkedNotActiveLine,
  failedLine,
  NO_BANKS,
  notConfiguredLine,
  storeLine,
} from "./output.js";
import type { CheckSetup, StatusBank, StatusReady } from "./start.js";
import { isEmptyStored } from "./stored-access.js";
import { bankDocument, isAfter, storedBankIds } from "./stored-changes.js";
import type { StoredConsent, StoredCurrent } from "./stored-document.js";

/** Shows every bank; the caller closes the store. */
export async function status(command: CommandRun, ready: StatusReady): Promise<0 | 2> {
  const { banks, timezone, store } = ready;
  const runOf = (bankId: string, accountIds: readonly string[]): BankRun => {
    const document = bankDocument(store.consents, bankId, () => command.io.now());
    return bankRun(command, { bankId, accountIds, timezone, document });
  };
  if (banks.length === 0) command.out(NO_BANKS);

  let failed = false;
  const stop: Stop = { seen: false, told: false };
  for (const one of banks) {
    const run = runOf(one.bank.id, one.accountIds);
    if (one.check === null) await showBank(run, one.route);
    else if (one.route === "sb1") await checkSb1Bank(run, one.bank, one.check, stop);
    else await checkBank(run, one.bank, one.check, stop);
    failed ||= run.failed;
  }

  // Stored ids that no bank in the config has: the user can only forget them.
  const ids = await storedBankIds(store.consents);
  if (!ids.ok) {
    command.err(storeLine(ids.error));
    return 2;
  }
  for (const id of ids.value) {
    if (banks.some(({ bank }) => bank.id === id)) continue;
    const run = runOf(id, []);
    const stored = await loadAnyOrReport(run);
    if (stored === null || !isEmptyStored(stored)) command.out(notConfiguredLine(id));
    failed ||= run.failed;
  }
  return failed ? 2 : 0;
}

async function showBank(run: BankRun, route: StatusBank["route"]): Promise<void> {
  if (route === "sb1") {
    const access = await loadAccessOrReport(run);
    if (access !== null) showAccess(run, access, run.command.io.now());
    return;
  }
  const stored = await loadOrReport(run);
  if (stored !== null) showStatus(run, stored);
}

const isUsable = (current: StoredCurrent | null, now: Date): current is StoredCurrent =>
  current !== null && isAfter(current.validUntil, now);

/** `status --check` for one aggregator bank: steps 1 to 7 of § Status. */
async function checkBank(
  run: BankRun,
  bank: BankConfig,
  { options, readSigner }: CheckSetup,
  stop: Stop,
): Promise<void> {
  const { command, bankId } = run;
  const stored = await loadOrReport(run);
  if (stored === null) return;
  const now = command.io.now();
  const needsRequest = isUsable(stored.current, now) || hasSessionToEnd(stored, now);

  if (isStopped(run, stop, needsRequest)) {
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
