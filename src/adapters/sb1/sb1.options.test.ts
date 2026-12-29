// T135 SB1 adapter: options and arguments that are not usable (SPEC.md § Options and facts; the first half of
// acceptance criterion LT12).
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { clientOf, harness, refresh } from "../../../tests/helpers/sb1.js";
import type { Sb1LoginOptions } from "./index.js";

/** What createSb1Login throws for these options; null when it accepts them. */
function thrown(options: Partial<Sb1LoginOptions>): unknown {
  try {
    harness({ options, client: clientOf("MARKER-ID", "MARKER-SECRET") });
    return null;
  } catch (error) {
    return error;
  }
}

/** Fails unless `error` is a RangeError that shows none of `values`, also not in a hidden property. */
function expectRangeError(error: unknown, values: readonly string[]) {
  expect(error).toBeInstanceOf(RangeError);
  const text = `${String(error)}\n${inspect(error, { showHidden: true, depth: Infinity })}`;
  for (const value of values) expect(text.toLowerCase()).not.toContain(value.toLowerCase());
}

describe.each(["authorizeUrl", "tokenUrl"] as const)("LT12 options: %s", (name) => {
  it.each([
    ["http:", "http://marker.example/marker"],
    ["a user name", "https://marker@marker.example/marker"],
    ["a user name and a password", "https://marker:marker@marker.example/marker"],
    ["only a password", "https://:marker@marker.example/marker"],
    ["a query", "https://marker.example/marker?marker=1"],
    ["a fragment", "https://marker.example/marker#marker"],
    ["only a ? at its end", "https://marker.example/marker?"],
    ["only a # at its end", "https://marker.example/marker#"],
    ["a host in capitals", "https://MARKER.example/marker"],
    ["no / after the host", "https://marker.example"],
    ["the standard port", "https://marker.example:443/marker"],
    ["a segment ..", "https://marker.example/a/../marker"],
    ["a space at its end", "https://marker.example/marker "],
    ["no host", "/marker"],
    ["no text", ""],
  ])("an address with %s gives a RangeError that does not hold it", (_what, address) => {
    expectRangeError(thrown({ [name]: address }), ["marker"]);
  });

  it.each([
    ["only a host and /", "https://login.example/"],
    ["a port and a longer path", "https://login.example:8443/a/b-c/%C3%A5"],
  ])("an address with %s is accepted", (_what, address) => {
    expect(thrown({ [name]: address })).toBeNull();
  });
});

describe.each(["accessTokenMinutes", "refreshTokenDays"] as const)("LT12 options: %s", (name) => {
  it.each([0, -1, 1.5, NaN, Infinity])("%d gives a RangeError", (value) => {
    expectRangeError(thrown({ [name]: value }), ["marker", "login.example"]);
  });

  it("the text of the RangeError does not hold the value", () => {
    for (const value of [-98_765, 98_765.5])
      expectRangeError(thrown({ [name]: value }), ["98765", "98_765", "98,765"]);
  });

  it("1 is accepted", () => {
    expect(thrown({ [name]: 1 })).toBeNull();
  });
});

describe("LT12 an invalid Date as refreshTokenUntil", () => {
  it("makes refreshTokens reject with a RangeError, without a request or a log entry", async () => {
    const h = harness();
    // A call that throws at once instead of rejecting fails the test on this line.
    const call = refresh(h, { refreshToken: "MARKER-RT", refreshTokenUntil: new Date(NaN) });
    const error: unknown = await call.then(
      () => null,
      (reason: unknown) => reason,
    );
    expectRangeError(error, ["marker"]);
    expect(h.requests).toEqual([]);
    expect(h.logs).toEqual([]);
  });
});
