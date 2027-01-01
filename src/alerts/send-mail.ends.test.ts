// T163 alerts, sending by e-mail: a connection that breaks or stays silent, the goodbye, and what is left afterwards
// (src/alerts/SPEC.md § Sending by e-mail › Connection, When the answer is `sent`, Limits; acceptance criteria EM10 and
// EM11). The time is that of fake timers.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  C1_ANSWERS,
  CONNECTION_EVENTS,
  Exchange,
  failedWith,
  GOODBYE_LIMIT_MS,
  idle,
  linesOf,
  mailOf,
  POINTS,
  SEND_LIMIT_MS,
  SENT,
  useMailTimers,
  WAYS,
} from "../../tests/helpers/mail.js";
import type { MailFailure } from "./index.js";

useMailTimers();

const SECOND_MS = 1_000;

describe("EM10 a connection that breaks", () => {
  describe.each(POINTS)("$name", ({ reach, broken }) => {
    it.each(CONNECTION_EVENTS)(`%s: ${broken}`, async (kind) => {
      const exchange = new Exchange();
      await reach(exchange);
      expect(exchange.outcome, "no result yet").toBeUndefined();
      exchange.take();
      await exchange.event(kind);
      expect(exchange.result).toStrictEqual(failedWith(broken));
      expect(exchange.take(), "nothing is written any more").toBe("");
    });
  });

  it("connect throws: network", async () => {
    const exchange = new Exchange(mailOf(), {
      connect: () => {
        throw new Error("synthetic");
      },
    });
    await idle();
    if (exchange.outcome === undefined || !("result" in exchange.outcome))
      throw new Error("no result");
    expect(exchange.outcome.result).toStrictEqual(failedWith("network"));
    expect(exchange.atEnd?.timers).toBe(0);
  });
});

describe("EM10 a server that does not answer: timeout 60_000 ms after the call of connect, and not before", () => {
  it.each(POINTS)("silent, $name", async ({ reach }) => {
    const exchange = new Exchange();
    const seconds = await reach(exchange);
    await exchange.pass(SEND_LIMIT_MS - seconds * SECOND_MS - 1);
    expect(exchange.outcome, "1 ms before the limit").toBeUndefined();
    await exchange.pass(1);
    expect(exchange.result).toStrictEqual(failedWith("timeout"));
  });

  it.each(POINTS)("one byte of an answer every second, $name", async ({ reach }) => {
    const exchange = new Exchange();
    const seconds = await reach(exchange);
    // A line that is not complete before the limit.
    const line = `250-${"x".repeat(100)}`;
    for (let i = seconds; i < SEND_LIMIT_MS / SECOND_MS - 1; i += 1) {
      await exchange.pass(SECOND_MS);
      await exchange.say(line.charAt(i - seconds));
    }
    await exchange.pass(SECOND_MS - 1);
    expect(exchange.outcome, "1 ms before the limit").toBeUndefined();
    await exchange.pass(1);
    expect(exchange.result).toStrictEqual(failedWith("timeout"));
  });
});

describe("EM11 after the 250 to the message the result is sent, whatever happens after QUIT", () => {
  const QUIT = linesOf("QUIT");

  /** C1 up to and with the 250 to the message, which arrives `late` milliseconds after the call of connect. */
  async function taken(late = 0): Promise<Exchange> {
    const exchange = new Exchange();
    await exchange.play(C1_ANSWERS.slice(0, -1));
    await exchange.pass(late);
    exchange.take();
    await exchange.say(C1_ANSWERS.at(-1) ?? "");
    expect(exchange.take()).toBe(QUIT);
    expect(exchange.outcome, "it waits for the goodbye").toBeUndefined();
    return exchange;
  }

  it("an answer with any code", async () => {
    for (let code = 200; code <= 599; code += 1) {
      const exchange = await taken();
      await exchange.say(linesOf(`${String(code)} synthetic`));
      expect(exchange.result, String(code)).toStrictEqual(SENT);
      expect(exchange.take()).toBe("");
    }
  }, 20_000);

  it.each(["hello\r\n", "\n", "2", "\u00ff\u0000", "x".repeat(70_000)])(
    "bytes without a form (case %#)",
    async (bytes) => {
      const exchange = await taken();
      await exchange.say(bytes);
      expect(exchange.result).toStrictEqual(SENT);
      expect(exchange.take()).toBe("");
    },
  );

  it.each(CONNECTION_EVENTS)("%s", async (kind) => {
    const exchange = await taken();
    await exchange.event(kind);
    expect(exchange.result).toStrictEqual(SENT);
    expect(exchange.take()).toBe("");
  });

  it.each([
    ["at once", 0],
    ["1 ms before the limit of 60_000 ms", SEND_LIMIT_MS - 1],
  ])("silence takes 5_000 ms, with the 250 %s", async (_name, late) => {
    const exchange = await taken(late);
    await exchange.pass(GOODBYE_LIMIT_MS - 1);
    expect(exchange.outcome, "1 ms before the limit").toBeUndefined();
    await exchange.pass(1);
    expect(exchange.result).toStrictEqual(SENT);
    expect(exchange.take()).toBe("");
  });
});

describe("EM11 what is left after every result", () => {
  const NOISE = { text: "synthetic", error: new Error("synthetic") };
  const reasons = Object.keys(WAYS) as (MailFailure | "sent")[];

  it.each(reasons)(
    "%s: destroy was called, no timer is left, and a later event of the connection has no effect",
    async (reason) => {
      for (const way of WAYS[reason]) {
        const exchange = await way(mailOf(), NOISE);
        // `result` checks that destroy was called and that no timer was left when the promise resolved.
        expect(exchange.result).toStrictEqual(reason === "sent" ? SENT : failedWith(reason));
        const { written } = exchange;
        if (exchange.connectCalls.length === 0) continue;
        // Without a listener, `emit` would throw the error.
        expect(() => exchange.connection.emit("error", new Error("late"))).not.toThrow();
        await exchange.event("end");
        await exchange.event("close");
        await exchange.pass(SEND_LIMIT_MS + GOODBYE_LIMIT_MS);
        expect(exchange.result).toStrictEqual(reason === "sent" ? SENT : failedWith(reason));
        expect(exchange.written).toBe(written);
      }
    },
  );
});
