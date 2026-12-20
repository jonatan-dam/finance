// T057 Library calls: the replaced `fetch` (src/actual-sync/SPEC.md § The client › Library calls, "The replaced
// fetch"; acceptance criteria B1, B2 and B3), with Node's own `fetch` and small servers on localhost.
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ADDRESS_KINDS,
  closedOrigin,
  guardFetch,
  installServerCleanup,
  startServer,
} from "../../tests/helpers/fetch-server.js";

installServerCleanup();
afterEach(() => {
  vi.unstubAllGlobals();
});

type Fetch = typeof globalThis.fetch;

/** Node's `fetch`, which also counts how often it is called. */
const countedFetch = () => vi.fn<Fetch>((...args) => fetch(...args));

/** Not valid UTF-8, as the library sends binary data. */
const BYTES = new Uint8Array([0xff, 0x00, 0x0a, 0x80, 0x41]);

/** The error that the promise was rejected with. Fails the test when the request succeeds or throws at once. */
async function refusalOf(request: () => Promise<Response>): Promise<TypeError> {
  const promise = request();
  const outcome: unknown = await promise.then(
    (answer) => `an answer with status ${String(answer.status)}`,
    (error: unknown) => error,
  );
  if (!(outcome instanceof TypeError)) expect.fail(`expected a TypeError, got ${inspect(outcome)}`);
  return outcome;
}

describe("B1 guardFetch calls only the realFetch that it is given", () => {
  it("the global fetch is never called, and realFetch is called once for a request and not before", async () => {
    const server = await startServer();
    const global = vi.fn<Fetch>(() => Promise.reject(new Error("the global fetch was called")));
    const real = vi.fn<Fetch>(() => Promise.resolve(new Response("from realFetch")));
    vi.stubGlobal("fetch", global);
    const guarded = guardFetch(server.origin, real);
    expect(real).not.toHaveBeenCalled();
    const answer = await guarded.fetch(`${server.origin}/sync`);
    expect(await answer.text()).toBe("from realFetch");
    expect(real).toHaveBeenCalledTimes(1);
    expect(global).not.toHaveBeenCalled();
    expect(server.got).toEqual([]);
  });
});

describe("B2 a request to the server's origin is passed on unchanged", () => {
  for (const { kind, args } of ADDRESS_KINDS) {
    it(`POST with headers and a binary body, the address given as ${kind}`, async () => {
      const server = await startServer(() => ({ status: 200, body: "done" }));
      const { fetch: guarded, refused } = guardFetch(server.origin, countedFetch());
      const answer = await guarded(
        ...args(`${server.origin}/sync/sync?a=1&b=2`, {
          method: "POST",
          headers: { "x-actual-token": "synthetic-key", "content-type": "application/actual-sync" },
          body: BYTES,
        }),
      );
      expect(await answer.text()).toBe("done");
      expect(server.got).toHaveLength(1);
      const [got] = server.got;
      expect(got).toMatchObject({
        method: "POST",
        path: "/sync/sync?a=1&b=2",
        headers: { "x-actual-token": "synthetic-key", "content-type": "application/actual-sync" },
      });
      expect([...(got?.body ?? [])]).toEqual([...BYTES]);
      expect(refused()).toBeNull();
    });

    it(`GET with a header and no body, the address given as ${kind}`, async () => {
      const server = await startServer();
      const { fetch: guarded } = guardFetch(server.origin, countedFetch());
      await guarded(
        ...args(`${server.origin}/account/validate`, { headers: { "x-mine": "invented" } }),
      );
      expect(server.got).toHaveLength(1);
      expect(server.got[0]).toMatchObject({
        method: "GET",
        path: "/account/validate",
        headers: { "x-mine": "invented" },
      });
      expect(server.got[0]?.body).toHaveLength(0);
    });

    for (const status of [200, 304, 400, 500])
      it(`the answer with status ${String(status)} is given back, the address given as ${kind}`, async () => {
        const body = status === 304 ? "" : `invented body of ${String(status)}`;
        const server = await startServer(() => ({ status, headers: { "x-answer": "a1" }, body }));
        const { fetch: guarded, refused } = guardFetch(server.origin, countedFetch());
        const answer = await guarded(...args(`${server.origin}/info`));
        expect(answer.status).toBe(status);
        expect(answer.headers.get("x-answer")).toBe("a1");
        expect(await answer.text()).toBe(body);
        expect(refused()).toBeNull();
      });
  }

  it("options given next to a Request count as they do for fetch itself", async () => {
    const server = await startServer();
    const { fetch: guarded } = guardFetch(server.origin, countedFetch());
    const request = new Request(`${server.origin}/a`, { headers: { "x-mine": "first" } });
    await guarded(request, { method: "PUT", headers: { "x-mine": "second" }, body: "invented" });
    expect(server.got).toHaveLength(1);
    expect(server.got[0]).toMatchObject({ method: "PUT", headers: { "x-mine": "second" } });
    expect(server.got[0]?.body.toString()).toBe("invented");
  });

  it("a request can still be cancelled with its signal, and that is not a refusal", async () => {
    const server = await startServer(() => null); // never answers
    const { fetch: guarded, refused } = guardFetch(server.origin, countedFetch());
    const cancel = new AbortController();
    const outcome = guarded(`${server.origin}/slow`, { signal: cancel.signal }).then(
      () => "an answer",
      (error: unknown) => error,
    );
    cancel.abort();
    expect(await outcome).toMatchObject({ name: "AbortError" });
    expect(refused()).toBeNull();
  });

  it("only the origin of serverUrl counts: a path in it, its letter case and the default port do not", async () => {
    for (const [serverUrl, address] of [
      ["https://actual.example/budget/", "https://actual.example/sync"],
      ["https://actual.example", "https://actual.example:443/sync"],
      ["https://actual.example:443", "https://actual.example/sync"],
      ["HTTPS://Actual.Example", "https://actual.example/sync"],
      ["http://actual.example:5006/", "http://ACTUAL.example:5006/sync"],
    ] as const) {
      const real = vi.fn<Fetch>(() => Promise.resolve(new Response("invented")));
      const { fetch: guarded, refused } = guardFetch(serverUrl, real);
      expect(await (await guarded(address)).text(), address).toBe("invented");
      expect(refused(), address).toBeNull();
    }
  });

  it("a server that cannot be reached is a failure of fetch itself, not a refusal", async () => {
    const origin = await closedOrigin();
    const real = countedFetch();
    const { fetch: guarded, refused } = guardFetch(origin, real);
    await expect(guarded(`${origin}/info`)).rejects.toThrow();
    expect(real).toHaveBeenCalledTimes(1);
    expect(refused()).toBeNull();
  });
});

describe("B2 a request to another address is refused before anything is sent", () => {
  for (const { kind, args } of ADDRESS_KINDS)
    it(`another host, port or scheme, or a data: address, given as ${kind}`, async () => {
      const server = await startServer();
      const other = await startServer();
      const port = String(server.port);
      for (const address of [
        `http://localhost:${port}/info`, // the same machine, but another host in the address
        `http://127.0.0.1.actual.example:${port}/info`,
        `${other.origin}/info`,
        "http://127.0.0.1/info", // the default port
        `https://127.0.0.1:${port}/info`,
        `ws://127.0.0.1:${port}/info`,
        "data:text/plain,invented",
        `${other.origin}/?to=${server.origin}/info`,
      ]) {
        const real = countedFetch();
        const { fetch: guarded, refused } = guardFetch(server.origin, real);
        await refusalOf(() => guarded(...args(address, { method: "POST", body: "invented" })));
        expect(real, address).not.toHaveBeenCalled();
        expect(refused(), address).toBe("address");
      }
      expect(server.got).toEqual([]);
      expect(other.got).toEqual([]);
    });
});

describe("B3 an answer with a redirect is refused, and its target gets no request", () => {
  for (const status of [301, 302, 303, 307, 308])
    for (const method of ["GET", "POST"])
      it(`${String(status)} for ${method}, to another origin and to the same one, also with redirect: "follow"`, async () => {
        const target = await startServer();
        for (const { args } of ADDRESS_KINDS)
          for (const toSame of [false, true])
            for (const options of [{}, { redirect: "follow" }] as const) {
              const server = await startServer(({ path }) =>
                path === "/start"
                  ? {
                      status,
                      headers: { location: toSame ? "/target" : `${target.origin}/target` },
                    }
                  : { status: 200 },
              );
              const { fetch: guarded, refused } = guardFetch(server.origin, countedFetch());
              const body = method === "POST" ? { body: "invented" } : {};
              await refusalOf(() =>
                guarded(...args(`${server.origin}/start`, { method, ...body, ...options })),
              );
              expect(server.got.map(({ path }) => path)).toEqual(["/start"]);
              expect(refused()).toBe("redirect");
            }
        expect(target.got).toEqual([]);
      });

  it("a redirect without a target is refused too", async () => {
    const server = await startServer(() => ({ status: 302 }));
    const { fetch: guarded, refused } = guardFetch(server.origin, countedFetch());
    await refusalOf(() => guarded(`${server.origin}/start`));
    expect(refused()).toBe("redirect");
  });
});

describe("B3 a refusal is a TypeError with a fixed text", () => {
  it("a refused redirect: the same text for any address, header and status, and no marker in the error", async () => {
    const texts = new Set<string>();
    for (const status of [301, 302, 303, 307, 308]) {
      const server = await startServer(() => ({
        status,
        headers: { location: `/MARK-target-${String(status)}`, "x-answer": "MARK-answer" },
        body: "MARK-body",
      }));
      const { fetch: guarded } = guardFetch(server.origin, countedFetch());
      const error = await refusalOf(() =>
        guarded(`${server.origin}/MARK-path-${String(status)}`, {
          headers: { "x-actual-token": "MARK-key" },
        }),
      );
      texts.add(error.message);
      const all = inspect(error, { depth: Infinity, showHidden: true });
      expect(all).not.toContain("MARK");
      expect(all).not.toContain(server.origin);
      expect(error.message).not.toContain(String(status));
    }
    expect(texts.size).toBe(1);
  });

  it("a refused address: the same text for any address and header, and no marker in the error", async () => {
    const texts = new Set<string>();
    for (const address of [
      "https://mark.example/MARK-path?MARK-query",
      "http://actual.example/MARK-path",
      "data:text/plain,MARK-data",
    ]) {
      const { fetch: guarded } = guardFetch("https://actual.example", countedFetch());
      const error = await refusalOf(() =>
        guarded(address, { headers: { "x-actual-token": "MARK-key" } }),
      );
      texts.add(error.message);
      expect(inspect(error, { depth: Infinity, showHidden: true })).not.toMatch(
        /MARK|mark\.example|actual\.example/,
      );
    }
    expect(texts.size).toBe(1);
  });
});

describe("B3 refused tells what was refused first", () => {
  const start = async () => {
    const server = await startServer(({ path }) =>
      path === "/redirect" ? { status: 302, headers: { location: "/target" } } : { status: 200 },
    );
    const { fetch: guarded, refused } = guardFetch(server.origin, countedFetch());
    return {
      refused,
      good: () => guarded(`${server.origin}/info`),
      redirect: () => refusalOf(() => guarded(`${server.origin}/redirect`)),
      address: () => refusalOf(() => guarded("https://other.example/info")),
    };
  };

  it("null before any request and after requests that were not refused", async () => {
    const { refused, good } = await start();
    expect(refused()).toBeNull();
    await good();
    await good();
    expect(refused()).toBeNull();
  });

  it('"redirect" stays after a refused address and after a good request', async () => {
    const { refused, good, redirect, address } = await start();
    await redirect();
    expect(refused()).toBe("redirect");
    await address();
    expect(refused()).toBe("redirect");
    expect((await good()).status).toBe(200); // a refusal does not stop later requests
    expect(refused()).toBe("redirect");
  });

  it('"address" stays after a refused redirect', async () => {
    const { refused, redirect, address } = await start();
    await address();
    expect(refused()).toBe("address");
    await redirect();
    expect(refused()).toBe("address");
  });

  it("each guardFetch keeps its own", async () => {
    const first = await start();
    const second = await start();
    await first.redirect();
    expect(second.refused()).toBeNull();
  });
});
