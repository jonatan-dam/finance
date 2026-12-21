// T058 Library calls: the replaced `fetch`, the points of T057 that had no test (src/actual-sync/SPEC.md § The
// client › Library calls, "The replaced fetch"; acceptance criterion B16 and example W17), with a recorded `fetch`.
import { inspect } from "node:util";
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ADDRESS_KINDS, guardFetch } from "../../tests/helpers/fetch-server.js";

type Fetch = typeof globalThis.fetch;

const SERVER = "https://actual.example";
const BLOB = `blob:${SERVER}/00000000-0000-4000-8000-000000000000`;

/** A recorded `fetch` that answers every request with `answer`. */
const recorded = (answer: () => Response = () => new Response("from the server")) =>
  vi.fn<Fetch>(() => Promise.resolve(answer()));

/** An answer as `fetch` gives it for a redirect with `redirect: "manual"`: its `type` is `"opaqueredirect"`. */
function opaqueRedirect(status: number): Response {
  const answer = new Response(null, { status: 200 });
  Object.defineProperty(answer, "type", { value: "opaqueredirect" });
  Object.defineProperty(answer, "status", { value: status });
  Object.defineProperty(answer, "ok", { value: status === 200 });
  return answer;
}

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

describe("B16 a blob: address that holds the server's address is refused as an address", () => {
  for (const { kind, args } of ADDRESS_KINDS) {
    it(`given as ${kind}: rejected with a TypeError before anything is sent; refused() gives "address"`, async () => {
      const real = recorded();
      const { fetch: guarded, refused } = guardFetch(SERVER, real);
      await refusalOf(() => guarded(...args(BLOB)));
      expect(real).not.toHaveBeenCalled();
      expect(refused()).toBe("address");
    });

    it(`given as ${kind}, with POST, headers and a body: also refused before anything is sent`, async () => {
      const real = recorded();
      const { fetch: guarded, refused } = guardFetch(SERVER, real);
      const init = { method: "POST", headers: { "x-actual-token": "synthetic-key" }, body: "x" };
      await refusalOf(() => guarded(...args(BLOB, init)));
      expect(real).not.toHaveBeenCalled();
      expect(refused()).toBe("address");
    });
  }
});

describe('B16 an answer whose type is "opaqueredirect" is refused as a redirect', () => {
  for (const status of [0, 200]) {
    for (const redirect of [undefined, "follow", "manual", "error"] as const) {
      const how = redirect === undefined ? "no redirect option" : `redirect: "${redirect}"`;
      it(`status ${String(status)}, with ${how}: rejected with a TypeError; refused() gives "redirect"`, async () => {
        const real = recorded(() => opaqueRedirect(status));
        const { fetch: guarded, refused } = guardFetch(SERVER, real);
        const init: RequestInit = redirect === undefined ? {} : { redirect };
        await refusalOf(() => guarded(`${SERVER}/sync/list-user-files`, init));
        expect(real).toHaveBeenCalledTimes(1);
        expect(refused()).toBe("redirect");
      });
    }
  }

  for (const { kind, args } of ADDRESS_KINDS) {
    it(`status 0, the address given as ${kind} with redirect: "follow": refused as a redirect`, async () => {
      const real = recorded(() => opaqueRedirect(0));
      const { fetch: guarded, refused } = guardFetch(SERVER, real);
      await refusalOf(() => guarded(...args(`${SERVER}/account/validate`, { redirect: "follow" })));
      expect(refused()).toBe("redirect");
    });
  }

  it('the refusal of an "opaqueredirect" has the same fixed text as that of a 302, and no marker', async () => {
    const opaque = guardFetch(
      SERVER,
      recorded(() => opaqueRedirect(0)),
    );
    const found = guardFetch(
      SERVER,
      recorded(
        () =>
          new Response(null, { status: 302, headers: { location: "https://mark.example/MARK" } }),
      ),
    );
    const first = await refusalOf(() =>
      opaque.fetch(`${SERVER}/MARK-path`, { headers: { "x-actual-token": "MARK-key" } }),
    );
    const second = await refusalOf(() => found.fetch(`${SERVER}/sync`));
    expect(first.message).toBe(second.message);
    expect(inspect(first)).not.toContain("MARK");
  });

  it('refused() keeps the first refusal: "address" from a blob: address stays after an "opaqueredirect"', async () => {
    const { fetch: guarded, refused } = guardFetch(
      SERVER,
      recorded(() => opaqueRedirect(0)),
    );
    await refusalOf(() => guarded(BLOB));
    await refusalOf(() => guarded(`${SERVER}/sync`));
    expect(refused()).toBe("address");
  });
});

describe("W17 blob address", () => {
  it('the replaced fetch for "https://actual.example" refuses the blob: address; the recorded fetch is not called', async () => {
    const real = recorded();
    const { fetch: guarded, refused } = guardFetch("https://actual.example", real);
    const error = await refusalOf(() =>
      guarded("blob:https://actual.example/00000000-0000-4000-8000-000000000000"),
    );
    expect(error).toBeInstanceOf(TypeError);
    expect(real).not.toHaveBeenCalled();
    expect(refused()).toBe("address");
  });
});
