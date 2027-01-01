// T184 ingest: what the SB1 route does when the bank refuses a token, when there is no access and when the reader
// gives an error (src/ingest/SPEC.md § Fetching an account; acceptance criteria SX5, SX7 and SX8, example RX2). "Calls"
// are those of `access` and of the reader. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC_2 } from "../../tests/helpers/import-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCESS_ERRORS,
  type AccessResult,
  answerPart,
  arrived,
  BALANCE_PART,
  bothParts,
  brokenToken,
  EXPIRED_PART,
  failedPart,
  fetchFrom,
  GOES_ON,
  grant,
  limitedBy,
  limitedPart,
  minutesAfter,
  NO_LINK,
  noAccess,
  pagesPart,
  type ReaderRequest,
  REFUSED,
  SB1,
  sb1Route,
  START,
  textOf,
} from "../../tests/helpers/sb1-route.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards } from "../../tests/helpers/scenarios.js";

installGuards();

const ACCESS_REFUSED = failedPart("access-refused");
const UNEXPECTED = failedPart("unexpected");
const token = (n: number): AccessResult =>
  grant(`AT-${String(n)}`, minutesAfter(START, SB1.accessMinutes));

type Errors = NonNullable<Parameters<typeof arrived>[1]>;
/** A reader whose `n`th answer has the `n`th of these errors; without one, both parts arrive. */
const answers =
  (...errors: readonly Errors[]) =>
  (request: ReaderRequest, n: number) =>
    arrived(request, { text: textOf(n), ...errors[n - 1] });

describe("SX5 RX2 the bank refuses the access token", () => {
  it("(a) AT-1 for the transactions, AT-2 accepted: the answer to AT-2, which the next account uses too", async () => {
    const { route, calls, tokens } = sb1Route({ reader: answers({ transactions: REFUSED }) });
    expect(await fetchFrom(route, ACC)).toStrictEqual(answerPart(2));
    expect(calls()).toEqual([2, 2]);
    expect(await fetchFrom(route, ACC_2)).toStrictEqual(answerPart(3));
    expect(calls()).toEqual([2, 3]);
    expect(tokens()).toEqual(["AT-1", "AT-2", "AT-2"]);
  });

  it("(a) the same when AT-1 is refused for both parts", async () => {
    const both = { transactions: REFUSED, balance: REFUSED };
    const { route, calls } = sb1Route({ reader: answers(both) });
    expect(await fetchFrom(route, ACC)).toStrictEqual(answerPart(2));
    expect(calls()).toEqual([2, 2]);
  });

  it("(b) both tokens for the transactions: access-refused for both parts, and the next account without a call", async () => {
    const refused = { transactions: REFUSED };
    const { route, calls } = sb1Route({ reader: answers(refused, refused) });
    expect(await fetchFrom(route, ACC)).toStrictEqual(bothParts(ACCESS_REFUSED));
    expect(calls()).toEqual([2, 2]);
    expect(await fetchFrom(route, ACC_2)).toStrictEqual(bothParts(ACCESS_REFUSED));
    expect(calls()).toEqual([2, 2]);
  });

  it("(c) AT-1 for the balance only: the transactions are kept, and the next account calls access first", async () => {
    const { route, calls, tokens } = sb1Route({ reader: answers({ balance: REFUSED }) });
    expect(await fetchFrom(route, ACC)).toStrictEqual({
      transactions: pagesPart(textOf(1)),
      balances: ACCESS_REFUSED,
    });
    expect(calls()).toEqual([1, 1]);
    expect(await fetchFrom(route, ACC_2)).toStrictEqual(answerPart(2));
    expect(calls()).toEqual([2, 2]);
    expect(tokens()).toEqual(["AT-1", "AT-2"]);
  });

  it("(d) AT-1 for the transactions, then access gives consent-expired: that for both parts, also for the next", async () => {
    const { route, calls } = sb1Route({
      access: (n) => (n === 1 ? token(1) : noAccess({ kind: "consent-expired" })),
      reader: answers({ transactions: REFUSED }),
    });
    expect(await fetchFrom(route, ACC)).toStrictEqual(bothParts(EXPIRED_PART));
    expect(calls()).toEqual([2, 1]);
    expect(await fetchFrom(route, ACC_2)).toStrictEqual(bothParts(EXPIRED_PART));
    expect(calls()).toEqual([2, 1]);
  });

  it("(e) AT-1 for the transactions, AT-2 for the balance only: the next account calls access first", async () => {
    const { route, calls, tokens } = sb1Route({
      reader: answers({ transactions: REFUSED }, { balance: REFUSED }),
    });
    expect(await fetchFrom(route, ACC)).toStrictEqual({
      transactions: pagesPart(textOf(2)),
      balances: ACCESS_REFUSED,
    });
    expect(calls()).toEqual([2, 2]);
    expect(await fetchFrom(route, ACC_2)).toStrictEqual(answerPart(3));
    expect(tokens()).toEqual(["AT-1", "AT-2", "AT-3"]);
  });

  it("(f) the transactions rate-limited without a time and the balance refused: the next account is rate-limited", async () => {
    const { route, calls } = sb1Route({
      reader: answers({ transactions: limitedBy(null), balance: REFUSED }),
    });
    expect(await fetchFrom(route, ACC)).toStrictEqual({
      transactions: limitedPart(null),
      balances: ACCESS_REFUSED,
    });
    expect(calls()).toEqual([1, 1]);
    expect(await fetchFrom(route, ACC_2)).toStrictEqual(bothParts(limitedPart(null)));
    expect(calls()).toEqual([1, 1]);
  });

  it("the refusals are counted for each account: each one gets a second try of its own", async () => {
    const refused = { transactions: REFUSED };
    // Answers 1 and 2 are for the first account, 3 and 4 for the second, 5 and 6 for the third.
    const { route, tokens, calls } = sb1Route({
      reader: answers(refused, {}, refused, {}, refused, {}),
    });
    expect(await fetchFrom(route, ACC)).toStrictEqual(answerPart(2));
    expect(await fetchFrom(route, ACC_2)).toStrictEqual(answerPart(4));
    expect(await fetchFrom(route, ACC)).toStrictEqual(answerPart(6));
    expect(tokens()).toEqual(["AT-1", "AT-2", "AT-2", "AT-3", "AT-3", "AT-4"]);
    expect(calls()).toEqual([4, 6]);
  });

  it("the second answer counts, also when it is another error; after a rate limit in it the route stops", async () => {
    const refused = { transactions: REFUSED };
    const failing = sb1Route({ reader: answers(refused, { transactions: GOES_ON.network }) });
    expect(await fetchFrom(failing.route, ACC)).toStrictEqual({
      transactions: failedPart("network"),
      balances: BALANCE_PART,
    });
    expect(await fetchFrom(failing.route, ACC_2)).toStrictEqual(answerPart(3));
    expect(failing.tokens()).toEqual(["AT-1", "AT-2", "AT-2"]);

    const limited = sb1Route({ reader: answers(refused, { transactions: limitedBy(60) }) });
    expect(await fetchFrom(limited.route, ACC)).toStrictEqual({
      transactions: limitedPart(60),
      balances: BALANCE_PART,
    });
    expect(await fetchFrom(limited.route, ACC_2)).toStrictEqual(bothParts(limitedPart(60)));
    expect(limited.calls()).toEqual([2, 2]);
  });
});

describe("SX7 there is no access", () => {
  const cases: Readonly<
    Record<string, { reply: () => AccessResult | Promise<never>; part: unknown }>
  > = {
    ...Object.fromEntries(
      Object.entries(ACCESS_ERRORS).map(([name, { error, part }]) => [
        name,
        { reply: () => noAccess(error), part },
      ]),
    ),
    "access rejects": { reply: () => Promise.reject(new Error("synthetic")), part: UNEXPECTED },
    "access throws": {
      reply: () => {
        throw new Error("synthetic");
      },
      part: UNEXPECTED,
    },
    "accessToken() throws": {
      reply: () => brokenToken(minutesAfter(START, SB1.accessMinutes)),
      part: UNEXPECTED,
    },
  };

  for (const [name, { reply, part }] of Object.entries(cases)) {
    it(`${name}, for the first token: both parts, and the same for later accounts without a call`, async () => {
      const { route, calls } = sb1Route({ access: reply });
      expect(await fetchFrom(route, ACC)).toStrictEqual({ transactions: part, balances: part });
      expect(calls()).toEqual([1, 0]);
      for (const accountId of [ACC_2, ACC])
        expect(await fetchFrom(route, accountId)).toStrictEqual({
          transactions: part,
          balances: part,
        });
      expect(await fetchFrom(route, NO_LINK)).toStrictEqual(
        bothParts(failedPart("invalid-response")),
      );
      expect(calls()).toEqual([1, 0]);
    });

    it(`${name}, for the token after a refusal: both parts, and the same for later accounts without a call`, async () => {
      const { route, calls } = sb1Route({
        access: (n) => (n === 1 ? token(1) : reply()),
        reader: answers({ transactions: REFUSED }),
      });
      expect(await fetchFrom(route, ACC)).toStrictEqual({ transactions: part, balances: part });
      expect(calls()).toEqual([2, 1]);
      expect(await fetchFrom(route, ACC_2)).toStrictEqual({ transactions: part, balances: part });
      expect(await fetchFrom(route, NO_LINK)).toStrictEqual(
        bothParts(failedPart("invalid-response")),
      );
      expect(calls()).toEqual([2, 1]);
    });
  }

  it("for a later account, after the first token has ended: its parts have the error, the first account's do not", async () => {
    const { route, clock, calls } = sb1Route({
      access: (n) => (n === 1 ? token(1) : noAccess({ kind: "busy" })),
    });
    expect(await fetchFrom(route, ACC)).toStrictEqual(answerPart(1));
    clock.at = minutesAfter(START, SB1.accessMinutes);
    expect(await fetchFrom(route, ACC_2)).toStrictEqual(bothParts(failedPart("access-busy")));
    expect(calls()).toEqual([2, 1]);
  });
});

describe("SX8 errors of the reader after which the route goes on", () => {
  for (const error of Object.values(GOES_ON))
    it(`${error.kind} in either part or in both: only the kind, the other part is kept, and the same token goes on`, async () => {
      const part = failedPart(error.kind);
      const { route, tokens, calls } = sb1Route({
        reader: answers(
          { transactions: error },
          { balance: error },
          { transactions: error, balance: error },
        ),
      });
      expect(await fetchFrom(route, ACC)).toStrictEqual({
        transactions: part,
        balances: BALANCE_PART,
      });
      expect(await fetchFrom(route, ACC_2)).toStrictEqual({
        transactions: pagesPart(textOf(2)),
        balances: part,
      });
      expect(await fetchFrom(route, ACC)).toStrictEqual(bothParts(part));
      expect(await fetchFrom(route, ACC_2)).toStrictEqual(answerPart(4));
      expect(tokens()).toEqual(["AT-1", "AT-1", "AT-1", "AT-1"]);
      expect(calls()).toEqual([1, 4]);
    });

  it("a reader that rejects or throws: unexpected for both parts, and the same token goes on", async () => {
    for (const fail of [
      () => Promise.reject(new Error("synthetic")),
      () => {
        throw new Error("synthetic");
      },
    ]) {
      const { route, calls } = sb1Route({
        reader: (request, n) => (n === 1 ? fail() : arrived(request, { text: textOf(n) })),
      });
      expect(await fetchFrom(route, ACC)).toStrictEqual(bothParts(UNEXPECTED));
      expect(await fetchFrom(route, ACC_2)).toStrictEqual(answerPart(2));
      expect(calls()).toEqual([1, 2]);
    }
  });
});

describe("SX8 a rate limit stops the route", () => {
  for (const { name, errors, first, later } of [
    {
      name: "the transactions, 1800 seconds",
      errors: { transactions: limitedBy(1800) },
      first: { transactions: limitedPart(1800), balances: BALANCE_PART },
      later: limitedPart(1800),
    },
    {
      name: "the transactions, 0 seconds",
      errors: { transactions: limitedBy(0) },
      first: { transactions: limitedPart(0), balances: BALANCE_PART },
      later: limitedPart(0),
    },
    {
      name: "the balance, 120 seconds",
      errors: { balance: limitedBy(120) },
      first: { transactions: pagesPart(textOf(1)), balances: limitedPart(120) },
      later: limitedPart(120),
    },
    {
      name: "both, 60 and 3600 seconds: that of the transactions is remembered",
      errors: { transactions: limitedBy(60), balance: limitedBy(3600) },
      first: { transactions: limitedPart(60), balances: limitedPart(3600) },
      later: limitedPart(60),
    },
    {
      name: "both, without a time and 3600 seconds: that of the transactions is remembered",
      errors: { transactions: limitedBy(null), balance: limitedBy(3600) },
      first: { transactions: limitedPart(null), balances: limitedPart(3600) },
      later: limitedPart(null),
    },
    {
      name: "the balance, next to another error of the transactions",
      errors: { transactions: GOES_ON.network, balance: limitedBy(30) },
      first: { transactions: failedPart("network"), balances: limitedPart(30) },
      later: limitedPart(30),
    },
  ])
    it(name, async () => {
      const { route, calls } = sb1Route({ reader: answers(errors) });
      expect(await fetchFrom(route, ACC)).toStrictEqual(first);
      for (const accountId of [ACC_2, ACC])
        expect(await fetchFrom(route, accountId)).toStrictEqual(bothParts(later));
      expect(await fetchFrom(route, NO_LINK)).toStrictEqual(
        bothParts(failedPart("invalid-response")),
      );
      expect(calls()).toEqual([1, 1]);
    });
});
