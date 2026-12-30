// T177 SB1 adapter, fetching: the way to the network at run time (SPEC.md § Requests and answers; acceptance
// criterion SF12). The exports, the imports and the fixtures of the whole module are in sb1.wiring.test.ts, and
// the types in sb1.reader.types.test.ts.
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure } from "../../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failed, fetchAccount, READER, readerHarness } from "../../../tests/helpers/sb1-reader.js";
import { createSb1Reader } from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SF12 at run time", () => {
  it("a list and a fetch go only through the injected client, and none is a POST", async () => {
    const globalFetch = vi.fn(() => Promise.reject(new Error("must not be used")));
    vi.stubGlobal("fetch", globalFetch);
    const h = readerHarness();
    expect((await h.reader.listAccounts(READER.accessToken)).ok).toBe(true);
    const { transactions, balance } = await fetchAccount(h);
    expect([transactions.ok, balance.ok]).toEqual([true, true]);
    expect(h.requests.map(({ method }) => method)).toEqual(["GET", "GET", "GET"]);
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it("the log is optional", async () => {
    const reader = createSb1Reader(
      { http: () => Promise.resolve(failure("network")), sleep: () => Promise.resolve() },
      READER.options,
    );
    expect(await reader.listAccounts(READER.accessToken)).toStrictEqual(
      failed({ kind: "network", cause: "network", attempts: 3 }),
    );
  });

  it("making a reader sends nothing and logs nothing", () => {
    const h = readerHarness();
    expect(h.requests).toEqual([]);
    expect(h.logs).toEqual([]);
  });
});
