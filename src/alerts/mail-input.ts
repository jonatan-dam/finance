// What is checked before the mail server is contacted (SPEC.md § Sending by e-mail › Input, T163). Pure.
import type { AlertMail, MailIo } from "./mail-types.js";

/** One message that passed every check. It holds only texts and numbers, so a later change of the arguments has no effect. */
export type CheckedMail = {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly lines: readonly string[];
  /** Milliseconds since the epoch. */
  readonly sentAt: number;
  /** The random part of the header `Message-ID`, in hex. */
  readonly id: string;
};

const MAX_HOST_LENGTH = 253;
const LABEL_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const ALL_DIGITS_PATTERN = /^[0-9]+$/;
const MAX_PORT = 65_535;
const USER_PATTERN = /^[!-~]{1,254}$/;
/** The login then stays within a line of 512 bytes. */
const MAX_LOGIN_BYTES = 370;
const MAX_ADDRESS_LENGTH = 254;
const LOCAL_PART_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/;
const SUBJECT_PATTERN = /^[ -~]{1,900}$/;
const LINE_PATTERN = /^[ -~]{0,900}$/;
const MAX_YEAR = 9999;
const ID_BYTES = 16;

// A pattern turns a value that is no text into one, so the type is checked first.
const matches = (value: unknown, pattern: RegExp): boolean =>
  typeof value === "string" && pattern.test(value);

/** At least two lower-case labels, the last one not only digits. `src/config` has the same rule but does not export it. */
function isHostName(value: unknown): boolean {
  if (typeof value !== "string" || value.length > MAX_HOST_LENGTH) return false;
  const labels = value.split(".");
  return (
    labels.length >= 2 &&
    labels.every((label) => LABEL_PATTERN.test(label)) &&
    !ALL_DIGITS_PATTERN.test(labels.at(-1) ?? "")
  );
}

function isAddress(value: unknown): boolean {
  if (typeof value !== "string" || value.length > MAX_ADDRESS_LENGTH) return false;
  const [local, domain, ...rest] = value.split("@");
  if (domain === undefined || rest.length > 0) return false;
  // Only ASCII letters: toLowerCase on the whole text would turn U+212A into an allowed "k".
  const lowerCaseDomain = domain.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
  return matches(local, LOCAL_PART_PATTERN) && isHostName(lowerCaseDomain);
}

const isPort = (value: unknown): boolean =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_PORT;

/** Not empty, no control character, and nothing that UTF-8 cannot hold unchanged. */
function isPassword(value: unknown): boolean {
  if (typeof value !== "string" || value === "" || !value.isWellFormed()) return false;
  // In UTF-8 every byte of a character above U+007F is above 0x7f too.
  return Buffer.from(value, "utf8").every((byte) => byte > 0x1f && byte !== 0x7f);
}

/** Written so that the time of an invalid date, NaN, is refused. */
const isSendTime = (time: number): boolean =>
  time >= 0 && new Date(time).getUTCFullYear() <= MAX_YEAR;

function read(mail: AlertMail, randomBytes: MailIo["randomBytes"]): CheckedMail | null {
  const { message, server, to, password, now } = mail;
  const { host, port, user, from } = server;
  const { subject, lines: givenLines } = message;
  if (!Array.isArray(givenLines)) return null;
  const lines: readonly string[] = [...(givenLines as readonly string[])];
  const sentAt = now.getTime();

  const valid =
    isHostName(host) &&
    isPort(port) &&
    matches(user, USER_PATTERN) &&
    isPassword(password) &&
    Buffer.byteLength(user + password, "utf8") <= MAX_LOGIN_BYTES &&
    isAddress(from) &&
    isAddress(to) &&
    matches(subject, SUBJECT_PATTERN) &&
    lines.length > 0 &&
    lines.every((line) => matches(line, LINE_PATTERN)) &&
    isSendTime(sentAt);
  if (!valid) return null;

  const random = Buffer.from(randomBytes(ID_BYTES));
  if (random.length !== ID_BYTES) return null;
  const id = random.toString("hex");
  return { host, port, user, password, from, to, subject, lines, sentAt, id };
}

/** Reads every value once and checks it; null when a rule is broken, or when reading or `randomBytes` throws. */
export function checkedMail(
  mail: AlertMail,
  randomBytes: MailIo["randomBytes"],
): CheckedMail | null {
  try {
    return read(mail, randomBytes);
  } catch {
    return null;
  }
}
