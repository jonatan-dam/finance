// T196 alerts, sending by e-mail: bytes of the server before the check of the certificate, too many of them, and more bytes
// after an answer that refuses (src/alerts/SPEC.md § Sending by e-mail › Connection and Conversation; acceptance criteria
// EM13 to EM18, examples N11 to N22, and the last invariant of that section). "The check" is the event `secureConnect`
// with `authorized` true, and "early" is before that event. Without a network; all values are synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tally } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BYE,
  C1_ANSWERS,
  C2_ANSWERS,
  CONNECTION_EVENTS,
  Exchange,
  failedWith,
  GOODBYE_LIMIT_MS,
  idle,
  LOGIN_STEPS,
  linesOf,
  MAX_ANSWER_BYTES,
  PLAIN_STEPS,
  SEND_LIMIT_MS,
  SENT,
  useMailTimers,
} from "../../tests/helpers/mail.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { MailResult } from "./index.js";

useMailTimers();

const LIMIT_MS = 30_000;
const GREETING = linesOf("220 mail.example.com ready");
const EHLO = linesOf("EHLO [127.0.0.1]");
/** The answers of C1 after the greeting, and the goodbye. */
const REST_OF_C1 = [...C1_ANSWERS.slice(1), BYE];

/**
 * The result is exactly this one. With it, EM18: `destroy` was called and no timer was left when the promise resolved
 * (`result` of the helper checks both), and the result has no field but `kind` and, for `failed`, `reason`.
 */
function expectResult(exchange: Exchange, expected: MailResult): void {
  expect(exchange.result).toStrictEqual(expected);
  expect(Reflect.ownKeys(exchange.result).sort()).toEqual(
    expected.kind === "sent" ? ["kind"] : ["kind", "reason"],
  );
  expect(exchange.connection.destroyed).toBe(true);
}

/** After `connect` and before `secureConnect` these pieces arrive. None of them gives a result or lets the app write. */
async function early(pieces: readonly (string | Uint8Array)[]): Promise<Exchange> {
  const exchange = new Exchange();
  await idle();
  await exchange.connected();
  for (const piece of pieces) {
    await exchange.say(piece);
    expect(exchange.outcome, "no result before the check").toBeUndefined();
    expect(exchange.written, "nothing is written before the check").toBe("");
  }
  return exchange;
}

/** Cuts a text into pieces of `size` bytes; the last one holds the rest. */
const piecesOf = (text: string, size: number): string[] =>
  Array.from({ length: Math.ceil(text.length / size) }, (_, i) =>
    text.slice(i * size, (i + 1) * size),
  );

/** The ways in which many bytes arrive. Of 65_537 bytes in pieces of 16_384, only the last byte is too many. */
const ARRIVALS = [
  { way: "in one piece", size: MAX_ANSWER_BYTES + 1, count: 1 },
  { way: "in pieces of 16_384 bytes", size: 16_384, count: 5 },
  { way: "in pieces of 30_000 bytes", size: 30_000, count: 3 },
] as const;

/** N16: 65_537 bytes that start with a complete greeting. */
const N16 = GREETING + "x".repeat(MAX_ANSWER_BYTES + 1 - GREETING.length);
/** N17 and N18: a refusing greeting of one line, with its CRLF `total` bytes long. */
const refusalOf = (total: number): string => linesOf(`554 ${"x".repeat(total - 6)}`);

describe("EM13 more early bytes after a complete greeting: protocol after the check, and not before it", () => {
  it.each([
    ["N11 a whole answer in a second piece", GREETING, linesOf("250 AUTH PLAIN")],
    ["N12 a part of a line in a second piece", GREETING, "2"],
    ["N13 a greeting that refuses, and an answer in a second piece", linesOf("554 no"), BYE],
  ])("%s", async (_name, ...pieces) => {
    const exchange = await early(pieces);
    await exchange.secured();
    expectResult(exchange, failedWith("protocol"));
    expect(exchange.written).toBe("");
  });
});

describe("EM14 early pieces together count as the greeting: sent", () => {
  it.each([
    {
      name: "N14 a greeting of one line in three pieces",
      greeting: GREETING,
      pieces: ["22", "0 mail.example.com ready\r", "\n"],
    },
    {
      name: "N15 a greeting of two lines in three pieces",
      greeting: linesOf("220-mail.example.com", "220 ready"),
      pieces: ["220-mail.exam", "ple.com\r\n220 ", "ready\r\n"],
    },
  ])("$name", async ({ greeting, pieces }) => {
    expect(pieces.join("")).toBe(greeting);
    const exchange = await early(pieces);
    await exchange.secured();
    expect(exchange.take(), "the greeting counts").toBe(EHLO);
    await exchange.say(...REST_OF_C1);
    expectResult(exchange, SENT);

    const usual = new Exchange();
    await usual.play([...C1_ANSWERS, BYE]);
    expect(exchange.written, "the conversation is that of C1").toBe(usual.written);
  });
});

describe("EM15 many early bytes, and the check passes: a result after the check, and not before it", () => {
  describe.each([
    {
      name: "N16 65_537 bytes that start with a greeting",
      bytes: N16,
      total: 65_537,
      reason: "protocol",
    },
    {
      name: "N17 a refusing greeting of 65_537 bytes",
      bytes: refusalOf(MAX_ANSWER_BYTES + 1),
      total: 65_537,
      reason: "protocol",
    },
    {
      name: "N18 a refusing greeting of 65_536 bytes",
      bytes: refusalOf(MAX_ANSWER_BYTES),
      total: 65_536,
      reason: "server-refused",
    },
  ] as const)("$name: $reason", ({ bytes, total, reason }) => {
    it.each(ARRIVALS)("$way", async ({ size }) => {
      expect(bytes).toHaveLength(total);
      const exchange = await early(piecesOf(bytes, size));
      await exchange.secured();
      expectResult(exchange, failedWith(reason));
      expect(exchange.written).toBe("");
    });
  });
});

describe("EM16 too many early bytes, and the check does not pass: the result is what it is without them", () => {
  describe.each(ARRIVALS)("the 65_537 bytes of N16 $way", ({ size, count }) => {
    const pieces = piecesOf(N16, size);

    it("secureConnect with authorized false: tls", async () => {
      expect(pieces).toHaveLength(count);
      const exchange = await early(pieces);
      await exchange.secured(false);
      expectResult(exchange, failedWith("tls"));
      expect(exchange.written).toBe("");
    });

    it.each(CONNECTION_EVENTS)("%s before secureConnect: tls", async (kind) => {
      const exchange = await early(pieces);
      await exchange.event(kind);
      expectResult(exchange, failedWith("tls"));
      expect(exchange.written).toBe("");
    });

    it("none of them comes: timeout 60_000 ms after the call of connect, and not before", async () => {
      const exchange = await early([]);
      // One second passes before each piece: bytes that arrive do not make the time longer.
      for (const piece of pieces) {
        await exchange.pass(1_000);
        await exchange.say(piece);
      }
      await exchange.pass(SEND_LIMIT_MS - pieces.length * 1_000 - 1);
      expect(exchange.outcome, "1 ms before the limit").toBeUndefined();
      await exchange.pass(1);
      expectResult(exchange, failedWith("timeout"));
      expect(exchange.written).toBe("");
    });
  });
});

describe("EM17 more bytes in the same piece after an answer that refuses", () => {
  /** Codes that are accepted in some step, and codes that are accepted in none. */
  const CODES = [200, 220, 235, 250, 251, 334, 354, 421, 454, 554, 599];
  /** An answer with this code: two of one line and two of several lines. */
  const FORMS = [
    (code: string) => linesOf(`${code} synthetic`),
    (code: string) => linesOf(code),
    (code: string) => linesOf(`${code}-synthetic`, `${code} synthetic`),
    (code: string) => linesOf(`${code}-synthetic`, `${code}-`, code),
  ];
  /** Steps 1 to 6 with the login with PLAIN, and the three answers of the login with LOGIN. */
  const STEPS = [
    ...PLAIN_STEPS.slice(0, 6).map((step, i) => ({
      step,
      title: step.name,
      before: C1_ANSWERS.slice(0, i),
    })),
    ...LOGIN_STEPS.slice(2, 5).map((step, i) => ({
      step,
      title: `${step.name} (LOGIN)`,
      before: C2_ANSWERS.slice(0, i + 2),
    })),
  ];

  /** Plays `before`, then these pieces, of which the last one decides; nothing is written after them. */
  async function expectFailure(
    before: readonly string[],
    pieces: readonly string[],
    expected: MailResult,
  ): Promise<void> {
    const exchange = new Exchange();
    const commands = await exchange.play(before);
    expect(commands.every((command) => command !== "")).toBe(true);
    for (const piece of pieces) {
      expect(exchange.outcome, "no result yet").toBeUndefined();
      await exchange.say(piece);
    }
    expectResult(exchange, expected);
    expect(exchange.take(), "nothing is written after the answer").toBe("");
  }

  describe.each(STEPS)("$title", ({ step, before }) => {
    const refusals = CODES.filter((code) => !step.accepted.includes(code)).flatMap((code) =>
      FORMS.map((form) => form(String(code))),
    );

    it(
      "with more bytes: protocol",
      async () => {
        expect(refusals).toHaveLength((CODES.length - step.accepted.length) * FORMS.length);
        // A whole answer, the answer that would be accepted here, a part of a line, and a line without a form.
        for (const more of [BYE, step.answer, "2", "\r\n"])
          for (const refusal of refusals)
            await expectFailure(before, [refusal + more], failedWith("protocol"));
      },
      LIMIT_MS,
    );

    it(
      `without more bytes: ${step.reason}`,
      async () => {
        expect(refusals).toHaveLength((CODES.length - step.accepted.length) * FORMS.length);
        for (const refusal of refusals)
          await expectFailure(before, [refusal], failedWith(step.reason));
      },
      LIMIT_MS,
    );

    it(`the last line in a later piece, with more bytes: protocol; without: ${step.reason}`, async () => {
      const [first, last] = [linesOf("554-synthetic"), linesOf("554 synthetic")];
      await expectFailure(before, [first, last + BYE], failedWith("protocol"));
      await expectFailure(before, [first, last], failedWith(step.reason));
    });
  });

  /** The place of the answer in C1. */
  const AT = { greeting: 0, ehlo: 1, login: 2, message: 6 } as const;
  it.each([
    ["N19 greeting 554 and 221", AT.greeting, linesOf("554 no", "221 bye"), "protocol"],
    ["N19 greeting 554 alone", AT.greeting, linesOf("554 no"), "server-refused"],
    ["N20 EHLO 502 and 221", AT.ehlo, linesOf("502-unknown", "502 no", "221 bye"), "protocol"],
    ["N20 EHLO 502 alone", AT.ehlo, linesOf("502-unknown", "502 no"), "server-refused"],
    ["N21 login 535 and `2`", AT.login, `${linesOf("535 not accepted")}2`, "protocol"],
    ["N21 login 535 alone", AT.login, linesOf("535 not accepted"), "login-refused"],
    ["N22 message 451 and 221", AT.message, linesOf("451 later", "221 bye"), "message-refused"],
  ] as const)("%s", async (_name, at, piece, reason) => {
    await expectFailure(C1_ANSWERS.slice(0, at), [piece], failedWith(reason));
  });
});

describe("EM18 what is left after each result", () => {
  type Ending = (exchange: Exchange) => Promise<void>;
  const checkPasses: Ending = async (exchange) => {
    await exchange.secured();
    await exchange.say(...REST_OF_C1);
  };
  const checkFails: Ending = (exchange) => exchange.secured(false);
  const silence: Ending = (exchange) => exchange.pass(SEND_LIMIT_MS);
  const refusedLater: Ending = async (exchange) => {
    await exchange.secured();
    await exchange.say(linesOf("502 no", "221 bye"));
  };

  it.each([
    ["EM13 protocol", [GREETING, "2"], checkPasses, failedWith("protocol")],
    ["EM14 sent", piecesOf(GREETING, 9), checkPasses, SENT],
    ["EM15 protocol", [N16], checkPasses, failedWith("protocol")],
    [
      "EM15 server-refused",
      [refusalOf(MAX_ANSWER_BYTES)],
      checkPasses,
      failedWith("server-refused"),
    ],
    ["EM16 tls", [N16], checkFails, failedWith("tls")],
    ["EM16 timeout", [N16], silence, failedWith("timeout")],
    ["EM17 protocol", [GREETING], refusedLater, failedWith("protocol")],
  ] as const)(
    "%s: destroy was called, no timer is left, and a later event has no effect",
    async (_name, pieces, ending, expected) => {
      const exchange = await early(pieces);
      await ending(exchange);
      expect(exchange.atEnd?.destroyCalls, "destroy() before the result").toBeGreaterThan(0);
      expect(exchange.atEnd?.timers, "timers left at the result").toBe(0);
      expectResult(exchange, expected);
      const { written } = exchange;
      // Without a listener, `emit` would throw the error.
      expect(() => exchange.connection.emit("error", new Error("late"))).not.toThrow();
      await exchange.secured();
      await exchange.event("end");
      await exchange.event("close");
      await exchange.pass(SEND_LIMIT_MS + GOODBYE_LIMIT_MS);
      expectResult(exchange, expected);
      expect(exchange.written).toBe(written);
    },
  );
});

describe("property: early bytes, whatever they are and in whatever pieces they come", () => {
  const sizeArb = fc.oneof(
    fc.constantFrom(MAX_ANSWER_BYTES, MAX_ANSWER_BYTES + 1),
    fc.integer({ min: MAX_ANSWER_BYTES - 200, max: 70_000 }),
  );
  const PARTS = [GREETING, "220-a\r\n", "220 b\r\n", "554 no\r\n", BYE, "2", "20 c\r\n", "\n"];
  /** Any bytes or none, answers and parts of answers, and lines with a length around the limit. */
  const bytesArb: fc.Arbitrary<Buffer> = fc.oneof(
    fc.uint8Array({ maxLength: 60 }).map((bytes) => Buffer.from(bytes)),
    fc
      .array(fc.constantFrom(...PARTS), { maxLength: 3 })
      .map((parts) => Buffer.from(parts.join(""), "latin1")),
    fc
      .tuple(fc.constantFrom("220", "554"), sizeArb)
      .map(([code, size]) => Buffer.from(linesOf(`${code} ${"x".repeat(size - 6)}`), "latin1")),
  );
  const placesArb = fc.array(fc.nat({ max: 70_000 }), { maxLength: 6 });
  /** Cuts bytes at these places, which are taken modulo their number. No piece is empty. */
  const cut = (bytes: Buffer, places: readonly number[]): Buffer[] => {
    if (bytes.length === 0) return [];
    const inside = new Set(places.map((place) => place % bytes.length).filter((n) => n > 0));
    const ends = [...[...inside].sort((x, y) => x - y), bytes.length];
    return ends.map((end, i) => bytes.subarray(ends[i - 1] ?? 0, end));
  };

  it(
    "the check passes: the same result and the same writes as when they come in one piece after the check",
    async () => {
      const seen = tally(
        "sent",
        "protocol",
        "server-refused",
        "cut",
        "nothing early",
        "exactly the limit",
        "more than the limit",
      );
      /** The server goes on as in C1, and then is silent until there is a result. */
      const goOn = async (exchange: Exchange): Promise<void> => {
        await exchange.say(...REST_OF_C1);
        await exchange.pass(SEND_LIMIT_MS);
        await exchange.pass(GOODBYE_LIMIT_MS);
      };
      await fc.assert(
        fc.asyncProperty(bytesArb, placesArb, async (bytes, places) => {
          const pieces = cut(bytes, places);
          expect(Buffer.concat(pieces).equals(bytes)).toBe(true);

          const late = new Exchange();
          await late.open();
          await late.say(...cut(bytes, []));
          await goOn(late);

          for (const arrival of [cut(bytes, []), pieces]) {
            const exchange = await early(arrival);
            await exchange.secured();
            if (bytes.length > MAX_ANSWER_BYTES) {
              expectResult(exchange, failedWith("protocol"));
              expect(exchange.written).toBe("");
            }
            await goOn(exchange);
            expectResult(exchange, late.result);
            expect(exchange.written).toBe(late.written);
          }

          const { result } = late;
          const kind = result.kind === "sent" ? "sent" : result.reason;
          if (kind === "sent" || kind === "protocol" || kind === "server-refused") seen.count(kind);
          if (pieces.length > 1) seen.count("cut");
          if (bytes.length === 0) seen.count("nothing early");
          if (bytes.length === MAX_ANSWER_BYTES) seen.count("exactly the limit");
          if (bytes.length > MAX_ANSWER_BYTES) seen.count("more than the limit");
        }),
      );
      seen.expectEach();
    },
    LIMIT_MS,
  );

  it(
    "the check does not pass: tls, or timeout at the limit of time, and nothing is written",
    async () => {
      const endings = ["authorized false", "silence", ...CONNECTION_EVENTS] as const;
      const seen = tally<string>(...endings, "cut", "more than the limit");
      await fc.assert(
        fc.asyncProperty(
          bytesArb,
          placesArb,
          fc.constantFrom(...endings),
          async (bytes, places, ending) => {
            const pieces = cut(bytes, places);
            const exchange = await early(pieces);
            if (ending === "authorized false") await exchange.secured(false);
            else if (ending === "silence") {
              await exchange.pass(SEND_LIMIT_MS - 1);
              expect(exchange.outcome, "1 ms before the limit").toBeUndefined();
              await exchange.pass(1);
            } else await exchange.event(ending);
            expectResult(exchange, failedWith(ending === "silence" ? "timeout" : "tls"));
            expect(exchange.written).toBe("");
            seen.count(ending);
            if (pieces.length > 1) seen.count("cut");
            if (bytes.length > MAX_ANSWER_BYTES) seen.count("more than the limit");
          },
        ),
      );
      seen.expectEach();
    },
    LIMIT_MS,
  );
});
