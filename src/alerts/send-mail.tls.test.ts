// T163 alerts, sending by e-mail: the real check of the certificate by node:tls, with a server on the loopback address
// and certificates made at run time (src/alerts/SPEC.md § Sending by e-mail › How the certificate check is tested;
// acceptance criterion EM5). Only the address, the port and, where it must be known, the authority differ from the options
// of the module. All names are synthetic.
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer as createPlainServer, type AddressInfo, type Server } from "node:net";
import { type ConnectionOptions, connect, createServer } from "node:tls";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { newAuthority, type ServerIdentity } from "../../tests/helpers/certificates.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failedWith, linesOf, M1, mailOf, SENT } from "../../tests/helpers/mail.js";
import type { MailIo, MailResult } from "./index.js";
import { sendAlertMail } from "./index.js";

const HOST = mailOf().server.host;
const LIMIT_MS = 20_000;
const AUTHORITY = newAuthority();

const open: Server[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const server of open.splice(0)) {
    server.close();
    await once(server, "close");
  }
});

/** Starts a server on a free port of the loopback address. */
async function listen(server: Server): Promise<number> {
  open.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}

/** A mail server that speaks TLS from the first byte and accepts everything. `received` is what it got, decrypted. */
async function tlsMailServer(identity: ServerIdentity) {
  const received: string[] = [];
  const server = createServer(identity, (socket) => {
    let inMessage = false;
    let text = "";
    socket.on("error", () => undefined);
    socket.on("data", (bytes) => {
      received.push(bytes.toString("latin1"));
      text += bytes.toString("latin1");
      const end = inMessage ? "\r\n.\r\n" : "\r\n";
      if (!text.endsWith(end)) return;
      const command = text;
      text = "";
      if (inMessage) socket.write(linesOf("250 taken"));
      else if (command.startsWith("EHLO")) socket.write(linesOf("250-hello", "250 AUTH PLAIN"));
      else if (command.startsWith("AUTH")) socket.write(linesOf("235 accepted"));
      else if (command.startsWith("DATA")) socket.write(linesOf("354 go on"));
      else if (command.startsWith("QUIT")) socket.end(linesOf("221 bye"));
      else socket.write(linesOf("250 ok"));
      inMessage = command.startsWith("DATA");
    });
    socket.write(linesOf(`220 ${HOST} ready`));
  });
  server.on("tlsClientError", () => undefined);
  return { port: await listen(server), received };
}

/** A mail server that greets without encryption and offers STARTTLS. */
async function plainMailServer() {
  const received: string[] = [];
  const server = createPlainServer((socket) => {
    socket.on("error", () => undefined);
    socket.on("data", (bytes) => {
      received.push(bytes.toString("latin1"));
      socket.write(linesOf(`250-${HOST}`, "250 STARTTLS"));
    });
    socket.write(linesOf(`220 ${HOST} ready`));
  });
  return { port: await listen(server), received };
}

/** Sends the mail of C1 over the real `connect`, to this port; `ca` replaces the authorities only when it is given. */
function sendTo(port: number, ca?: string): Promise<MailResult> {
  const io: MailIo = {
    connect: (options: ConnectionOptions) =>
      connect({ ...options, host: "127.0.0.1", port, ...(ca === undefined ? {} : { ca: [ca] }) }),
    randomBytes,
  };
  return sendAlertMail(mailOf(), io);
}

describe.each([
  ["unset", undefined],
  ["set to 0", "0"],
])("EM5 a real TLS server, NODE_TLS_REJECT_UNAUTHORIZED %s", (_name, value) => {
  const stub = () => vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", value);

  it(
    "a known authority and the right name: sent",
    async () => {
      stub();
      const { port, received } = await tlsMailServer(AUTHORITY.identity(HOST));
      expect(await sendTo(port, AUTHORITY.cert)).toStrictEqual(SENT);
      const text = received.join("");
      expect(text.startsWith(linesOf("EHLO [127.0.0.1]"))).toBe(true);
      // The message of C1 with real random bytes.
      const body = text.slice(text.indexOf("From: "), text.indexOf("QUIT"));
      expect(body.replace(/<[0-9a-f]{32}@/, "<000102030405060708090a0b0c0d0e0f@")).toBe(M1);
    },
    LIMIT_MS,
  );

  it.each([
    {
      name: "an authority that is not known",
      identity: () => AUTHORITY.identity(HOST),
      ca: undefined,
    },
    {
      name: "an authority that has only the name of the known one",
      identity: () => newAuthority().identity(HOST),
      ca: AUTHORITY.cert,
    },
    {
      name: "another name",
      identity: () => AUTHORITY.identity("other.example.com"),
      ca: AUTHORITY.cert,
    },
    {
      name: "an expired certificate",
      identity: () => AUTHORITY.identity(HOST, "expired"),
      ca: AUTHORITY.cert,
    },
  ])(
    "$name: tls, and the server gets no command",
    async ({ identity, ca }) => {
      stub();
      const { port, received } = await tlsMailServer(identity());
      expect(await sendTo(port, ca)).toStrictEqual(failedWith("tls"));
      expect(received).toEqual([]);
    },
    LIMIT_MS,
  );

  it(
    "a server that greets in plain text and offers STARTTLS: tls, and the server gets no command",
    async () => {
      stub();
      const { port, received } = await plainMailServer();
      expect(await sendTo(port, AUTHORITY.cert)).toStrictEqual(failedWith("tls"));
      // All that it can have got is the start of TLS, whose first byte is 0x16, or an alert, 0x15.
      const text = received.join("");
      if (text !== "") expect([0x15, 0x16]).toContain(text.charCodeAt(0));
      expect(text).not.toMatch(/EHLO |HELO |AUTH |STARTTLS|MAIL FROM|QUIT/);
    },
    LIMIT_MS,
  );
});
