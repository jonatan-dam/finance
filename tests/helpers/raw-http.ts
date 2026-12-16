// Raw sockets to a server on 127.0.0.1, for the planner-web server tests (T031). Test code only.
import { connect, type Socket } from "node:net";

const LOOPBACK = "127.0.0.1";
/** A test fails instead of waiting longer than this for the server to close a connection. */
const PATIENCE_MS = 4_000;

/** Request text from its lines; the head ends with an empty line. */
export const head = (...lines: string[]): string => `${lines.join("\r\n")}\r\n\r\n`;

/**
 * Sends `data` and gives every byte that came back once the server has closed the connection.
 * Rejects when nothing happens on the connection for `patienceMs`.
 */
export function exchange(
  port: number,
  data: string | Uint8Array,
  patienceMs = PATIENCE_MS,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const received: Buffer[] = [];
    const socket = connect(port, LOOPBACK, () => socket.write(data));
    socket.setTimeout(patienceMs, () => {
      socket.destroy();
      reject(new Error("the server did not close the connection"));
    });
    socket.on("data", (chunk: Buffer) => received.push(chunk));
    // A reset after the answer is fine; what was received decides.
    socket.on("error", () => undefined);
    socket.on("close", () => {
      resolve(Buffer.concat(received).toString("utf8"));
    });
  });
}

/** An open connection, after `data` was sent. */
export function open(port: number, data = "", address = LOOPBACK): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, address, () => {
      if (data !== "") socket.write(data);
      resolve(socket);
    });
    socket.on("error", reject);
  });
}

/** Resolves when the connection is closed; rejects when it stays open. */
export function closed(socket: Socket): Promise<void> {
  if (socket.closed) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("the connection is still open"));
    }, PATIENCE_MS);
    socket.on("error", () => undefined);
    socket.resume();
    socket.on("close", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export type RawResponse = {
  readonly status: number;
  /** Name in lower case and value, as sent. */
  readonly headers: readonly (readonly [string, string])[];
  readonly body: string;
};

/** Reads one HTTP response; throws when the text is none. */
export function parseResponse(raw: string): RawResponse {
  const end = raw.indexOf("\r\n\r\n");
  const [statusLine = "", ...lines] = raw.slice(0, Math.max(end, 0)).split("\r\n");
  const status = /^HTTP\/1\.1 (\d{3})/.exec(statusLine)?.[1];
  if (status === undefined) throw new Error("no HTTP response");
  const headers = lines.map((line): [string, string] => {
    const colon = line.indexOf(":");
    return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
  });
  return { status: Number(status), headers, body: raw.slice(end + 4) };
}
