// T163 alerts, sending by e-mail: answers that refuse, and the form of an answer (src/alerts/SPEC.md § Sending by e-mail ›
// Conversation; acceptance criteria EM8 and EM9, examples F1 to F13 and N1 to N10). All values are synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BYE,
  C1_ANSWERS,
  C2_ANSWERS,
  c1With,
  Exchange,
  failedWith,
  GOODBYE_LIMIT_MS,
  LOGIN_STEPS,
  linesOf,
  M1,
  MAX_ANSWER_BYTES,
  PLAIN_STEPS,
  SEND_LIMIT_MS,
  SENT,
  type Step,
  useMailTimers,
} from "../../tests/helpers/mail.js";
import type { MailFailure } from "./index.js";

useMailTimers();

const LIMIT_MS = 20_000;
/** The places of the steps of C1 in `c1With`. */
const AT = { greeting: 0, ehlo: 1, login: 2, from: 3, to: 4, data: 5, message: 6 } as const;

/**
 * Plays `before`, then the answer that decides: the result is this failure, nothing is written after that answer, also not
 * when the server says more, and the connection is closed.
 */
async function expectRefused(
  before: readonly string[],
  answer: string,
  reason: MailFailure,
): Promise<void> {
  const exchange = new Exchange();
  const commands = await exchange.play(before);
  expect(commands.every((command) => command !== "")).toBe(true);
  expect(exchange.outcome, "no result yet").toBeUndefined();
  await exchange.say(answer);
  expect(exchange.result, answer).toStrictEqual(failedWith(reason));
  expect(exchange.take(), `after ${answer}`).toBe("");
  expect(exchange.connection.destroyed).toBe(true);
}

describe("EM8 an answer that refuses ends the attempt with the reason of its step", () => {
  const plain = (at: number) => C1_ANSWERS.slice(0, at);
  it.each([
    ["F1 greeting 554", plain(AT.greeting), "554 no", "server-refused"],
    ["F2 EHLO 502", plain(AT.ehlo), "502 unknown", "server-refused"],
    ["F3 EHLO without AUTH", plain(AT.ehlo), "250 mail.example.com", "no-login-method"],
    [
      "F4 EHLO with another login method only",
      plain(AT.ehlo),
      "250-mail.example.com\r\n250 AUTH XOAUTH2",
      "no-login-method",
    ],
    ["F5 EHLO with AUTH on the first line", plain(AT.ehlo), "250 AUTH PLAIN", "no-login-method"],
    ["F6 login 454", plain(AT.login), "454 later", "login-refused"],
    ["F7 login 334", plain(AT.login), "334", "login-refused"],
    ["F8 AUTH LOGIN 235 at once", C2_ANSWERS.slice(0, 2), "235 accepted", "login-refused"],
    ["F9 MAIL FROM 553", plain(AT.from), "553 not yours", "sender-refused"],
    ["F10 RCPT TO 550", plain(AT.to), "550 unknown", "recipient-refused"],
    ["F11 DATA 250", plain(AT.data), "250 ok", "message-refused"],
    ["F12 the message 451", plain(AT.message), "451 later", "message-refused"],
    ["F13 the message 354", plain(AT.message), "354 go on", "message-refused"],
  ] as const)("%s", async (_name, before, answer, reason) => {
    await expectRefused(before, linesOf(answer), reason);
  });

  const perStep: readonly { step: Step; before: readonly string[]; title: string }[] = [
    ...PLAIN_STEPS.map((step, i) => ({
      step,
      before: C1_ANSWERS.slice(0, i),
      title: step.name,
    })),
    ...LOGIN_STEPS.slice(2, 5).map((step, i) => ({
      step,
      before: C2_ANSWERS.slice(0, i + 2),
      title: `${step.name} (LOGIN)`,
    })),
  ];
  it.each(perStep)(
    "$title: every other code from 200 to 599 gives $step.reason",
    async ({ step, before }) => {
      let refused = 0;
      for (let code = 200; code <= 599; code += 1) {
        if (step.accepted.includes(code)) continue;
        await expectRefused(before, linesOf(`${String(code)} synthetic`), step.reason);
        refused += 1;
      }
      expect(refused).toBe(400 - step.accepted.length);
    },
    LIMIT_MS,
  );

  it("an answer of several lines refuses only when its last line is there", async () => {
    const exchange = new Exchange();
    await exchange.play([linesOf("554-no")]);
    expect(exchange.outcome).toBeUndefined();
    await exchange.say(linesOf("554 never"));
    expect(exchange.result).toStrictEqual(failedWith("server-refused"));
    expect(exchange.written).toBe("");
  });
});

/** Plays C1 with these answers in place of its own; "sent" needs that the message was written. */
async function playC1(changes: Readonly<Record<number, string>>): Promise<Exchange> {
  const exchange = new Exchange();
  await exchange.play([...c1With(changes), BYE]);
  if (exchange.result.kind === "sent") expect(exchange.written).toContain(M1);
  return exchange;
}

describe("EM9 the form of an answer", () => {
  it("N1 every answer arrives in pieces of one byte: sent", async () => {
    const exchange = new Exchange();
    await exchange.open();
    for (const answer of C1_ANSWERS) await exchange.say(...Array.from(answer));
    await exchange.say(BYE);
    expect(exchange.result).toStrictEqual(SENT);
    const whole = await playC1({});
    expect(exchange.written).toBe(whole.written);
  });

  it.each([
    ["N2 hello", "hello\r\n"],
    ["N3 620 ready", "620 ready\r\n"],
    ["N3 22 ready", "22 ready\r\n"],
    ["N3 220ready", "220ready\r\n"],
    ["N4 a line that ends with LF alone", "220 mail.example.com ready\n"],
    ["a first digit below 2", "120 ready\r\n"],
    ["an empty line", "\r\n"],
    ["a space before the code", " 220 ready\r\n"],
    ["a first line of several that ends with LF alone", "220-mail.example.com\n220 ready\r\n"],
  ])("%s as the greeting: protocol", async (_name, greeting) => {
    await expectRefused([], greeting, "protocol");
  });

  it("N5 lines with different codes: protocol", async () => {
    await expectRefused(
      C1_ANSWERS.slice(0, AT.ehlo),
      linesOf("250-mail.example.com", "251 AUTH PLAIN"),
      "protocol",
    );
  });

  it("N6 the greeting and the answer to EHLO in one piece: protocol", async () => {
    await expectRefused([], `${C1_ANSWERS[0] ?? ""}${linesOf("250 AUTH PLAIN")}`, "protocol");
  });

  it("N7 354 and 250 in one piece: protocol, and the message is not written", async () => {
    await expectRefused(
      C1_ANSWERS.slice(0, AT.data),
      linesOf("354 go on", "250 taken"),
      "protocol",
    );
  });

  it("a part of a line after a complete answer in the same piece: protocol", async () => {
    await expectRefused([], `${C1_ANSWERS[0] ?? ""}2`, "protocol");
  });

  it("N8 250 and 221 in one piece after the message, and then nothing: QUIT, and sent after 5_000 ms", async () => {
    const exchange = new Exchange();
    await exchange.play(C1_ANSWERS.slice(0, AT.message));
    await exchange.say(linesOf("250 taken", "221 bye"));
    expect(exchange.take()).toBe(linesOf("QUIT"));
    await exchange.pass(GOODBYE_LIMIT_MS - 1);
    expect(exchange.outcome).toBeUndefined();
    await exchange.pass(1);
    expect(exchange.result).toStrictEqual(SENT);
    expect(exchange.take()).toBe("");
  });

  it("more bytes after an answer that refuses the message change nothing: message-refused", async () => {
    await expectRefused(
      C1_ANSWERS.slice(0, AT.message),
      linesOf("451 later", "221 bye"),
      "message-refused",
    );
  });

  it("N10 the methods of several AUTH lines count together: sent", async () => {
    const ehlo = linesOf("250-mail.example.com", "250-AUTH XOAUTH2", "250 AUTH PLAIN");
    expect((await playC1({ [AT.ehlo]: ehlo })).result).toStrictEqual(SENT);
  });

  it("PLAIN on a later line than LOGIN is used", async () => {
    const ehlo = linesOf("250-mail.example.com", "250-AUTH LOGIN", "250 Auth Plain");
    const exchange = await playC1({ [AT.ehlo]: ehlo });
    expect(exchange.result).toStrictEqual(SENT);
    expect(exchange.written).toContain("\r\nAUTH PLAIN ");
    expect(exchange.written).not.toContain("AUTH LOGIN");
  });

  it.each(["250 AUTHPLAIN", "250 X AUTH PLAIN", "250 AUTH XPLAIN PLAIN-CLIENTTOKEN LOGINS"])(
    "a line that does not list PLAIN or LOGIN, %s: no-login-method",
    async (line) => {
      await expectRefused(
        C1_ANSWERS.slice(0, AT.ehlo),
        linesOf("250-mail.example.com", line),
        "no-login-method",
      );
    },
  );

  it("the text of a line can be any bytes", async () => {
    const exchange = await playC1({
      [AT.greeting]: linesOf("220-\u0000\u00ff\u0080", "220-", "220 250 \u00c3 -"),
    });
    expect(exchange.result).toStrictEqual(SENT);
  });
});

describe("EM9 N9 at most 65_536 bytes from the server", () => {
  const TAKEN = linesOf("250 taken");

  /** The answers of C1 before the one to the message, with an answer to EHLO that makes them `total` bytes long. */
  function answersOf(total: number): string[] {
    const others = C1_ANSWERS.slice(0, AT.message).filter((_, i) => i !== AT.ehlo);
    const last = linesOf("250 AUTH PLAIN");
    let left = total - others.join("").length - last.length;
    const lines: string[] = [];
    while (left > 0) {
      // A line of 100 bytes; the last one takes the rest, which is at least 100 bytes.
      const size = left >= 200 ? 100 : left;
      lines.push(linesOf(`250-${"x".repeat(size - 6)}`));
      left -= size;
    }
    const answers = [...C1_ANSWERS.slice(0, AT.message)];
    answers[AT.ehlo] = lines.join("") + last;
    expect(answers.join("")).toHaveLength(total);
    return answers;
  }

  it("N9 with the 11 bytes of `250 taken` exactly 65_536: sent", async () => {
    const exchange = new Exchange();
    await exchange.play([...answersOf(MAX_ANSWER_BYTES - TAKEN.length), TAKEN, BYE]);
    expect(exchange.result).toStrictEqual(SENT);
  });

  it("N9 one byte more: protocol", async () => {
    await expectRefused(answersOf(MAX_ANSWER_BYTES - TAKEN.length + 1), TAKEN, "protocol");
  });

  it("the bytes are counted when a piece arrives, before it is read", async () => {
    const refusalOf = (size: number) => linesOf(`554 ${"x".repeat(size - 6)}`);
    await expectRefused([], refusalOf(MAX_ANSWER_BYTES), "server-refused");
    await expectRefused([], refusalOf(MAX_ANSWER_BYTES + 1), "protocol");
  });

  it("a line without an end: the app waits at 65_536 bytes, and one byte more gives protocol", async () => {
    const exchange = new Exchange();
    await exchange.play([`220 ${"x".repeat(MAX_ANSWER_BYTES - 4)}`]);
    expect(exchange.outcome).toBeUndefined();
    await exchange.say("x");
    expect(exchange.result).toStrictEqual(failedWith("protocol"));

    const waiting = new Exchange();
    await waiting.play([`220 ${"x".repeat(MAX_ANSWER_BYTES - 4)}`]);
    await waiting.pass(SEND_LIMIT_MS);
    expect(waiting.result).toStrictEqual(failedWith("timeout"));
  });

  it.each([
    ["65_536 bytes: sent", MAX_ANSWER_BYTES, SENT],
    ["65_537 bytes: protocol", MAX_ANSWER_BYTES + 1, failedWith("protocol")],
  ])("bytes that arrive before secureConnect count too, %s", async (_name, total, result) => {
    const answers = [...C1_ANSWERS.slice(0, AT.message), TAKEN];
    const others = answers.slice(1).join("").length;
    const exchange = new Exchange();
    await exchange.connected();
    await exchange.say(linesOf(`220 ${"x".repeat(total - others - 6)}`));
    expect(exchange.written).toBe("");
    await exchange.secured();
    await exchange.say(...answers.slice(1), BYE);
    expect(exchange.result).toStrictEqual(result);
  });
});
