// `give` (SPEC.md § Give and renew, § Ending sessions, T074, T075), first or a renewal. The order of saves and requests
// is the point of this file (ADR 0020): every session that may be open at the aggregator is in the
// store before the next step, first in `mayBeOpen`, then in `toEnd`, and only when it is linked as `current`.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createEnableBankingAdapter } from "../adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type {
  ConsentSession,
  EbError,
  EnableBankingAdapter,
} from "../adapters/enable-banking/index.js";
import { CONSENT_ID_BYTES, MAX_PASTES, STATE_BYTES } from "./limits.js";
import { askForLinks, PASTE_PROMPT, sortAccounts, type StoredLinks } from "./linking.js";
import {
  callLine,
  failedLine,
  leftOutLine,
  mayBeOpenLine,
  mayEndEarlierLine,
  notActiveLine,
  notChangedLine,
  notLinkedLine,
  notSavedLine,
  OPEN_ADDRESS,
  pasteLine,
  statusLines,
  stoppedLine,
  UNEXPECTED,
  unreadableLine,
  type WriteLine,
} from "./output.js";
import { readBankAddress, readPaste } from "./paste.js";
import type { Ready } from "./start.js";
import {
  addPossibleSession,
  type Edit,
  isAfter,
  removePossibleSession,
  removeSession,
} from "./stored-changes.js";
import type { StoredConsent } from "./stored-document.js";
import type { ConsentCommandIo } from "./types.js";

/** How far the run has come; an exception is handled by it. */
type Progress = {
  /** A request was sent, or was about to be. */
  requested: boolean;
  /** The entry of step 4, while it is in the store. */
  noted: string | null;
  /** Step 6 has saved the new session. */
  saved: boolean;
  /** Step 9 has begun. */
  ending: boolean;
  /** The user was told that the document cannot be read. */
  unreadable: boolean;
};

type Run = {
  readonly io: ConsentCommandIo;
  readonly ready: Ready;
  readonly out: WriteLine;
  readonly err: WriteLine;
  readonly adapter: EnableBankingAdapter;
  readonly progress: Progress;
};

/** Steps 1 to 11. Never rejects; the caller closes the store. */
export async function give(
  io: ConsentCommandIo,
  ready: Ready,
  out: WriteLine,
  err: WriteLine,
): Promise<0 | 1 | 2> {
  const progress: Progress = {
    requested: false,
    noted: null,
    saved: false,
    ending: false,
    unreadable: false,
  };
  const adapter = createEnableBankingAdapter(
    {
      http: (req) => {
        progress.requested = true;
        return io.http(req);
      },
      signer: ready.signer,
      now: () => io.now(),
      sleep: (ms) => io.sleep(ms),
      log: (entry) => {
        err(callLine(entry));
      },
    },
    ready.options,
  );
  const run: Run = { io, ready, out, err, adapter, progress };
  try {
    const used = await getConsent(run);
    const ended = await endSessions(run);
    // It is unknown whether ending an old session can end the new one too.
    const works = used !== null && (!ended || (await checkSession(run, used)));
    return await summary(run, used !== null, works);
  } catch {
    return await afterException(run);
  }
}

/** Steps 1 to 8; the id of the new session when imports now use it, else null. */
async function getConsent(run: Run): Promise<string | null> {
  const approval = await approve(run);
  if (approval === null || !(await noteExchange(run))) return null;
  const session = await exchange(run, approval);
  if (session === null || !(await saveSession(run, session))) return null;
  const links = await link(run, session);
  return links !== null && (await use(run, session, links)) ? session.sessionId : null;
}

// ---- Injected functions with a rule of their own ----

/** Null also when a stop signal has come before or during the question. */
async function ask({ io }: Run, prompt: string, hidden: boolean): Promise<string | null> {
  if (io.stopped()) return null;
  const answer = await io.ask(prompt, { hidden });
  return io.stopped() ? null : answer;
}

function randomText(io: ConsentCommandIo, count: number, encoding: "base64url" | "hex"): string {
  const bytes = io.randomBytes(count);
  if (bytes.length !== count) throw new RangeError("randomBytes gave another number of bytes");
  return Buffer.from(bytes).toString(encoding);
}

/** Makes one change of the stored document; a failure is reported. */
async function change({ ready, err }: Run, edit: Edit): Promise<boolean> {
  const changed = await ready.document.change(edit);
  if (!changed.ok) err(notSavedLine(ready.bankId, changed.error));
  return changed.ok;
}

// ---- Steps 1 to 3 ----

type Approval = { readonly code: string; readonly state: string };

async function approve(run: Run): Promise<Approval | null> {
  const { io, ready, out, err, adapter } = run;
  const { bankId, aspsp, validUntil, redirectUrl, earlier, startedAt } = ready;
  const state = randomText(io, STATE_BYTES, "base64url");
  const started = await adapter.startAuthorization({ aspsp, validUntil, redirectUrl, state });
  if (!started.ok) {
    err(failedLine(bankId, "start", started.error));
    return null;
  }
  const address = readBankAddress(started.value.url);
  if (address === null) {
    err(failedLine(bankId, "start", { kind: "invalid-response", detail: "shape" }));
    return null;
  }
  if (earlier !== null && isAfter(earlier.validUntil, startedAt)) out(mayEndEarlierLine(bankId));
  out(OPEN_ADDRESS);
  out(address);

  for (let pastes = 0; pastes < MAX_PASTES; pastes += 1) {
    const pasted = await ask(run, PASTE_PROMPT, true);
    if (pasted === null) {
      err(stoppedLine(bankId));
      return null;
    }
    const code = readPaste(pasted, redirectUrl, state);
    if (code.ok) return { code: code.value, state };
    err(pasteLine(code.error));
    if (code.error === "not-approved") return null;
  }
  return null;
}

// ---- Steps 4 to 6 ----

/** Step 4; false when the code must not be exchanged. */
async function noteExchange(run: Run): Promise<boolean> {
  const { io, ready, err, progress } = run;
  if (io.stopped()) {
    err(stoppedLine(ready.bankId));
    return false;
  }
  const instant = ready.validUntil.toISOString();
  if (!(await change(run, (newest) => addPossibleSession(newest, instant)))) return false;
  progress.noted = instant;
  if (!io.stopped()) return true;
  err(stoppedLine(ready.bankId));
  // No code was exchanged, so no session can exist.
  await removeNote(run);
  return false;
}

/** Removes the entry of step 4. */
async function removeNote(run: Run): Promise<void> {
  const { noted } = run.progress;
  if (noted === null) return;
  if (await change(run, (newest) => removePossibleSession(newest, noted)))
    run.progress.noted = null;
}

/** Says that a session may be open, as long as the entry of step 4 is in the store. */
function warnMayBeOpen({ ready, err, progress }: Run): void {
  if (progress.noted === null) return;
  err(mayBeOpenLine(ready.bankId, new Date(progress.noted), ready.timezone));
}

/** True when the error says that the aggregator made no session. */
function madeNoSession(error: EbError): boolean {
  switch (error.kind) {
    case "rate-limited":
    case "consent-expired":
    case "state-mismatch":
      return true;
    case "client-error":
      return error.status >= 400 && error.status <= 499;
    default:
      return false;
  }
}

/** Step 5. Reads no stop signal: once begun, the exchange is finished. */
async function exchange(run: Run, { code, state }: Approval): Promise<ConsentSession | null> {
  const session = await run.adapter.completeAuthorization({ code, state, expectedState: state });
  if (session.ok) return session.value;
  run.err(failedLine(run.ready.bankId, "exchange", session.error));
  if (madeNoSession(session.error)) await removeNote(run);
  else warnMayBeOpen(run);
  return null;
}

/** Step 6; false when the session could not be saved. It is then ended at once, with the id from memory. */
async function saveSession(run: Run, session: ConsentSession): Promise<boolean> {
  const { progress } = run;
  const { noted } = progress;
  const { sessionId } = session;
  const validUntil = session.validUntil.toISOString();
  const saved = await change(run, (newest) => {
    const rest = noted === null ? newest : removePossibleSession(newest, noted);
    return { ...rest, toEnd: [...rest.toEnd, { sessionId, validUntil }] };
  });
  if (saved) {
    progress.noted = null;
    progress.saved = true;
    return true;
  }
  if (await endAtAggregator(run, sessionId)) await removeNote(run);
  else warnMayBeOpen(run);
  return false;
}

// ---- Steps 7 and 8 ----

/** Step 7; null when there are no links. */
async function link(run: Run, session: ConsentSession): Promise<StoredLinks | null> {
  const { io, ready, err } = run;
  const { bankId } = ready;
  const sorted = sortAccounts(session.accounts);
  const { usable, repeated, otherCurrency } = sorted;
  const withoutId = session.accountsWithoutUid + repeated;
  if (otherCurrency > 0) err(leftOutLine(bankId, otherCurrency, "in another currency"));
  if (withoutId > 0) err(leftOutLine(bankId, withoutId, "without an id"));
  if (usable.length === 0 || session.validUntil.getTime() <= io.now().getTime()) {
    err(notLinkedLine(bankId, "nothing-to-link"));
    return null;
  }
  const links = await askForLinks(sorted, ready.accountIds, ready.earlier?.links ?? [], (prompt) =>
    ask(run, prompt, false),
  );
  if (links.ok) return links.value;
  err(notLinkedLine(bankId, links.error));
  return null;
}

/** Step 8. The session of the earlier consent goes to `toEnd` in the same save, also when it has expired. */
async function use(run: Run, session: ConsentSession, links: StoredLinks): Promise<boolean> {
  const { sessionId } = session;
  const earlierId = run.ready.earlier?.id ?? null;
  const validUntil = session.validUntil.toISOString();
  const id = randomText(run.io, CONSENT_ID_BYTES, "hex");
  return change(run, (newest) => {
    const { current } = newest;
    // Another command has saved or removed a consent, or has ended this session.
    if ((current?.id ?? null) !== earlierId || !newest.toEnd.some((s) => s.sessionId === sessionId))
      return "conflict";
    const rest = removeSession(newest, sessionId);
    // Only these two fields: the check on read refuses other keys.
    const replaced =
      current === null ? [] : [{ sessionId: current.sessionId, validUntil: current.validUntil }];
    return {
      ...rest,
      toEnd: [...rest.toEnd, ...replaced],
      current: { id, sessionId, validUntil, links },
    };
  });
}

// ---- Steps 9 to 11 ----

/** One request; true when the session has ended. A failure is reported. */
async function endAtAggregator({ ready, err, adapter }: Run, sessionId: string): Promise<boolean> {
  const ended = await adapter.revokeSession(sessionId);
  if (ended.ok || ended.error.kind === "consent-expired") return true;
  err(failedLine(ready.bankId, "ending a session", ended.error));
  return false;
}

/** The stored document, or null when it cannot be read, which is reported once per run. */
async function loadOrReport({ ready, err, progress }: Run): Promise<StoredConsent | null> {
  const stored = await ready.document.load();
  if (stored.ok) return stored.value;
  if (!progress.unreadable) err(unreadableLine(ready.bankId, stored.error));
  progress.unreadable = true;
  return null;
}

/**
 * Step 9 (§ Ending sessions). A session that could not be ended stays in the store for the next command.
 * True when at least one session was ended with a request; one whose end has passed needs none.
 */
async function endSessions(run: Run): Promise<boolean> {
  run.progress.ending = true;
  const stored = await loadOrReport(run);
  let requested = false;
  for (const { sessionId, validUntil } of stored?.toEnd ?? []) {
    if (isAfter(validUntil, run.io.now())) {
      if (!(await endAtAggregator(run, sessionId))) continue;
      requested = true;
    }
    await change(run, (newest) => removeSession(newest, sessionId));
  }
  return requested;
}

/** Step 10: true when the new session is active. Reports the rest, and never changes what is stored. */
async function checkSession({ ready, err, adapter }: Run, sessionId: string): Promise<boolean> {
  const status = await adapter.sessionStatus(sessionId);
  if (status.ok && status.value.active) return true;
  if (status.ok || status.error.kind === "consent-expired") err(notActiveLine(ready.bankId));
  else err(failedLine(ready.bankId, "check", status.error));
  return false;
}

/** Step 11, and the exit code. `works` is false when there is no new consent, or step 10 found a problem. */
async function summary(run: Run, used: boolean, works: boolean): Promise<0 | 2> {
  const { io, ready, out, err, progress } = run;
  const stored = await loadOrReport(run);
  let allEnded = false;
  if (stored !== null) {
    const now = io.now();
    for (const line of statusLines(ready.bankId, stored, ready.accountIds, now, ready.timezone))
      out(line);
    allEnded = !stored.toEnd.some((session) => isAfter(session.validUntil, now));
  }
  if (!used) err(notChangedLine(ready.bankId));
  return works && allEnded && !progress.unreadable ? 0 : 2;
}

// ---- Exceptions ----

/** Says what is left behind. Nothing of the exception is read, and no question is asked. */
async function afterException(run: Run): Promise<1 | 2> {
  const { err, progress } = run;
  err(UNEXPECTED);
  if (!progress.requested) return 1;
  warnMayBeOpen(run);
  if (progress.saved && !progress.ending) {
    try {
      await endSessions(run);
    } catch {
      // one exception was reported already, and the session is still in the store
    }
  }
  return 2;
}
