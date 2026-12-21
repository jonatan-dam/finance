// T058 Library calls: the real library through `createActualClient`, within all limits of § Library process,
// against small servers on localhost (src/actual-sync/SPEC.md § The client › Library calls, "The program", "The
// replaced fetch", "Opening" and "Errors"; acceptance criterion B10). No server here is Actual's: each answers with
// a fixed, invented reply. Each test has its own generous time limit, because the library is large.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  closedOrigin,
  installServerCleanup,
  type LocalServer,
  startServer,
} from "../../tests/helpers/fetch-server.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  clientOptions,
  expectOnlyLock,
  failure,
  installLibraryCleanup,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace, type Place } from "../../tests/helpers/work-folder.js";
import { type ActualClient, createActualClient } from "./index.js";

installLibraryCleanup();
installServerCleanup();

/** The time limit of each test with the real library. */
const GENEROUS_MS = 120_000;
/** The client's limit per step: well below the test's, so that a hanging step fails the call and not the test. */
const STEP_MS = 60_000;

const UNAUTHORIZED = JSON.stringify({ status: "error", reason: "unauthorized" });

/** A real client for this server, with an invented key and budget; closed at the end of each test. */
function clientFor(place: Place, serverUrl: string): ActualClient {
  return createActualClient(clientOptions(place, { serverUrl, stepTimeoutMs: STEP_MS }));
}

/** Opens, closes, and gives the result of `open`; afterwards only the lock is left in the work directory. */
async function openAndClose(place: Place, serverUrl: string): Promise<unknown> {
  const client = clientFor(place, serverUrl);
  try {
    return await client.open();
  } finally {
    await client.close();
    expectOnlyLock(place);
  }
}

/** The requests with the invented key in the header that the library uses for it. */
const withKey = (server: LocalServer, apiKey: string) =>
  server.got.filter((request) => request.headers["x-actual-token"] === apiKey);

describe("B10 the real library through createActualClient, against small servers on localhost", () => {
  it(
    "a server that refuses the key with 401 and {status: error, reason: unauthorized} gives unauthorized",
    async () => {
      const place = makePlace();
      const server = await startServer(() => ({
        status: 401,
        headers: { "content-type": "application/json" },
        body: UNAUTHORIZED,
      }));
      expect(await openAndClose(place, server.origin)).toStrictEqual(failure("unauthorized"));
      // The library was loaded, with its native code, and asked this server with the key.
      const { apiKey } = clientOptions(place);
      expect(server.got.length).toBeGreaterThan(0);
      expect(withKey(server, apiKey)).toStrictEqual(server.got);
      expect(server.got.map(({ path }) => path.split("?")[0])).toContain("/account/validate");
    },
    GENEROUS_MS,
  );

  it(
    "a server that redirects every request gives redirected, and the second server gets no request at all",
    async () => {
      const place = makePlace();
      const second = await startServer(() => ({
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "ok", data: { validated: true } }),
      }));
      const first = await startServer(({ path }) => ({
        status: 302,
        headers: { location: `${second.origin}${path}` },
      }));
      expect(await openAndClose(place, first.origin)).toStrictEqual(failure("redirected"));
      // The library asked the first server, and the replaced fetch did not follow its redirect.
      expect(first.got.length).toBeGreaterThan(0);
      expect(second.got).toStrictEqual([]);
    },
    GENEROUS_MS,
  );

  it(
    "a redirect to the same server is refused too: redirected, and only the first request reaches it",
    async () => {
      const place = makePlace();
      const server = await startServer(({ path }) =>
        path.startsWith("/moved")
          ? { status: 200, body: JSON.stringify({ status: "ok", data: { validated: true } }) }
          : { status: 307, headers: { location: `/moved${path}` } },
      );
      expect(await openAndClose(place, server.origin)).toStrictEqual(failure("redirected"));
      expect(server.got.filter(({ path }) => path.startsWith("/moved"))).toStrictEqual([]);
    },
    GENEROUS_MS,
  );

  it(
    "a closed port gives unreachable",
    async () => {
      const place = makePlace();
      expect(await openAndClose(place, await closedOrigin())).toStrictEqual(failure("unreachable"));
    },
    GENEROUS_MS,
  );

  it(
    "after close, only actual-lock is left in the work directory, also after a second client in it",
    async () => {
      const place = makePlace();
      const server = await startServer(() => ({ status: 401, body: UNAUTHORIZED }));
      expect(await openAndClose(place, server.origin)).toStrictEqual(failure("unauthorized"));
      expect(await openAndClose(place, server.origin)).toStrictEqual(failure("unauthorized"));
      expectOnlyLock(place);
    },
    2 * GENEROUS_MS,
  );
});
