// T031 planner-web: startServer on a real loopback socket (src/planner-web/SPEC.md § Request pipeline;
// criteria W2 and W25). The server listens on port 0 (any free port). The handler keeps the port of the
// SPEC's settings, so requests name 127.0.0.1:8790 in their Host header.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  HOST,
  MAX_BODY_BYTES,
  pendingLogin,
  SECURITY_HEADERS,
  SETTINGS,
  setUp,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  closed,
  exchange,
  head,
  open,
  parseResponse,
  type RawResponse,
} from "../../tests/helpers/raw-http.js";
import { type PlannerWeb, startServer, type WebRequest, type WebResponse } from "./index.js";

const FREE_PORT = { ...SETTINGS, port: 0 };
const HOST_LINE = `Host: ${HOST}`;
const CLOSE = "Connection: close";
const FORM = "Content-Type: application/x-www-form-urlencoded";
/** SPEC § Constants, written out here on purpose. */
const REQUEST_TIMEOUT_MS = 10_000;
/** Node looks for requests over the time limit every 30 s by default, so closing one may take 40 s. */
const SLOW_REQUEST_PATIENCE_MS = 45_000;

type Running = { readonly address: string; readonly port: number; close(): Promise<void> };
const running: Running[] = [];

async function serve(web: PlannerWeb): Promise<Running> {
  const started = await startServer(web, FREE_PORT);
  if (!started.ok) throw new Error(`the server did not start: ${started.error.code}`);
  running.push(started.value);
  return started.value;
}

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.close()));
});

/** A handler that keeps what it gets and always gives the same answer. */
function recorder(answer: Partial<WebResponse> = {}): { web: PlannerWeb; requests: WebRequest[] } {
  const requests: WebRequest[] = [];
  return {
    requests,
    web: {
      start: () => undefined,
      handle: (request) => {
        requests.push(request);
        return Promise.resolve({ status: 200, headers: {}, body: "recorded", ...answer });
      },
    },
  };
}

function expectFromHandler(response: RawResponse): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS))
    expect(
      response.headers.filter(([key]) => key === name),
      name,
    ).toEqual([[name, value]]);
  const names = response.headers.map(([key]) => key);
  expect(names).not.toContain("server");
  expect(names).not.toContain("x-powered-by");
}

describe("W2 startServer", () => {
  it("listens on 127.0.0.1 with a free port for port 0, and serves a request sent there", async () => {
    const h = setUp();
    const server = await serve(h.web);
    expect(server.address).toBe("127.0.0.1");
    expect(server.port).toBeGreaterThan(0);
    const login = head(`GET ${pendingLogin(h)} HTTP/1.1`, HOST_LINE, CLOSE);
    const response = parseResponse(await exchange(server.port, login));
    expect(response.status).toBe(303);
    expectFromHandler(response);
    const cookies = response.headers.filter(([name]) => name === "set-cookie");
    const cookie = cookies[0]?.[1].split(";")[0] ?? "";
    const list = head("GET / HTTP/1.1", HOST_LINE, `Cookie: ${cookie}`, CLOSE);
    const page = parseResponse(await exchange(server.port, list));
    expect(page.status).toBe(200);
    expect(page.body).toContain("Baseline loaded");
    expectFromHandler(page);
  });

  it("cannot be reached on another loopback address", async () => {
    const server = await serve(recorder().web);
    for (const address of ["127.0.0.2", "::1"])
      await expect(open(server.port, "", address), address).rejects.toThrow();
  });

  it("a port in use gives listen-failed with the code", async () => {
    const { web } = recorder();
    const { port } = await serve(web);
    expect(await startServer(web, { ...SETTINGS, port })).toEqual({
      ok: false,
      error: { kind: "listen-failed", code: "EADDRINUSE" },
    });
  });

  it("a body over the limit gets 413 from the handler, and the connection is closed", async () => {
    const h = setUp();
    const server = await serve(h.web);
    const login = head(`GET ${pendingLogin(h)} HTTP/1.1`, HOST_LINE, CLOSE);
    const { headers } = parseResponse(await exchange(server.port, login));
    const cookie = headers.find(([name]) => name === "set-cookie")?.[1].split(";")[0] ?? "";
    const post = (length: number): string =>
      head(
        "POST /scenarios HTTP/1.1",
        HOST_LINE,
        FORM,
        `Cookie: ${cookie}`,
        `Content-Length: ${String(length)}`,
      );
    const body = "a".repeat(MAX_BODY_BYTES + 1);
    const response = parseResponse(await exchange(server.port, post(body.length) + body));
    expect(response.status).toBe(413);
    expectFromHandler(response);
    expect(h.logs.at(-1)).toEqual({ method: "POST", route: "create", status: 413, event: null });
    // A body that says it is far longer: the answer comes without the rest.
    const early = parseResponse(await exchange(server.port, post(10_000_000) + body));
    expect(early.status).toBe(413);
    // A chunked body has no length to check beforehand.
    const chunked = head(
      "POST /scenarios HTTP/1.1",
      HOST_LINE,
      FORM,
      `Cookie: ${cookie}`,
      "Transfer-Encoding: chunked",
    );
    const chunk = `${body.length.toString(16)}\r\n${body}\r\n`;
    expect(parseResponse(await exchange(server.port, chunked + chunk)).status).toBe(413);
  });
});

describe("W2, W25 what reaches the handler", () => {
  it("the method, the target as sent and the header names in lower case", async () => {
    const { web, requests } = recorder();
    const { port } = await serve(web);
    const target = "/%6Cogin/../x?a=%20b&c";
    await exchange(port, head(`PUT ${target} HTTP/1.1`, HOST_LINE, "X-Mixed-Case: Value", CLOSE));
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ method: "PUT", target });
    expect(requests[0]?.headers).toMatchObject({ host: HOST, "x-mixed-case": "Value" });
  });

  it("the bytes of a post unchanged; a longer body cut off after the limit and one byte", async () => {
    const { web, requests } = recorder();
    const { port } = await serve(web);
    const send = (body: Buffer): Promise<string> =>
      exchange(
        port,
        Buffer.concat([
          Buffer.from(
            head("POST / HTTP/1.1", HOST_LINE, `Content-Length: ${String(body.length)}`, CLOSE),
          ),
          body,
        ]),
      );
    const every = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
    await send(every);
    await send(Buffer.alloc(MAX_BODY_BYTES, 97));
    await send(Buffer.alloc(MAX_BODY_BYTES + 1, 97));
    await send(Buffer.alloc(MAX_BODY_BYTES + 5_000, 97));
    expect(Buffer.from(requests[0]?.body ?? []).equals(every)).toBe(true);
    expect(requests.slice(1).map((r) => r.body.length)).toEqual([
      MAX_BODY_BYTES,
      MAX_BODY_BYTES + 1,
      MAX_BODY_BYTES + 1,
    ]);
  });

  it("an empty body for every method but POST", async () => {
    const { web, requests } = recorder();
    const { port } = await serve(web);
    for (const method of ["GET", "PUT", "DELETE"])
      await exchange(
        port,
        `${head(`${method} / HTTP/1.1`, HOST_LINE, "Content-Length: 3", CLOSE)}abc`,
      );
    expect(requests.map((r) => [r.method, r.body.length])).toEqual([
      ["GET", 0],
      ["PUT", 0],
      ["DELETE", 0],
    ]);
  });

  it("the handler's status, headers and body come back unchanged, text as UTF-8", async () => {
    const answer = {
      status: 404,
      headers: { "x-synthetic": "1", "content-type": "text/html; charset=utf-8" },
      body: "blå bær ✓",
    };
    const { port } = await serve(recorder(answer).web);
    const response = parseResponse(await exchange(port, head("GET / HTTP/1.1", HOST_LINE, CLOSE)));
    expect(response.status).toBe(404);
    expect(response.headers).toContainEqual(["x-synthetic", "1"]);
    expect(response.body).toContain(answer.body);
  });
});

describe("W25 requests that node:http would answer itself", () => {
  it("no host header, and two host headers, get 421 from the handler", async () => {
    const h = setUp();
    const { port } = await serve(h.web);
    for (const lines of [
      ["GET / HTTP/1.1", CLOSE],
      ["GET / HTTP/1.0"],
      ["GET / HTTP/1.1", HOST_LINE, HOST_LINE, CLOSE],
      ["GET / HTTP/1.1", HOST_LINE, "Host: attacker.example", CLOSE],
      ["GET / HTTP/1.1", "Host: attacker.example", HOST_LINE, CLOSE],
    ]) {
      const logged = h.logs.length;
      const response = parseResponse(await exchange(port, head(...lines)));
      expect(response.status, lines.join(" | ")).toBe(421);
      expectFromHandler(response);
      expect(h.logs.slice(logged)).toEqual([
        { method: "GET", route: "unmatched", status: 421, event: "host-refused" },
      ]);
    }
  });

  it("an expect header other than 100-continue reaches the handler", async () => {
    const h = setUp();
    const { port } = await serve(h.web);
    const request = head("GET / HTTP/1.1", HOST_LINE, "Expect: zq", CLOSE);
    const response = parseResponse(await exchange(port, request));
    expect(response.status).toBe(401);
    expectFromHandler(response);
    expect(h.logs).toEqual([{ method: "GET", route: "list", status: 401, event: null }]);
  });

  it("a post with expect: 100-continue reaches the handler once, with its body", async () => {
    const { web, requests } = recorder();
    const { port } = await serve(web);
    const lines = [
      "POST / HTTP/1.1",
      HOST_LINE,
      "Expect: 100-continue",
      "Content-Length: 3",
      CLOSE,
    ];
    const raw = await exchange(port, `${head(...lines)}abc`);
    // The SPEC does not say whether an interim "100 Continue" comes first, so one is allowed here.
    const response = parseResponse(raw.replace(/^HTTP\/1\.1 100 [^\r]*\r\n\r\n/, ""));
    expect(response.status).toBe(200);
    expect(requests.map((r) => [r.method, Buffer.from(r.body).toString()])).toEqual([
      ["POST", "abc"],
    ]);
  });

  it("a body over the limit on an unknown path gets 404, not 413", async () => {
    const h = setUp();
    const { port } = await serve(h.web);
    const body = "a".repeat(MAX_BODY_BYTES + 1);
    const length = `Content-Length: ${String(body.length)}`;
    const request = head("POST /nowhere HTTP/1.1", HOST_LINE, FORM, length) + body;
    const response = parseResponse(await exchange(port, request));
    expect(response.status).toBe(404);
    expectFromHandler(response);
  });
});

describe("W25 what never becomes a request", () => {
  it.each([
    ["a malformed request line", "NOT A REQUEST\r\n\r\n"],
    ["a malformed header", head("GET / HTTP/1.1", "Host 127.0.0.1:8790")],
    [
      "headers over Node's limit",
      head("GET / HTTP/1.1", HOST_LINE, `X-Long: ${"a".repeat(100_000)}`),
    ],
  ])("%s closes the socket with no response and no log entry", async (_name, data) => {
    const h = setUp();
    const { port } = await serve(h.web);
    expect(await exchange(port, data)).toBe("");
    expect(h.logs).toEqual([]);
    const next = await exchange(port, head("GET / HTTP/1.1", HOST_LINE, CLOSE));
    expect(parseResponse(next).status, "the server goes on").toBe(401);
  });

  it("a request over REQUEST_TIMEOUT_MS closes the socket with no response and no log entry", {
    timeout: SLOW_REQUEST_PATIENCE_MS + 10_000,
  }, async () => {
    const h = setUp();
    const { port } = await serve(h.web);
    const unfinishedHead = `GET / HTTP/1.1\r\n${HOST_LINE}\r\n`;
    const unfinishedBody = `${head("POST /scenarios HTTP/1.1", HOST_LINE, FORM, "Content-Length: 100")}abc`;
    // Both at the same time, so that the test waits only once.
    const slow = await Promise.all(
      [unfinishedHead, unfinishedBody].map(async (data) => {
        const sent = performance.now();
        const received = await exchange(port, data, SLOW_REQUEST_PATIENCE_MS);
        return { received, waited: performance.now() - sent };
      }),
    );
    expect(slow.map(({ received }) => received)).toEqual(["", ""]);
    // Not closed before the time is up; 100 ms of slack for timer rounding.
    for (const { waited } of slow) expect(waited).toBeGreaterThan(REQUEST_TIMEOUT_MS - 100);
    expect(h.logs).toEqual([]);
    const next = await exchange(port, head("GET / HTTP/1.1", HOST_LINE, CLOSE));
    expect(parseResponse(next).status, "the server goes on").toBe(401);
  });
});

describe("W25 close()", () => {
  it("closes idle, kept-alive and half-sent connections, then refuses new ones", async () => {
    const h = setUp();
    const started = await startServer(h.web, FREE_PORT);
    if (!started.ok) throw new Error("the server did not start");
    const { port } = started.value;
    const sockets = [
      await open(port),
      await open(port, head("GET / HTTP/1.1", HOST_LINE)),
      await open(port, `${head("POST /scenarios HTTP/1.1", HOST_LINE, "Content-Length: 100")}abc`),
      await open(port, "GET / HT"),
    ];
    // The second connection has its whole answer and is kept alive.
    await new Promise((resolve) => sockets[1]?.once("data", resolve));
    await started.value.close();
    await Promise.all(sockets.map(closed));
    await expect(open(port)).rejects.toThrow(/ECONNREFUSED/);
  });
});
