// Types of src/alerts (SPEC.md § Public API › Alert conditions, T098; › Import that fails or stops, T108).
import type { Duplex } from "node:stream";
import type { ConnectionOptions } from "node:tls";
import type { IsoDate } from "../core/index.js";

/** One alert. `key` names its condition for the app and is never sent. `text` is one fixed line for the message. */
export type Alert = { readonly key: string; readonly text: string };

/** What one rule found. */
export type AlertConditions = {
  /** The alerts whose condition holds now, whether they were sent before or not. */
  readonly due: readonly Alert[];
  /** Keys of conditions that are over: if one of them holds again later, it is a new alert. */
  readonly over: readonly string[];
};

/** The consent of one bank: its random id, which changes at every renewal, and when it ends. */
export type ConsentEnd = { readonly id: string; readonly validUntil: Date };

/** One message to send. It holds fixed texts only: no key, id, day, amount or name. */
export type AlertMessage = { readonly subject: string; readonly lines: readonly string[] };

/** What one run has to do. */
export type AlertPlan = {
  /** One message for all alerts that were not sent before; null when there is none. */
  readonly message: AlertMessage | null;
  /** The keys to remember when the message was sent. */
  readonly keysIfSent: readonly string[];
  /** The keys to remember when there was no message, or when it was not sent. */
  readonly keysIfNotSent: readonly string[];
};

/** How far the import of one account has come, from what is stored. */
export type ImportProgress =
  /** Transactions are imported up to this day. */
  | { readonly kind: "imported"; readonly to: IsoDate }
  /** Tried, but no transactions were ever imported. `triedOnOtherDay`: there was also an attempt on another day than `lastTried`. */
  | {
      readonly kind: "never-imported";
      readonly lastTried: IsoDate;
      readonly triedOnOtherDay: boolean;
    }
  /** No attempt was ever made. */
  | { readonly kind: "never-tried" }
  /** The stored state is not valid, so the import refuses the account until it is repaired. */
  | { readonly kind: "stored-invalid" };

/** One account at a bank with a route. */
export type AccountImport = {
  readonly accountId: string;
  /** When the consent of its bank ends; null without a consent; "unreadable" when the stored consent cannot be read. */
  readonly consentEnd: Date | null | "unreadable";
  readonly progress: ImportProgress;
};

// Sending by e-mail (SPEC.md § Sending by e-mail, T163). Only files named mail-*.ts may import from node:tls and
// node:stream (EM1), so the implementation moves the types below to such a file.

/** The mail submission server. The object `alerts.mail_server` of the config fits as it is. */
export type MailServer = {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  /** The address of the sender. */
  readonly from: string;
};

/** One message with everything that is needed to send it. `password` is the secret itself, not a reference. */
export type AlertMail = {
  readonly message: AlertMessage;
  readonly server: MailServer;
  readonly to: string;
  readonly password: string;
  /** For the header `Date` only. */
  readonly now: Date;
};

/** The part of a `TLSSocket` that is used. It gives the events `connect` and `secureConnect` too. */
export type MailConnection = Duplex & { readonly authorized: boolean };

/** What comes from outside. The entry file passes `connect` of `node:tls` and `randomBytes` of `node:crypto`. */
export type MailIo = {
  readonly connect: (options: ConnectionOptions) => MailConnection;
  readonly randomBytes: (size: number) => Uint8Array;
};

/** Why a message counts as not sent. */
export type MailFailure =
  | "invalid-input"
  | "network"
  | "tls"
  | "timeout"
  | "protocol"
  | "server-refused"
  | "no-login-method"
  | "login-refused"
  | "sender-refused"
  | "recipient-refused"
  | "message-refused";

export type MailResult =
  { readonly kind: "sent" } | { readonly kind: "failed"; readonly reason: MailFailure };
