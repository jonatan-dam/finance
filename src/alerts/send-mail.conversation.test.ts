// T163 alerts, sending by e-mail: whole conversations and the bytes of the message (src/alerts/SPEC.md § Sending by
// e-mail › Conversation, The message; acceptance criteria EM6 and EM7, examples C1 to C3 and M1 to M4). Synthetic values.
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  b64,
  CRLF,
  Exchange,
  failedWith,
  linesOf,
  M1,
  mailOf,
  PLAIN_STEPS,
  SENT,
  sendToAccepting,
  useMailTimers,
} from "../../tests/helpers/mail.js";
import type { MailResult } from "./index.js";

useMailTimers();
afterEach(() => {
  vi.unstubAllEnvs();
});

const PLAIN_LOGIN = b64("\0app-user\0synthetic-password");
const THE_MESSAGE = "(the message M1)";

/** The conversations as the SPEC shows them: `S` is the server and `C` the app. */
const CONVERSATIONS: readonly {
  readonly name: string;
  readonly transcript: readonly string[];
  readonly closedByServer: boolean;
  readonly result: MailResult;
}[] = [
  {
    name: "C1, login with PLAIN",
    transcript: [
      "S: 220 mail.example.com ready",
      "C: EHLO [127.0.0.1]",
      "S: 250-mail.example.com",
      "S: 250-SIZE 1000000",
      "S: 250-AUTH LOGIN PLAIN",
      "S: 250 8BITMIME",
      `C: AUTH PLAIN ${PLAIN_LOGIN}`,
      "S: 235 accepted",
      "C: MAIL FROM:<finance@example.com>",
      "S: 250 ok",
      "C: RCPT TO:<alerts@example.com>",
      "S: 250 ok",
      "C: DATA",
      "S: 354 go on",
      `C: ${THE_MESSAGE}`,
      "S: 250 taken",
      "C: QUIT",
      "S: 221 bye",
    ],
    closedByServer: false,
    result: SENT,
  },
  {
    name: "C2, login with LOGIN and a server that forwards the mail",
    transcript: [
      "S: 220 mail.example.com ready",
      "C: EHLO [127.0.0.1]",
      "S: 250-mail.example.com",
      "S: 250 auth login",
      "C: AUTH LOGIN",
      "S: 334 VXNlcm5hbWU6",
      `C: ${b64("app-user")}`,
      "S: 334 UGFzc3dvcmQ6",
      `C: ${b64("synthetic-password")}`,
      "S: 235 accepted",
      "C: MAIL FROM:<finance@example.com>",
      "S: 250 ok",
      "C: RCPT TO:<alerts@example.com>",
      "S: 251 will forward",
      "C: DATA",
      "S: 354",
      `C: ${THE_MESSAGE}`,
      "S: 250",
      "C: QUIT",
    ],
    closedByServer: true,
    result: SENT,
  },
  {
    name: "C3, the password is refused",
    transcript: [
      "S: 220-mail.example.com",
      "S: 220 ready",
      "C: EHLO [127.0.0.1]",
      "S: 250-mail.example.com",
      "S: 250 AUTH PLAIN",
      `C: AUTH PLAIN ${PLAIN_LOGIN}`,
      "S: 535 not accepted",
    ],
    closedByServer: false,
    result: failedWith("login-refused"),
  },
];

/** A transcript as turns: an answer of the server, and what the app writes after it ("" for nothing). */
function turnsOf(transcript: readonly string[]): { answer: string; command: string }[] {
  const turns: { answer: string; command: string }[] = [];
  let last = "C";
  for (const entry of transcript) {
    const [side, text] = [entry.slice(0, 1), entry.slice(3)];
    if (side === "S" && last === "C") turns.push({ answer: "", command: "" });
    const turn = turns.at(-1);
    if (turn === undefined) throw new Error("test: the server speaks first");
    if (side === "S") turn.answer += text + CRLF;
    else turn.command += text === THE_MESSAGE ? M1 : text + CRLF;
    last = side;
  }
  return turns;
}

describe("EM6 the conversations are exactly as shown", () => {
  it.each(CONVERSATIONS)(
    "$name; no command comes before the last byte of the answer to the one before it",
    async ({ transcript, closedByServer, result }) => {
      const exchange = new Exchange();
      await exchange.open();
      expect(exchange.take()).toBe("");
      const turns = turnsOf(transcript);
      for (const [i, { answer, command }] of turns.entries()) {
        const isBye = i === turns.length - 1 && command === "" && result.kind === "sent";
        if (!isBye) {
          // Everything but the last byte, which is the LF of the last line.
          await exchange.say(answer.slice(0, -1));
          expect(exchange.take(), `before the end of ${answer}`).toBe("");
          expect(exchange.outcome).toBeUndefined();
        }
        await exchange.say(isBye ? answer : answer.slice(-1));
        expect(exchange.take(), `after ${answer}`).toBe(command);
      }
      if (closedByServer) await exchange.event("close");
      expect(exchange.result).toStrictEqual(result);
      expect(exchange.take()).toBe("");
    },
  );

  it("the message and the line with only a dot are one write", async () => {
    const exchange = new Exchange();
    await exchange.play(PLAIN_STEPS.slice(0, 5).map(({ answer }) => answer));
    const before = exchange.connection.writes.length;
    await exchange.say(PLAIN_STEPS[5].answer);
    expect(exchange.connection.writes.slice(before).map(String)).toEqual([M1]);
  });

  it("PLAIN and LOGIN hold the UTF-8 bytes of the password", async () => {
    const password = "æøå \u{1f511}";
    const greeting = linesOf("220 ready");
    const plain = new Exchange(mailOf({ password }));
    expect(await plain.play([greeting, linesOf("250-x", "250 AUTH PLAIN")])).toEqual([
      linesOf("EHLO [127.0.0.1]"),
      linesOf(`AUTH PLAIN ${b64(`\0app-user\0${password}`)}`),
    ]);
    const login = new Exchange(mailOf({ password }));
    const answers = [greeting, linesOf("250-x", "250 AUTH LOGIN"), linesOf("334"), linesOf("334")];
    expect((await login.play(answers)).at(-1)).toBe(linesOf(b64(password)));
  });
});

/** The message that is sent for these changes, as its lines without the last, empty text after the last CRLF. */
async function messageLines(changes: Parameters<typeof mailOf>[0]): Promise<string[]> {
  const { exchange, commands } = await sendToAccepting(mailOf(changes));
  expect(exchange.result).toStrictEqual(SENT);
  const message = commands[5] ?? "";
  expect(message.endsWith(CRLF)).toBe(true);
  return message.slice(0, -2).split(CRLF);
}
const headerOf = (lines: readonly string[], name: string): string | undefined =>
  lines.slice(0, lines.indexOf("")).find((line) => line.startsWith(`${name}: `));

describe("EM7 the message", () => {
  it("M1 has exactly these bytes, and randomBytes is called once, with 16", async () => {
    const { exchange, commands } = await sendToAccepting(mailOf());
    expect(commands[5]).toBe(M1);
    expect(exchange.randomCalls).toEqual([[16]]);
  });

  it("M2 a line that starts with a dot gets one more in front, and no other line changes", async () => {
    const lines = await messageLines({ lines: [".", "..x", "a.b", "", "QUIT"] });
    expect(lines.slice(lines.indexOf("") + 1)).toEqual(["..", "...x", "a.b", "", "QUIT", "."]);
  });

  it("M3 another day", async () => {
    const lines = await messageLines({ now: new Date("2030-01-01T00:00:00.999Z") });
    expect(headerOf(lines, "Date")).toBe("Date: Tue, 01 Jan 2030 00:00:00 +0000");
  });

  it("M4 capitals in the sender stay as they are", async () => {
    const from = "Finance@Mail.Example.com";
    const { exchange, commands } = await sendToAccepting(mailOf({ from }));
    expect(exchange.result).toStrictEqual(SENT);
    expect(commands[2]).toBe(linesOf(`MAIL FROM:<${from}>`));
    const lines = (commands[5] ?? "").split(CRLF);
    expect(headerOf(lines, "From")).toBe(`From: <${from}>`);
    expect(headerOf(lines, "Message-ID")).toBe(
      "Message-ID: <000102030405060708090a0b0c0d0e0f@Mail.Example.com>",
    );
  });

  it("the day and the month have their English names", async () => {
    const days = [
      "Thu, 01 Jan",
      "Sun, 01 Feb",
      "Sun, 01 Mar",
      "Wed, 01 Apr",
      "Fri, 01 May",
      "Mon, 01 Jun",
      "Wed, 01 Jul",
      "Sat, 01 Aug",
      "Tue, 01 Sep",
      "Thu, 01 Oct",
      "Sun, 01 Nov",
      "Tue, 01 Dec",
    ];
    for (const [month, day] of days.entries()) {
      const lines = await messageLines({ now: new Date(Date.UTC(2026, month, 1, 7, 8, 9)) });
      expect(headerOf(lines, "Date")).toBe(`Date: ${day} 2026 07:08:09 +0000`);
    }
  });

  it("the date is in UTC, whatever the time zone of the machine is", async () => {
    vi.stubEnv("TZ", "Pacific/Kiritimati");
    expect(new Date(0).getTimezoneOffset()).toBe(640); // the zone is in force
    const lines = await messageLines({ now: new Date("2026-03-12T23:30:00.000Z") });
    expect(headerOf(lines, "Date")).toBe("Date: Thu, 12 Mar 2026 23:30:00 +0000");
  });
});
