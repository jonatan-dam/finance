// Helpers for the tests of sending by e-mail (T163; src/alerts/SPEC.md § Sending by e-mail). Test code only; nothing here
// is the implementation. The values of the synthetic examples, a connection without a network, and an `Exchange`: one
// call of `sendAlertMail` with a server that the test plays step by step. All data is synthetic.
import { Duplex } from "node:stream";
import type { ConnectionOptions } from "node:tls";
import { afterEach, beforeEach, expect, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/alerts
import type {
  AlertMail,
  AlertMessage,
  MailFailure,
  MailIo,
  MailResult,
  MailServer,
} from "../../src/alerts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/alerts
import { sendAlertMail } from "../../src/alerts/index.js";
import { messageOf, TEXT } from "./alerts.js";

// ---- Limits (SPEC § Limits, § Form of an answer) ----

export const SEND_LIMIT_MS = 60_000;
export const GOODBYE_LIMIT_MS = 5_000;
export const MAX_ANSWER_BYTES = 65_536;

// ---- The values of the examples (SPEC § Synthetic examples › Sending by e-mail) ----

export const CRLF = "\r\n";
export const b64 = (text: string): string => Buffer.from(text, "utf8").toString("base64");

/** The 16 random bytes of the examples: 00 01 02 … 0f. */
export const RANDOM = Uint8Array.from({ length: 16 }, (_, i) => i);

/** What a test can change; everything else is as in the examples. */
export type MailChanges = Partial<
  MailServer & AlertMessage & Pick<AlertMail, "to" | "password" | "now">
>;

export function mailOf(changes: MailChanges = {}): AlertMail {
  const p6 = messageOf(TEXT.ending(3), TEXT.failed);
  return {
    message: { subject: changes.subject ?? p6.subject, lines: changes.lines ?? p6.lines },
    server: {
      host: changes.host ?? "mail.example.com",
      port: changes.port ?? 465,
      user: changes.user ?? "app-user",
      from: changes.from ?? "finance@example.com",
    },
    to: changes.to ?? "alerts@example.com",
    password: changes.password ?? "synthetic-password",
    now: changes.now ?? new Date("2026-03-12T12:00:00.000Z"),
  };
}

/** Lines as the server or the app writes them: each one ends with CRLF. */
export const linesOf = (...lines: readonly string[]): string =>
  lines.map((line) => line + CRLF).join("");

/** M1, the message of C1 in full. */
export const M1 = linesOf(
  "From: <finance@example.com>",
  "To: <alerts@example.com>",
  "Subject: Finance: something needs attention",
  "Date: Thu, 12 Mar 2026 12:00:00 +0000",
  "Message-ID: <000102030405060708090a0b0c0d0e0f@example.com>",
  "MIME-Version: 1.0",
  "Content-Type: text/plain; charset=us-ascii",
  "Content-Transfer-Encoding: 7bit",
  "Auto-Submitted: auto-generated",
  "",
  "The consent of at least one bank ends in 3 days or less. To see which: pnpm finance:consent status",
  "The balance of at least one account could not be checked. To see which: pnpm finance:check",
  ".",
);

/** One answer of the server to one command, the codes that are accepted there, and what any other code gives. */
export type Step = {
  readonly name: string;
  readonly answer: string;
  readonly accepted: readonly number[];
  readonly reason: MailFailure;
};

const step = (
  name: string,
  accepted: readonly number[],
  reason: MailFailure,
  ...answer: readonly string[]
): Step => ({ name, answer: linesOf(...answer), accepted, reason });

/** The answers of the server in C1 up to the one to the message: login with PLAIN. */
export const PLAIN_STEPS = [
  step("step 1, the greeting", [220], "server-refused", "220 mail.example.com ready"),
  step(
    "step 2, EHLO",
    [250],
    "server-refused",
    "250-mail.example.com",
    "250-SIZE 1000000",
    "250-AUTH LOGIN PLAIN",
    "250 8BITMIME",
  ),
  step("step 3, AUTH PLAIN", [235], "login-refused", "235 accepted"),
  step("step 4, MAIL FROM", [250], "sender-refused", "250 ok"),
  step("step 5, RCPT TO", [250, 251], "recipient-refused", "250 ok"),
  step("step 6, DATA", [354], "message-refused", "354 go on"),
  step("step 7, the message", [250], "message-refused", "250 taken"),
] as const;

/** The answers of the server in C2 up to the one to the message: login with LOGIN. */
export const LOGIN_STEPS = [
  PLAIN_STEPS[0],
  step("step 2, EHLO", [250], "server-refused", "250-mail.example.com", "250 auth login"),
  step("step 3, AUTH LOGIN", [334], "login-refused", "334 VXNlcm5hbWU6"),
  step("step 3, the user", [334], "login-refused", "334 UGFzc3dvcmQ6"),
  step("step 3, the password", [235], "login-refused", "235 accepted"),
  PLAIN_STEPS[3],
  step("step 5, RCPT TO", [250, 251], "recipient-refused", "251 will forward"),
  step("step 6, DATA", [354], "message-refused", "354"),
  step("step 7, the message", [250], "message-refused", "250"),
] as const;

export const C1_ANSWERS: readonly string[] = PLAIN_STEPS.map(({ answer }) => answer);
export const C2_ANSWERS: readonly string[] = LOGIN_STEPS.map(({ answer }) => answer);
export const BYE = linesOf("221 bye");

/** The answers of C1 with others at these places; the first answer, the greeting, has place 0. */
export const c1With = (changes: Readonly<Record<number, string>>): string[] =>
  C1_ANSWERS.map((answer, i) => changes[i] ?? answer);

export const SENT: MailResult = { kind: "sent" };
export const failedWith = (reason: MailFailure): MailResult => ({ kind: "failed", reason });

// ---- A connection without a network ----

/** Stands in for a `TLSSocket`. As there, `authorized` is false until the certificate was checked. */
export class FakeConnection extends Duplex {
  authorized = false;
  readonly writes: Buffer[] = [];
  destroyCalls = 0;

  override _read(): void {
    // Bytes come from `push` only.
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
    this.writes.push(Buffer.from(chunk));
    done();
  }

  override destroy(error?: Error): this {
    this.destroyCalls += 1;
    return super.destroy(error);
  }
}

/** Timers under the control of the test. Streams and the event loop keep their own pace. */
export function useMailTimers(): void {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

/** Lets everything happen that needs no more time and no more bytes. */
export async function idle(): Promise<void> {
  for (let i = 0; i < 2; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

export type ConnectionEvent = "error" | "end" | "close";
export const CONNECTION_EVENTS: readonly ConnectionEvent[] = ["error", "end", "close"];

/** One call of `sendAlertMail`. The test plays the server; needs `useMailTimers`. */
export class Exchange {
  readonly connection = new FakeConnection();
  /** The arguments of every call of `connect` and `randomBytes`. */
  readonly connectCalls: (readonly unknown[])[] = [];
  readonly randomCalls: (readonly unknown[])[] = [];
  /** How the promise ended; undefined while it has not. */
  outcome: { readonly result: MailResult } | { readonly rejectedWith: unknown } | undefined;
  /** What was true at the moment the promise resolved. */
  atEnd: { readonly destroyCalls: number; readonly timers: number } | undefined;
  private taken = 0;

  constructor(mail: AlertMail = mailOf(), io: Partial<MailIo> = {}) {
    sendAlertMail(mail, {
      connect: (...args: readonly [ConnectionOptions]) => {
        this.connectCalls.push(args);
        return io.connect?.(...args) ?? this.connection;
      },
      randomBytes: (...args: readonly [number]) => {
        this.randomCalls.push(args);
        return io.randomBytes?.(...args) ?? Uint8Array.from(RANDOM);
      },
    }).then(
      (result) => {
        this.atEnd = {
          destroyCalls: this.connection.destroyCalls,
          timers: vi.getTimerCount(),
        };
        this.outcome = { result };
      },
      (error: unknown) => {
        this.outcome = { rejectedWith: error };
      },
    );
  }

  /** The TCP connection is there; TLS is not yet. */
  async connected(): Promise<void> {
    this.connection.emit("connect");
    await idle();
  }

  /** The TLS connection is there. */
  async secured(authorized = true): Promise<void> {
    this.connection.authorized = authorized;
    this.connection.emit("secureConnect");
    await idle();
  }

  async open(): Promise<void> {
    await idle();
    await this.connected();
    await this.secured();
  }

  /** The server sends these pieces, one after the other. Nothing arrives any more on a closed connection. */
  async say(...pieces: readonly (string | Uint8Array)[]): Promise<void> {
    for (const piece of pieces) {
      if (this.connection.destroyed) return;
      this.connection.push(typeof piece === "string" ? Buffer.from(piece, "latin1") : piece);
      await idle();
    }
  }

  async event(kind: ConnectionEvent, error = new Error("synthetic")): Promise<void> {
    if (kind === "error") this.connection.emit(kind, error);
    else this.connection.emit(kind);
    await idle();
  }

  /** `ms` milliseconds pass. */
  async pass(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms);
    await idle();
  }

  /** Everything that the app has written. */
  get written(): string {
    return Buffer.concat(this.connection.writes).toString("latin1");
  }

  /** What the app has written since the last call of this. */
  take(): string {
    const text = this.written.slice(this.taken);
    this.taken += text.length;
    return text;
  }

  /** Opens the connection and gives these answers; returns what the app wrote after each of them. */
  async play(answers: readonly string[]): Promise<string[]> {
    await this.open();
    expect(this.written, "nothing is written before the greeting").toBe("");
    const commands: string[] = [];
    for (const answer of answers) {
      await this.say(answer);
      commands.push(this.take());
    }
    return commands;
  }

  /** The result; the promise must have resolved already, and with the connection closed and no timer left. */
  get result(): MailResult {
    if (this.outcome === undefined) throw new Error("the promise has not resolved");
    if (!("result" in this.outcome))
      throw new Error("the promise rejected", { cause: this.outcome.rejectedWith });
    if (this.connectCalls.length > 0)
      expect(this.atEnd?.destroyCalls, "destroy() before the result").toBeGreaterThan(0);
    expect(this.atEnd?.timers, "timers left at the result").toBe(0);
    return this.outcome.result;
  }
}

/** Sends this mail to a server that accepts everything, as in C1. */
export async function sendToAccepting(
  mail: AlertMail,
  io: Partial<MailIo> = {},
): Promise<{ readonly exchange: Exchange; readonly commands: readonly string[] }> {
  const exchange = new Exchange(mail, io);
  const commands = await exchange.play([...C1_ANSWERS, BYE]);
  return { exchange, commands };
}

// ---- The points at which a connection can fail ----

/** A point of an exchange. `reach` lets one second pass before each thing that happens and returns the seconds. */
export type Point = {
  readonly name: string;
  readonly reach: (exchange: Exchange) => Promise<number>;
  /** What an error, an end or a close gives here. */
  readonly broken: MailFailure;
};

function pointAfter(name: string, answers: readonly string[] | null, broken: MailFailure): Point {
  return {
    name,
    broken,
    reach: async (exchange) => {
      await idle();
      await exchange.pass(1_000);
      await exchange.connected();
      if (answers === null) return 1;
      await exchange.pass(1_000);
      await exchange.secured();
      for (const answer of answers) {
        await exchange.pass(1_000);
        await exchange.say(answer);
      }
      return 2 + answers.length;
    },
  };
}

/** Before `connect`, before `secureConnect`, and where the app waits for the answer of each step of C1 and C2. */
export const POINTS: readonly Point[] = [
  {
    name: "before connect",
    reach: async () => {
      await idle();
      return 0;
    },
    broken: "network",
  },
  pointAfter("between connect and secureConnect", null, "tls"),
  ...PLAIN_STEPS.map(({ name }, i) => pointAfter(name, C1_ANSWERS.slice(0, i), "network")),
  ...LOGIN_STEPS.slice(2, 5).map(({ name }, i) =>
    pointAfter(`${name} (LOGIN)`, C2_ANSWERS.slice(0, i + 2), "network"),
  ),
];

// ---- A way to each result ----

/** The text of every answer and the error that the server or the connection gives. */
export type Noise = { readonly text: string; readonly error: Error };
type Way = (mail: AlertMail, noise: Noise) => Promise<Exchange>;

/** Gives the accepted answers of the first `steps` steps, each with the text, and then `last`. */
const answering =
  (steps: number, last: (text: string) => string): Way =>
  async (mail, { text }) => {
    const accepted = [
      `220 ${text}`,
      `250-${text}${CRLF}250-AUTH PLAIN${CRLF}250 ${text}`,
      `235 ${text}`,
      `250 ${text}`,
      `251 ${text}`,
      `354 ${text}`,
      `250 ${text}`,
    ].map((answer) => answer + CRLF);
    const exchange = new Exchange(mail);
    await exchange.play([...accepted.slice(0, steps), last(text)]);
    return exchange;
  };

/** One or more ways to every result. */
export const WAYS: Readonly<Record<MailFailure | "sent", readonly Way[]>> = {
  "invalid-input": [
    async (mail, { error }) => {
      const exchange = new Exchange(mail, {
        randomBytes: () => {
          throw error;
        },
      });
      await idle();
      return exchange;
    },
    async (mail, { text }) => {
      const exchange = new Exchange({ ...mail, password: `${text}\n` });
      await idle();
      return exchange;
    },
  ],
  network: [
    async (mail, { error }) => {
      const exchange = new Exchange(mail);
      await idle();
      await exchange.event("error", error);
      return exchange;
    },
    async (mail, { text, error }) => {
      const exchange = new Exchange(mail);
      await exchange.play([`220 ${text}${CRLF}`]);
      await exchange.event("error", error);
      return exchange;
    },
  ],
  tls: [
    async (mail, { error }) => {
      const exchange = new Exchange(mail);
      await idle();
      await exchange.connected();
      await exchange.event("error", error);
      return exchange;
    },
    async (mail, { text }) => {
      const exchange = new Exchange(mail);
      await idle();
      await exchange.connected();
      await exchange.say(`220 ${text}${CRLF}`);
      await exchange.secured(false);
      return exchange;
    },
  ],
  timeout: [
    async (mail, { text }) => {
      const exchange = new Exchange(mail);
      await exchange.play([`220 ${text}${CRLF}`]);
      await exchange.pass(SEND_LIMIT_MS);
      return exchange;
    },
  ],
  protocol: [answering(0, (text) => text + CRLF), answering(6, (text) => `250 ${text}\n`)],
  "server-refused": [
    answering(0, (text) => `554 ${text}${CRLF}`),
    answering(1, (text) => `502 ${text}${CRLF}`),
  ],
  "no-login-method": [answering(1, (text) => `250 ${text}${CRLF}`)],
  "login-refused": [answering(2, (text) => `535 ${text}${CRLF}`)],
  "sender-refused": [answering(3, (text) => `553 ${text}${CRLF}`)],
  "recipient-refused": [answering(4, (text) => `550 ${text}${CRLF}`)],
  "message-refused": [
    answering(5, (text) => `554 ${text}${CRLF}`),
    answering(6, (text) => `451 ${text}${CRLF}`),
  ],
  sent: [
    answering(7, (text) => `221 ${text}${CRLF}`),
    async (mail, { text, error }) => {
      const exchange = await answering(6, () => `250 ${text}${CRLF}`)(mail, { text, error });
      await exchange.event("error", error);
      return exchange;
    },
  ],
};
