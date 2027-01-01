// T184 ingest: the request of the SB1 route, when it asks for an access token and for which consent
// (src/ingest/SPEC.md § Fetching an account and § The consent id; acceptance criteria SX3, SX4 and SX6). The reader
// and `access` are stand-ins that record their calls. `othersMost` has its own tests in sb1-route.others.test.ts.
// All data is synthetic.
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC_2 } from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  answerPart,
  arrived,
  bothParts,
  EXPIRED_PART,
  expectNone,
  failedPart,
  fetchFrom,
  grant,
  minutesAfter,
  NO_LINK,
  REFUSED,
  SB1,
  sb1Route,
  START,
  textOf,
} from "../../tests/helpers/sb1-route.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards } from "../../tests/helpers/scenarios.js";

installGuards();

const [LINK_1, LINK_2] = SB1.links;
const NO_LINK_PARTS = bothParts(failedPart("invalid-response"));

describe("SX3 the request of an account", () => {
  it("one call of the reader with the token, the link and the window; the pages with their window, and the body", async () => {
    const { route, requests, consentIds } = sb1Route();
    expect(await fetchFrom(route)).toStrictEqual(answerPart(1));
    expect(requests).toStrictEqual([
      {
        accessToken: "AT-1",
        link: LINK_1,
        window: { from: "2026-02-28", to: "2026-03-10" },
        othersMost: null,
      },
    ]);
    expect(consentIds).toStrictEqual(["c1"]);
  });

  it("each account is asked for with its own link and the window of the call", async () => {
    const { route, requests } = sb1Route();
    const other = { from: "2026-03-01", to: "2026-03-12" };
    const second = await route.fetchAccount(ACC_2, other);
    await fetchFrom(route, ACC);
    expect(requests).toStrictEqual([
      { accessToken: "AT-1", link: LINK_2, window: other, othersMost: null },
      // 100 is the number of every answer of the stand-in.
      { accessToken: "AT-1", link: LINK_1, window: SB1.window, othersMost: 100 },
    ]);
    expect(second.transactions).toStrictEqual({
      ok: true,
      value: { window: other, pages: [textOf(1, other)] },
    });
  });

  it("the result holds neither the account id nor the account key", async () => {
    const { route } = sb1Route();
    const result = await fetchFrom(route);
    expect(result.transactions.ok && result.balances.ok).toBe(true);
    const shown = JSON.stringify(result) + inspect(result, { showHidden: true, depth: Infinity });
    expectNone(shown, [LINK_1.accountId, LINK_1.accountKey]);
  });

  it("without a link both parts are invalid-response, and nothing is called; also without a consent", async () => {
    for (const input of [{}, { consentId: null }]) {
      const { route, calls } = sb1Route({ input });
      expect(await fetchFrom(route, NO_LINK)).toStrictEqual(NO_LINK_PARTS);
      expect(calls()).toEqual([0, 0]);
    }
    const { route, calls } = sb1Route({ input: { links: [] } });
    expect(await fetchFrom(route)).toStrictEqual(NO_LINK_PARTS);
    expect(calls()).toEqual([0, 0]);
  });

  it("with consentId null both parts are consent-expired for each account, and nothing is called", async () => {
    const { route, calls } = sb1Route({ input: { consentId: null } });
    for (const accountId of [ACC, ACC_2])
      expect(await fetchFrom(route, accountId)).toStrictEqual(bothParts(EXPIRED_PART));
    expect(calls()).toEqual([0, 0]);
  });
});

describe("SX4 when an access token is asked for", () => {
  it("not when the route is made, and not by the parsers", () => {
    const { route, calls } = sb1Route();
    const raw = { window: SB1.window, pages: [textOf(1)] };
    expect(route.parseTransactions(ACC, raw, "raw:acc-001:1").ok).toBe(true);
    expect(route.parseBalance(ACC, SB1.balance, "raw:acc-001:1").ok).toBe(true);
    expect(calls()).toEqual([0, 0]);
  });

  it("several accounts in a row share one call", async () => {
    const { route, calls, tokens } = sb1Route();
    for (const [i, accountId] of [ACC, ACC_2, ACC].entries())
      expect(await fetchFrom(route, accountId)).toStrictEqual(answerPart(i + 1));
    expect(calls()).toEqual([1, 3]);
    expect(tokens()).toEqual(["AT-1", "AT-1", "AT-1"]);
  });

  it("one millisecond before accessTokenUntil the token is used; at it and after it there is a new one", async () => {
    const until = minutesAfter(START, SB1.accessMinutes).getTime();
    for (const { at, expected } of [
      { at: until - 1, expected: ["AT-1", "AT-1"] },
      { at: until, expected: ["AT-1", "AT-2"] },
      { at: until + 1, expected: ["AT-1", "AT-2"] },
    ]) {
      const { route, clock, tokens, consentIds } = sb1Route();
      await fetchFrom(route, ACC);
      clock.at = new Date(at);
      expect(await fetchFrom(route, ACC_2)).toStrictEqual(answerPart(2));
      expect(tokens()).toEqual(expected);
      expect(consentIds).toHaveLength(new Set(expected).size);
    }
  });

  it("an invalid accessTokenUntil gives a new token for each account", async () => {
    const { route, tokens } = sb1Route({
      access: (n) => grant(`AT-${String(n)}`, new Date(NaN)),
    });
    for (const [i, accountId] of [ACC, ACC_2, ACC].entries())
      expect(await fetchFrom(route, accountId)).toStrictEqual(answerPart(i + 1));
    expect(tokens()).toEqual(["AT-1", "AT-2", "AT-3"]);
  });

  it("a now() that throws gives a new token for each account", async () => {
    const { route, clock, tokens } = sb1Route();
    clock.at = null;
    for (const [i, accountId] of [ACC, ACC_2, ACC].entries())
      expect(await fetchFrom(route, accountId)).toStrictEqual(answerPart(i + 1));
    expect(tokens()).toEqual(["AT-1", "AT-2", "AT-3"]);
  });

  it("a token that has ended when it arrives is used for its own request, and not for the next account", async () => {
    const { route, tokens, calls } = sb1Route({
      access: (n) => grant(`AT-${String(n)}`, minutesAfter(START, -1)),
    });
    expect(await fetchFrom(route, ACC)).toStrictEqual(answerPart(1));
    expect(calls()).toEqual([1, 1]);
    expect(await fetchFrom(route, ACC_2)).toStrictEqual(answerPart(2));
    expect(tokens()).toEqual(["AT-1", "AT-2"]);
  });

  it("the second token of an account, when it has ended on arrival, is used for the second request", async () => {
    const { route, tokens } = sb1Route({
      access: (n) => grant(`AT-${String(n)}`, minutesAfter(START, -1)),
      reader: (request, n) =>
        arrived(request, n === 1 ? { transactions: REFUSED } : { text: textOf(n) }),
    });
    expect(await fetchFrom(route)).toStrictEqual(answerPart(2));
    expect(tokens()).toEqual(["AT-1", "AT-2"]);
  });
});

describe("SX6 the consent id of each call of access", () => {
  it("first consentId, then the id of the access that was given last", async () => {
    const ids = ["c2", "c2", "c3", "c4"];
    const { route, consentIds } = sb1Route({
      access: (n) => grant(`AT-${String(n)}`, minutesAfter(START, -1), ids[n - 1]),
      input: { consentId: "c-first" },
    });
    for (const accountId of [ACC, ACC_2, ACC, ACC_2]) await fetchFrom(route, accountId);
    expect(consentIds).toEqual(["c-first", "c2", "c2", "c3"]);
  });

  it("also when the bank refuses the token that came with the new id", async () => {
    const { route, consentIds } = sb1Route({
      access: (n) => grant(`AT-${String(n)}`, minutesAfter(START, 5), `c${String(n + 1)}`),
      reader: (request, n) => arrived(request, n === 1 ? { transactions: REFUSED } : {}),
    });
    await fetchFrom(route);
    expect(consentIds).toEqual(["c1", "c2"]);
  });
});
