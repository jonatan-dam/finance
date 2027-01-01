// What the app says to the mail server, and which answers it accepts (SPEC.md § Sending by e-mail › Conversation, T163).
// Pure: it gives the commands and never sees the connection.
import type { CheckedMail } from "./mail-input.js";
import { CRLF, messageText } from "./mail-message.js";
import type { MailFailure } from "./mail-types.js";

/** One step: what to write, and how to judge the answer to it. */
export type Turn = {
  /** Null for the greeting, which comes without a command. */
  readonly write: string | null;
  readonly accepted: readonly string[];
  /** The result when the answer has another code. */
  readonly reason: MailFailure;
  /** True only for the message: bytes after the answer to it do not matter. */
  readonly last: boolean;
};

/** Gives the turns in order and gets the texts of each accepted answer back. `taken`: the server has accepted the message. */
export type Conversation = Generator<Turn, "taken" | "no-login-method", readonly string[]>;

/** A constant, the same for everyone, so it says nothing about the machine. */
const EHLO = "EHLO [127.0.0.1]";
export const QUIT = `QUIT${CRLF}`;

const base64 = (text: string): string => Buffer.from(text, "utf8").toString("base64");

const command = (line: string, accepted: readonly string[], reason: MailFailure): Turn => ({
  write: line + CRLF,
  accepted,
  reason,
  last: false,
});

/** The login methods that the answer to EHLO lists, in upper case. Its first line is only a greeting. */
function loginMethods(texts: readonly string[]): ReadonlySet<string> {
  const lines = texts.slice(1).map((text) => text.toUpperCase().split(" "));
  return new Set(lines.flatMap(([keyword, ...methods]) => (keyword === "AUTH" ? methods : [])));
}

export function* conversation(mail: CheckedMail): Conversation {
  const { user, password, from, to } = mail;
  yield { write: null, accepted: ["220"], reason: "server-refused", last: false };
  const methods = loginMethods(yield command(EHLO, ["250"], "server-refused"));

  if (methods.has("PLAIN")) {
    const login = base64(`\0${user}\0${password}`);
    yield command(`AUTH PLAIN ${login}`, ["235"], "login-refused");
  } else if (methods.has("LOGIN")) {
    yield command("AUTH LOGIN", ["334"], "login-refused");
    yield command(base64(user), ["334"], "login-refused");
    yield command(base64(password), ["235"], "login-refused");
  } else return "no-login-method";

  yield command(`MAIL FROM:<${from}>`, ["250"], "sender-refused");
  yield command(`RCPT TO:<${to}>`, ["250", "251"], "recipient-refused");
  yield command("DATA", ["354"], "message-refused");
  yield { write: messageText(mail), accepted: ["250"], reason: "message-refused", last: true };
  return "taken";
}
