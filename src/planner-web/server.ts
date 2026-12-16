// The loopback server (SPEC § Request pipeline; plan D16–D18). It makes no response of its own: every
// answer comes from the handler, and what never becomes a request closes the socket.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { MoneyResult } from "../core/index.js";
import { BIND_ADDRESS, MAX_BODY_BYTES, REQUEST_TIMEOUT_MS } from "./limits.js";
import { fail, ok } from "./rules.js";
import type { PlannerWeb, PlannerWebSettings, ServerStartError, WebRequest } from "./types.js";

const NO_BODY = new Uint8Array();

/** The headers as one string each. Two `host` headers count as none, so the handler refuses them. */
function headersOf({ headers, rawHeaders }: IncomingMessage): WebRequest["headers"] {
  const hosts = rawHeaders.filter((name, i) => i % 2 === 0 && name.toLowerCase() === "host");
  const entries = Object.entries(headers)
    .filter(([name]) => name !== "host" || hosts.length === 1)
    .map(([name, value]) => [name, Array.isArray(value) ? value.join(", ") : value] as const);
  return Object.fromEntries(entries);
}

/** At most MAX_BODY_BYTES + 1 bytes of a POST body; null when the request ends before its body does. */
function readBody(request: IncomingMessage): Promise<Uint8Array | null> {
  if (request.method !== "POST") return Promise.resolve(NO_BODY);
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let length = 0;
    const onData = (chunk: Buffer): void => {
      chunks.push(chunk);
      length += chunk.length;
      if (length <= MAX_BODY_BYTES) return;
      request.off("data", onData);
      request.pause();
      resolve(Buffer.concat(chunks).subarray(0, MAX_BODY_BYTES + 1));
    };
    request.on("data", onData);
    request.on("end", () => {
      resolve(Buffer.concat(chunks));
    });
    request.on("close", () => {
      resolve(null);
    });
  });
}

async function respond(
  web: PlannerWeb,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const body = await readBody(request);
  if (body === null) return;
  const { method = "", url = "" } = request;
  const answer = await web.handle({ method, target: url, headers: headersOf(request), body });
  const content = Buffer.from(answer.body);
  response.writeHead(answer.status, {
    ...answer.headers,
    "content-length": String(content.length),
    // The rest of a body that is too long is never read, so the connection cannot be used again.
    ...(body.length > MAX_BODY_BYTES ? { connection: "close" } : {}),
  });
  response.end(content);
}

/** Listens on 127.0.0.1 only, reads at most MAX_BODY_BYTES + 1 body bytes and passes each request to `web.handle`. */
export function startServer(
  web: PlannerWeb,
  settings: PlannerWebSettings,
): Promise<
  MoneyResult<
    { readonly address: string; readonly port: number; close(): Promise<void> },
    ServerStartError
  >
> {
  const listener = (request: IncomingMessage, response: ServerResponse): void => {
    // A client that goes away in the middle of a request is no error of the server.
    request.on("error", () => undefined);
    respond(web, request, response).catch(() => {
      request.socket.destroy();
    });
  };
  const server = createServer(
    {
      requireHostHeader: false,
      requestTimeout: REQUEST_TIMEOUT_MS,
      headersTimeout: REQUEST_TIMEOUT_MS,
      connectionsCheckingInterval: REQUEST_TIMEOUT_MS,
    },
    listener,
  );
  server.on("checkExpectation", listener);
  server.on("clientError", (_error, socket) => {
    socket.destroy();
  });

  const close = (): Promise<void> =>
    new Promise((resolve) => {
      server.close(() => {
        resolve();
      });
      server.closeAllConnections();
    });

  return new Promise((resolve) => {
    server.on("error", (error: NodeJS.ErrnoException) => {
      resolve(fail({ kind: "listen-failed", code: error.code ?? "unknown" }));
    });
    server.listen(settings.port, BIND_ADDRESS, () => {
      const bound = server.address();
      const { address, port } =
        bound === null || typeof bound === "string"
          ? { address: BIND_ADDRESS, port: settings.port }
          : bound;
      resolve(ok({ address, port, close }));
    });
  });
}
