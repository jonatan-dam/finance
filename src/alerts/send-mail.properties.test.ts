// T163 alerts, sending by e-mail: the property tests (src/alerts/SPEC.md § Invariants › Sending by e-mail), with a server
// that follows a script. The generators reach both ends of every rule of § Input. All values are synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tally } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BYE,
  C1_ANSWERS,
  CONNECTION_EVENTS,
  type ConnectionEvent,
  CRLF,
  Exchange,
  failedWith,
  GOODBYE_LIMIT_MS,
  idle,
  LOGIN_STEPS,
  linesOf,
  mailOf,
  PLAIN_STEPS,
  SEND_LIMIT_MS,
  SENT,
  sendToAccepting,
  useMailTimers,
  WAYS,
} from "../../tests/helpers/mail.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { AlertMail, MailResult } from "./index.js";

useMailTimers();

const LIMIT_MS = 30_000;

// ---- Generators: accepted input ----

const range = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => String.fromCharCode(from + i));
const DIGITS = range(0x30, 0x39);
const LETTERS = range(0x61, 0x7a);
const CAPITALS = range(0x41, 0x5a);
const textOf = (characters: readonly string[], minLength: number, maxLength: number) =>
  fc.string({ unit: fc.constantFrom(...characters), minLength, maxLength });

/** A label of a DNS name of exactly `length` characters; `first` are the characters it can start with. */
const labelOf = (length: number, first: readonly string[] = [...LETTERS, ...DIGITS]) =>
  length === 1
    ? fc.constantFrom(...first)
    : fc
        .tuple(
          fc.constantFrom(...first),
          textOf([...LETTERS, ...DIGITS, "-"], length - 2, length - 2),
          fc.constantFrom(...LETTERS, ...DIGITS),
        )
        .map((parts) => parts.join(""));
/** A DNS name with labels of these lengths; the last one starts with a letter, so it is not only digits. */
const hostOf = (...lengths: readonly number[]) =>
  fc
    .tuple(...lengths.map((n, i) => labelOf(n, i === lengths.length - 1 ? LETTERS : undefined)))
    .map((labels) => labels.join("."));
const shortHostArb = fc
  .array(fc.integer({ min: 1, max: 12 }), { minLength: 2, maxLength: 4 })
  .chain((lengths) => hostOf(...lengths));
/** Host names of 3 to 253 characters. */
const hostArb = fc.oneof(
  { weight: 4, arbitrary: shortHostArb },
  { weight: 1, arbitrary: hostOf(1, 1) },
  { weight: 1, arbitrary: hostOf(63, 63, 63, 61) },
);

const LOCAL = [...CAPITALS, ...LETTERS, ...DIGITS, ...Array.from(".!#$%&'*+/=?^_`{|}~-")];
/** Addresses of 5 to 254 characters, also with capitals after the `@`. */
const addressArb = fc.oneof(
  { weight: 4, arbitrary: fc.tuple(textOf(LOCAL, 1, 64), fc.mixedCase(shortHostArb)) },
  { weight: 1, arbitrary: fc.tuple(textOf(LOCAL, 64, 64), hostOf(63, 63, 61)) },
  { weight: 1, arbitrary: fc.tuple(textOf(LOCAL, 1, 1), hostOf(63, 63, 63, 60)) },
);
const addressTextArb = addressArb.map((parts) => parts.join("@"));

const VISIBLE = range(0x21, 0x7e);
/** Characters of a password, of 1 to 4 bytes in UTF-8. */
const PASSWORD = [" ", ...VISIBLE, "\u0080", "æ", "\u07ff", "€", "\uffff", "\u{1f511}"];
const bytesOf = (text: string): number => Buffer.byteLength(text, "utf8");
/** A user and a password of together 2 to 370 bytes. */
const loginArb = fc
  .oneof(
    { weight: 4, arbitrary: fc.tuple(textOf(VISIBLE, 1, 30), textOf(PASSWORD, 1, 60)) },
    { weight: 1, arbitrary: fc.tuple(textOf(VISIBLE, 254, 254), textOf(VISIBLE, 116, 116)) },
    { weight: 1, arbitrary: fc.tuple(textOf(VISIBLE, 1, 1), textOf(VISIBLE, 369, 369)) },
  )
  .filter(([user, password]) => bytesOf(user) + bytesOf(password) <= 370);

const PRINTABLE = [" ", ...VISIBLE];
/** Lines of 0 to 900 characters; those with a meaning in the protocol are common. */
const lineArb = fc.oneof(
  fc.constantFrom("", ".", "..", "..x", ".x", "a.b", "QUIT", "DATA", " ", "From: x"),
  textOf(PRINTABLE, 0, 80),
  textOf(PRINTABLE, 0, 20).map((text) => `.${text}`),
  textOf(PRINTABLE, 900, 900),
);

const mailArb: fc.Arbitrary<AlertMail> = fc
  .record({
    host: hostArb,
    port: fc.oneof(fc.constantFrom(1, 465, 65535), fc.integer({ min: 1, max: 65535 })),
    login: loginArb,
    from: addressTextArb,
    to: addressTextArb,
    subject: fc.oneof(textOf(PRINTABLE, 1, 80), textOf(PRINTABLE, 900, 900)),
    lines: fc.array(lineArb, { minLength: 1, maxLength: 6 }),
    now: fc.oneof(
      fc.constantFrom(new Date(0), new Date("9999-12-31T23:59:59.999Z")),
      fc.date({
        min: new Date(0),
        max: new Date("9999-12-31T23:59:59.999Z"),
        noInvalidDate: true,
      }),
    ),
  })
  .map(({ login: [user, password], ...rest }) => mailOf({ ...rest, user, password }));

/** Any input at all: accepted, with one value replaced by anything, or anything. */
const anyMailArb: fc.Arbitrary<AlertMail> = fc.oneof(
  { weight: 6, arbitrary: mailArb },
  {
    weight: 2,
    arbitrary: fc
      .tuple(
        mailArb,
        fc.constantFrom(
          "host",
          "port",
          "user",
          "from",
          "to",
          "password",
          "subject",
          "lines",
          "now",
        ),
        fc.oneof(fc.anything(), fc.string({ unit: "binary" })),
      )
      .map(([{ message, server, to, password, now }, key, value]) =>
        mailOf({ ...message, ...server, to, password, now, ...{ [key]: value } }),
      ),
  },
  { weight: 1, arbitrary: fc.anything().map((value) => value as AlertMail) },
);

// ---- Generators: what the server does ----

type Action =
  /** The next answer of C1. */
  | { readonly kind: "accept" }
  | { readonly kind: "bytes"; readonly bytes: Uint8Array }
  | { readonly kind: "event"; readonly event: ConnectionEvent }
  | { readonly kind: "wait"; readonly ms: number };

const codeArb = fc.integer({ min: 200, max: 599 });
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 30, arbitrary: fc.constant<Action>({ kind: "accept" }) },
  {
    weight: 1,
    arbitrary: fc.uint8Array({ maxLength: 40 }).map((bytes): Action => ({ kind: "bytes", bytes })),
  },
  {
    weight: 1,
    arbitrary: fc
      .tuple(codeArb, fc.constantFrom(" ", "-", ""), fc.constantFrom(CRLF, "\n", ""))
      .map(([code, mark, end]): Action => {
        return { kind: "bytes", bytes: Buffer.from(`${String(code)}${mark}${end}`) };
      }),
  },
  {
    weight: 1,
    arbitrary: fc
      .constantFrom(...CONNECTION_EVENTS)
      .map((event): Action => ({ kind: "event", event })),
  },
  {
    weight: 1,
    arbitrary: fc.integer({ min: 0, max: 70_000 }).map((ms): Action => ({ kind: "wait", ms })),
  },
);

const RESULTS: readonly MailResult[] = (Object.keys(WAYS) as (keyof typeof WAYS)[]).map((key) =>
  key === "sent" ? SENT : failedWith(key),
);

describe("property: sendAlertMail always resolves", () => {
  it(
    "for any input and any bytes from the server it gives one of the results, and connect is called at most once",
    async () => {
      const seen = tally("sent", "invalid-input", "protocol", "network", "timeout");
      await fc.assert(
        fc.asyncProperty(
          anyMailArb,
          fc.array(actionArb, { minLength: 1, maxLength: 12 }),
          async (mail, actions) => {
            const exchange = new Exchange(mail);
            await exchange.open();
            let accepted = 0;
            for (const action of actions) {
              if (action.kind === "accept") await exchange.say(C1_ANSWERS[accepted++] ?? BYE);
              else if (action.kind === "bytes") await exchange.say(action.bytes);
              else if (action.kind === "wait") await exchange.pass(action.ms);
              else if (exchange.connectCalls.length > 0) await exchange.event(action.event);
            }
            await exchange.pass(SEND_LIMIT_MS);
            await exchange.pass(GOODBYE_LIMIT_MS);
            const { result } = exchange;
            expect(RESULTS).toContainEqual(result);
            expect(Object.keys(result).sort()).toEqual(
              result.kind === "sent" ? ["kind"] : ["kind", "reason"],
            );
            expect(exchange.connectCalls.length).toBeLessThanOrEqual(1);
            const kind = result.kind === "sent" ? "sent" : result.reason;
            if (
              kind === "sent" ||
              kind === "invalid-input" ||
              kind === "protocol" ||
              kind === "network" ||
              kind === "timeout"
            )
              seen.count(kind);
          },
        ),
      );
      seen.expectEach();
    },
    LIMIT_MS,
  );
});

describe("property: sent needs the whole message and then a 250", () => {
  it(
    "the result is sent exactly when every step has an accepted code, and the last answer came after the whole message",
    async () => {
      const seen = tally("sent", "refused before the message", "refused after the message");
      const stepsArb = fc.constantFrom(PLAIN_STEPS, LOGIN_STEPS).chain((steps) =>
        fc.record({
          steps: fc.constant(steps),
          // Most scripts change no code or one code.
          change: fc.option(fc.tuple(fc.nat({ max: steps.length - 1 }), codeArb)),
        }),
      );
      await fc.assert(
        fc.asyncProperty(mailArb, stepsArb, async (mail, { steps, change }) => {
          const answers = steps.map(({ answer }, i) =>
            i === change?.[0] ? answer.replaceAll(/^[0-9]{3}/gm, String(change[1])) : answer,
          );
          const refused = steps.findIndex(
            ({ accepted }, i) => i === change?.[0] && !accepted.includes(change[1]),
          );
          const exchange = new Exchange(mail);
          await exchange.open();
          for (const [i, answer] of answers.entries()) {
            if (i === steps.length - 1 && (refused < 0 || refused === i)) {
              // Before the answer to the message: it is there whole, and nothing is decided.
              expect(exchange.outcome).toBeUndefined();
              expect(exchange.written.endsWith(`${CRLF}.${CRLF}`)).toBe(true);
            }
            await exchange.say(answer);
          }
          await exchange.say(BYE);
          const reason = steps[refused]?.reason;
          expect(exchange.result).toStrictEqual(reason === undefined ? SENT : failedWith(reason));
          if (refused < 0) seen.count("sent");
          else if (refused < steps.length - 1) seen.count("refused before the message");
          else seen.count("refused after the message");
        }),
      );
      seen.expectEach();
    },
    LIMIT_MS,
  );
});

describe("property: what is written for any accepted input", () => {
  it(
    "each command holds one CRLF, at its end, and the message holds CRLF . CRLF only at its end",
    async () => {
      await fc.assert(
        fc.asyncProperty(mailArb, async (mail) => {
          const { exchange, commands } = await sendToAccepting(mail);
          expect(exchange.result).toStrictEqual(SENT);
          expect(commands).toHaveLength(8);
          const message = commands[5] ?? "";
          for (const command of [...commands.slice(0, 5), commands[6]])
            expect(command).toMatch(/^[^\r\n]+\r\n$/);
          expect(message.indexOf(`${CRLF}.${CRLF}`)).toBe(message.length - 5);
          // No CR or LF alone, and only ASCII.
          expect(message.replaceAll(CRLF, "")).toMatch(/^[ -~]*$/);
        }),
      );
    },
    LIMIT_MS,
  );

  it(
    "undoing the added dots gives back the lines of the message, in their order, after exactly the nine headers",
    async () => {
      const seen = tally("line with a dot in front", "empty line", "other line");
      await fc.assert(
        fc.asyncProperty(mailArb, async (mail) => {
          const { commands } = await sendToAccepting(mail);
          const lines = (commands[5] ?? "").split(CRLF);
          const empty = lines.indexOf("");
          const date = mail.now.toUTCString().replace("GMT", "+0000");
          expect(lines.slice(0, empty)).toEqual([
            `From: <${mail.server.from}>`,
            `To: <${mail.to}>`,
            `Subject: ${mail.message.subject}`,
            `Date: ${date}`,
            `Message-ID: <000102030405060708090a0b0c0d0e0f@${mail.server.from.split("@")[1] ?? ""}>`,
            "MIME-Version: 1.0",
            "Content-Type: text/plain; charset=us-ascii",
            "Content-Transfer-Encoding: 7bit",
            "Auto-Submitted: auto-generated",
          ]);
          // After the lines come the line with only a dot and the empty text after the last CRLF.
          expect(lines.slice(-2)).toEqual([".", ""]);
          const body = lines.slice(empty + 1, -2);
          expect(body.map((line) => (line.startsWith(".") ? line.slice(1) : line))).toEqual(
            mail.message.lines,
          );
          for (const line of mail.message.lines) {
            if (line === "") seen.count("empty line");
            else seen.count(line.startsWith(".") ? "line with a dot in front" : "other line");
          }
        }),
      );
      seen.expectEach();
    },
    LIMIT_MS,
  );
});

describe("property: the pieces in which an answer arrives do not matter", () => {
  /** An answer that is refused or has no form, or nothing to change. */
  const changeArb = fc.option(
    fc.tuple(
      fc.nat({ max: C1_ANSWERS.length - 1 }),
      fc.oneof(
        codeArb.map((code) => linesOf(`${String(code)}-one`, `${String(code)} two`)),
        fc.constantFrom("hello\r\n", "220 x\n", "250-a\r\n251 b\r\n", "\r\n", "250 a\rb\n"),
      ),
    ),
  );
  /** Cuts a text at these places, which are taken modulo its length. */
  const cut = (text: string, places: readonly number[]): string[] => {
    const sorted = [...new Set(places.map((place) => place % text.length))].sort((x, y) => x - y);
    const ends = [...sorted.filter((place) => place > 0), text.length];
    return ends.map((end, i) => text.slice(ends[i - 1] ?? 0, end));
  };

  it(
    "cutting the answers changes neither the result nor what is written",
    async () => {
      const seen = tally("sent", "failed", "cut");
      await fc.assert(
        fc.asyncProperty(
          changeArb,
          fc.array(fc.array(fc.nat({ max: 999 }), { maxLength: 8 }), {
            minLength: C1_ANSWERS.length,
            maxLength: C1_ANSWERS.length,
          }),
          async (change, places) => {
            const answers = C1_ANSWERS.map((answer, i) => (i === change?.[0] ? change[1] : answer));
            const whole = new Exchange();
            await whole.play([...answers, BYE]);
            const pieces = new Exchange();
            await pieces.open();
            for (const [i, answer] of answers.entries()) {
              const parts = cut(answer, places[i] ?? []);
              expect(parts.join("")).toBe(answer);
              if (parts.length > 1) seen.count("cut");
              await pieces.say(...parts);
            }
            await pieces.say(BYE);
            await idle();
            expect(pieces.result).toStrictEqual(whole.result);
            expect(pieces.written).toBe(whole.written);
            seen.count(whole.result.kind);
          },
        ),
      );
      seen.expectEach();
    },
    LIMIT_MS,
  );
});
