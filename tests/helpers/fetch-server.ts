// Small servers on localhost and the app's `guardFetch`, for the tests of the replaced `fetch`
// (src/actual-sync/library-fetch*.test.ts, T057). Test code only; nothing here uses the internet or a real key.
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach } from "vitest";
import type { GuardFetch } from "./library-types.js";

// The file is not part of the module's public API, and does not exist before the implementation.
// `import.meta.glob` is declared in library.ts.
const APP_FILES = import.meta.glob(["../../src/actual-sync/library-fetch.ts"]);
const fetchFile = ((await APP_FILES["../../src/actual-sync/library-fetch.ts"]?.()) ?? {}) as Record<
  string,
  unknown
>;

/** The app's `guardFetch`; its two functions can be taken apart in a test. */
export function guardFetch(...args: Parameters<GuardFetch>): {
  readonly fetch: typeof globalThis.fetch;
  readonly refused: () => "redirect" | "address" | null;
} {
  const found = fetchFile["guardFetch"];
  if (typeof found !== "function") throw new Error("src/actual-sync has no guardFetch yet");
  const guarded = (found as GuardFetch)(...args);
  return { fetch: guarded.fetch, refused: () => guarded.refused() };
}

// ---- Servers ----

/** One request as it reached a server. */
export type Got = {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
};

export type Reply = {
  readonly status: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
};

export type LocalServer = {
  /** For example `http://127.0.0.1:4321`, without a slash at the end. */
  readonly origin: string;
  readonly port: number;
  readonly got: readonly Got[];
};

const servers = new Set<Server>();

/** A server that answers every request with `reply`; null never answers. It is closed after the test. */
export async function startServer(
  reply: (request: Got) => Reply | null = () => ({ status: 200 }),
): Promise<LocalServer> {
  const got: Got[] = [];
  const server = createServer((request, response) => {
    const pieces: Buffer[] = [];
    request.on("data", (piece: Buffer) => pieces.push(piece));
    request.on("end", () => {
      const { method = "", url: path = "", headers } = request;
      const one = { method, path, headers, body: Buffer.concat(pieces) };
      got.push(one);
      const answer = reply(one);
      if (answer === null) return;
      response.writeHead(answer.status, answer.headers);
      response.end(answer.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.add(server);
  const { port } = server.address() as AddressInfo;
  return { origin: `http://127.0.0.1:${String(port)}`, port, got };
}

/** Closes one server, so that its port is closed. */
async function closeServer(server: Server): Promise<void> {
  servers.delete(server);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}

export function installServerCleanup(): void {
  afterEach(async () => {
    await Promise.all([...servers].map(closeServer));
  });
}

/** An origin on localhost where nothing listens. */
export async function closedOrigin(): Promise<string> {
  const before = new Set(servers);
  const { origin } = await startServer();
  await Promise.all([...servers].filter((s) => !before.has(s)).map(closeServer));
  return origin;
}

// ---- Addresses ----

/** The three ways to give an address to `fetch`; the options go into the `Request` in the third. */
export const ADDRESS_KINDS: readonly {
  readonly kind: string;
  readonly args: (address: string, init?: RequestInit) => Parameters<typeof globalThis.fetch>;
}[] = [
  { kind: "a text", args: (address, init) => [address, init] },
  { kind: "a URL", args: (address, init) => [new URL(address), init] },
  { kind: "a Request", args: (address, init) => [new Request(address, init)] },
];
