// One bank during a command, and what every command does with it (SPEC.md § Ending sessions, § Status, T074 to T077;
// for an SB1 bank § The commands for an SB1 bank, T156, T178): load and change its document, end sessions, and write its lines. Each failure is reported here, and noted for the
// exit code.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createEnableBankingAdapter } from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EbOptions, EnableBankingAdapter, Signer } from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createSb1Login, createSb1Reader } from "../adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type {
  Sb1Client,
  Sb1Login,
  Sb1LoginOptions,
  Sb1Reader,
  Sb1ReaderOptions,
} from "../adapters/sb1/index.js";
import type { MoneyResult } from "../core/index.js";
import type { ChangeError } from "./change-document.js";
import {
  accessStatusLines,
  callLine,
  failedLine,
  notSavedLine,
  otherRouteLine,
  statusLines,
  STOPPED,
  unreadableLine,
  type WriteLine,
} from "./output.js";
import { accessOf, consentOf, type Stored, type StoredAccess, type View } from "./stored-access.js";
import {
  type AccessEdit,
  type BankDocument,
  type Edit,
  isAfter,
  removeSession,
} from "./stored-changes.js";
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
  /** The user was told that the document is of the other route. */
  otherRoute: boolean;
};

export function bankRun(
  command: CommandRun,
  bank: Pick<BankRun, "bankId" | "accountIds" | "timezone" | "document">,
): BankRun {
  const { bankId, accountIds, timezone, document } = bank;
  return {
    command,
    bankId,
    accountIds,
    timezone,
    document,
    failed: false,
    unreadable: false,
    otherRoute: false,
  };
}

/** Writes a line about a failure. */
export function fail(run: BankRun, line: string): void {
  run.failed = true;
  run.command.err(line);
}

/** The injected functions, as an adapter of either route takes them. */
function adapterDeps(command: CommandRun) {
  const { io, err } = command;
  return {
    http: (req: Parameters<typeof io.http>[0]) => {
      // Before the call: a request counts as sent once it is given to `http`.
      command.begun = true;
      return io.http(req);
    },
    now: () => io.now(),
    sleep: (ms: number) => io.sleep(ms),
    log: (entry: Parameters<typeof callLine>[0]) => {
      err(callLine(entry));
    },
  };
}

/** The real adapter on the injected functions. */
export const createAdapter = (
  command: CommandRun,
  signer: Signer,
  options: EbOptions,
): EnableBankingAdapter => {
  const { http, now, sleep, log } = adapterDeps(command);
  return createEnableBankingAdapter({ http, signer, now, sleep, log }, options);
};

/** The login of an SB1 bank, in the same way. */
export function createLogin(
  command: CommandRun,
  client: Sb1Client,
  options: Sb1LoginOptions,
): Sb1Login {
  const { http, now, log } = adapterDeps(command);
  return createSb1Login({ http, client, now, log }, options);
}

/** The reader of an SB1 bank, in the same way. */
export function createReader(command: CommandRun, options: Sb1ReaderOptions): Sb1Reader {
  const { http, sleep, log } = adapterDeps(command);
  return createSb1Reader({ http, sleep, log }, options);
}

/** Notes that a change was saved, or reports why not. */
function noteChange(run: BankRun, changed: MoneyResult<null, ChangeError>): boolean {
  if (changed.ok) run.command.begun = true;
  else fail(run, notSavedLine(run.bankId, changed.error));
  return changed.ok;
}

/** Makes one change of the stored document; a failure is reported. */
export const change = async (run: BankRun, edit: Edit): Promise<boolean> =>
  noteChange(run, await run.document.change(edit));

/** The same for an SB1 bank. */
export const changeAccess = async (run: BankRun, edit: AccessEdit): Promise<boolean> =>
  noteChange(run, await run.document.changeAccess(edit));

/** Takes a login that is not linked out of the store, if it is still there; a failure is reported. */
export const clearLogin = async (run: BankRun, refreshToken: string): Promise<boolean> =>
  noteChange(run, await run.document.clearUnlinked(refreshToken));

/** Null when the document cannot be read or is of the other route; each is reported once per bank. */
async function loadAs<Document extends object>(
  run: BankRun,
  view: View<Document>,
): Promise<Document | null> {
  const stored = await run.document.load();
  if (!stored.ok) {
    if (!run.unreadable) fail(run, unreadableLine(run.bankId, stored.error));
    run.unreadable = true;
    return null;
  }
  const document = view(stored.value);
  if (document !== "other-route") return document;
  if (!run.otherRoute) fail(run, otherRouteLine(run.bankId));
  run.otherRoute = true;
  return null;
}

/** The stored document of an aggregator bank. */
export const loadOrReport = (run: BankRun): Promise<StoredConsent | null> => loadAs(run, consentOf);

/** The stored document of an SB1 bank. */
export const loadAccessOrReport = (run: BankRun): Promise<StoredAccess | null> =>
  loadAs(run, accessOf);

/** The stored document of a bank that is not in the config, so that its route does not matter. */
export const loadAnyOrReport = (run: BankRun): Promise<Stored | null> =>
  loadAs(run, (stored) => stored);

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

/** Writes the lines of § Status for an SB1 bank, as they are at `now`. */
export function showAccess(run: BankRun, stored: StoredAccess, now: Date): void {
  const { command, bankId, accountIds, timezone } = run;
  for (const line of accessStatusLines(bankId, stored, accountIds, now, timezone))
    command.out(line);
}

/** The stop signal during `status --check`, shared by all banks of the run. */
export type Stop = {
  /** `stopped()` was true at a bank; it stays so for the later ones. */
  seen: boolean;
  /** The user was told that a bank was left out. */
  told: boolean;
};

/** Step 3 of `status --check`, once per bank: true when nothing may be sent or changed for this bank any more. */
export function isStopped(run: BankRun, stop: Stop, needsRequest: boolean): boolean {
  stop.seen ||= run.command.io.stopped();
  if (stop.seen && needsRequest && !stop.told) {
    fail(run, STOPPED);
    stop.told = true;
  }
  return stop.seen;
}
