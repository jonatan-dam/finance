// T163 alerts, sending by e-mail: what is checked before the server is contacted (src/alerts/SPEC.md § Sending by e-mail ›
// Input; acceptance criterion EM2, examples V1 to V10). The server of these tests accepts everything. All values are
// synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BYE,
  C1_ANSWERS,
  Exchange,
  failedWith,
  idle,
  M1,
  type MailChanges,
  mailOf,
  SENT,
  sendToAccepting,
  useMailTimers,
} from "../../tests/helpers/mail.js";
import type { AlertMail } from "./index.js";

useMailTimers();

const a = (length: number): string => "a".repeat(length);
/** A host name of exactly `length` characters, which needs at least 193. */
const hostOf = (length: number): string => [a(63), a(63), a(63), a(length - 192)].join(".");
/** An address of exactly `length` characters with 64 before the `@`. */
const addressOf = (length: number): string =>
  `${a(64)}@${[a(63), a(63), a(length - 193)].join(".")}`;

type Cases = {
  readonly name: string;
  readonly wrong: readonly MailChanges[];
  readonly accepted: readonly MailChanges[];
};
const casesOf = <K extends keyof MailChanges>(
  name: string,
  key: K,
  wrong: readonly MailChanges[K][],
  accepted: readonly MailChanges[K][],
): Cases => {
  const change = (value: MailChanges[K]): MailChanges => ({ [key]: value });
  return { name, wrong: wrong.map(change), accepted: accepted.map(change) };
};

const WRONG_ADDRESSES = [
  "",
  "finance",
  "@example.com",
  "a@b@example.com",
  "a b@example.com",
  "<a@example.com>",
  "a@example.com\r\nX: y",
  "a@localhost",
  `${a(65)}@example.com`,
  addressOf(255),
  // The rest of the rule for an address.
  "a@",
  "a@example.com\n",
  "a@example.com.",
  "a@-a.example.com",
  "a@192.0.2.10",
  "æ@example.com",
  'a"b@example.com',
  "a,b@example.com",
  "a@exam_ple.com",
  "a@\u212aelvin.example.com", // U+212A, which becomes a k in lower case
];
const ACCEPTED_ADDRESSES = [
  "a.b+c@example.com",
  `${a(64)}@example.com`,
  addressOf(254),
  "Finance@Mail.EXAMPLE.com",
  ".!#$%&'*+/=?^_`{|}~-@example.com",
  "0@example.com",
];

const CASES: readonly Cases[] = [
  casesOf(
    "V1 host",
    "host",
    [
      "",
      "mail",
      "localhost",
      "Mail.example.com",
      "mail.example.com.",
      "mail..example.com",
      "-a.example.com",
      "192.0.2.10",
      "mail.example.com:465",
      `${a(64)}.example.com`,
      hostOf(254),
      // The rest of the rule for a DNS name.
      ".example.com",
      "a-.example.com",
      "mail.example.com\n",
      "mail example.com",
      "ma_il.example.com",
      "mæil.example.com",
      "mail.example.123",
    ],
    [
      "mail.example.com",
      "a-b.example",
      `${a(63)}.example.com`,
      hostOf(253),
      "1.example.com",
      "mail.1a.example",
      "a.b",
    ],
  ),
  casesOf(
    "V2 port",
    "port",
    [0, -1, 65536, 465.5, Number.NaN, Number.POSITIVE_INFINITY],
    [1, 465, 65535],
  ),
  casesOf(
    "V3 user",
    "user",
    ["", "a b", "a\r\nb", "æ", a(255), "a\n", "a\u007f"],
    ["app-user", "finance@example.com", a(254), "!", "~"],
  ),
  casesOf(
    "V4 password",
    "password",
    [
      "",
      "a\n",
      "a\u0000b",
      "a\ud800",
      "a\rb",
      "\u001f",
      "a\u007f",
      "\udc00a",
      "\udc00\ud800", // both halves, in the wrong order
    ],
    ["a b", "æøå", " ", "~", "\u0080", "\u{1f511}"],
  ),
  {
    name: "V5 user and password together",
    wrong: [
      { user: "app-user", password: a(363) },
      // 182 characters, but 363 bytes.
      { user: "app-user", password: `${"æ".repeat(181)}a` },
      { user: a(254), password: a(117) },
    ],
    accepted: [
      { user: "app-user", password: a(362) },
      { user: "app-user", password: "æ".repeat(181) },
      { user: a(254), password: a(116) },
    ],
  },
  casesOf("V6 from", "from", WRONG_ADDRESSES, ACCEPTED_ADDRESSES),
  casesOf("V6 to", "to", WRONG_ADDRESSES, ACCEPTED_ADDRESSES),
  casesOf(
    "V7 subject",
    "subject",
    ["", "a\r\nX: y", "a\n", "æ", a(901), "a\tb", "a\u007f"],
    [a(900), " ", "~"],
  ),
  casesOf(
    "V8 lines",
    "lines",
    [[], ["a\r"], ["æ"], ["a\tb"], [a(901)], ["a\n"], ["a\u007f"], ["first", "second", "a\nb"]],
    [[""], [a(900)], [" ~"], ["first", "", "second"]],
  ),
  casesOf(
    "V9 now",
    "now",
    [
      new Date(Number.NaN),
      new Date("1969-12-31T23:59:59.999Z"),
      new Date("+010000-01-01T00:00:00.000Z"),
    ],
    [new Date("1970-01-01T00:00:00.000Z"), new Date("9999-12-31T23:59:59.999Z")],
  ),
];

/** The call gave `invalid-input` without a call of `connect`. */
async function expectInvalid(exchange: Exchange, label?: string): Promise<void> {
  await idle();
  expect(exchange.result, label).toStrictEqual(failedWith("invalid-input"));
  expect(exchange.connectCalls, label).toEqual([]);
}

describe("EM2 wrong input gives invalid-input without a call of connect", () => {
  it.each(CASES)("$name", async ({ wrong }) => {
    for (const changes of wrong)
      await expectInvalid(new Exchange(mailOf(changes)), JSON.stringify(changes));
  });

  it.each([0, 15, 17])("V10 randomBytes gives %i bytes", async (size) => {
    await expectInvalid(new Exchange(mailOf(), { randomBytes: () => new Uint8Array(size) }));
  });

  it("V10 randomBytes throws", async () => {
    const randomBytes = (): never => {
      throw new Error("synthetic");
    };
    await expectInvalid(new Exchange(mailOf(), { randomBytes }));
  });

  it.each(["message", "server", "to", "password", "now"] as const)(
    "reading %s throws",
    async (key) => {
      const mail: AlertMail = Object.defineProperty(mailOf(), key, {
        get: () => {
          throw new Error("synthetic");
        },
      });
      await expectInvalid(new Exchange(mail));
    },
  );
});

describe("EM2 accepted input reaches sent with a server that accepts everything", () => {
  it.each(CASES)("$name", async ({ accepted }) => {
    for (const changes of accepted) {
      const { exchange } = await sendToAccepting(mailOf(changes));
      expect(exchange.result, JSON.stringify(changes)).toStrictEqual(SENT);
    }
  });

  it("V10 randomBytes gives 16 bytes", async () => {
    const { exchange } = await sendToAccepting(mailOf(), { randomBytes: () => new Uint8Array(16) });
    expect(exchange.result).toStrictEqual(SENT);
  });
});

describe("EM2 what is sent is what was checked", () => {
  it("a change of the server, the lines, `now` or another argument after the call changes nothing that is written", async () => {
    const lines = [...mailOf().message.lines];
    const message = { ...mailOf().message, lines };
    const server = { ...mailOf().server };
    const now = new Date(mailOf().now);
    const mail = { ...mailOf(), message, server, now };
    const exchange = new Exchange(mail);

    Object.assign(server, {
      host: "other.example.com",
      port: 1,
      user: "other",
      from: "x@y.example",
    });
    lines[0] = "changed";
    lines.push("added\r\n.");
    now.setTime(0);
    Object.assign(message, { subject: "changed", lines: ["changed"] });
    Object.assign(mail, { to: "other@example.com", password: "changed", now: new Date(0) });

    const unchanged = await sendToAccepting(mailOf());
    const commands = await exchange.play([...C1_ANSWERS, BYE]);
    expect(commands).toEqual(unchanged.commands);
    expect(commands).toContain(M1);
    expect(exchange.connectCalls[0]?.[0]).toMatchObject({ host: "mail.example.com", port: 465 });
    expect(exchange.result).toStrictEqual(SENT);
  });
});
