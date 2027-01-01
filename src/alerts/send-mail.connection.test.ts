// T163 alerts, sending by e-mail: the options of the connection, and that nothing is written before the certificate was
// checked (src/alerts/SPEC.md § Sending by e-mail › Connection; acceptance criteria EM3 and EM4). Without a network.
import { checkServerIdentity, rootCertificates } from "node:tls";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BYE,
  C1_ANSWERS,
  Exchange,
  failedWith,
  idle,
  linesOf,
  mailOf,
  SENT,
  sendToAccepting,
  useMailTimers,
} from "../../tests/helpers/mail.js";

useMailTimers();
afterEach(() => {
  vi.unstubAllEnvs();
});

const GREETING = linesOf("220 mail.example.com ready");
const EHLO = linesOf("EHLO [127.0.0.1]");

describe("EM3 connect is called once, with exactly the options of § Connection", () => {
  it.each([
    ["unset", undefined],
    ["set to 0", "0"],
  ])("NODE_TLS_REJECT_UNAUTHORIZED %s", async (_name, value) => {
    vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", value);
    const { exchange } = await sendToAccepting(mailOf({ host: "smtp.example.org", port: 2465 }));
    expect(exchange.result).toStrictEqual(SENT);
    expect(exchange.connectCalls).toHaveLength(1);
    expect(exchange.connectCalls[0]).toHaveLength(1);
    expect(exchange.connectCalls[0]?.[0]).toStrictEqual({
      host: "smtp.example.org",
      port: 2465,
      servername: "smtp.example.org",
      rejectUnauthorized: true,
      checkServerIdentity,
      ca: [...rootCertificates],
      minVersion: "TLSv1.2",
    });
  });

  it("a connection that fails is not tried again", async () => {
    const exchange = new Exchange();
    await idle();
    await exchange.event("error");
    await exchange.event("close");
    await exchange.pass(120_000);
    expect(exchange.result).toStrictEqual(failedWith("network"));
    expect(exchange.connectCalls).toHaveLength(1);
  });
});

describe("EM4 nothing is written before secureConnect, and nothing at all when authorized is false", () => {
  /** The ways in which the greeting can arrive: its pieces before `secureConnect`, and those after it. */
  const ARRIVALS = [
    { name: "after secureConnect", before: [], after: [GREETING] },
    { name: "whole, before secureConnect", before: [GREETING], after: [] },
    {
      name: "one part before secureConnect and one after it",
      before: [GREETING.slice(0, 7)],
      after: [GREETING.slice(7)],
    },
  ];

  it.each(ARRIVALS)("the greeting arrives $name: it counts, and the result is sent", async (c) => {
    const exchange = new Exchange();
    await idle();
    await exchange.connected();
    await exchange.say(...c.before);
    expect(exchange.written).toBe("");
    expect(exchange.outcome).toBeUndefined();
    await exchange.secured();
    await exchange.say(...c.after);
    expect(exchange.take()).toBe(EHLO);
    await exchange.say(...C1_ANSWERS.slice(1), BYE);
    expect(exchange.result).toStrictEqual(SENT);
  });

  it.each(ARRIVALS)("authorized is false, the greeting arrives $name: tls", async (c) => {
    const exchange = new Exchange();
    await idle();
    await exchange.connected();
    await exchange.say(...c.before);
    await exchange.secured(false);
    expect(exchange.result).toStrictEqual(failedWith("tls"));
    await exchange.say(...c.after);
    expect(exchange.written).toBe("");
    expect(exchange.connection.destroyed).toBe(true);
  });

  it("an answer before secureConnect that is no greeting is looked at only after the check", async () => {
    const exchange = new Exchange();
    await idle();
    await exchange.connected();
    await exchange.say(linesOf("554 no"));
    expect(exchange.outcome).toBeUndefined();
    await exchange.secured();
    expect(exchange.result).toStrictEqual(failedWith("server-refused"));
    expect(exchange.written).toBe("");
  });
});
