// Every line of the alert command (SPEC.md § Output, § Messages). No other file builds a line. A line holds fixed text,
// a configured id and a code only: never a key, a consent id, an address, an amount, a day, the text of an alert, or
// text from the mail server or an exception.
import type { MailFailure } from "../alerts/index.js";
import type { StoreOpenError } from "../store/index.js";

export type WriteLine = (line: string) => void;

/** Start of every line on stderr. */
export const ERR_PREFIX = "finance alert: ";

/** A line writer that ignores an exception from the injected function (SPEC § Failures). */
export function safeWriter(write: WriteLine, prefix = ""): WriteLine {
  return (line) => {
    try {
      write(`${prefix}${line}`);
    } catch {
      // the command goes on with the next step
    }
  };
}

// ---- Outcome (§ Output, on `out`) ----

export const NONE_NEW = "alerts: none new";
export const SENT = "alerts: sent";
export const NOT_SENT = "alerts: not sent";

// ---- What could not be read, sent or saved (§ Output, on `err`) ----

export const LIST_NOT_READABLE = "the list of sent alerts cannot be read";
export const DATA_NOT_LOADED = "the data for the tax card cannot be loaded";

export const consentLine = (bankId: string, code: "storage" | "stored-invalid"): string =>
  `${bankId}: the stored consent cannot be read: ${code}`;

export const importLine = (accountId: string): string =>
  `${accountId}: the import progress cannot be read: storage`;

export const notSentLine = (reason: MailFailure | "unexpected"): string =>
  `the message was not sent: ${reason}`;

export const notSavedLine = (code: "storage" | "revision-conflict"): string =>
  `the list of sent alerts was not saved: ${code}`;

// ---- Refusals and exceptions (§ Messages, on `err`) ----

/** Fixed text: it never repeats an argument, which could be a pasted secret. */
export const NO_ARGUMENTS = "the command takes no arguments";
export const NO_MAIL_SERVER = "alerts.mail_server is not in the config";
export const WRONG_CLOCK = "the clock of this machine is wrong";
export const UNEXPECTED = "unexpected error";

/** Takes the kind and never the error itself. */
export const storeLine = (kind: StoreOpenError["kind"]): string => `store: ${kind}`;
