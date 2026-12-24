// T070 amendment, built by T072: createHttpClient, an HttpClient on an injected `fetch` function
// (SPEC.md § Signer and HTTP client; acceptance criterion A46). Most tests pass in a fake `send`. The
// last block passes in the real `fetch`, only for servers that the test itself starts on localhost.
// Time limits are real but short: the SPEC does not say which timer the client uses.
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpClient, type HttpRequest, MAX_RESPONSE_BYTES } from "./index.js";

type Send = typeof globalThis.fetch;

const POST: HttpRequest = {
  method: "POST",
  url: "https://aggregator.example/sessions",
  headers: { authorization: "Bearer synthetic.jwt.value", "content-type": "application/json" },
  body: '{"code":"code-syn-1"}',
  timeoutMs: 10_000,
};
const GET: HttpRequest = {
  method: "GET",
  url: "https://aggregator.example/accounts/uid%20synth%2F1/balances?a=1%2B2&b=",
  headers: { authorization: "Bearer synthetic.jwt.value" },
  body: null,
  timeoutMs: 10_000,
};
const NETWORK = { ok: false, failure: "network" };
const TIMEOUT = { ok: false, failure: "timeout" };
const MIB = 1024 * 1024;

/** What one call of `send` asked for, whether as a URL with options or as a `Request`. */
type Sent = { readonly url: string; readonly request: Request };

/** A `send` that records its calls and gives a new answer for each. */
function recorder(answer: () => Response | Promise<Response>): { send: Send; calls: Sent[] } {
  const calls: Sent[] = [];
  const send: Send = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push({ url, request: new Request(input, init) });
    return Promise.resolve(answer());
  };
  return { send, calls };
}

/** The abort signal that a call of `send` got. */
function signalOf(...[input, init]: Parameters<Send>): AbortSignal {
  const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
  if (signal === null) throw new Error("send got no abort signal");
  return signal;
}

/** Rejects when the signal aborts, as `fetch` does; never settles otherwise. */
const aborted = (signal: AbortSignal) =>
  new Promise<never>((_resolve, reject) => {
    const stop = () => {
      reject(signal.reason as Error);
    };
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The answer of the client on `send` to one request. */
const ask = (send: Send, request: HttpRequest = GET) => createHttpClient(send)(request);

/** The answer's response; fails for a failure. */
async function responseOf(send: Send, request: HttpRequest = GET) {
  const result = await ask(send, request);
  if (!result.ok) throw new Error(`expected a response, got ${result.failure}`);
  return result.response;
}

describe("A46 the request is passed on unchanged", () => {
  it("a POST: one call with the method, URL, headers and body, and without redirects", async () => {
    const { send, calls } = recorder(() => new Response("{}"));
    await ask(send, POST);
    expect(calls).toHaveLength(1);
    const [sent] = calls;
    expect(sent?.url).toBe(POST.url);
    expect(sent?.request.method).toBe("POST");
    expect(Object.fromEntries(sent?.request.headers ?? [])).toEqual(POST.headers);
    expect(await sent?.request.text()).toBe(POST.body);
    expect(sent?.request.redirect).toBe("manual");
  });

  it.each(["GET", "DELETE"] as const)(
    "a %s with body null: sent without a body",
    async (method) => {
      const { send, calls } = recorder(() => new Response("{}"));
      await ask(send, { ...GET, method });
      expect(calls).toHaveLength(1);
      const [sent] = calls;
      expect(sent?.url).toBe(GET.url);
      expect(sent?.request.method).toBe(method);
      expect(Object.fromEntries(sent?.request.headers ?? [])).toEqual(GET.headers);
      expect(sent?.request.body).toBeNull();
      expect(sent?.request.redirect).toBe("manual");
    },
  );

  it("only the given send is used, never the global fetch", async () => {
    const globalFetch = vi.fn(() => Promise.reject(new Error("must not be used")));
    vi.stubGlobal("fetch", globalFetch);
    try {
      expect((await responseOf(recorder(() => new Response("{}")).send)).status).toBe(200);
      expect(globalFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("A46 any status is a response", () => {
  it.each([200, 302, 304, 400, 429, 503])("%i, after one call", async (status) => {
    const body = status === 304 ? null : '{"error":"SYN_OTHER"}';
    const { send, calls } = recorder(() => new Response(body, { status }));
    expect(await ask(send)).toEqual({
      ok: true,
      response: expect.objectContaining({ status, body: body ?? "" }) as unknown,
    });
    expect(calls).toHaveLength(1);
  });

  it("204 without a body gives an empty text", async () => {
    const response = await responseOf(recorder(() => new Response(null, { status: 204 })).send);
    expect(response).toMatchObject({ status: 204, body: "" });
  });

  it("header names are in lower case, with their values as delivered", async () => {
    const headers = { "Retry-After": "120", "X-Syn-Header": "Mixed Case" };
    const { send } = recorder(() => new Response("{}", { headers }));
    const response = await responseOf(send);
    expect(response.headers).toMatchObject({ "retry-after": "120", "x-syn-header": "Mixed Case" });
    for (const name of Object.keys(response.headers)) expect(name).toBe(name.toLowerCase());
  });

  it("the body is decoded as UTF-8, also when a character is split over two pieces", async () => {
    const text = "Blåbær ☕ \u{1f600}";
    const bytes = new TextEncoder().encode(text);
    const oneByOne = () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
          controller.close();
        },
      });
    const headers = { "content-type": "text/plain; charset=iso-8859-1" };
    const { send } = recorder(() => new Response(oneByOne(), { headers }));
    expect((await responseOf(send)).body).toBe(text);
  });
});

describe("A46 every failure but the time limit gives network, and nothing rejects", () => {
  it.each<[string, unknown]>([
    ["a TypeError, as fetch gives", new TypeError("fetch failed")],
    ["an AbortError that is not the time limit", new DOMException("synthetic", "AbortError")],
    ["a TimeoutError that is not the time limit", new DOMException("synthetic", "TimeoutError")],
    ["undefined", undefined],
  ])("send rejects with %s", async (_what, reason) => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- one case is no Error
    const send = vi.fn<Send>(() => Promise.reject(reason));
    expect(await ask(send)).toStrictEqual(NETWORK);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("send throws at once instead of rejecting", async () => {
    const send: Send = () => {
      throw new TypeError("synthetic");
    };
    expect(await ask(send)).toStrictEqual(NETWORK);
  });

  it("the body fails halfway", async () => {
    let pulls = 0;
    const body = () =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls += 1;
          if (pulls === 1) controller.enqueue(new TextEncoder().encode('{"transactions":['));
          else controller.error(new TypeError("terminated"));
        },
      });
    expect(await ask(recorder(() => new Response(body())).send)).toStrictEqual(NETWORK);
    expect(pulls).toBe(2);
  });
});

describe("A46 a body has at most MAX_RESPONSE_BYTES bytes", () => {
  it("MAX_RESPONSE_BYTES is 16 MiB", () => {
    expect(MAX_RESPONSE_BYTES).toBe(16_777_216);
  });

  const bytes = (size: number) => new Uint8Array(size).fill(0x61);

  it("exactly MAX_RESPONSE_BYTES is a response with the whole body", async () => {
    const response = await responseOf(recorder(() => new Response(bytes(16 * MIB))).send);
    // Compared as numbers and booleans: a failing text comparison would print 16 MiB.
    expect(response.body.length).toBe(16 * MIB);
    expect(/^a+$/.test(response.body)).toBe(true);
  });

  it("MAX_RESPONSE_BYTES + 1 gives network", async () => {
    const result = await ask(recorder(() => new Response(bytes(16 * MIB + 1))).send);
    expect(result.ok).toBe(false);
    expect(result).toStrictEqual(NETWORK);
  });

  it("bytes are counted, not characters", async () => {
    const text = "å".repeat(8 * MIB + 1); // 2 bytes each
    const result = await ask(recorder(() => new Response(text)).send);
    expect(result.ok).toBe(false);
  });

  it("a content-length header is not relied on, whether too low or too high", async () => {
    const low = { "content-length": "2" };
    const tooLarge = recorder(() => new Response(bytes(16 * MIB + 1), { headers: low }));
    expect((await ask(tooLarge.send)).ok).toBe(false);
    const high = { "content-length": String(16 * MIB + 1) };
    const small = recorder(() => new Response("{}", { headers: high }));
    expect((await responseOf(small.send)).body).toBe("{}");
  });

  it("no more of the body is read once it is too large", async () => {
    let pulls = 0;
    const body = () =>
      new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            pulls += 1;
            if (pulls > 64) controller.close();
            else controller.enqueue(bytes(MIB));
          },
        },
        { highWaterMark: 0 },
      );
    const result = await ask(recorder(() => new Response(body())).send);
    expect(result).toStrictEqual(NETWORK);
    await wait(20);
    // The 17th piece passes the limit; a few more may already have been asked for.
    expect(pulls).toBeGreaterThanOrEqual(17);
    expect(pulls).toBeLessThanOrEqual(20);
  });
});

describe("A46 the time limit gives timeout, for the answer and its body together", () => {
  it("an answer that never comes", async () => {
    const send: Send = (...args) => aborted(signalOf(...args));
    expect(await ask(send, { ...GET, timeoutMs: 50 })).toStrictEqual(TIMEOUT);
  });

  it("a body that stops after its first piece", async () => {
    const send: Send = (...args) => {
      const signal = signalOf(...args);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{"));
          aborted(signal).catch((reason: unknown) => {
            controller.error(reason);
          });
        },
      });
      return Promise.resolve(new Response(body));
    };
    expect(await ask(send, { ...GET, timeoutMs: 50 })).toStrictEqual(TIMEOUT);
  });

  it("a body that keeps coming, but is not complete in time", async () => {
    const send: Send = (...args) => {
      const signal = signalOf(...args);
      let pieces = 0;
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          await wait(20);
          if (signal.aborted) controller.error(signal.reason);
          else if (pieces === 100) controller.close();
          else controller.enqueue(new TextEncoder().encode(" "));
          pieces += 1;
        },
      });
      return Promise.resolve(new Response(body));
    };
    expect(await ask(send, { ...GET, timeoutMs: 100 })).toStrictEqual(TIMEOUT);
  });

  it("the limit is each request's own timeoutMs", async () => {
    const send: Send = (...args) =>
      Promise.race([wait(150).then(() => new Response("{}")), aborted(signalOf(...args))]);
    const client = createHttpClient(send);
    const [short, long] = await Promise.all([
      client({ ...GET, timeoutMs: 30 }),
      client({ ...GET, timeoutMs: 10_000 }),
    ]);
    expect(short).toStrictEqual(TIMEOUT);
    expect(long).toMatchObject({ ok: true, response: { status: 200, body: "{}" } });
  });
});

// ---- The real fetch, for servers of this test on localhost only ----

const servers = new Set<Server>();
afterEach(async () => {
  for (const server of servers) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  servers.clear();
});

/** Starts a server on localhost; it is closed after the test. */
async function serve(listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.add(server);
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

describe("A46 with the real fetch and a server on localhost", () => {
  it("a 302 is a response with status 302, and its target is not requested", async () => {
    const paths: string[] = [];
    const origin = await serve((request, response) => {
      paths.push(request.url ?? "");
      if (request.url === "/target") response.end("target");
      else response.writeHead(302, { Location: "/target" }).end('{"error":"SYN_OTHER"}');
    });
    const response = await responseOf(fetch, { ...GET, url: `${origin}/start` });
    expect(response.status).toBe(302);
    expect(response.headers.location).toBe("/target");
    expect(response.body).toBe('{"error":"SYN_OTHER"}');
    await wait(50);
    expect(paths).toEqual(["/start"]);
  });

  it("a POST reaches the server with its method, headers and body", async () => {
    const got: unknown[] = [];
    const origin = await serve((request, response) => {
      const pieces: Buffer[] = [];
      request.on("data", (piece: Buffer) => pieces.push(piece));
      request.on("end", () => {
        const { method, url, headers } = request;
        const type = headers["content-type"];
        const body = Buffer.concat(pieces).toString("utf8");
        got.push({ method, url, authorization: headers.authorization, type, body });
        response.writeHead(201, { "X-Syn-Header": "yes" }).end("{}");
      });
    });
    const response = await responseOf(fetch, { ...POST, url: `${origin}/sessions` });
    expect(response).toMatchObject({ status: 201, body: "{}", headers: { "x-syn-header": "yes" } });
    expect(got).toEqual([
      {
        method: "POST",
        url: "/sessions",
        authorization: POST.headers.authorization,
        type: "application/json",
        body: POST.body,
      },
    ]);
  });

  it("a connection that is cut halfway through the body gives network", async () => {
    const origin = await serve((_request, response) => {
      response.writeHead(200, { "content-length": "1000" });
      response.write("{", () => {
        setTimeout(() => response.destroy(), 20);
      });
    });
    expect(await ask(fetch, { ...GET, url: `${origin}/` })).toStrictEqual(NETWORK);
  });

  it("a server that does not answer, or stops halfway, gives timeout", async () => {
    const origin = await serve((request, response) => {
      if (request.url === "/halfway") response.writeHead(200).write("{");
    });
    for (const path of ["/silent", "/halfway"])
      expect(
        await ask(fetch, { ...GET, url: `${origin}${path}`, timeoutMs: 200 }),
        path,
      ).toStrictEqual(TIMEOUT);
  });

  it("a small compressed body that unpacks to more than MAX_RESPONSE_BYTES gives network", async () => {
    const packed = gzipSync(new Uint8Array(16 * MIB + 1));
    expect(packed.length).toBeLessThan(MIB);
    const origin = await serve((_request, response) => {
      response.writeHead(200, { "content-encoding": "gzip" }).end(packed);
    });
    expect(await ask(fetch, { ...GET, url: `${origin}/` })).toStrictEqual(NETWORK);
  });
});
