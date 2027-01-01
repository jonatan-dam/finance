// The bytes of the message, with its headers (SPEC.md § Sending by e-mail › The message, T163). Pure.
import type { CheckedMail } from "./mail-input.js";

export const CRLF = "\r\n";

/** In UTC, always with `+0000`, so it does not give the time zone. */
const dateHeader = (time: number): string => new Date(time).toUTCString().replace(/GMT$/, "+0000");

/** The headers, an empty line, the lines and the line `.` that ends the message. ASCII only. */
export function messageText(mail: CheckedMail): string {
  const domain = mail.from.slice(mail.from.indexOf("@") + 1);
  return [
    `From: <${mail.from}>`,
    `To: <${mail.to}>`,
    `Subject: ${mail.subject}`,
    `Date: ${dateHeader(mail.sentAt)}`,
    `Message-ID: <${mail.id}@${domain}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=us-ascii",
    "Content-Transfer-Encoding: 7bit",
    "Auto-Submitted: auto-generated",
    "",
    // The server takes the added dot away again; without it, a line "." would end the message.
    ...mail.lines.map((line) => (line.startsWith(".") ? `.${line}` : line)),
    ".",
  ]
    .map((line) => line + CRLF)
    .join("");
}
