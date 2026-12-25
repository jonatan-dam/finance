// Every line of the consent command (SPEC.md § Output, § Messages, T074, T075). No other file builds a line. Lines hold
// configured ids, counts, kinds, rules and times only: never a session id, code, state, uid, match key, name,
// number end or secret. The bank's address is the one text from outside, and paste.ts checks it first.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EbError, EbLogEntry } from "../adapters/enable-banking/index.js";
import type { StoredConsent } from "./stored-document.js";

export type WriteLine = (line: string) => void;

/** Start of every line on stderr. */
export const ERR_PREFIX = "finance consent: ";

/** A line writer that ignores an exception from the injected function (SPEC § Exit codes). */
export function safeWriter(write: WriteLine, prefix = ""): WriteLine {
  return (line) => {
    try {
      write(`${prefix}${line}`);
    } catch {
      // the command goes on
    }
  };
}

// ---- Refusals of the start (§ Messages) ----

export const USAGE = "usage: give <bank> | status [--check] | revoke [--forget] <bank>";
export const NOT_BUILT = "this command is not built yet";
export const NEEDS_TERMINAL = "give needs a terminal";
export const UNKNOWN_BANK = "the bank is not in the config, or does not use the aggregator";
export const REDIRECT_PARAMETERS = "redirect_url must not have a parameter state, code or error";
export const FACTS_UNREADABLE = "facts: cannot be read";
export const STOPPED = "stopped by a signal";
export const UNEXPECTED = "unexpected error";

export const setupLine = (bankId: string, kind: EbError["kind"]): string => `${bankId}: ${kind}`;
export const noAccountLine = (bankId: string): string => `${bankId}: no account is configured`;
export const factLine = (id: string, problem: "unknown" | "invalid"): string =>
  `fact ${id}: ${problem}`;
export const credentialsLine = (bankId: string): string =>
  `${bankId}: the credentials do not have the right form`;
export const storeLine = (kind: string): string => `store: ${kind}`;

// ---- Lines on stderr while the command runs ----

/** One line of the adapter's log. */
export const callLine = (entry: EbLogEntry): string =>
  `call ${entry.op}, status ${entry.status === null ? "-" : String(entry.status)}, attempt ${String(entry.attempt)}`;

/** The kind, with the HTTP status when there is one. Never the code: it comes from the response body. */
function errorText(error: EbError): string {
  return error.kind === "client-error" || error.kind === "server-error"
    ? `${error.kind} ${String(error.status)}`
    : error.kind;
}

export const failedLine = (
  bankId: string,
  step: "start" | "exchange" | "ending a session" | "check",
  error: EbError,
): string => `${bankId}: ${step} failed: ${errorText(error)}`;

export const pasteLine = (
  rule: "wrong-address" | "other-attempt" | "not-approved" | "no-code",
): string => `the pasted text is not usable: ${rule}`;

export const stoppedLine = (bankId: string): string => `${bankId}: stopped before the exchange`;

/** Used on stderr after an exchange without a known result, and on stdout in the summary. */
export const mayBeOpenLine = (bankId: string, until: Date, timezone: string): string =>
  `${bankId}: a session that the app cannot end may be open until ${timeText(until, timezone)}`;

export const notSavedLine = (
  bankId: string,
  kind: "conflict" | "storage" | "stored-invalid",
): string => `${bankId}: not saved: ${kind}`;

export const leftOutLine = (
  bankId: string,
  count: number,
  why: "in another currency" | "without an id",
): string => `${bankId}: ${String(count)} accounts ${why}`;

export const notLinkedLine = (
  bankId: string,
  why: "nothing-to-link" | "not-linked" | "stopped",
): string => `${bankId}: not linked: ${why}`;

export const notActiveLine = (bankId: string): string =>
  `${bankId}: the new consent is not active; give it again`;

export const notChangedLine = (bankId: string): string =>
  `${bankId}: the consent that imports use was not changed`;

export const unreadableLine = (bankId: string, kind: "storage" | "stored-invalid"): string =>
  `${bankId}: the stored consent cannot be read: ${kind}`;

// ---- Lines on stdout ----

/** Before the address, when a consent is still usable: at some banks the approval itself ends it. */
export const mayEndEarlierLine = (bankId: string): string =>
  `${bankId}: approving can end the consent in use at once; finish the renewal to keep imports going`;

export const OPEN_ADDRESS = "open this address in a browser and approve at the bank:";

/** `YYYY-MM-DD HH:MM` in `timezone`; the seconds are cut. */
function timeText(at: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    calendar: "gregory",
    numberingSystem: "latn",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  const year = part("year").padStart(4, "0");
  return `${year}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}

/** The lines of § Status for one bank. Entries that have expired are not shown. */
export function statusLines(
  bankId: string,
  stored: StoredConsent,
  accountIds: readonly string[],
  now: Date,
  timezone: string,
): string[] {
  const { current } = stored;
  const lines: string[] = [];
  if (current === null) lines.push(`${bankId}: no consent`);
  else {
    const until = new Date(current.validUntil);
    const usable = now.getTime() < until.getTime();
    lines.push(`${bankId}: ${usable ? "usable until" : "expired on"} ${timeText(until, timezone)}`);
  }
  const linked = new Set(current?.links.map((link) => link.accountId));
  for (const id of accountIds)
    lines.push(`${bankId}: ${id} ${linked.has(id) ? "linked" : "not linked"}`);

  const isOpen = (instant: string): boolean => Date.parse(instant) > now.getTime();
  const toEnd = stored.toEnd.filter((session) => isOpen(session.validUntil)).length;
  if (toEnd > 0) lines.push(`${bankId}: sessions still to be ended: ${String(toEnd)}`);
  const open = stored.mayBeOpen.filter(isOpen).map((instant) => Date.parse(instant));
  // The latest instant, which is not always the last one in the list.
  if (open.length > 0) lines.push(mayBeOpenLine(bankId, new Date(Math.max(...open)), timezone));
  return lines;
}
