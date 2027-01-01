// Types of sending by e-mail (SPEC.md § Sending by e-mail, T163). Only files named mail-*.ts import from node:tls and
// node:stream (EM1), so these types are not in types.ts.
import type { Duplex } from "node:stream";
import type { ConnectionOptions } from "node:tls";
import type { AlertMessage } from "./types.js";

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
