// One bank during a command, and what every command does with it (SPEC.md § Ending sessions, § Status, T074 to T077):
// load and change its document, end sessions, and write its lines. Each failure is reported here, and noted for the
// exit code.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createEnableBankingAdapter } from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EbOptions, EnableBankingAdapter, Signer } from "../adapters/enable-banking/index.js";
import {
  callLine,
  failedLine,
  notSavedLine,
  statusLines,
  unreadableLine,
  type WriteLine,
} from "./output.js";
import { type BankDocument, type Edit, isAfter, removeSession } from "./stored-changes.js";
import type { StoredConsent } from "./stored-document.js";
import type { ConsentCommandIo } from "./types.js";

/** One run of the program, shared by all banks of it. */
export type CommandRun = {
  readonly io: ConsentCommandIo;
  readonly out: WriteLine;
  readonly err: WriteLine;
  /** A request was given to `http`, or a change was saved. An exception then gives exit code 2, else 1. */
  begun: boolean;
};

export type BankRun = {
  readonly command: CommandRun;
  readonly bankId: string;
  /** The configured accounts of the bank, in config order. */
  readonly accountIds: readonly string[];
  readonly timezone: string;
  readonly document: BankDocument;
  /** A line about a failure was written. */
  failed: boolean;
  /** The user was told that the document cannot be read. */
  unreadable: boolean;
};

export function bankRun(
  command: CommandRun,
  bank: Pick<BankRun, "bankId" | "accountIds" | "timezone" | "document">,
): BankRun {
  const { bankId, accountIds, timezone, document } = bank;
  return { command, bankId, accountIds, timezone, document, failed: false, unreadable: false };
}

/** Writes a line about a failure. */
export function fail(run: BankRun, line: string): void {
  run.failed = true;
  run.command.err(line);
}

/** The real adapter on the injected functions. */
export function createAdapter(
  command: CommandRun,
  signer: Signer,
  options: EbOptions,
): EnableBankingAdapter {
  const { io, err } = command;
  return createEnableBankingAdapter(
    {
      http: (req) => {
        // Before the call: a request counts as sent once it is given to `http`.
        command.begun = true;
        return io.http(req);
      },
      signer,
      now: () => io.now(),
      sleep: (ms) => io.sleep(ms),
      log: (entry) => {
        err(callLine(entry));
      },
    },
    options,
  );
}

/** Makes one change of the stored document; a failure is reported. */
export async function change(run: BankRun, edit: Edit): Promise<boolean> {
  const changed = await run.document.change(edit);
  if (changed.ok) run.command.begun = true;
  else fail(run, notSavedLine(run.bankId, changed.error));
  return changed.ok;
}

/** The stored document, or null when it cannot be read, which is reported once per bank. */
export async function loadOrReport(run: BankRun): Promise<StoredConsent | null> {
  const stored = await run.document.load();
  if (stored.ok) return stored.value;
  if (!run.unreadable) fail(run, unreadableLine(run.bankId, stored.error));
  run.unreadable = true;
  return null;
}

/** One request; true when the session has ended. A failure is reported. */
export async function endAtAggregator(
  run: BankRun,
  adapter: EnableBankingAdapter,
  sessionId: string,
): Promise<boolean> {
  const ended = await adapter.revokeSession(sessionId);
  if (ended.ok || ended.error.kind === "consent-expired") return true;
  fail(run, failedLine(run.bankId, "ending a session", ended.error));
  return false;
}

/**
 * § Ending sessions, for the `toEnd` of the document that was just loaded. A session that could not be ended stays in
 * the store for the next command. Without an adapter only expired entries are dropped, which needs no request.
 * True when at least one session was ended with a request.
 */
export async function endSessions(
  run: BankRun,
  adapter: EnableBankingAdapter | null,
  toEnd: StoredConsent["toEnd"],
): Promise<boolean> {
  let requested = false;
  for (const { sessionId, validUntil } of toEnd) {
    if (isAfter(validUntil, run.command.io.now())) {
      if (adapter === null || !(await endAtAggregator(run, adapter, sessionId))) continue;
      requested = true;
    }
    await change(run, (newest) => removeSession(newest, sessionId));
  }
  return requested;
}

/** True when a session that has not expired is still to be ended. */
export const hasSessionToEnd = (stored: StoredConsent, now: Date): boolean =>
  stored.toEnd.some((session) => isAfter(session.validUntil, now));

/** Writes the lines of § Status; true when a session is still to be ended. */
export function showStatus(run: BankRun, stored: StoredConsent): boolean {
  const { command, bankId, accountIds, timezone } = run;
  const now = command.io.now();
  for (const line of statusLines(bankId, stored, accountIds, now, timezone)) command.out(line);
  return hasSessionToEnd(stored, now);
}
